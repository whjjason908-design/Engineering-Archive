"""Read one authorized, local original. No Office, Shell, macros or on-disk cache.

Only ordinary slide/word XML, internal relationships and embedded raster images
leave the package. Never extract entries to disk or follow a package URL.
"""
from __future__ import annotations

import base64
from contextlib import contextmanager
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import posixpath
import re
import stat
import threading
import time
from urllib.parse import unquote
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZIP_STORED, ZIP_DEFLATED, ZipFile
import zlib

from ea_stage_a.store import ArchiveError
from . import outgoing

SETTING = "ui:lab16-preview"
MIB = 1024 * 1024
MAX_FILE = 80 * MIB
MAX_XML = 18 * MIB
MAX_MEDIA = 36 * MIB
MAX_PARTS = 6000
MAX_IMAGE = 16 * MIB
MAX_REPLY = 78 * MIB
DOC = re.compile(r"(?:ppt/(?:presentation|(?:slides/slide|slideLayouts/slideLayout|slideMasters/slideMaster|theme/theme|charts/chart|diagrams/drawing)\d+)|word/(?:document|styles|numbering|header\d*|footer\d*|theme/theme\d+|charts/chart\d+))\.xml")
MEDIA = re.compile(r"(?:ppt|word)/media/[^/\\:\x00-\x1f]{1,256}\.(?:png|jpe?g|gif|webp|bmp|jfif)", re.I)
ALLOWED = {"slide", "slideLayout", "slideMaster", "image", "theme", "chart", "diagramDrawing", "header", "footer"}
WANT = {".pptx", ".docx", ".pdf", ".ppt", ".doc"}
# Hidden/offline placeholders are never resolved to a cloud download.
NO_LOCAL = 0x1000 | 0x400 | 0x40000 | 0x400000


def preference(archive):
    return "hold" if archive.setting(SETTING, "") == "hold" else "toggle"


def set_mode(archive, request):
    if (set(request) != {"mode", "archive"} or request["archive"] != str(archive.directory)
            or request["mode"] not in ("toggle", "hold")):
        raise ArchiveError("invalid_setting")
    with archive._db() as db:
        db.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (SETTING, request["mode"]))
    return {"mode": request["mode"]}


