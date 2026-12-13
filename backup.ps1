# ServiceDesk backup (Windows, Docker Desktop): database dump + attachments archive.
# Usage (PowerShell, from anywhere):
#   powershell -ExecutionPolicy Bypass -File .\backup.ps1
# Optional settings (environment variables): BACKUP_DIR, RETENTION_DAYS
$ErrorActionPreference = 'Stop'

$ProjectDir = $PSScriptRoot
$BackupDir  = if ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { 'C:\servicedesk-backups' }
$Retention  = if ($env:RETENTION_DAYS) { [int]$env:RETENTION_DAYS } else { 14 }
$Prefix     = if ($env:BACKUP_PREFIX) { $env:BACKUP_PREFIX } else { '' }   # restore.ps1 uses "prerestore-"

function Log($message) {
    Write-Host ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message)
}

function Invoke-Docker {
    & docker @args
    if ($LASTEXITCODE -ne 0) {
        throw "docker $($args -join ' ') failed (exit code $LASTEXITCODE)"
    }
}

Set-Location $ProjectDir
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$stamp     = Get-Date -Format 'yyyyMMdd-HHmmss'
$dbFile    = Join-Path $BackupDir "$($Prefix)db-$stamp.dump"
$filesFile = Join-Path $BackupDir "$($Prefix)attachments-$stamp.tar.gz"

try {
    # 1. Database: dump inside the container, check it, then copy it out
    #    (no PowerShell redirection, which would corrupt a binary file)
    Log 'Dumping the database...'
    Invoke-Docker compose exec -T postgres sh -c 'pg_dump -U $POSTGRES_USER -d $POSTGRES_DB -Fc -f /tmp/backup.dump'
    Invoke-Docker compose exec -T postgres sh -c 'pg_restore --list /tmp/backup.dump > /dev/null'
    Invoke-Docker compose cp 'postgres:/tmp/backup.dump' "$dbFile.part"
    Invoke-Docker compose exec -T postgres rm -f /tmp/backup.dump
    Move-Item "$dbFile.part" $dbFile

    # 2. Attachments (tar exit code 1 only means a file changed while reading)
    Log 'Archiving the attachments...'
    Invoke-Docker compose exec -T backend sh -c 'tar czf /tmp/attachments.tar.gz -C /data/attachments . ; rc=$? ; test $rc -le 1'
    Invoke-Docker compose exec -T backend sh -c 'tar tzf /tmp/attachments.tar.gz > /dev/null'
    Invoke-Docker compose cp 'backend:/tmp/attachments.tar.gz' "$filesFile.part"
    Invoke-Docker compose exec -T backend rm -f /tmp/attachments.tar.gz
    Move-Item "$filesFile.part" $filesFile
}
catch {
    Remove-Item "$dbFile.part", "$filesFile.part" -Force -ErrorAction SilentlyContinue
    Log "ERROR: $($_.Exception.Message)"
    exit 1
}

# 3. Remove backups older than the retention period
$limit = (Get-Date).AddDays(-$Retention)
Get-ChildItem $BackupDir -File |
    Where-Object { ($_.Name -like '*db-*.dump' -or $_.Name -like '*attachments-*.tar.gz') -and $_.LastWriteTime -lt $limit } |
    Remove-Item -Force

$dbSize    = '{0:N0} KB' -f ((Get-Item $dbFile).Length / 1KB)
$filesSize = '{0:N0} KB' -f ((Get-Item $filesFile).Length / 1KB)
Log "Backup OK: $(Split-Path $dbFile -Leaf) ($dbSize), $(Split-Path $filesFile -Leaf) ($filesSize)"
