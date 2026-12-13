# ServiceDesk restore (Windows, Docker Desktop): REPLACES the database and the attachments.
# Usage (PowerShell, from anywhere):
#   powershell -ExecutionPolicy Bypass -File .\restore.ps1 -Latest
#   powershell -ExecutionPolicy Bypass -File .\restore.ps1 -Db <db-file.dump> -Files <attachments-file.tar.gz>
# Add -Yes to skip the confirmation question.
param(
    [switch]$Latest,
    [string]$Db,
    [string]$Files,
    [switch]$Yes
)
$ErrorActionPreference = 'Stop'

$ProjectDir = $PSScriptRoot
$BackupDir  = if ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { 'C:\servicedesk-backups' }

function Log($message) {
    Write-Host ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message)
}

function Invoke-Docker {
    & docker @args
    if ($LASTEXITCODE -ne 0) {
        throw "docker $($args -join ' ') failed (exit code $LASTEXITCODE)"
    }
}

if ($Latest) {
    $dbItem = Get-ChildItem $BackupDir -File -Filter 'db-*.dump' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    $filesItem = Get-ChildItem $BackupDir -File -Filter 'attachments-*.tar.gz' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($dbItem) { $Db = $dbItem.FullName }
    if ($filesItem) { $Files = $filesItem.FullName }
}
if (-not $Db -or -not $Files) {
    Write-Host 'Usage: restore.ps1 [-Yes] -Latest | -Db <db-file.dump> -Files <attachments-file.tar.gz>'
    exit 1
}
if (-not (Test-Path $Db -PathType Leaf))    { Write-Host "Database backup not found: $Db"; exit 1 }
if (-not (Test-Path $Files -PathType Leaf)) { Write-Host "Attachments backup not found: $Files"; exit 1 }
$Db    = (Resolve-Path $Db).Path
$Files = (Resolve-Path $Files).Path

Set-Location $ProjectDir

# Check both files before touching anything (copies go to /tmp inside the containers)
try {
    Invoke-Docker compose cp $Db 'postgres:/tmp/restore.dump'
    Invoke-Docker compose exec -T postgres sh -c 'pg_restore --list /tmp/restore.dump > /dev/null'
    Invoke-Docker compose cp $Files 'backend:/tmp/restore-attachments.tar.gz'
    Invoke-Docker compose exec -T backend sh -c 'tar tzf /tmp/restore-attachments.tar.gz > /dev/null'
}
catch {
    Write-Host "A backup file is not valid or the stack is not running: $($_.Exception.Message)"
    exit 1
}

Write-Host "Database    : $Db"
Write-Host "Attachments : $Files"
if (-not $Yes) {
    $answer = Read-Host 'This REPLACES the current database and attachments. Type RESTORE to continue'
    if ($answer -ne 'RESTORE') { Write-Host 'Cancelled.'; exit 1 }
}

# Safety copy of the current state (best effort)
Log 'Taking a safety backup of the current state...'
try {
    $env:BACKUP_PREFIX = 'prerestore-'
    $env:BACKUP_DIR = $BackupDir
    & "$ProjectDir\backup.ps1"
    if ($LASTEXITCODE -ne 0) { throw 'backup.ps1 reported an error' }
}
catch {
    Log "WARNING: the safety backup failed; continuing ($($_.Exception.Message))"
}
finally {
    Remove-Item Env:\BACKUP_PREFIX -ErrorAction SilentlyContinue
}

# The safety backup removed nothing from /tmp that we need, but copy again to be sure
Invoke-Docker compose cp $Db 'postgres:/tmp/restore.dump'
Invoke-Docker compose cp $Files 'backend:/tmp/restore-attachments.tar.gz'

Log 'Stopping web...'
Invoke-Docker compose stop web

Log 'Recreating the database...'
Invoke-Docker compose exec -T postgres sh -c 'dropdb -U $POSTGRES_USER --if-exists --force $POSTGRES_DB'
Invoke-Docker compose exec -T postgres sh -c 'createdb -U $POSTGRES_USER -O $POSTGRES_USER $POSTGRES_DB'

Log 'Restoring the database...'
Invoke-Docker compose exec -T postgres sh -c 'pg_restore -U $POSTGRES_USER -d $POSTGRES_DB --no-owner --no-privileges --exit-on-error /tmp/restore.dump'

Log 'Restoring the attachments...'
Invoke-Docker compose exec -T backend sh -c 'find /data/attachments -mindepth 1 -delete && tar xzf /tmp/restore-attachments.tar.gz -C /data/attachments'

# Files copied in with "compose cp" belong to root, so clean them up as root
Invoke-Docker compose exec -T -u root postgres rm -f /tmp/restore.dump
Invoke-Docker compose exec -T -u root backend rm -f /tmp/restore-attachments.tar.gz

Log 'Restarting the application...'
Invoke-Docker compose restart backend
Invoke-Docker compose up -d --wait

Log 'Restore finished. Row counts:'
foreach ($t in 'employees', 'admin_users', 'tickets', 'ticket_attachments') {
    $n = & docker compose exec -T postgres sh -c "psql -U `$POSTGRES_USER -d `$POSTGRES_DB -Atc 'select count(*) from $t'"
    Write-Host "  ${t}: $n"
}
$fileCount = & docker compose exec -T backend sh -c 'find /data/attachments -type f | wc -l'
Write-Host "Attachment files: $fileCount"
Write-Host 'Now check in the browser: admin login, an old ticket, an old attachment, an employee login.'
