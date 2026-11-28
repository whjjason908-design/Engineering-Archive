"""Searchable text inside attachments, and where each piece of text came from.

Originals are opened read-only. The extracted text lives in its own SQLite file beside the
archive (content-index-2.sqlite3): it is derived data, rebuilt whenever a source changes, and
can be deleted at any time without losing anything.

Supported: .txt .md .log (lines), .csv .tsv (cells), .xlsx (sheets and cells), .pptx (slides and notes),
.docx (paragraphs and table cells), .pdf (details, bookmarks and pages; text PDFs only, through the bundled
pypdf), .epub (details, contents, chapters), and those types inside a .zip. Measurement data is kept only in
part (see limited()); find_in_file() searches one file completely without storing anything.
"""
import codecs
import csv
from datetime import datetime, timezone
import io
from itertools import groupby
import json
import logging
import os
from pathlib import Path, PurePosixPath
import re
import threading
import sqlite3
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
import zipfile

from .search import match_position, matches_term, needle_groups, norm
from .store import journal_mode

INDEX_NAME = "content-index-2.sqlite3"
OLD_INDEX_NAMES = ("content-index.sqlite3",)
EXTRACTOR_VERSION = 3
MAX_FILE_BYTES = 64 * 1024 * 1024          # larger originals are listed as too large, not read
MAX_MEMBER_BYTES = 64 * 1024 * 1024        # one part inside an .xlsx/.pptx, after decompression
MAX_TOTAL_BYTES = 256 * 1024 * 1024        # all parts read from one .xlsx/.pptx
MAX_CHARS = 2_000_000                      # text kept per attachment
LINES_PER_BLOCK = 40

TEXT_TYPES = {".txt", ".md", ".log", ".tex"}
TABLE_TYPES = {".csv", ".tsv"}
TABLE_PROFILE_TYPES = TABLE_TYPES | {".xlsx"}
PARAS_PER_BLOCK = 30
MAX_ZIP_MEMBERS = 500
MAX_PDF_PAGES = 3000
INNER_TYPES = TEXT_TYPES | TABLE_TYPES | {".xlsx", ".pptx", ".docx", ".pdf", ".epub"}
SUPPORTED = INNER_TYPES | {".zip"}


class Unsupported(Exception):
    """Not a type this index reads."""


class TooLarge(Exception):
    """Over a safety limit; skipped, not an error in the file."""


class Encrypted(Exception):
    """A password-protected file: its text cannot be read without the password."""


class NoText(Exception):
    """Readable, but there is no text in it (a scanned PDF, for example)."""


_PYPDF = []


def pdf_reader():
    """The bundled pypdf (app/vendor), or an installed one; None turns PDF reading off."""
    if not _PYPDF:
        vendor = Path(__file__).resolve().parents[1] / "vendor"
        if (vendor / "pypdf").is_dir() and str(vendor) not in sys.path:
            sys.path.insert(0, str(vendor))
        try:
            import pypdf
            logging.getLogger("pypdf").setLevel(logging.ERROR)   # damaged-file chatter is not the user's problem
            _PYPDF.append(pypdf)
        except Exception:                                         # missing or broken: PDFs become unsupported
            _PYPDF.append(None)
    return _PYPDF[0]


