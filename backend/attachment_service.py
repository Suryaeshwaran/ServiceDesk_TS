import io
import os
import re
import zipfile
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(
    os.getenv("ATTACHMENT_DIR")
    or (Path(__file__).resolve().parent / "storage" / "attachments")
).resolve()

MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024
MAX_ATTACHMENTS_PER_TICKET = 5

# Content types are decided here, never taken from the client
CONTENT_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "pdf": "application/pdf",
    "txt": "text/plain",
    "log": "text/plain",
    "csv": "text/csv",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


class AttachmentError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def _is_text(data: bytes) -> bool:
    if b"\x00" in data:
        return False
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def _is_ooxml(data: bytes, required_part: str) -> bool:
    if not data.startswith(b"PK\x03\x04"):
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = set(archive.namelist())  # names only; nothing is extracted
    except zipfile.BadZipFile:
        return False
    return "[Content_Types].xml" in names and required_part in names


def _is_jpeg(data: bytes) -> bool:
    return data.startswith(b"\xff\xd8\xff")


_CONTENT_CHECKS = {
    "png": lambda d: d.startswith(b"\x89PNG\r\n\x1a\n"),
    "jpg": _is_jpeg,
    "jpeg": _is_jpeg,
    "pdf": lambda d: d.startswith(b"%PDF-"),
    "txt": _is_text,
    "log": _is_text,
    "csv": _is_text,
    "docx": lambda d: _is_ooxml(d, "word/document.xml"),
    "xlsx": lambda d: _is_ooxml(d, "xl/workbook.xml"),
}


def _clean_filename(raw: str | None) -> str:
    # Keep only the last path component and drop control characters
    name = (raw or "").replace("\\", "/").split("/")[-1]
    return re.sub(r"[\x00-\x1f\x7f]", "", name).strip()


def _extension(name: str) -> str:
    return name.rsplit(".", 1)[-1].lower() if "." in name else ""


def _display_name(name: str, ext: str) -> str:
    if len(name) <= 255:
        return name
    stem = name[: -(len(ext) + 1)]
    return stem[: 255 - len(ext) - 1] + "." + ext


def validate_upload(filename: str | None, data: bytes) -> tuple[str, str, str]:
    """Return (display_name, extension, content_type) or raise AttachmentError."""
    if len(data) == 0:
        raise AttachmentError(400, "The file is empty")
    if len(data) > MAX_FILE_SIZE_BYTES:
        raise AttachmentError(413, "The file is too large (maximum 10 MB)")

    name = _clean_filename(filename)
    ext = _extension(name)
    if ext not in CONTENT_TYPES:
        raise AttachmentError(
            415,
            "This file type is not allowed. "
            "Allowed types: PNG, JPG, PDF, TXT, LOG, CSV, DOCX, XLSX",
        )
    if not _CONTENT_CHECKS[ext](data):
        raise AttachmentError(415, "The file contents do not match its file type")

    return _display_name(name, ext), ext, CONTENT_TYPES[ext]


def save_file(ticket_id: int, ext: str, data: bytes) -> str:
    """Write the file under a random name; return the path relative to BASE_DIR."""
    relative = f"{ticket_id}/{uuid4().hex}.{ext}"
    path = BASE_DIR / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "xb") as handle:
        handle.write(data)
    return relative


def remove_file(relative: str) -> None:
    """Remove a file this request just wrote, after a failed database save."""
    try:
        (BASE_DIR / relative).unlink(missing_ok=True)
    except OSError:
        pass


def resolve_path(relative: str) -> Path | None:
    """Resolve a stored path, refusing anything outside the storage folder."""
    path = (BASE_DIR / relative).resolve()
    if not path.is_relative_to(BASE_DIR) or not path.is_file():
        return None
    return path