def _identity(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def _local(item):
    raw = item["path"]
    if not isinstance(raw, str) or not raw or "\0" in raw:
        raise ArchiveError("file_missing")
    p = Path(raw)
    if (not p.is_absolute() or raw.startswith(("\\\\", "//")) or p.name != item["name"]
            or ":" in raw[len(p.drive):] or ".." in p.parts):
        raise ArchiveError("pages_local")
    ext = p.suffix.lower()
    if ext not in WANT or not isinstance(item["name"], str):
        raise ArchiveError("pages_type")
    if ext in {".ppt", ".doc"}:
        raise ArchiveError("pages_legacy")
    if os.name == "nt":
        import ctypes
        if not re.fullmatch(r"[A-Za-z]:", p.drive) or ctypes.windll.kernel32.GetDriveTypeW(p.anchor) not in (2, 3, 6):
            raise ArchiveError("pages_local")
    # Refuse junctions, mapped drives, offline placeholders and directory links
    # before dereferencing an attachment or asking the Shell for anything.
    for i in range(2, len(p.parts)+1):
        here = Path(*p.parts[:i])
        info = here.lstat()
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & NO_LOCAL:
            raise ArchiveError("pages_local")
    if not stat.S_ISREG(info.st_mode) or outgoing._reason(item):
        raise ArchiveError("pages_local")
    if info.st_size > MAX_FILE:
        raise ArchiveError("pages_large")
    return p, ext, _identity(info)


def _image(data):
    # Reject oversized rasters before the browser needs to allocate pixels.
    # A missing or unusual header affects only that image, not the whole deck.
    def size(kind, w, h):
        return kind if 0 < w <= 32768 and 0 < h <= 32768 and w*h <= 32_000_000 else ""

    if len(data) < 24:
        return ""
    def le(a, width):
        return int.from_bytes(data[a:a+width], "little")

    def be(a, width):
        return int.from_bytes(data[a:a+width], "big")

    if data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR":
        return size("png", be(16, 4), be(20, 4))
    if data.startswith(b"\xff\xd8\xff"):
        i = 2
        while i+9 < len(data) and data[i] == 255:
            if data[i+1] == 255:
                i += 1
                continue
            marker = data[i+1]
            if 0xc0 <= marker <= 0xcf and marker not in (0xc4, 0xc8, 0xcc):
                return size("jpeg", be(i+7, 2), be(i+5, 2))
            n = be(i+2, 2)
            if n < 2 or marker in (0xd9, 0xda):
                break
            i += n+2
    if data.startswith((b"GIF87a", b"GIF89a")):
        return size("gif", le(6, 2), le(8, 2))
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP" and len(data) >= 30:
        form = data[12:16]
        if form == b"VP8X":
            return size("webp", le(24, 3)+1, le(27, 3)+1)
        if form == b"VP8L" and data[20] == 47:
            return size("webp", (le(21, 2)&16383)+1, ((le(21, 4)>>14)&16383)+1)
        if form == b"VP8 " and data[23:26] == b"\x9d\x01\x2a":
            return size("webp", le(26, 2)&16383, le(28, 2)&16383)
    if data.startswith(b"BM") and len(data) >= 26:
        if le(14, 4) == 12:
            return size("bmp", le(18, 2), le(20, 2))
        return size("bmp", le(18, 4), abs(int.from_bytes(data[22:26], "little", signed=True)))
    return ""


def _xml(data):
    # A single encoding avoids alternative representations of DTD syntax.
    encoding = "utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    text = data.decode(encoding, errors="strict")
    if "\x00" in text or re.search(r"<!\s*(?:DOCTYPE|ENTITY)|<\?xml-stylesheet", text, re.I):
        raise ArchiveError("pages_unsafe")
    return text


def _office(raw, kind, guard):
    if raw.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        raise ArchiveError("pages_locked")
    if not raw.startswith(b"PK"):
        raise ArchiveError("pages_broken")
    root = "ppt/" if kind == ".pptx" else "word/"
    main = "ppt/presentation.xml" if kind == ".pptx" else "word/document.xml"
    xml, media, links, notes = {}, {}, {}, set()
    seen = set()
    budget = {"xml": MAX_XML, "media": MAX_MEDIA}
    with ZipFile(io.BytesIO(raw)) as z:
        if len(z.infolist()) > MAX_PARTS:
            raise ArchiveError("pages_large")
        for part in z.infolist():
            guard()
            key = part.filename
            if key in seen or "\\" in key or key.startswith("/") or ".." in key.split("/"):
                raise ArchiveError("pages_unsafe")
            seen.add(key)
            if part.flag_bits & 1:
                raise ArchiveError("pages_locked")
            if key.endswith(("vbaProject.bin", "vbaData.xml")) or "/embeddings/" in key or "/activeX/" in key:
                notes.add("embedded")
            if not key.startswith(root):
                continue
            rel = "/_rels/" in key and key.endswith(".xml.rels")
            owner = key.replace("/_rels/", "/")[:-5] if rel else key
            is_xml = bool(DOC.fullmatch(owner))
            if not is_xml and not MEDIA.fullmatch(key):
                if "/media/" in key and not key.endswith("/"):
                    notes.add("graphic")
                continue
            group = "xml" if is_xml else "media"
            cap = 7 * MIB if is_xml else MAX_IMAGE
            if part.compress_type not in (ZIP_STORED, ZIP_DEFLATED):
                raise ArchiveError("pages_broken")
            if part.file_size > cap or part.file_size > budget[group]:
                raise ArchiveError("pages_large")
            with z.open(part) as stream:
                data = stream.read(part.file_size + 1)
            if len(data) != part.file_size:
                raise ArchiveError("pages_broken")
            budget[group] -= len(data)
            if is_xml:
                text = _xml(data)
                if not rel:
                    if text.count("<") > 200000:
                        raise ArchiveError("pages_large")
                    xml[key] = text
                    continue
                refs = links.setdefault(owner, {})
                for entry in ET.fromstring(text):
                    kind_id = entry.get("Type", "").rsplit("/", 1)[-1]
                    if kind_id not in ALLOWED:
                        continue
                    identity = entry.get("Id", "")
                    target = unquote(entry.get("Target", ""))
                    if (entry.get("TargetMode", "").lower() == "external" or not target
                            or re.search(r"[:\\?#\x00-\x1f]", target) or target.startswith("//")):
                        notes.add("external")
                        continue
                    path = posixpath.normpath(posixpath.join(posixpath.dirname(owner), target)).lstrip("/")
                    if (not path.startswith(root) or len(identity)>256 or not (DOC.fullmatch(path) or MEDIA.fullmatch(path))
                            or identity in ("__proto__", "constructor", "prototype")):
                        notes.add("graphic")
                        continue
                    refs[identity] = [kind_id, path]
            else:
                mime = _image(data)
                if mime:
                    media[key] = "data:image/" + mime + ";base64," + base64.b64encode(data).decode("ascii")
                else:
                    notes.add("graphic")
    guard()
    if main not in xml:
        raise ArchiveError("pages_broken")
    result = json.dumps(dict(xml=xml, links=links, media=media, notes=sorted(notes)),
                        ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(result) > MAX_REPLY:
        raise ArchiveError("pages_large")
    return result


class Documents:
    """Bound concurrent reads. A cancelled or old card cannot publish a result."""
    def __init__(self):
        self.slots = threading.BoundedSemaphore(2)

    @contextmanager
    def slot(self, guard):
        while not self.slots.acquire(timeout=.06):
            guard()
        try:
            yield
        finally:
            self.slots.release()

    def read(self, active_archive, body, disconnected=lambda: False):
        archive = active_archive()
        if (set(body) != {"card", "att", "revision", "action"} or body["action"] not in ("check", "read", "digest")
                or not outgoing._id(body["card"]) or not outgoing._id(body["att"])
                or type(body["revision"]) is not int or not 0 <= body["revision"] < 2**53):
            raise ArchiveError("invalid_request")
        card, att = body["card"], body["att"]
        selected = {card: {"revision": body["revision"]}}
        end = time.monotonic()+22

        def guard():
            if disconnected() or time.monotonic() > end:
                raise ArchiveError("pages_cancelled")

        def origin():
            if active_archive() is not archive:
                raise ArchiveError("conflict")
            item = outgoing._read(archive, selected)[card]["files"].get(att)
            if not item:
                raise ArchiveError("attachment_missing")
            return item

        with self.slot(guard):
            try:
                guard()
                item = origin()
                p, extension, identity = _local(item)
                stamp = sha256(str(identity).encode()).hexdigest()
                mode = body["action"]
                if mode == "check":
                    return b"", extension, stamp, "", False
                with p.open("rb") as stream:
                    # On Windows Path.stat and fstat may disagree about
                    # ctime (creation versus metadata change). Compare the
                    # stable file ID, size and write time across interfaces.
                    if _identity(os.fstat(stream.fileno()))[:4] != identity[:4]:
                        raise ArchiveError("conflict")
                    buf = io.BytesIO()
                    digest = sha256()
                    left = MAX_FILE
                    while True:
                        guard()
                        block = stream.read(512 * 1024)
                        if not block:
                            break
                        left -= len(block)
                        if left < 0:
                            raise ArchiveError("pages_large")
                        digest.update(block)
                        if mode == "read":
                            buf.write(block)
                tag = digest.hexdigest()
                changed = bool(item.get("sha256") and item["sha256"] != tag)
                data = buf.getvalue()
                if mode == "read":
                    if extension == ".pdf":
                        if not data.startswith(b"%PDF-"):
                            raise ArchiveError("pages_broken")
                    else:
                        data = _office(data, extension, guard)
                guard()
                if origin()["path"] != item["path"] or _identity(p.stat()) != identity:
                    raise ArchiveError("conflict")
                return data, extension, stamp, tag, changed
            except FileNotFoundError as e:
                raise ArchiveError("file_missing") from e
            except (BadZipFile, ET.ParseError, ValueError, RuntimeError, OverflowError, zlib.error, EOFError) as e:
                if isinstance(e, ArchiveError):
                    raise
                raise ArchiveError("pages_broken") from e
            except OSError as e:
                raise ArchiveError("cannot_read_file") from e