# ---------------------------------------------------------------- decoding
def decode_text(data):
    """UTF-8/UTF-16 with or without BOM, then Big5 (cp950, common for files saved on Taiwanese Windows)."""
    if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return data.decode("utf-16")
    if data.startswith(codecs.BOM_UTF8):
        return data[3:].decode("utf-8", errors="replace")
    if b"\x00" in data[:4096]:
        raise ValueError("binary content")
    for encoding in ("utf-8", "cp950"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def column_letter(index):
    letters = ""
    index += 1
    while index:
        index, rest = divmod(index - 1, 26)
        letters = chr(65 + rest) + letters
    return letters


# ---------------------------------------------------------------- extraction
# Each extractor yields segments: {"loc": {...}, "text": str, "cells": [[ref, value], ...] | None}

def _read_limited(path):
    size = os.stat(path).st_size
    if size > MAX_FILE_BYTES:
        raise TooLarge(f"{size} bytes")
    with open(path, "rb") as stream:
        return stream.read(MAX_FILE_BYTES + 1)


def extract_text(path):
    content = decode_text(_read_limited(path))
    lines = content.splitlines()
    for start in range(0, len(lines), LINES_PER_BLOCK):
        block = lines[start:start + LINES_PER_BLOCK]
        if any(line.strip() for line in block):
            yield {"loc": {"type": "lines", "start": start + 1}, "text": "\n".join(block), "cells": None}


def extract_table(path, extension):
    content = decode_text(_read_limited(path))
    delimiter = "\t" if extension == ".tsv" else ","
    for row_number, row in enumerate(csv.reader(io.StringIO(content), delimiter=delimiter), start=1):
        cells = [[f"{column_letter(i)}{row_number}", v] for i, v in enumerate(row) if v.strip()]
        if cells:
            yield {"loc": {"type": "row", "row": row_number}, "text": " | ".join(v for _, v in cells), "cells": cells}


class _Package:
    """Bounded, read-only access to the parts of an Office Open XML file."""

    def __init__(self, path, limit=MAX_FILE_BYTES):
        if os.stat(path).st_size > limit:
            raise TooLarge("file")
        self.zip = zipfile.ZipFile(path)
        self.total = 0

    def close(self):
        self.zip.close()

    def has(self, name):
        try:
            self.zip.getinfo(name)
            return True
        except KeyError:
            return False

    def xml(self, name):
        info = self.zip.getinfo(name)
        if info.file_size > MAX_MEMBER_BYTES:
            raise TooLarge(name)
        self.total += info.file_size
        if self.total > MAX_TOTAL_BYTES:
            raise TooLarge("package")
        data = self.zip.read(info)
        if b"<!DOCTYPE" in data[:2048].upper():
            raise ValueError("unexpected DTD in " + name)       # Office files never use one
        return ET.fromstring(data)

    def read(self, name):
        """A part's bytes, within the same limits as xml()."""
        info = self.zip.getinfo(name)
        if info.file_size > MAX_MEMBER_BYTES:
            raise TooLarge(name)
        self.total += info.file_size
        if self.total > MAX_TOTAL_BYTES:
            raise TooLarge("package")
        return self.zip.read(info)

    def rels(self, part):
        """Relationship id -> target part name, for a part such as ppt/presentation.xml."""
        p = PurePosixPath(part)
        rels_name = str(p.parent / "_rels" / (p.name + ".rels"))
        if not self.has(rels_name):
            return {}
        out = {}
        for rel in self.xml(rels_name):
            target = rel.get("Target", "")
            if rel.get("TargetMode") == "External":
                continue
            resolved = target.lstrip("/") if target.startswith("/") else str(p.parent / target)
            parts = []
            for piece in resolved.split("/"):
                if piece == "..":
                    if parts:
                        parts.pop()
                elif piece and piece != ".":
                    parts.append(piece)
            out[rel.get("Id")] = "/".join(parts)
        return out


def _local(tag):
    return tag.rsplit("}", 1)[-1]


def _rid(element):
    for key, value in element.attrib.items():
        if _local(key) == "id" and key.startswith("{"):
            return value
    return None


def _worksheet_parts(pkg, relationships):
    for element in pkg.xml("xl/workbook.xml").iter():
        if _local(element.tag) == "sheet":
            part = relationships.get(_rid(element))
            if part and pkg.has(part):
                yield element.get("name") or "", part


def worksheet_names(path):
    pkg = _Package(path)
    try:
        return [name for name, _ in _worksheet_parts(pkg, pkg.rels("xl/workbook.xml"))]
    finally:
        pkg.close()


def extract_xlsx(path):
    pkg = _Package(path)
    try:
        shared = []
        workbook_rels = pkg.rels("xl/workbook.xml")
        shared_part = next((t for t in workbook_rels.values() if t.endswith("sharedStrings.xml")), "xl/sharedStrings.xml")
        if pkg.has(shared_part):
            for si in pkg.xml(shared_part):
                if _local(si.tag) == "si":
                    shared.append("".join(t.text or "" for t in si.iter() if _local(t.tag) == "t"))
        for name, part in _worksheet_parts(pkg, workbook_rels):
            for row in pkg.xml(part).iter():
                if _local(row.tag) != "row":
                    continue
                cells = []
                for c in row:
                    if _local(c.tag) != "c":
                        continue
                    kind, value = c.get("t"), None
                    if kind == "inlineStr":
                        value = "".join(t.text or "" for t in c.iter() if _local(t.tag) == "t")
                    else:
                        v = next((x for x in c if _local(x.tag) == "v"), None)
                        if v is not None and v.text is not None:
                            value = v.text
                            if kind == "s":
                                i = int(value)
                                value = shared[i] if 0 <= i < len(shared) else ""
                            elif kind == "b":
                                value = "TRUE" if value == "1" else "FALSE"
                    if value and value.strip() and c.get("r"):
                        cells.append([c.get("r"), value])
                if cells:
                    number = int(re.sub(r"\D", "", cells[0][0]) or 0)
                    yield {"loc": {"type": "cells", "sheet": name, "row": number},
                           "text": " | ".join(v for _, v in cells), "cells": cells}
    finally:
        pkg.close()


def _paragraph_text(root):
    lines = []
    for p in root.iter():
        if _local(p.tag) == "p":
            line = "".join(t.text or "" for t in p.iter() if _local(t.tag) == "t")
            if line.strip():
                lines.append(line)
    return "\n".join(lines)


def extract_pptx(path):
    pkg = _Package(path)
    try:
        pres_rels = pkg.rels("ppt/presentation.xml")
        order = [pres_rels.get(_rid(el)) for el in pkg.xml("ppt/presentation.xml").iter() if _local(el.tag) == "sldId"]
        for number, part in enumerate((p for p in order if p and pkg.has(p)), start=1):
            body = _paragraph_text(pkg.xml(part))
            if body:
                yield {"loc": {"type": "slide", "n": number}, "text": body, "cells": None}
            notes = next((t for t in pkg.rels(part).values() if "notesSlide" in t), None)
            if notes and pkg.has(notes):
                root = pkg.xml(notes)
                # Leave out the slide-image, slide-number, header/footer and date shapes; keep what was written.
                for parent in list(root.iter()):
                    for shape in list(parent):
                        if _local(shape.tag) != "sp":
                            continue
                        props = next((x for x in shape if _local(x.tag) == "nvSpPr"), None)
                        ph = next((x for x in props.iter() if _local(x.tag) == "ph"), None) if props is not None else None
                        if ph is not None and ph.get("type") in ("sldNum", "sldImg", "hdr", "ftr", "dt"):
                            parent.remove(shape)
                text = _paragraph_text(root)
                if text:
                    yield {"loc": {"type": "notes", "n": number}, "text": text, "cells": None}
    finally:
        pkg.close()


def _run_text(element):
    out = []
    for x in element.iter():
        tag = _local(x.tag)
        if tag == "t" and x.text:
            out.append(x.text)
        elif tag == "tab":
            out.append("\t")
        elif tag in ("br", "cr"):
            out.append("\n")
    return "".join(out)


def extract_docx(path):
    """Paragraphs numbered in reading order; each table row keeps its cells' positions."""
    pkg = _Package(path)
    try:
        root = pkg.xml("word/document.xml")
        body = next((x for x in root if _local(x.tag) == "body"), None)
        if body is None:
            return
        paragraphs, number, tables = [], 0, 0

        def flush():
            if paragraphs:
                yield {"loc": {"type": "paras", "start": paragraphs[0][0]}, "text": "\n".join(t for _, t in paragraphs), "cells": None,
                       "numbers": [n for n, _ in paragraphs]}
                paragraphs.clear()

        for block in body:
            tag = _local(block.tag)
            if tag == "p":
                text = _run_text(block).strip()
                if text:
                    number += 1
                    paragraphs.append((number, text))
                    if len(paragraphs) >= PARAS_PER_BLOCK:
                        yield from flush()
            elif tag == "tbl":
                yield from flush()
                tables += 1
                for r, row in enumerate((x for x in block if _local(x.tag) == "tr"), start=1):
                    cells = []
                    for c, cell in enumerate((x for x in row if _local(x.tag) == "tc"), start=1):
                        text = " ".join(_run_text(p).strip() for p in cell.iter() if _local(p.tag) == "p").strip()
                        if text:
                            cells.append([f"{r},{c}", text])
                    if cells:
                        yield {"loc": {"type": "table", "table": tables, "row": r}, "text": " | ".join(v for _, v in cells), "cells": cells}
        yield from flush()
    finally:
        pkg.close()


def _member_name(info):
    """Zip files made by Windows store Chinese names in the local code page without saying so."""
    if info.flag_bits & 0x800:
        return info.filename
    try:
        return info.filename.encode("cp437").decode("cp950")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return info.filename


def extract_zip(path):
    """Supported files inside a zip, each read from a private temporary copy. Zips inside zips are not opened."""
    if os.stat(path).st_size > MAX_FILE_BYTES:
        raise TooLarge("file")
    total, seen = 0, 0
    with zipfile.ZipFile(path) as z, tempfile.TemporaryDirectory(prefix="ea-zip-") as tmp:
        for info in z.infolist():
            name = _member_name(info)
            ext = PurePosixPath(name).suffix.lower()
            if info.is_dir() or ext not in INNER_TYPES:
                continue
            seen += 1
            if seen > MAX_ZIP_MEMBERS:
                raise TooLarge(f"more than {MAX_ZIP_MEMBERS} files inside")
            if info.file_size > MAX_MEMBER_BYTES:
                continue
            total += info.file_size
            if total > MAX_TOTAL_BYTES:
                raise TooLarge("contents")
            copy = Path(tmp) / f"member{seen}{ext}"          # never the stored name: no path from the zip is used
            with z.open(info) as src, open(copy, "wb") as dst:
                dst.write(src.read(MAX_MEMBER_BYTES + 1))
            try:
                for segment in extract(copy):
                    segment["loc"]["member"] = name
                    yield segment
            except (TooLarge, NoText, Unsupported, ValueError, KeyError, zipfile.BadZipFile, ET.ParseError, csv.Error):
                continue                                        # one unreadable file inside does not spoil the rest
            finally:
                copy.unlink(missing_ok=True)


def extract_pdf(path):
    """One segment per page that has text. A PDF made of scanned images has none (no OCR here)."""
    pypdf = pdf_reader()
    if pypdf is None:
        raise Unsupported(".pdf")
    if os.stat(path).st_size > MAX_FILE_BYTES:
        raise TooLarge("file")
    try:
        reader = pypdf.PdfReader(str(path), strict=False)
        if reader.is_encrypted:
            try:
                opened = reader.decrypt("")              # many "protected" PDFs only restrict printing or copying
            except Exception as e:                       # e.g. AES, which needs a library that is not bundled
                raise Encrypted(f"{type(e).__name__}: {e}") from e
            if not opened:
                raise Encrypted("password protected")
        pages = len(reader.pages)
    except (ValueError, Encrypted):
        raise
    except Exception as e:                                        # pypdf has many error types; all mean "unreadable"
        raise ValueError(f"{type(e).__name__}: {e}") from e
    yield from _pdf_about(reader)
    found = False
    for number in range(1, min(pages, MAX_PDF_PAGES) + 1):
        try:
            raw = reader.pages[number - 1].extract_text() or ""
        except Exception:                                         # one bad page does not spoil the rest
            continue
        lines = [re.sub(r"[ \t\u00a0]+", " ", line).strip() for line in raw.replace("\r", "\n").split("\n")]
        text = "\n".join(line for line in lines if line)
        if text:
            found = True
            yield {"loc": {"type": "page", "n": number}, "text": text, "cells": None}
    if not found:
        raise NoText("no text")
    if pages > MAX_PDF_PAGES:
        raise TooLarge(f"first {MAX_PDF_PAGES} pages")


MAX_TOC_ENTRIES = 3000


def _pdf_about(reader):
    """A PDF's own title, author and subject, and its bookmarks (a book's table of contents)."""
    try:
        meta = reader.metadata or {}
        about = [(label, str(meta.get(key) or "").strip()) for label, key in
                 (("書名", "/Title"), ("作者", "/Author"), ("主題", "/Subject"), ("關鍵字", "/Keywords"))]
        about = [f"{label}：{value}" for label, value in about if value and len(value) < 1000]
    except Exception:                                             # broken metadata is not worth failing the file
        about = []
    if about:
        yield {"loc": {"type": "meta"}, "text": "\n".join(about), "cells": None}
    titles = []
    try:
        def walk(items, depth):
            for item in items:
                if len(titles) >= MAX_TOC_ENTRIES:
                    return
                if isinstance(item, list):
                    walk(item, depth + 1)
                else:
                    title = re.sub(r"\s+", " ", str(getattr(item, "title", "") or "")).strip()
                    if title:
                        titles.append("　" * min(depth, 4) + title)
        walk(reader.outline or [], 0)
    except Exception:
        titles = titles[:]
    for start in range(0, len(titles), LINES_PER_BLOCK):
        yield {"loc": {"type": "toc", "start": start + 1}, "text": "\n".join(titles[start:start + LINES_PER_BLOCK]), "cells": None}


# ---------------------------------------------------------------- e-books (.epub)
# An EPUB is a zip of web pages plus a list (OPF) saying the title, author and reading order.
class _HtmlText(HTMLParser):
    """Paragraphs of a web page, and the first heading. Scripts and styles are skipped."""
    BLOCKS = {"p", "div", "li", "br", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "section", "article", "dt", "dd", "pre", "td", "th"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.paras, self.buf, self.skip, self.heading, self.in_heading = [], [], 0, "", False
        self.links, self.in_link = [], False              # (href, text) for a contents page

    def flush(self):
        text = re.sub(r"\s+", " ", "".join(self.buf)).strip()
        if text:
            self.paras.append(text)
            if self.in_heading and not self.heading:
                self.heading = text
        self.buf = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "head"):
            self.skip += 1
        elif tag in self.BLOCKS:
            self.flush()
            self.in_heading = tag in ("h1", "h2", "h3")
        if tag == "a":
            self.links.append([dict(attrs).get("href") or "", ""])
            self.in_link = True

    def handle_endtag(self, tag):
        if tag == "a":
            self.in_link = False
        if tag in ("script", "style", "head"):
            self.skip = max(0, self.skip - 1)
        elif tag in self.BLOCKS:
            self.flush()
            self.in_heading = False

    def handle_data(self, data):
        if not self.skip:
            self.buf.append(data)
            if self.in_link and self.links:
                self.links[-1][1] += data


def _html(pkg, name):
    parser = _HtmlText()
    parser.feed(decode_text(pkg.read(name)))
    parser.close()
    parser.flush()
    return parser


MAX_BOOK_BYTES = 256 * 1024 * 1024          # e-books carry pictures; only their text pages are read


def extract_epub(path):
    pkg = _Package(path, MAX_BOOK_BYTES)
    try:
        container = pkg.xml("META-INF/container.xml")
        opf_name = next((el.get("full-path") for el in container.iter() if _local(el.tag) == "rootfile" and el.get("full-path")), None)
        if not opf_name or not pkg.has(opf_name):
            raise ValueError("no package document")
        base = PurePosixPath(opf_name).parent
        opf = pkg.xml(opf_name)
        inside = lambda href: _join(base, href)

        meta = {}
        for el in opf.iter():
            tag = _local(el.tag)
            if tag in ("title", "creator", "publisher", "description", "subject", "date") and (el.text or "").strip():
                meta.setdefault(tag, []).append(re.sub(r"<[^>]+>", " ", el.text).strip())
        labels = (("title", "書名"), ("creator", "作者"), ("publisher", "出版社"), ("date", "出版日期"), ("subject", "主題"), ("description", "簡介"))
        about = [f"{label}：{'、'.join(meta[key])[:4000]}" for key, label in labels if key in meta]
        if about:
            yield {"loc": {"type": "meta"}, "text": "\n".join(about), "cells": None}
        manifest, nav, ncx = {}, None, None
        for el in opf.iter():
            if _local(el.tag) == "item" and el.get("id") and el.get("href"):
                manifest[el.get("id")] = inside(el.get("href"))
                if "nav" in (el.get("properties") or "").split():
                    nav = manifest[el.get("id")]
                if el.get("media-type") == "application/x-dtbncx+xml":
                    ncx = manifest[el.get("id")]
        spine = [manifest[el.get("idref")] for el in opf.iter() if _local(el.tag) == "itemref" and el.get("idref") in manifest]
        # The table of contents: chapter titles, and which page each one starts.
        toc, titles = [], {}
        if ncx and pkg.has(ncx):
            for point in pkg.xml(ncx).iter():
                if _local(point.tag) == "navPoint":
                    label = next((x.text for x in point.iter() if _local(x.tag) == "text" and x.text), "")
                    src = next((x.get("src") for x in point if _local(x.tag) == "content"), "")
                    if label.strip():
                        toc.append(label.strip())
                        if src:
                            titles.setdefault(_join(PurePosixPath(ncx).parent, src), label.strip())
        elif nav and pkg.has(nav):
            for href, label in _html(pkg, nav).links:
                label = re.sub(r"\s+", " ", label).strip()
                if label:
                    toc.append(label)
                    titles.setdefault(_join(PurePosixPath(nav).parent, href), label)
        for start in range(0, min(len(toc), MAX_TOC_ENTRIES), LINES_PER_BLOCK):
            yield {"loc": {"type": "toc", "start": start + 1}, "text": "\n".join(toc[start:start + LINES_PER_BLOCK]), "cells": None}
        for number, part in enumerate((p for p in spine if pkg.has(p)), start=1):
            page = _html(pkg, part)
            title = titles.get(part) or page.heading
            for start in range(0, len(page.paras), PARAS_PER_BLOCK):
                loc = {"type": "chapter", "n": number, "start": start + 1}
                if title:
                    loc["title"] = title[:120]
                yield {"loc": loc, "text": "\n".join(page.paras[start:start + PARAS_PER_BLOCK]), "cells": None}
    finally:
        pkg.close()


def _join(folder, href):
    parts = []
    for piece in str(folder / href.split("#")[0]).split("/"):
        if piece == "..":
            if parts:
                parts.pop()
        elif piece and piece != ".":
            parts.append(piece)
    return "/".join(parts)


FOLDER_NAMES_PER_BLOCK = 40


def extract_folder(path):
    """A linked folder (folder cards, 1.9.8): the names inside, so searching a file name finds the folder.
    Names only; no file is opened. loc "names" with the position of the first name in the block."""
    from .store import folder_listing
    names, _, truncated = folder_listing(path)
    for start in range(0, len(names), FOLDER_NAMES_PER_BLOCK):
        yield {"loc": {"type": "names", "start": start + 1}, "text": "\n".join(names[start:start + FOLDER_NAMES_PER_BLOCK]), "cells": None}
    if truncated:
        yield {"loc": {"type": "names", "start": len(names) + 1}, "text": "…", "cells": None}


def _folder_stamp(attachment):
    """(size, mtime) stand-in for a folder link: its file count and part of the hash of its names, so the index is
    read again exactly when the names inside change (the folder's own time only follows its direct children)."""
    sha = attachment.get("sha256") or ""
    return (int(attachment.get("size") or 0), int(sha[len("folder:"):][:15] or "0", 16))


def _is_folder(attachment):
    return str(attachment.get("sha256") or "").startswith("folder:")


def extract(path, *, extension=None):
    ext = extension or Path(path).suffix.lower()
    if ext == ".pdf":
        return extract_pdf(path)
    if ext == ".docx":
        return extract_docx(path)
    if ext == ".zip":
        return extract_zip(path)
    if ext in TEXT_TYPES:
        return extract_text(path)
    if ext in TABLE_TYPES:
        return extract_table(path, ext)
    if ext == ".xlsx":
        return extract_xlsx(path)
    if ext == ".pptx":
        return extract_pptx(path)
    if ext == ".epub":
        return extract_epub(path)
    raise Unsupported(ext)


# ---------------------------------------------------------------- hits
def locate_all(segment, term):
    """Every place in a segment where the term matches: (cell or line number or None, snippet)."""
    if segment["cells"]:
        for ref, value in segment["cells"]:
            if matches_term(value, term):
                yield ref, _snippet(value, term)
        return
    found = False
    numbers = segment.get("numbers")
    for i, line in enumerate(segment["text"].split("\n")):
        if matches_term(line, term):
            found = True
            if segment["loc"]["type"] == "lines":
                where = segment["loc"]["start"] + i
            elif segment["loc"]["type"] == "paras":
                where = numbers[i] if numbers and i < len(numbers) else segment["loc"]["start"] + i
            else:
                where = None
            yield where, _snippet(line, term)
    if not found and matches_term(segment["text"], term):          # a term spanning two lines of a slide
        yield None, _snippet(segment["text"].replace("\n", " "), term)


def locate(segment, term):
    return next(locate_all(segment, term), None)


def _snippet(text, term, width=70):
    i = match_position(text, term)
    if i is None or len(text) <= width * 2:
        return text[: width * 2]
    start = max(0, i - width)
    return ("…" if start else "") + text[start:start + width * 2] + ("…" if start + width * 2 < len(text) else "")


def _hit(segment, where, snippet, copy_sha=""):
    loc = dict(segment["loc"])
    if segment["cells"]:
        loc["cell"] = where
    elif loc["type"] == "lines":
        loc["line"] = where
    elif loc["type"] == "paras":
        loc["para"] = where
    return {"loc": loc, "snippet": snippet, **({"copy_sha": copy_sha} if copy_sha else {})}


def _same_location(segment):
    loc = segment["loc"]
    if loc["type"] in ("cells", "row"):
        return loc.get("member"), loc.get("sheet"), loc["row"]
    if loc["type"] in ("slide", "notes"):
        return loc.get("member"), "slide", loc["n"]
    return None


def _needle_filter(term):
    """SQL for the first pass of one term, and its parameters: every group, any string in a group."""
    groups = [tuple(n for n in g if n) for g in needle_groups(term)]
    groups = [g for g in groups if g]
    if not groups:
        return None, ()
    clause = " AND ".join("(" + " OR ".join("instr(coalesce(folded, body), ?) > 0" for _ in g) + ")" for g in groups)
    return "(" + clause + ")", tuple(n for g in groups for n in g)


# ---------------------------------------------------------------- limits on what is kept
# Measurement data (oscilloscope or logger exports, big tables of numbers) is what makes an index huge,
# and nobody searches for the 30 000th sample. Text in a table (headers, labels, notes, settings) is
# always kept; plain numbers only in the first DATA_ROWS rows of each sheet or file.
DATA_ROWS = 50
MAX_DATA_CHARS = 200_000                   # all table cells kept from one file
HEAD_CHARS = 30_000                        # "start and contents only" folders (books, big folders)
MODES = ("full", "head", "none")
_NUMBERISH = re.compile(r"[\s\d.,:/+\-eE%()]*")


def numeric(value):
    """A cell that is only a number, a date or a time (no words in it)."""
    return bool(_NUMBERISH.fullmatch(value)) and any(c.isdigit() for c in value)


def limited(segments, mode, info, profile=None):
    """The segments worth keeping for this mode; info["trimmed"] says something was left out."""
    rows, data_chars, chars = {}, 0, 0
    sheet = profile.get("sheet", "") if profile else ""
    columns = set(profile.get("columns", [])) if profile else set()
    for s in segments:
        if s["cells"] and s["loc"]["type"] in ("row", "cells"):
            key = (s["loc"].get("member"), s["loc"].get("sheet"))
            rows[key] = rows.get(key, 0) + 1
            selected = bool(profile) and (not sheet or key[1] == sheet)
            if selected:
                info["profile_seen"] = True
            if rows[key] > DATA_ROWS:
                kept = [c for c in s["cells"] if (selected and (not columns or c[0].rstrip("0123456789") in columns))
                        or not numeric(c[1])]
                if len(kept) < len(s["cells"]):
                    info["trimmed"] = True
                if not kept:
                    continue
                s = {**s, "cells": kept, "text": " | ".join(v for _, v in kept)}
            data_chars += len(s["text"])
            if data_chars > (MAX_CHARS if profile else MAX_DATA_CHARS):
                info["data_limit"] = True
                return
        chars += len(s["text"])
        if mode == "head" and chars > HEAD_CHARS:
            info["head"] = True
            return
        yield s


# ---------------------------------------------------------------- the index
# Stored compactly: one row per segment, keyed by a small number per attachment; table cells as
# "ref<US>value<RS>..." (no separate plain-text copy); the case-folded copy only when it differs.
_US, _RS = "\x1f", "\x1e"


def _pack(segment):
    if segment["cells"]:
        kind, body = 1, _RS.join(ref.lower() + _US + value.replace(_US, " ").replace(_RS, " ") for ref, value in segment["cells"])
    else:
        kind, body = 0, segment["text"]
    folded = norm(body)
    return kind, json.dumps(segment["loc"], ensure_ascii=False, separators=(",", ":")), body, (None if folded == body else folded)


def _unpack(kind, loc, body):
    if kind == 1:
        cells = [[ref.upper(), value] for ref, value in (p.split(_US, 1) for p in body.split(_RS) if _US in p)]
        return {"loc": json.loads(loc), "text": " | ".join(v for _, v in cells), "cells": cells}
    return {"loc": json.loads(loc), "text": body, "cells": None}


def _profile_key(attachment):
    profile = attachment.get("profile")
    return json.dumps(profile, ensure_ascii=False, sort_keys=True, separators=(",", ":")) if profile else ""


class ContentIndex:
    def __init__(self, archive_directory):
        self.path = Path(archive_directory) / INDEX_NAME
        self._journal = None
        self._lock, self._generation, self._cache = threading.Lock(), 0, {}
        with self._db() as con:
            con.executescript("""
                CREATE TABLE IF NOT EXISTS sources (
                    id INTEGER PRIMARY KEY, attachment_id TEXT NOT NULL UNIQUE, path TEXT NOT NULL, size INTEGER, mtime_ns INTEGER,
                    version INTEGER NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
                    segments INTEGER NOT NULL DEFAULT 0, chars INTEGER NOT NULL DEFAULT 0, indexed_at TEXT NOT NULL,
                    mode TEXT NOT NULL DEFAULT 'full', copy_sha TEXT NOT NULL DEFAULT '', profile TEXT NOT NULL DEFAULT '');
                CREATE TABLE IF NOT EXISTS segments (
                    src INTEGER NOT NULL, seq INTEGER NOT NULL, kind INTEGER NOT NULL, loc TEXT NOT NULL,
                    body TEXT NOT NULL, folded TEXT, PRIMARY KEY(src, seq)) WITHOUT ROWID;
            """)
            con.execute("BEGIN IMMEDIATE")
            existing = {r["name"] for r in con.execute("PRAGMA table_info(sources)")}
            for column in ("copy_sha", "profile"):
                if column not in existing:
                    con.execute(f"ALTER TABLE sources ADD COLUMN {column} TEXT NOT NULL DEFAULT ''")
        # The index before 1.5 kept several copies of everything and could grow to hundreds of MB.
        # It is derived data: the new one is built from the files, and the old one goes.
        for old in OLD_INDEX_NAMES:
            for suffix in ("", "-wal", "-shm"):
                try:
                    (Path(archive_directory) / (old + suffix)).unlink(missing_ok=True)
                except OSError:
                    pass                             # still open in an older copy of the program: next time

    def _db(self):
        con = sqlite3.connect(self.path, timeout=15)
        con.row_factory = sqlite3.Row
        if self._journal is None:
            self._journal = journal_mode(self.path.parent)
        try:
            con.execute("PRAGMA journal_mode=" + self._journal)     # WAL, or DELETE on a network share (1.9.9)
        except sqlite3.OperationalError:
            pass                                 # leaving WAL needs the file to itself: next connection tries again
        if self._journal == "WAL":
            con.execute("PRAGMA synchronous=NORMAL")
        return _Closing(con)

    # ---- keeping it current
    def plan(self, attachments):
        """Which attachments need (re)reading, and which index entries no longer have an attachment.
        attachments: iterable of dicts with id, path and optionally mode (full / head / none)."""
        with self._db() as con:
            known = {r["attachment_id"]: r for r in con.execute("SELECT * FROM sources")}
        todo, alive = [], set()
        for a in attachments:
            alive.add(a["id"])
            ext = Path(a["path"]).suffix.lower()
            mode = a.get("mode") or "full"
            row = known.get(a["id"])
            profile = _profile_key(a)
            if _is_folder(a):
                stamp = _folder_stamp(a) if os.path.isdir(a["path"]) else None
                if (row is None or row["path"] != a["path"] or row["version"] != EXTRACTOR_VERSION
                        or (stamp is not None and (row["size"], row["mtime_ns"]) != stamp)):
                    todo.append((a, stamp))
                continue
            if ext not in SUPPORTED:
                if row is None or row["status"] != "unsupported" or row["path"] != a["path"]:
                    todo.append((a, None))
                continue
            if mode == "none":
                if row is None or row["mode"] != "none" or row["path"] != a["path"]:
                    todo.append((a, None))
                continue
            try:
                st = os.stat(a.get("read_path", a["path"]))
                stamp = (st.st_size, st.st_mtime_ns)
            except OSError:
                stamp = None                     # missing for now: keep what was indexed before
            if (row is None or row["path"] != a["path"] or row["version"] != EXTRACTOR_VERSION
                    or row["mode"] != mode or row["copy_sha"] != (a.get("copy_sha") or "") or row["profile"] != profile):
                todo.append((a, stamp))
            elif stamp is not None and (row["size"], row["mtime_ns"]) != stamp:
                todo.append((a, stamp))
            elif stamp is None and row["status"] not in ("missing",) and row["segments"] == 0:
                todo.append((a, stamp))
        return todo, [aid for aid in known if aid not in alive]

    def forget(self, attachment_ids):
        attachment_ids = list(attachment_ids)
        if not attachment_ids:
            return                               # nothing gone: keep the search cache (1.9.9)
        self._changed()
        with self._db() as con:
            for aid in attachment_ids:
                row = con.execute("SELECT id FROM sources WHERE attachment_id=?", (aid,)).fetchone()
                if row:
                    con.execute("DELETE FROM segments WHERE src=?", (row["id"],))
                    con.execute("DELETE FROM sources WHERE id=?", (row["id"],))

    def index(self, attachment, stamp):
        """Read one attachment and replace its entries. Never raises for a bad file."""
        aid, path = attachment["id"], attachment["path"]
        mode = attachment.get("mode") or "full"
        read_path = attachment.get("read_path", path)
        copy_sha = attachment.get("copy_sha") or ""
        profile = _profile_key(attachment)
        status, detail, segments, chars, info = "ok", "", [], 0, {}
        extension = Path(path).suffix.lower()
        supported = extension in SUPPORTED
        if _is_folder(attachment):
            return self._index_folder(attachment, stamp)
        try:
            if supported and mode == "none":
                status = "skipped"
            else:
                if stamp is None and supported:
                    with self._db() as con:
                        row = con.execute("SELECT segments, mode, profile FROM sources WHERE attachment_id=?", (aid,)).fetchone()
                    if row and row["segments"] and row["mode"] == mode and row["profile"] == profile:
                        return "missing"             # keep the earlier text searchable while the file is away
                    raise FileNotFoundError(path)
                for segment in limited(extract(read_path, extension=extension), mode, info, attachment.get("profile")):
                    chars += len(segment["text"])
                    if chars > MAX_CHARS:
                        status, detail = "partial", f"first {MAX_CHARS} characters"
                        break
                    segments.append(segment)
                after = os.stat(read_path)
                if stamp and (after.st_size, after.st_mtime_ns) != stamp:
                    return "changing"                # written to while reading; try again next pass
        except Unsupported:
            status = "unsupported"
        except Encrypted as e:
            status, detail = "encrypted", str(e)[:200]
        except NoText:
            status, detail = "no_text", "no text layer"
        except TooLarge as e:
            # Pages already read stay searchable; the rest is reported.
            status, detail = ("partial", str(e)) if segments else ("too_large", str(e))
        except FileNotFoundError:
            status = "missing"
        except (OSError, ValueError, KeyError, zipfile.BadZipFile, ET.ParseError, csv.Error) as e:
            status, detail = "error", f"{type(e).__name__}: {e}"[:300]
        if status == "ok" and info.get("head"):
            detail = "head"
        elif status == "ok" and profile and info.get("data_limit"):
            status, detail = "partial", f"first {MAX_CHARS} characters"
        elif status == "ok" and profile and attachment["profile"].get("sheet") and not info.get("profile_seen"):
            status, detail = "partial", "index_sheet_missing"
        elif status == "ok" and (info.get("trimmed") or info.get("data_limit")):
            detail = "data_trimmed"
        stamp = stamp or (None, None)
        self._changed()
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT id FROM sources WHERE attachment_id=?", (aid,)).fetchone()
            values = (path, stamp[0], stamp[1], EXTRACTOR_VERSION, status, detail, len(segments),
                      sum(len(s["text"]) for s in segments), datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      mode, copy_sha, profile)
            if row:
                src = row["id"]
                con.execute("DELETE FROM segments WHERE src=?", (src,))
                con.execute("""UPDATE sources SET path=?, size=?, mtime_ns=?, version=?, status=?, detail=?, segments=?, chars=?,
                               indexed_at=?, mode=?, copy_sha=?, profile=? WHERE id=?""", values + (src,))
            else:
                src = con.execute("""INSERT INTO sources (attachment_id, path, size, mtime_ns, version, status, detail, segments,
                                     chars, indexed_at, mode, copy_sha, profile) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""", (aid,) + values).lastrowid
            con.executemany("INSERT INTO segments VALUES (?,?,?,?,?,?)",
                            ((src, seq) + _pack(s) for seq, s in enumerate(segments)))
            con.execute("COMMIT")
        self._changed()                          # also after: a search that ran during the write is not kept
        return status

    def _index_folder(self, attachment, stamp):
        aid, path = attachment["id"], attachment["path"]
        status, detail, segments = "ok", "", []
        if stamp is None:
            with self._db() as con:
                row = con.execute("SELECT segments FROM sources WHERE attachment_id=?", (aid,)).fetchone()
            if row and row["segments"]:
                return "missing"                 # keep the names searchable while the folder is away
            status = "missing"
        else:
            try:
                segments = list(extract_folder(path))
            except OSError as e:
                status, detail = "error", f"{type(e).__name__}: {e}"[:300]
            if not segments and status == "ok":
                status = "no_text"
        stamp = stamp or (None, None)
        self._changed()
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT id FROM sources WHERE attachment_id=?", (aid,)).fetchone()
            values = (path, stamp[0], stamp[1], EXTRACTOR_VERSION, status, detail, len(segments),
                      sum(len(s["text"]) for s in segments), datetime.now(timezone.utc).isoformat(timespec="seconds"), "full", "", "")
            if row:
                src = row["id"]
                con.execute("DELETE FROM segments WHERE src=?", (src,))
                con.execute("""UPDATE sources SET path=?, size=?, mtime_ns=?, version=?, status=?, detail=?, segments=?, chars=?,
                               indexed_at=?, mode=?, copy_sha=?, profile=? WHERE id=?""", values + (src,))
            else:
                src = con.execute("""INSERT INTO sources (attachment_id, path, size, mtime_ns, version, status, detail, segments,
                                     chars, indexed_at, mode, copy_sha, profile) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""", (aid,) + values).lastrowid
            con.executemany("INSERT INTO segments VALUES (?,?,?,?,?,?)", ((src, seq) + _pack(s) for seq, s in enumerate(segments)))
            con.execute("COMMIT")
        self._changed()
        return status

    def clear(self):
        self._changed()
        with self._db() as con:
            con.execute("DELETE FROM segments")
            con.execute("DELETE FROM sources")
        self.compact()

    def compact(self):
        """Give the space of removed text back to the disk."""
        try:
            with self._db() as con:
                con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
                con.execute("VACUUM")
        except sqlite3.Error:
            pass                                 # busy: the next time

    def free_ratio(self):
        with self._db() as con:
            pages = con.execute("PRAGMA page_count").fetchone()[0]
            free = con.execute("PRAGMA freelist_count").fetchone()[0]
        return free / pages if pages else 0

    def size(self):
        return sum(os.path.getsize(self.path.with_name(self.path.name + s)) for s in ("", "-wal")
                   if self.path.with_name(self.path.name + s).exists())

    def status(self):
        with self._db() as con:
            counts = {r["status"]: r["n"] for r in con.execute("SELECT status, count(*) AS n FROM sources GROUP BY status")}
            problems = [dict(r) for r in con.execute(
                "SELECT path, status, detail FROM sources WHERE status IN ('error','encrypted','too_large','partial','no_text') ORDER BY status, path LIMIT 50")]
            largest = [dict(r) for r in con.execute(
                "SELECT path, chars, status, detail, mode FROM sources WHERE chars > 0 ORDER BY chars DESC LIMIT 8")]
            trimmed = con.execute("SELECT count(*) FROM sources WHERE detail IN ('data_trimmed','head')").fetchone()[0]
        return {"counts": counts, "problems": problems, "largest": largest, "trimmed": trimmed, "bytes": self.size()}

    # ---- searching
    # Results per term are kept until the index changes: changing a filter, sorting, or typing one more word
    # repeats the same search, and reading every segment again is the slow part on a big archive.
    _CACHE_TERMS = 64

    def _changed(self):
        with self._lock:
            self._generation += 1
            self._cache.clear()

    def search(self, terms, limit_per_attachment=1):
        """For each term, the attachments whose text matches it, with the first place it matches."""
        out, todo = {}, []
        with self._lock:
            gen = self._generation
            for term in terms:
                if (term, limit_per_attachment) in self._cache:
                    out[term] = self._cache[(term, limit_per_attachment)]
                else:
                    todo.append(term)
        if todo:
            found = self._search(todo, limit_per_attachment)
            with self._lock:
                if gen == self._generation:          # nothing was indexed meanwhile
                    for term, hits in found.items():
                        if len(self._cache) >= self._CACHE_TERMS:
                            self._cache.pop(next(iter(self._cache)))
                        self._cache[(term, limit_per_attachment)] = hits
            out.update(found)
        return out

    def _search(self, terms, limit_per_attachment):
        out = {}
        with self._db() as con:
            con.execute("BEGIN")
            sources = {r["id"]: r for r in con.execute("SELECT id, attachment_id, copy_sha FROM sources")}
            for term in terms:
                hits = {}
                clause, params = _needle_filter(term)
                if not clause:
                    out[term] = hits
                    continue
                # First only which segments contain the text (SQLite does this fast), then read the text
                # of those segments one attachment at a time, stopping at the first real match.
                rows = con.execute(f"SELECT src, seq FROM segments WHERE {clause} ORDER BY src, seq", params)
                for src, seq in rows:
                    source = sources.get(src)
                    if source is None or len(hits.get(source["attachment_id"], [])) >= limit_per_attachment:
                        continue
                    aid = source["attachment_id"]
                    r = con.execute("SELECT kind, loc, body FROM segments WHERE src=? AND seq=?", (src, seq)).fetchone()
                    if r is None:
                        continue
                    segment = _unpack(r["kind"], r["loc"], r["body"])
                    for where, snippet in locate_all(segment, term):
                        if len(hits.get(aid, [])) >= limit_per_attachment:
                            break
                        hits.setdefault(aid, []).append(_hit(segment, where, snippet, source["copy_sha"]))
                out[term] = hits
        return out

    def together(self, terms, hits, attachment_ids):
        """First row or slide with all the terms, even past the displayed per-term hits."""
        if len(terms) < 2:
            return {}
        eligible = set(attachment_ids).intersection(*(hits.get(t, {}) for t in terms))
        if not eligible:
            return {}
        parts = [_needle_filter(term) for term in terms]
        if any(clause is None for clause, _ in parts):
            return {}
        filters = [clause for clause, _ in parts]
        params = tuple(p for _, group in parts for p in group)
        # A spreadsheet row must have every term. A slide and its notes can contribute separately.
        rows = " AND ".join(filters)
        slides = " OR ".join(filters)
        pattern = f"""SELECT kind, loc, body FROM segments WHERE src=? AND (
                      (kind=1 AND {rows}) OR
                      ((loc LIKE '{{"type":"slide",%' OR loc LIKE '{{"type":"notes",%') AND ({slides})))
                      ORDER BY seq"""
        result = {}
        with self._db() as con:
            con.execute("BEGIN")
            for source in con.execute("SELECT id, attachment_id, copy_sha FROM sources"):
                aid = source["attachment_id"]
                if aid not in eligible:
                    continue
                segments = (_unpack(*r) for r in con.execute(pattern, (source["id"], *params, *params)))
                for location, group in groupby(segments, _same_location):
                    if location is None:
                        continue
                    found = {}
                    for segment in group:
                        for term in terms:
                            if term not in found and (match := locate(segment, term)) is not None:
                                found[term] = {"term": term, **_hit(segment, *match, source["copy_sha"])}
                    if len(found) == len(terms):
                        loc = dict(next(iter(found.values()))["loc"])
                        loc.pop("cell", None)
                        if loc["type"] == "notes":
                            loc["type"] = "slide"
                        snippet = " · ".join(dict.fromkeys(found[t]["snippet"] for t in terms))
                        result[aid] = {"loc": loc, "snippet": snippet, "hits": list(found.values()),
                                       "copy_sha": source["copy_sha"]}
                        break
        return result


def find_in_file(path, terms, *, limit=200, seconds=30, extension=None):
    """Search one file directly, without the index: every place where all the words appear together,
    whatever the folder's index setting and the limits on data. For books and big data files."""
    started = time.monotonic()
    hits, complete = [], True
    for segment in extract(path, extension=extension):
        if time.monotonic() - started > seconds:
            complete = False
            break
        if segment["cells"]:
            matched = all(locate(segment, t) is not None for t in terms)
        else:
            matched = all(matches_term(segment["text"], t) for t in terms)
        if not matched:
            continue
        for where, snippet in locate_all(segment, terms[0]):
            hits.append(_hit(segment, where, snippet))
            if len(hits) >= limit:
                return hits, False
    return hits, complete


class _Closing:
    """sqlite3 connection as a context manager that commits and always closes."""

    def __init__(self, con):
        self.con = con

    def __enter__(self):
        return self.con

    def __exit__(self, kind, value, tb):
        try:
            if kind is None and self.con.in_transaction:
                self.con.commit()
            elif self.con.in_transaction:
                self.con.rollback()
        finally:
            self.con.close()
        return False
