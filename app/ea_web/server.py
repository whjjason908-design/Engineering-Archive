"""Local-only bridge between the archive and the HTML interface.

The server listens on 127.0.0.1 only, requires a per-run secret, and makes no
outbound connection. All archive rules stay in ea_stage_a; this module only
translates between HTTP/JSON and those calls.
"""
from __future__ import annotations

import base64
from datetime import date, datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import zip_longest
import json
import os
import zipfile
from pathlib import Path, PureWindowsPath
import re
import secrets
import socket
import select
import sqlite3
import sys
import threading
import time
import traceback
from urllib.parse import parse_qs, urlsplit
from xml.etree.ElementTree import ParseError

from ea_stage_a import ai_import, covers, fullbackup, intake, presets, renders
from ea_stage_a.vault import Vault
from ea_stage_a.name_rules import NameRules
from ea_stage_a import backups
from ea_stage_a.content import (ContentIndex, Encrypted, NoText, SUPPORTED as CONTENT_TYPES, TooLarge, Unsupported,
                                TABLE_PROFILE_TYPES, decode_text, find_in_file, pdf_reader, worksheet_names)
from ea_stage_a.archive_setup import create_archive, require_existing, save_view_mode, view_mode
from ea_stage_a.catalog import file_suffix, TYPES, attachment_kind, card_kind
from ea_stage_a.excerpts import read_excerpt
from ea_stage_a.inbox import GROUP_MODES, Inbox, SCAN_INTERVAL_MS, path_key
from ea_stage_a.native import EXECUTABLE_SUFFIXES, open_attachment, platform_open, platform_reveal, platform_run, recycle
from ea_stage_a.search import query_terms
from ea_stage_a.store import Archive, ArchiveError, DB_NAME, folder_tree, is_folder_attachment, norm, normalize_categories, normalize_tags

from . import __version__, diagnostics, dialogs, updater
from .config import DATA_DIR, demo_directory, find_archives, is_demo_archive, remember_directory
from .messages import ERRORS, describe

STATIC = Path(__file__).resolve().parent / "static"
STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/theme.css": ("theme.css", "text/css; charset=utf-8"),
    "/app.css": ("app.css", "text/css; charset=utf-8"),
    "/favicon.ico": ("icons/app.ico", "image/x-icon"),
    "/icons/app.svg": ("icons/app.svg", "image/svg+xml"),
    "/icons/app-16.png": ("icons/app-16.png", "image/png"),
    "/icons/app-32.png": ("icons/app-32.png", "image/png"),
    "/icons/app-48.png": ("icons/app-48.png", "image/png"),
    "/icons/app-64.png": ("icons/app-64.png", "image/png"),
    "/icons/app-128.png": ("icons/app-128.png", "image/png"),
    "/icons/app-256.png": ("icons/app-256.png", "image/png"),
    "/support.json": ("support.json", "application/json; charset=utf-8"),
    "/support_qr.png": ("support_qr.png", "image/png"),
}
MAX_BODY = 2 * 1024 * 1024
BROWSER_IMAGES = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp"}
EXCERPT_TYPES = {".xlsx", ".csv", ".tsv", ".txt", ".md", ".log", ".tex", ".docx", ".pdf"}
STATES = ("unclassified", "classified", "ignored")
IDLE_SECONDS = 300        # no window ever connected: give up after this long
CLOSE_GRACE_SECONDS = 8   # last window gone: wait this long (covers a reload) before exiting
PING_SECONDS = 10


def suffix(name):
    return file_suffix(name or "")          # = PureWindowsPath(name).suffix.lower(), without the path object


def true_case(path):
    """Watched roots are stored case-folded on Windows; show the folder as Windows spells it."""
    try:
        p = Path(path)
        return str(p.resolve()) if p.is_dir() else str(path)
    except OSError:
        return str(path)


def friendly_errors(text):
    """Turn stored scan error lines into short bilingual messages, one per distinct problem."""
    out, seen = [], set()
    for line in (text or "").splitlines():
        code, where = "unreadable", line
        m = re.match(r"^([a-z_]+): (.*)$", line)
        if m and m.group(1) in ERRORS:
            code, where = m.group(1), m.group(2)
        else:
            m = re.match(r"^(.*): ([a-z_]+)$", line)
            if m and m.group(2) in ERRORS:
                code, where = m.group(2), m.group(1)
        if code == "invalid_directory":
            code = "folder_unavailable"
        if code == "scan_limit":
            where = ""
        key = (code, where)
        if key not in seen:
            seen.add(key)
            out.append({"code": code, "where": where, **describe(code)})
    return out


def sniff_image(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:2] == b"BM":
        return "image/bmp"
    return None


# Colour sets in theme.css (data-palette on <html>); each has a light and a dark version.
PALETTES = ("blackred", "reload", "revival", "viridian", "neko", "cyberpunk", "orange", "yellow", "cobalt", "teal")
# 1.8.7: 高對比 (contrast) and 腥紅 (phantom) looked the same and became one, 黑紅 (blackred).
OLD_PALETTES = {"contrast": "blackred", "phantom": "blackred"}
# Backgrounds (data-theme): cool light and dark, and the warm versions of both.
THEMES = ("light", "warm", "dark", "warmdark")
# Shape and motion (data-style): the plain interface, 斜鋒 (Slash), or 腥紅漫畫 (Crimson Comic inspired).
STYLES = ("standard", "slash", "phantom", "reload", "revival", "viridian", "neko", "cyberpunk")   # reload = 蔚藍深潛 (Abyssal Glass) 1.9.0, revival = 復古訊號 (Retro Broadcast) 1.9.1, viridian = 翠蝕幽影 (Viridian concept) 1.9.2, neko = 星浮貓娘 (Starlight Neko), cyberpunk = 夜城協議 (Voltage Terminal)

class Session:
    """One open archive plus its background scan. Thread-safe for request threads."""

    def __init__(self, archive=None, *, startup_error=None, persist_location=True,
                 opener=platform_open, picker=dialogs.pick, auto_scan=True, renderer="auto", auto_backup=None, revealer=None):
        self.lock = threading.RLock()
        self.auto_backup = persist_location if auto_backup is None else auto_backup
        self.exit_request = threading.Event()             # set when the program should close (e.g. to update)
        self._backup_day, self.backup_error = None, None
        self.archive = archive
        self.inbox = Inbox(archive) if archive else None
        self.content = ContentIndex(archive.directory) if archive else None
        self.indexing = {"running": False, "done": 0, "total": 0}
        self.index_wake = threading.Event()
        # Slide covers through PowerPoint: only when it is installed, and only after the person turns it on.
        self.renderer = (renders.powershell_renderer if renders.powerpoint_available() else None) if renderer == "auto" else renderer
        self.render_cache = renders.RenderCache(archive.directory) if archive else None
        self.rendering = {"running": False, "done": 0, "total": 0}
        self.render_stalled = None
        self.render_gen = 0
        self.render_wake = threading.Event()
        self.vault = Vault(archive) if archive else None
        self.keeping = {"running": False, "last": None}
        self.keep_wake = threading.Event()
        self.startup_error = startup_error
        self.persist_location = persist_location
        self.opener, self._pick = opener, picker
        # "Show folder" selects the file; a test that brings its own opener gets plain folder opening.
        self.revealer = revealer if revealer is not None else (platform_reveal if opener is platform_open else None)
        # Running a linked program (1.9.3): a test that brings its own opener records runs there too.
        self.runner = platform_run if opener is platform_open else opener
        self.recent_dirs = []                    # folders files were picked from: where dropped files often live
        self.intakes = []                        # paths handed over by a drop on the desktop shortcut
        self.data_rev = 1
        self.imports = {}  # preview id -> {"raw", "base", "preview"}; kept in memory only
        self.scanning = False
        self.last_scan = None
        self.stop = threading.Event()
        self.wake = threading.Event()
        self.thread = None
        if auto_scan:
            self.thread = threading.Thread(target=self._scan_loop, name="ea-scan", daemon=True)
            self.thread.start()
            threading.Thread(target=self._index_loop, name="ea-index", daemon=True).start()
            threading.Thread(target=self._render_loop, name="ea-render", daemon=True).start()
            threading.Thread(target=self._keep_loop, name="ea-keep", daemon=True).start()
            self.keep_wake.set()
            self.index_wake.set()
            self.render_wake.set()

    # ---- saved copies ------------------------------------------------------
    KEEP_INTERVAL = 300                       # also catches files edited in place on unwatched folders

    def _keep_loop(self):
        while not self.stop.is_set():
            self.keep_wake.wait(self.KEEP_INTERVAL)
            if self.stop.is_set():
                break
            time.sleep(2)
            self.keep_wake.clear()
            try:
                self.keep_once()
            except Exception:
                traceback.print_exc()

    def keep_once(self):
        with self.lock:
            vault = self.vault
        if vault is None:
            return None
        self.keeping["running"] = True
        try:
            result = vault.keep_pass(self.stop)
        finally:
            self.keeping["running"] = False
        if self.vault is vault:
            self.keeping["last"] = {**result, "at": datetime.now().astimezone().isoformat(timespec="seconds")}
            if result["versions"] or result["stored"]:
                with self.lock:
                    self.data_rev += 1
                self.index_wake.set()
        return result

    def card_keep(self, b):
        a = self.need()
        a.set_keep(b.get("id", ""), bool(b.get("keep")))
        self.touch()
        self.keep_wake.set()
        return self.card({"id": b.get("id", "")})

    def version_open(self, b):
        self.need()
        name = str(b.get("name") or "")
        if Path(name).suffix.lower() in EXECUTABLE_SUFFIXES:
            raise ArchiveError("executable_attachment")
        path = self.vault.temp_copy(str(b.get("sha", "")), name)
        self.opener(path)
        return {"path": str(path)}

    def version_save(self, b):
        self.need()
        dest = b.get("dest")
        if not dest:
            chosen = self.picker("folder", b.get("title") or "Save copy", None)
            if not chosen:
                return {"cancelled": True}
            dest = chosen[0]
        return {"path": str(self.vault.export(str(b.get("sha", "")), str(b.get("name") or ""), dest))}

    def vault_status(self, _=None):
        self.need()
        kept = len({os.path.normcase(x["path"]) for x in self.archive.kept_attachments()})
        return {**self.vault.status(), "kept_files": kept, "running": self.keeping["running"], "last": self.keeping["last"]}

    def vault_clean(self, _):
        self.need()
        files, freed = self.vault.clean()
        return {**self.vault_status(), "removed": files, "freed": freed}

    # ---- slide covers ------------------------------------------------------
    def _render_loop(self):
        while not self.stop.is_set():
            self.render_wake.wait(120)
            if self.stop.is_set():
                break
            time.sleep(3)                      # after the content index has had its turn
            self.render_wake.clear()
            try:
                self.render_once()
            except Exception:
                traceback.print_exc()

    def render_enabled(self):
        return self.archive is not None and self.archive.setting("covers:powerpoint") == "1"

    def render_once(self):
        """Render slide covers still missing. Returns how many images were made."""
        with self.lock:
            archive, cache = self.archive, self.render_cache
        if not (self.renderer and cache and self.render_enabled()) or self.render_stalled:
            return 0
        todo = cache.plan(archive.all_attachments())
        made = 0
        self.rendering = {"running": bool(todo), "done": 0, "total": len(todo)}
        try:
            while todo and not self.stop.is_set() and self.render_cache is cache and self.render_enabled():
                batch, todo = todo[:renders.BATCH], todo[renders.BATCH:]
                timeouts = []

                def watched(jobs):
                    for key, ok, error in self.renderer(jobs):
                        if error == "timeout":
                            timeouts.append(key)
                        yield key, ok, error
                done, failed = cache.render(batch, watched, self.stop)
                made += done
                self.rendering["done"] += done + failed
                if done:
                    with self.lock:
                        self.render_gen += 1
                        self.data_rev += 1
                if timeouts:
                    # PowerPoint may be stuck on a dialog; stop until the person retries from Settings.
                    self.render_stalled = "timeout"
                    break
        finally:
            self.rendering = {"running": False, "done": 0, "total": 0}
        return made

    def render_status(self, _=None):
        self.need()
        st = self.render_cache.status()
        return {"available": bool(self.renderer), "enabled": self.render_enabled(), "stalled": self.render_stalled,
                "rendering": dict(self.rendering), **st, "folder": str(self.render_cache.dir),
                "failures": self.render_cache.failures()}

    def render_retry(self, b):
        """Try the decks that failed again; covers already made stay."""
        self.need()
        self.render_cache.forget_failures()
        self.render_stalled = None
        self.render_wake.set()
        return self.render_status()

    def render_settings(self, b):
        self.need()
        self.archive.set_setting("covers:powerpoint", "1" if b.get("enabled") else "0")
        self.render_stalled = None
        self.render_wake.set()
        return self.render_status()

    def render_clear(self, _):
        self.need()
        self.render_cache.clear()
        self.render_stalled = None
        with self.lock:
            self.render_gen += 1
            self.data_rev += 1
        self.render_wake.set()
        return self.render_status()

    # ---- starter categories ----------------------------------------------
    def presets(self, _=None):
        return presets.listing(self.need())

    def presets_apply(self, b):
        result = presets.apply(self.need(), b.get("categories"))
        self.touch()
        return {**result, **presets.listing(self.need())}

    # ---- tag sets ----------------------------------------------------------
    def tag_set_save(self, b):
        sets = self.need().save_tag_set(b.get("name"), b.get("tags"))
        self.touch()
        return {"tag_sets": sets}

    def tag_set_delete(self, b):
        sets = self.need().delete_tag_set(b.get("id"))
        self.touch()
        return {"tag_sets": sets}

    # ---- AI summary import ------------------------------------------------
    MAX_IMPORT_FILE = 4 * 1024 * 1024

    def import_prompt(self, q=None):
        ids = [x for x in ((q or {}).get("cards") or "").split(",") if re.fullmatch(r"[0-9a-f]{32}", x)][:100]
        return {"text": ai_import.prompt_text(self.need(), ids), "cards": len(ids)}

    def import_card_prompt(self, b):
        """Prompt for the card open in the editor (saved or not)."""
        a = self.need()
        names = [str(x)[:255] for x in (b.get("files") or []) if isinstance(x, str)][:200]
        cid = b.get("card") if isinstance(b.get("card"), str) and re.fullmatch(r"[0-9a-f]{32}", b.get("card") or "") else None
        return {"text": ai_import.single_prompt(a, cid, names)}

    def import_card_fill(self, b):
        """Read an AI answer and return the fields for the card open in the editor (nothing is saved)."""
        a = self.need()
        if not isinstance(b.get("text"), str):
            raise ArchiveError("invalid_request")
        return ai_import.first_entry(a, b["text"], b.get("card"))

    def import_preview(self, b):
        a = self.need()
        if b.get("id"):  # re-plan an earlier preview, e.g. with another base folder
            known = self.imports.get(b["id"])
            if not known:
                raise ArchiveError("import_expired")
            if known.get("archive") != str(a.path):
                raise ArchiveError("import_expired")
            raw, base = known["raw"], known["base"]
        elif b.get("source") == "text":
            raw, base = b.get("text"), None
            if not isinstance(raw, str):
                raise ArchiveError("invalid_request")
        else:
            path = b.get("path")
            if not path:
                chosen = self.picker("file", b.get("title") or "JSON", None)
                if not chosen:
                    return {"cancelled": True}
                path = chosen[0]
            p = Path(path).expanduser().absolute()
            try:
                if p.stat().st_size > self.MAX_IMPORT_FILE:
                    raise ArchiveError("import_too_large")
                raw = decode_text(p.read_bytes())
            except FileNotFoundError as e:
                raise ArchiveError("missing", p) from e
            except (OSError, ValueError) as e:
                raise ArchiveError("import_unreadable", str(e)) from e
            base = str(p.parent)
        if "base" in b:
            if b["base"] == "pick":
                chosen = self.picker("folder", b.get("title") or "Folder", None)
                if not chosen:
                    return {"cancelled": True}
                base = chosen[0]
            else:
                base = b["base"] or None
        if base and not Path(base).is_dir():
            raise ArchiveError("folder_unavailable", base)
        preview = ai_import.plan(a, raw, base)
        pid = b.get("id") or secrets.token_hex(8)
        self.imports = {k: v for k, v in list(self.imports.items())[-4:]}  # keep a few, not forever
        self.imports[pid] = {"raw": raw, "base": base, "preview": preview, "archive": str(a.path)}
        return {"id": pid, **preview}

    def import_apply(self, b):
        a = self.need()
        known = self.imports.get(b.get("id"))
        if not known or known.get("archive") != str(a.path):
            raise ArchiveError("import_expired")      # made in another archive: preview again here
        choices = b.get("choices")
        if not isinstance(choices, dict):
            raise ArchiveError("invalid_request")
        results = ai_import.apply(a, known["preview"], choices, review=bool(b.get("review")))
        self.imports.pop(b.get("id"), None)
        self.touch()
        return {"results": results}

    # ---- background content index ----------------------------------------
    def _index_loop(self):
        while not self.stop.is_set():
            self.index_wake.wait(60)
            if self.stop.is_set():
                break
            time.sleep(1.5)                    # let a burst of changes settle into one pass
            self.index_wake.clear()
            try:
                self.index_once()
            except Exception:                  # never let the loop die; the next wake retries
                traceback.print_exc()

    def index_once(self):
        """Read attachments that are new or changed since they were indexed. Returns how many were read."""
        with self.lock:
            archive, content, vault, inbox = self.archive, self.content, self.vault, self.inbox
        if archive is None or content is None:
            return 0
        modes = inbox.content_modes() if inbox else []
        profiles = archive.table_profiles()

        def index_source(att):
            key = path_key(att["path"])
            mode = next((m for prefix, m in modes if key.startswith(prefix)), "full")
            profile = profiles.get(att["id"]) if suffix(att["name"]) in TABLE_PROFILE_TYPES else None
            if profile:
                mode = "full"
            entry = {**att, "mode": mode, "profile": profile}
            if vault and mode != "none" and suffix(att["name"]) in CONTENT_TYPES:
                path, sha = vault.read_source(att)
                if sha:
                    entry.update(read_path=path, copy_sha=sha)
            return entry
        todo, gone = content.plan(index_source(x) for x in archive.all_attachments())
        content.forget(gone)
        self.indexing = {"running": bool(todo), "done": 0, "total": len(todo)}
        changed, last_notice = 0, time.monotonic()
        try:
            for attachment, stamp in todo:
                if self.stop.is_set() or self.content is not content:
                    break                      # closing, or another archive was opened
                if content.index(attachment, stamp) != "changing":
                    changed += 1
                self.indexing["done"] += 1
                if changed and time.monotonic() - last_notice > 5:
                    with self.lock:
                        self.data_rev += 1     # let open windows pick up what is searchable so far
                    last_notice = time.monotonic()
        finally:
            self.indexing = {"running": False, "done": 0, "total": 0}
        if changed:
            with self.lock:
                self.data_rev += 1
            # Re-reading files leaves free pages behind; give them back once a fifth of the file is empty.
            if not self.stop.is_set() and content.free_ratio() > 0.2:
                content.compact()
        return changed

    def content_hits(self, terms):
        return self.content.search(terms) if self.content else {}

    # ---- background scan -------------------------------------------------
    def _scan_loop(self):
        delay, fast = 0.8, 0
        while not self.stop.is_set():
            self.wake.wait(delay)
            self.wake.clear()
            if self.stop.is_set():
                break
            delay = SCAN_INTERVAL_MS / 1000
            try:
                self.daily_backup()
            except Exception:
                traceback.print_exc()
            try:
                result = self.scan_once()
            except Exception:  # never let the loop die; the next tick retries
                traceback.print_exc()
                continue
            if result and result.get("pending") and not result["errors"] and fast < 10:
                delay, fast = 2.2, fast + 1
            else:
                fast = 0

    def scan_once(self):
        with self.lock:
            inbox = self.inbox
        if inbox is None or not any(r["enabled"] for r in inbox.roots()):
            return None
        self.scanning = True
        try:
            result = inbox.scan()
            if result.get("busy"):
                return None
            pending = inbox.pending(active_only=True)
        except ArchiveError as e:
            result, pending = {"added": 0, "errors": [e.code]}, 0
        finally:
            self.scanning = False
        with self.lock:
            if inbox is self.inbox:
                self.last_scan = {"added": result["added"], "joined": result.get("joined", 0), "relocated": result.get("relocated", 0), "updated": result.get("updated", 0), "removed": result.get("removed", 0), "errors": result["errors"][:20],
                                  "error_count": len(result["errors"]),
                                  "at": datetime.now().astimezone().isoformat(timespec="seconds")}
                if result["added"] or result.get("joined") or result.get("relocated") or result.get("updated") or result.get("removed"):
                    self.data_rev += 1
                    self.index_wake.set()
        return {**result, "pending": pending}

    def close(self):
        self.stop.set()
        self.wake.set()
        self.index_wake.set()
        self.render_wake.set()
        self.keep_wake.set()
        if self.inbox:
            self.inbox.cancel.set()

    # ---- helpers ----------------------------------------------------------
    def need(self):
        if self.archive is None:
            raise ArchiveError("no_archive")
        return self.archive

    def touch(self):
        with self.lock:
            self.data_rev += 1
        self.index_wake.set()
        self.render_wake.set()

    def _manual_covers(self):
        with self.need()._db() as con:
            return {r[0][6:] for r in con.execute("SELECT key FROM settings WHERE key LIKE 'cover:%'")}

    def card_view(self, card, manual, *, full=False):
        attachments = [{"id": a["id"], "name": a["name"], "path": a["path"], "size": a["size"],
                        "kind": attachment_kind(a), "ext": "DIR" if is_folder_attachment(a) else suffix(a["name"])[1:].upper(),
                        # a linked folder: "size" is the number of files inside, not bytes
                        **({"folder": True, "files": a["size"]} if is_folder_attachment(a) else {})}
                       for a in card["attachments"]]
        if full:
            versions = self.need().versions_for([a["path"] for a in attachments])
            profiles = self.need().table_profiles(a["id"] for a in attachments)
            for item, att in zip(attachments, card["attachments"]):
                item["present"] = os.path.isdir(att["path"]) if is_folder_attachment(att) else os.path.isfile(att["path"])
                item["folder"] = is_folder_attachment(att)
                item["managed_drop"] = Path(att["path"]).parent == self.drop_folder()
                saved = self.vault.available_versions(att, versions.get(att["path"], []))
                preferred = next((v for v in saved if v["sha256"] == att["sha256"]), saved[0] if saved else None)
                item["saved_copy"] = {**preferred, "current": preferred["sha256"] == att["sha256"]} if preferred else None
                item["versions"] = saved[:50]
                item["table_profile"] = profiles.get(att["id"])
        kind = card_kind(card["attachments"])
        cover = {"mode": "none"}
        if card["id"] in manual:
            cover = {"mode": "manual"}
        elif not attachments:
            cover = {"mode": "note"}
        else:
            image = next((a for a in attachments if suffix(a["name"]) in BROWSER_IMAGES), None)
            first = attachments[0]
            if image and (len(attachments) == 1 or kind == "collection" or kind == "image"):
                cover = {"mode": "image", "att": image["id"]}
            elif (deck := next((a for a in attachments if suffix(a["name"]) in renders.RENDER_TYPES), None)):
                pref = covers.cover_pref(self.archive, card["id"])
                cover = ({"mode": "excerpt", "att": deck["id"], "pref": "text"} if pref == "text"
                         else {"mode": "pptx", "att": deck["id"], "g": self.render_gen, "pref": pref})
            elif len(attachments) == 1 and suffix(first["name"]) in EXCERPT_TYPES:
                cover = {"mode": "excerpt", "att": first["id"]}
        notes = card["notes"]
        return {"id": card["id"], "title": card["title"], "summary": card["summary"],
                "notes": notes if full else notes[:400], "content_date": card["content_date"] or "",
                "date": card.get("date") or "", "date_source": card.get("date_source") or "",
                "tags": [{"name": t["name"], "group": t["group"]} for t in card["tags"]],
                "categories": card["categories"], "attachments": attachments, "kind": kind,
                "organize_state": card["organize_state"], "revision": card["revision"],
                "created_at": card["created_at"], "updated_at": card["updated_at"],
                "matches": card.get("matches", [])[:3], "cover": cover, "keep": bool(card.get("keep_copies")),
                **({"watched": self._from_watch(card["id"]),
                    "summary_stale": self.need().summary_stale(card["id"])} if full else {})}

    def _from_watch(self, card_id):
        """Whether any of the card's files came from a watched folder (deleting it then asks about collecting again)."""
        try:
            with self.archive._db() as con:
                return con.execute("SELECT 1 FROM discovered_items WHERE card_id=? LIMIT 1", (card_id,)).fetchone() is not None
        except Exception:                          # only a hint for the interface
            return False

    def scan_view(self):
        roots = self.inbox.roots() if self.inbox else []
        return {"scanning": self.scanning, "last": self.last_scan, "indexing": dict(self.indexing),
                "roots": len(roots), "enabled": sum(1 for r in roots if r["enabled"])}

    # ---- read endpoints ---------------------------------------------------
    def overview(self, _=None):
        base = {"version": __version__, "data_rev": self.data_rev,
                "kinds": [{"key": k, "code": v[0], "zh": v[1], "en": v[2]} for k, v in TYPES.items()]}
        if self.archive is None:
            error = {k: v for k, v in (self.startup_error or {}).items() if v is not None}
            error = {**error, **describe(error["code"])} if error else None
            return {**base, "archive": None, "startup_error": error, "language": "zh-TW",
                    "view": "compact", "theme": "light", "palette": "orange", "style": "standard"}
        a = self.archive
        counts = {**a.counts(), "trash": a.trash_count()}
        vocab = a.vocabulary()
        options = {"categories": [c["name"] for c in vocab["categories"]],
                   "tags": [{"name": t["name"], "group": t["group"], "count": t.get("count", 0)} for t in vocab["tags"]],
                   "tag_sets": a.tag_sets()}
        categories = [{"name": c["name"], "count": c["visible"], "total": c["total"], "parent": c["parent"]} for c in vocab["categories"]]
        theme = a.setting("ui:theme", "light")
        palette = a.setting("ui:palette", "orange")
        palette = OLD_PALETTES.get(palette, palette)
        style = a.setting("ui:style", "standard")
        return {**base, "archive": {"path": str(a.directory), "name": a.directory.name},
                "startup_error": None, "language": a.setting("language", "zh-TW"),
                "view": view_mode(a), "theme": theme if theme in THEMES else "light",
                "palette": palette if palette in PALETTES else "orange",
                "style": style if style in STYLES else "standard",
                "counts": counts, "categories": categories, "options": options, "scan": self.scan_view(), "views": a.saved_views(),
                "recent": a.recent_cards()[:a.RECENT], "recent_open": a.setting("ui:recent", "open") != "closed",
                "wall_only": a.setting("ui:wall", "all") == "classified"}

    def pulse(self, _=None):
        if self.archive is None:
            return {"data_rev": self.data_rev, "archive": False, "intake": len(self.intakes)}
        return {"data_rev": self.data_rev, "archive": True, "counts": {**self.archive.counts(), "trash": self.archive.trash_count()},
                "indexing": dict(self.indexing),
                "scan": self.scan_view(), "intake": len(self.intakes)}

    def picker(self, kind, title, initial=None):
        chosen = self._pick(kind, title, initial)
        for p in chosen or []:
            folder = str(Path(p).parent if kind != "folder" else Path(p))
            self.recent_dirs = [folder] + [d for d in self.recent_dirs if d != folder][:9]
        return chosen

    # ---- drag and drop -----------------------------------------------------
    MAX_DROP_UPLOAD = 512 * 1024 * 1024

    def drop_folder(self):
        """Where files dropped into the window are saved when their original cannot be found."""
        return self.need().directory.parent / "Dropped"

    def queue_intake(self, paths):
        """Paths dropped on the desktop shortcut; the window picks them up on its next pulse."""
        found = intake.expand(paths)
        if found["items"] or found["missing"]:
            with self.lock:
                self.intakes.append(found)
                self.data_rev += 1
        return {"queued": len(found["items"])}

    def intake_push(self, b):
        paths = b.get("paths")
        if not isinstance(paths, list) or not all(isinstance(p, str) for p in paths) or len(paths) > 500:
            raise ArchiveError("invalid_request")
        return self.queue_intake(paths)

    def intake_take(self, _):
        with self.lock:
            items, missing = [], []
            for x in self.intakes:
                items += x["items"]
                missing += x["missing"]
            self.intakes = []
        return {"items": items, "missing": missing}

    def intake_expand(self, b):
        paths = b.get("paths")
        if not isinstance(paths, list) or len(paths) > 500:
            raise ArchiveError("invalid_request")
        return intake.expand([str(p) for p in paths])

    def drop_locate(self, b):
        a = self.need()
        entries = b.get("files")
        if not isinstance(entries, list) or len(entries) > 1000:
            raise ArchiveError("invalid_request")
        clean = []
        for e in entries:
            if not isinstance(e, dict) or not isinstance(e.get("name"), str):
                raise ArchiveError("invalid_request")
            clean.append({"name": e["name"][:255], "size": int(e.get("size") or 0),
                          "mtime": e.get("mtime") if isinstance(e.get("mtime"), (int, float)) else None,
                          "sha256": e["sha256"] if isinstance(e.get("sha256"), str) and len(e["sha256"]) == 64 else None,
                          "rel": str(e.get("rel") or "")[:1000]})
        folders = [r["path"] for r in self.inbox.roots()] + self.recent_dirs + [str(p) for p in intake.common_folders()]
        linked = [att for card in a._all_cards() for att in card["attachments"]]
        results, complete = intake.locate(clean, linked, folders)
        return {"results": results, "complete": complete, "folders": intake.folder_of(clean, results),
                "drop_folder": str(self.drop_folder())}

    def intake_cards(self, b):
        """One card per dropped file or folder (a folder's card holds the files inside it)."""
        a = self.need()
        items = b.get("items")
        state = b.get("state", "unclassified")
        if not isinstance(items, list) or len(items) > 500 or state not in ("classified", "unclassified"):
            raise ArchiveError("invalid_request")
        made, failed = [], []
        for it in items:
            try:
                if isinstance(it, dict) and isinstance(it.get("paths"), list):
                    # A group chosen in the window, e.g. all the slides of one drop as one card.
                    paths = [x for x in it["paths"] if isinstance(x, str)][:100]
                    if not paths:
                        raise ArchiveError("invalid_request")
                    card = a.save({"title": str(it.get("title") or "")[:300], "attachments": [{"path": x} for x in paths], "organize_state": state})
                    made.append(card["id"])
                    continue
                if not isinstance(it, dict) or not isinstance(it.get("path"), str):
                    raise ArchiveError("invalid_request")
                p = Path(it["path"])
                if p.is_dir() and it.get("link"):
                    # a folder card: the card links the folder itself, not the files inside it
                    card = a.save({"title": p.name, "attachments": [{"path": str(p)}], "organize_state": state})
                elif p.is_dir():
                    files, _ = intake.folder_files(p)
                    if not files:
                        raise ArchiveError("missing", p)
                    card = a.save({"title": p.name, "attachments": [{"path": f} for f in files], "organize_state": state})
                else:
                    card = a.save({"attachments": [{"path": str(p)}], "organize_state": state})
                made.append(card["id"])
            except ArchiveError as e:
                failed.append({"path": str((it.get("path") or (it.get("paths") or [""])[0]) if isinstance(it, dict) else it), "error": e.code})
        self.touch()
        return {"made": len(made), "failed": failed}

    def drop_upload(self, stream, length, name):
        self.need()
        if not 0 < length <= self.MAX_DROP_UPLOAD:
            raise ArchiveError("too_large_to_keep" if length else "invalid_request")
        try:
            path = intake.save_dropped(stream, length, name, self.drop_folder())
        except OSError as e:
            raise ArchiveError("unreadable", str(e)) from e
        return {"path": str(path)}

    def folders(self, q):
        """Folder tree of the cards in a list (for the folder filter)."""
        a = self.need()
        state = q.get("state", "all")
        if state not in ("all",) + STATES:
            raise ArchiveError("invalid_filter")
        return {"tree": folder_tree(a.list_cards(state=None if state == "all" else state))}

    def cards(self, q):
        a = self.need()
        state = q.get("state", "all")
        if state not in ("all",) + STATES:
            raise ArchiveError("invalid_filter")
        try:
            filters = json.loads(q.get("filters") or "{}")
        except ValueError as e:
            raise ArchiveError("invalid_filter") from e
        if not isinstance(filters, dict):
            raise ArchiveError("invalid_filter")
        found = a.list_cards(q.get("q", ""), None if state == "all" else state, filters=filters,
                             content=self.content_hits, same_locations=self.content.together if self.content else None)
        manual = self._manual_covers()
        return {"cards": [self.card_view(c, manual) for c in found], "data_rev": self.data_rev}

    def card(self, q):
        a = self.need()
        card = a.get(q.get("id", ""))
        view = self.card_view(card, self._manual_covers(), full=True)
        # The same content linked from other cards (copies in other folders, or the same file twice).
        elsewhere = {}
        for att in card["attachments"]:
            if is_folder_attachment(att):
                continue                                   # a folder has no content to compare
            for g in a.duplicates(att["sha256"]):
                for it in g["items"]:
                    if it["card"] != card["id"]:
                        elsewhere.setdefault(att["id"], []).append({"card": it["card"], "title": it["title"], "path": it["path"]})
        for v in view["attachments"]:
            v["elsewhere"] = elsewhere.get(v["id"], [])[:10]
        return {"card": view}

    def cover(self, q):
        """Bytes for a card cover: manual thumbnail, a linked image, or a PPTX's embedded preview."""
        a = self.need()
        card = a.get(q.get("card", ""))
        stored = covers.manual_cover(a, card["id"])
        if stored:
            data = base64.b64decode(stored)
            return ("bytes", data, sniff_image(data) or "image/png", "manual-" + str(len(data)) + "-" + stored[-12:])
        att = next((x for x in card["attachments"] if x["id"] == q.get("att")), None)
        if att is None or suffix(att["name"]) not in BROWSER_IMAGES | renders.RENDER_TYPES:
            raise ArchiveError("not_found")
        source, sha = self.vault.read_source(att)
        try:
            info = source.stat()
            tag = sha or f"{info.st_size}-{info.st_mtime_ns}"
            rendered = None
            if not sha and suffix(att["name"]) in renders.RENDER_TYPES and self.render_cache:
                rendered = self.render_cache.image(renders.RenderCache.key(att["path"], info.st_size, info.st_mtime_ns))
                if rendered:
                    tag = "r-" + tag
            if q.get("_etag") == tag:
                return ("unchanged", tag)
            data = rendered.read_bytes() if rendered else covers.preview_bytes(source, extension=suffix(att["name"]))
        except (OSError, ValueError, KeyError, zipfile.BadZipFile) as e:     # a damaged or half-synced file has no cover
            raise ArchiveError("not_found", str(e)) from e
        kind = sniff_image(data)
        if kind is None:
            raise ArchiveError("not_found")
        return ("bytes", data, kind, tag)

    VIEWABLE = {**{e: None for e in BROWSER_IMAGES}, ".pdf": "application/pdf"}
    MAX_VIEW_BYTES = 200 * 1024 * 1024

    def view(self, q):
        """An attachment's own bytes for viewing inside the window (pictures and PDFs only, read-only)."""
        a = self.need()
        card = a.get(q.get("card", ""))
        att = next((x for x in card["attachments"] if x["id"] == q.get("att")), None)
        ext = suffix(att["name"]) if att else ""
        if att is None or ext not in self.VIEWABLE:
            raise ArchiveError("not_found")
        source, sha = self.vault.read_source(att)
        try:
            info = source.stat()
            if info.st_size > self.MAX_VIEW_BYTES:
                raise ArchiveError("file_too_large")
            tag = f"v-{sha}" if sha else f"v-{info.st_size}-{info.st_mtime_ns}"
            if q.get("_etag") == tag:
                return ("unchanged", tag)
            with source.open("rb") as f:
                data = f.read(self.MAX_VIEW_BYTES + 1)
        except FileNotFoundError as e:
            raise ArchiveError("file_missing") from e
        except OSError as e:
            raise ArchiveError("cannot_read_file", str(e)) from e
        kind = self.VIEWABLE[ext] or sniff_image(data)
        if kind is None or (ext == ".pdf" and not data.startswith(b"%PDF")):
            raise ArchiveError("cannot_read_file")
        return ("bytes", data, kind, tag, {"framable": True})

    MARKDOWN = {".md", ".markdown", ".mdown", ".mkd"}
    MAX_MARKDOWN_BYTES = 4 * 1024 * 1024
    MAX_MARKDOWN_IMAGE_BYTES = 50 * 1024 * 1024

    def _markdown_attachment(self, q):
        card = self.need().get(q.get("card", ""))
        att = next((x for x in card["attachments"] if x["id"] == q.get("att")), None)
        if att is None or suffix(att["name"]) not in self.MARKDOWN:
            raise ArchiveError("not_found")
        return att

    def markdown(self, q):
        """A Markdown attachment's text, for the window's own renderer (read-only; the page builds DOM nodes, never HTML)."""
        att = self._markdown_attachment(q)
        source, sha = self.vault.read_source(att)
        try:
            with source.open("rb") as f:
                data = f.read(self.MAX_MARKDOWN_BYTES + 1)
        except FileNotFoundError as e:
            raise ArchiveError("file_missing") from e
        except OSError as e:
            raise ArchiveError("cannot_read_file", str(e)) from e
        truncated = len(data) > self.MAX_MARKDOWN_BYTES
        data = data[:self.MAX_MARKDOWN_BYTES]
        if data.startswith((b"\xff\xfe", b"\xfe\xff")):
            text = data.decode("utf-16", errors="replace")
        else:
            text = data.decode("utf-8-sig", errors="replace")
        return {"text": text.replace("\r\n", "\n").replace("\r", "\n"), "truncated": truncated, "copy": bool(sha)}

    def markdown_image(self, q):
        """A picture a Markdown attachment refers to by a relative path. Only pictures inside the Markdown
        file's own folder (or its subfolders) are served, so a file cannot reach elsewhere on the disk."""
        att = self._markdown_attachment(q)
        ref = (q.get("ref") or "").replace("\\", "/").split("#", 1)[0].split("?", 1)[0]
        if not ref or ref.startswith("/") or ":" in ref or suffix(ref) not in BROWSER_IMAGES:
            raise ArchiveError("not_found")
        try:
            base = Path(att["path"]).parent.resolve()
            target = (base / ref).resolve()
            if not target.is_relative_to(base):
                raise ArchiveError("not_found")
            info = target.stat()
            if info.st_size > self.MAX_MARKDOWN_IMAGE_BYTES:
                raise ArchiveError("file_too_large")
            tag = f"m-{info.st_size}-{info.st_mtime_ns}"
            if q.get("_etag") == tag:
                return ("unchanged", tag)
            data = target.read_bytes()
        except FileNotFoundError as e:
            raise ArchiveError("file_missing") from e
        except OSError as e:
            raise ArchiveError("cannot_read_file", str(e)) from e
        kind = sniff_image(data)
        if kind is None:
            raise ArchiveError("cannot_read_file")
        return ("bytes", data, kind, tag)

    def excerpt(self, q):
        a = self.need()
        att = a.attachment(q.get("card", ""), q.get("att", ""))
        try:
            source, _ = self.vault.read_source(att)
            return {"excerpt": read_excerpt(source, extension=suffix(att["name"]))}
        except Exception as e:  # any unreadable source falls back to the type cover
            raise ArchiveError("not_found", str(e)) from e

    def watch(self, _=None):
        self.need()
        roots, nest = [], self.inbox.nesting()
        for r in self.inbox.roots():
            roots.append({**r, "display": true_case(r["path"]), "available": Path(r["path"]).is_dir(),
                          "problems": friendly_errors(r["error"]), "defaults": self.inbox.readable(self.inbox.defaults(r["id"])),
                          "content": self.inbox.content_mode(r["id"]), **nest.get(r["id"], {"inside": None, "contains": []})})
        old, old_count = self.inbox.old_files()
        return {"roots": roots, "old": [{"key": s["path_key"], "path": s["path"]} for s in old], "old_count": old_count,
                "suppressed": [{"key": s["path_key"], "path": s["path"]}
                                                            for s in self.inbox.suppressed()],
                "scan": self.scan_view(), "pending": self.inbox.pending(active_only=True)}

    # ---- card mutations ---------------------------------------------------
    def card_save(self, b):
        a = self.need()
        data = b.get("data")
        if not isinstance(data, dict):
            raise ArchiveError("invalid_request")
        allowed = {k: data[k] for k in ("title", "summary", "notes", "content_date", "tags",
                                        "categories", "attachments") if k in data}
        if b.get("complete"):
            allowed["organize_state"] = "classified"
        card = a.save(allowed, b.get("id") or None, b.get("revision"))
        # Inbox cards that held only files this card now holds (and were never written in) are duplicates.
        absorbed = list(ai_import.absorb_duplicates(a, card))
        self.touch()
        return {"card": self.card_view(card, self._manual_covers(), full=True), "absorbed": len(absorbed)}

    def card_delete(self, b):
        a = self.need()
        paths = [x["path"] for x in a.get(b.get("id", ""))["attachments"]] if b.get("forget", True) is False else []
        a.delete(b.get("id", ""), b.get("revision"))
        if paths and self.inbox:
            self.inbox.restore_paths(paths)          # the files come back to the inbox at the next scan
            self.wake.set()
        self.touch()
        return {}

    def card_state(self, b):
        card = self.need().set_organize_state(b.get("id", ""), b.get("state"), b.get("revision"))
        self.touch()
        return {"card": self.card_view(card, self._manual_covers(), full=True)}

    def cards_merge(self, b):
        choices = b.get("items")
        if not isinstance(choices, list) or any(not isinstance(c, dict) for c in choices):
            raise ArchiveError("merge_selection")
        items = [(c.get("id"), c.get("revision")) for c in choices]
        card = self.need().merge_cards(b.get("main") or (items[0][0] if items else None), items)
        self.touch()
        return {"card": self.card_view(card, self._manual_covers(), full=True)}

    def card_split(self, b):
        """Move some files of a card to new cards (see Archive.split_card)."""
        rev = b.get("revision")
        if not isinstance(rev, int):
            raise ArchiveError("invalid_request")
        card, made = self.need().split_card(b.get("id", ""), rev, b.get("parts"))
        self.touch()
        covers = self._manual_covers()
        return {"card": self.card_view(card, covers, full=True) if card else None, "made": [c["id"] for c in made]}

    def cards_batch(self, b):
        """Apply one change to many cards. Each card is its own transaction and revision check."""
        a = self.need()
        items = b.get("items")
        if not isinstance(items, list) or not 1 <= len(items) <= 500:
            raise ArchiveError("invalid_request")
        state = b.get("state")
        if state is not None and state not in STATES:
            raise ArchiveError("invalid_state")
        add_categories = normalize_categories(b.get("add_categories", []))
        add_tags = normalize_tags(b.get("add_tags", []))
        # Removing (1.9.10): exact names; a category's subcategories are separate names and stay.
        drop_categories = {norm(x) for x in normalize_categories(b.get("remove_categories", []))}
        drop_tags = {(norm(x["group"]), norm(x["name"])) for x in normalize_tags(b.get("remove_tags", []))}
        delete = bool(b.get("delete"))
        forget = b.get("forget", True) is not False       # deleted watched files stay skipped unless asked otherwise
        comeback = []
        done, failed = 0, []
        for item in items:
            try:
                cid, revision = item.get("id", ""), item.get("revision")
                if delete:
                    paths = [x["path"] for x in a.get(cid)["attachments"]] if not forget else []
                    a.delete(cid, revision)
                    comeback += paths
                elif add_categories or add_tags or drop_categories or drop_tags:
                    card = a.get(cid)
                    data = {"title": card["title"], "summary": card["summary"], "notes": card["notes"],
                            "content_date": card["content_date"] or "",
                            "tags": [x for x in card["tags"] if (norm(x["group"]), norm(x["name"])) not in drop_tags] + add_tags,
                            "categories": [c for c in card["categories"] if norm(c) not in drop_categories] + add_categories,
                            "attachments": [{"id": x["id"]} for x in card["attachments"]]}
                    if state:
                        data["organize_state"] = state
                    a.save(data, cid, revision)
                elif state:
                    a.set_organize_state(cid, state, revision)
                done += 1
            except ArchiveError as e:
                failed.append({"id": item.get("id") if isinstance(item, dict) else None, "code": e.code})
            except AttributeError:
                failed.append({"id": None, "code": "invalid_request"})
        if comeback:
            self.inbox.restore_paths(comeback)
            self.wake.set()
        self.touch()
        return {"done": done, "failed": failed}

    def cover_set(self, b):
        a = self.need()
        try:
            png = base64.b64decode(b.get("png", ""), validate=True)
        except (ValueError, TypeError) as e:
            raise ArchiveError("invalid_cover") from e
        if sniff_image(png) not in ("image/png", "image/jpeg"):
            raise ArchiveError("invalid_cover")
        try:
            covers.save_manual(a, b.get("card", ""), png)
        except ValueError as e:
            raise ArchiveError("invalid_cover", str(e)) from e
        self.touch()
        return {}

    def cover_pref(self, b):
        """Choose how a deck card shows its cover: "auto", "text" or "preview"."""
        a = self.need()
        if b.get("mode") not in ("auto", "text", "preview"):
            raise ArchiveError("invalid_request")
        try:
            covers.set_cover_pref(a, b.get("card", ""), b["mode"])
        except ValueError as e:
            raise ArchiveError("not_found", str(e)) from e
        self.touch()
        return {}

    def cover_clear(self, b):
        covers.clear_manual(self.need(), b.get("card", ""))
        self.touch()
        return {}

    # ---- attachments ------------------------------------------------------
    def attachment_open(self, b):
        archive, card_id, att_id = self.need(), b.get("card", ""), b.get("att", "")
        folder = bool(b.get("folder"))
        requested = b.get("copy_sha")
        if folder or not requested:
            try:
                path = open_attachment(archive, card_id, att_id, folder=folder,
                                       confirmed_hash=b.get("confirmed_hash"), opener=self.opener, revealer=self.revealer,
                                       run=bool(b.get("run")), runner=self.runner)
                return {"path": path} if folder else self._opened(archive, card_id, {"path": path})
            except ArchiveError as e:
                if folder or e.code not in ("missing", "unreadable", "not_file"):
                    raise
                att = archive.attachment(card_id, att_id)
                version = self.vault.saved_version(att)
                if not version:
                    raise
        else:
            att = archive.attachment(card_id, att_id)
            version = self.vault.saved_version(att, sha256=requested)
            if not version:
                raise ArchiveError("not_found")
        if suffix(att["path"]) in EXECUTABLE_SUFFIXES:
            raise ArchiveError("executable_attachment")
        path = self.vault.temp_copy(version["sha256"], att["name"])
        self.opener(path)
        return self._opened(archive, card_id, {"path": str(path), "copy_sha": version["sha256"]})

    @staticmethod
    def _opened(archive, card_id, result):
        """Opening a card's file (not just looking at the card) puts it in "Recently opened" (1.8.6)."""
        try:
            result["recent"] = archive.note_opened(card_id)
        except Exception:                      # only a convenience: never in the way of opening the file
            pass
        return result

    def attachment_check(self, b):
        result = self.need().check_attachment(b.get("card", ""), b.get("att", ""))
        return {"state": result["state"]}

    def attachment_accept(self, b):
        card = self.need().accept_version(b.get("card", ""), b.get("att", ""))
        self.touch()
        return {"card": self.card_view(card, self._manual_covers(), full=True)}

    def attachment_relocate(self, b):
        a = self.need()
        path = b.get("path")
        if not path:
            # a folder link is relocated to a folder, a file link to a file
            kind = "folder" if b.get("folder") else "file"
            chosen = self.picker(kind, b.get("title") or "Relocate", None)
            if not chosen:
                return {"cancelled": True}
            path = chosen[0]
        try:
            card = a.relocate(b.get("card", ""), b.get("att", ""), path, b.get("revision"),
                              confirmed_hash=b.get("confirmed_hash"))
        except ArchiveError as e:
            if e.code == "different_content":
                e.info["path"] = str(path)
            raise
        self.touch()
        return {"card": self.card_view(card, self._manual_covers(), full=True)}

    def pick(self, b):
        return {"paths": self.picker(b.get("kind", "files"), b.get("title") or "Engineering Archive", None)}

    # ---- watched folders --------------------------------------------------
    def watch_preview(self, b):
        self.need()
        path = b.get("path")
        if not path:
            chosen = self.picker("folder", b.get("title") or "Watch folder", None)
            if not chosen:
                return {"cancelled": True}
            path = chosen[0]
        return {"preview": {**self.inbox.preview(path), "suppressed": self.inbox.suppressed_under(path)}}

    def watch_add(self, b):
        """existing: "all" (every file now in the folder becomes a card), "new" (only files added or changed
        from now on) or "since" with since=YYYY-MM-DD (files changed on or after that day)."""
        self.need()
        dirs, exts = b.get("exclude_dirs", []), b.get("exclude_exts", [])
        self.inbox.clean_rules(dirs, exts)                       # check before anything is added
        existing = b.get("existing", "all")
        if existing not in ("all", "new", "since"):
            raise ArchiveError("invalid_request")
        if existing == "since":
            try:
                before = datetime.combine(date.fromisoformat(str(b.get("since"))), datetime.min.time()).timestamp()
            except ValueError as e:
                raise ArchiveError("invalid_date") from e
        else:
            before = time.time()
        skip = b.get("skip_files", [])
        if not isinstance(skip, list) or len(skip) > 20000 or any(not isinstance(x, str) for x in skip):
            raise ArchiveError("invalid_request")
        group = b.get("group")
        if group is not None and group not in GROUP_MODES:
            raise ArchiveError("invalid_request")
        folders = group == "folders"           # folder cards: every current subfolder, files are not collected
        defaults = None
        if any(k in b for k in ("categories", "tags", "classify")):
            defaults = (normalize_categories(b.get("categories", [])), normalize_tags(b.get("tags", [])), bool(b.get("classify")))
        rules = {"exclude_dirs": dirs, "exclude_exts": exts}
        # One walk of the folder serves both "leave old files out" and "leave these files out".
        files = None
        if not folders and (existing != "all" or skip):
            files, _ = self.inbox.walk(b.get("path", ""), rules)
        if existing != "all" and not folders:
            self.inbox.skip_existing(b.get("path", ""), rules, before, files=files)
        if not folders:
            self.inbox.skip_files(b.get("path", ""), skip, rules, files=files)
        self.inbox.add_root(b.get("path", ""))
        if defaults or group:
            key = self.inbox.validate_root(b.get("path", ""))
            root = next(r for r in self.inbox.roots() if r["path"] == path_key(key))
            d = self.inbox.readable(self.inbox.defaults(root["id"]))
            cats, tags, classify = defaults if defaults else (d["categories"], None, d["classify"])
            self.inbox.set_defaults(root["id"], cats, classify, group or d["group"], d["keep"], dirs, exts, tags=tags)
        key = self.inbox.validate_root(b.get("path", ""))
        root = next(r for r in self.inbox.roots() if r["path"] == path_key(key))
        if dirs or exts:
            self.inbox.set_rules(root["id"], dirs, exts)
        if b.get("content") in Inbox.CONTENT_MODES:
            self.inbox.set_content_mode(root["id"], b["content"])
        self.wake.set()
        # A folder watched before (or removed and added again) can already have inbox cards from the places
        # now left out; report them so the window can offer to clear them, as when editing the exclusions.
        return {**self.watch(), "root_id": root["id"], "excluded_inbox": len(self.inbox.excluded_inbox_cards(root["id"])) if (dirs or exts) else 0}

    def watch_rules(self, b):
        """Change what a watched folder leaves out; reports inbox cards that now come from left-out places."""
        self.need()
        self.inbox.set_rules(b.get("id", ""), b.get("exclude_dirs", []), b.get("exclude_exts", []))
        self.touch()
        return {**self.watch(), "excluded_inbox": len(self.inbox.excluded_inbox_cards(b.get("id", "")))}

    def watch_prune(self, b):
        self.need()
        n = self.inbox.prune(b.get("id", ""))
        self.touch()
        return {**self.watch(), "removed": n}

    def watch_toggle(self, b):
        self.need()
        self.inbox.enable(b.get("id", ""), bool(b.get("enabled")))
        if b.get("enabled"):
            self.wake.set()
        return self.watch()

    def watch_scan(self, _):
        self.need()
        self.wake.set()
        return {"scan": self.scan_view()}

    def watch_restore(self, b):
        """Collect skipped files again: one ({"key"}), a folder and below ({"folder"}) or all ({"all": true})."""
        self.need()
        which = b.get("which", "ignored")
        if b.get("all") is True:
            n = self.inbox.restore_under(None, which)
        elif isinstance(b.get("folder"), str) and b["folder"].strip():
            n = self.inbox.restore_under(b["folder"], which)
        elif isinstance(b.get("key"), str) and b["key"]:
            self.inbox.restore_suppressed(b["key"])
            n = 1
        else:
            raise ArchiveError("invalid_request")
        self.wake.set()
        return {**self.watch(), "restored": n}

    def watch_defaults(self, b):
        self.need()
        categories = b.get("categories", [])
        root_id = b.get("id", "")
        before = self.inbox.defaults(root_id)
        self.inbox.set_defaults(root_id, categories, bool(b.get("classify")), b.get("group", "file"), bool(b.get("keep")),
                                tags=b.get("tags"))
        # existing: "new" (default) leaves collected cards as they are; "replace" swaps the old defaults for the new ones.
        changed = self.inbox.retag_existing(root_id, before) if b.get("existing") == "replace" else 0
        self.touch()
        return {**self.watch(), "changed": changed}

    def watch_folder_rules(self, b):
        """Subfolder rules: files in a subfolder get these categories and tags (and may skip the inbox)."""
        self.need()
        root_id = b.get("id", "")
        before = self.inbox.defaults(root_id)
        d = self.inbox.readable(before)
        self.inbox.set_defaults(root_id, d["categories"], d["classify"], d["group"], d["keep"], folder_rules=b.get("rules"))
        # apply_existing (1.9.10): cards already collected swap the old rules' categories and tags for the new ones.
        changed = self.inbox.retag_existing(root_id, before, classify=True) if b.get("apply_existing") else 0
        self.touch()
        return {**self.watch(), "changed": changed}

    def watch_fold(self, b):
        """A watched folder inside another one becomes a subfolder rule of the outer one."""
        self.need()
        parent, notes = self.inbox.fold_into_parent(b.get("id", ""))
        self.wake.set()
        self.index_wake.set()
        return {**self.watch(), "parent": parent, "notes": notes}

    def watch_remove(self, b):
        self.need()
        self.inbox.remove_root(b.get("id", ""))
        return self.watch()

    def watch_open(self, b):
        self.need()
        root = next((r for r in self.inbox.roots() if r["id"] == b.get("id")), None)
        if root is None or not Path(root["path"]).is_dir():
            raise ArchiveError("missing")
        self.opener(Path(root["path"]))
        return {}

    # ---- settings and archive --------------------------------------------
    def settings(self, b):
        a = self.need()
        if "language" in b:
            a.set_setting("language", b["language"])
        if "view" in b:
            save_view_mode(a, b["view"])
        if "theme" in b:
            if b["theme"] not in THEMES:
                raise ArchiveError("invalid_setting")
            with a._db() as con:
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("ui:theme", b["theme"]))
        if "palette" in b:
            b["palette"] = OLD_PALETTES.get(b["palette"], b["palette"])
            if b["palette"] not in PALETTES:
                raise ArchiveError("invalid_setting")
            with a._db() as con:
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("ui:palette", b["palette"]))
        if "wall_only" in b:                    # the wall lists organized cards only (inbox cards stay in the inbox)
            with a._db() as con:
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("ui:wall", "classified" if b["wall_only"] else "all"))
        if "recent_open" in b:
            with a._db() as con:
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("ui:recent", "open" if b["recent_open"] else "closed"))
        if "style" in b:
            if b["style"] not in STYLES:
                raise ArchiveError("invalid_setting")
            with a._db() as con:
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("ui:style", b["style"]))
        return {}

    def archives(self, _=None):
        """Archives in the Data folder, plus the open one if it lives elsewhere."""
        current = self.archive.directory.resolve() if self.archive else None
        paths = [p.resolve() for p in find_archives(DATA_DIR)]
        if current and current not in paths:
            paths.append(current)
        items = []
        for path in paths:
            name = ""
            try:
                con = sqlite3.connect(path.joinpath(DB_NAME).as_uri() + "?mode=ro", uri=True)
                try:
                    cards = con.execute("SELECT count(*) FROM cards").fetchone()[0]
                    row = con.execute("SELECT value FROM settings WHERE key='archive:name'").fetchone()
                    name = row[0] if row else ""
                finally:
                    con.close()
            except sqlite3.Error:
                cards = None
            demo = is_demo_archive(path)
            try:
                label = str(path.relative_to(DATA_DIR.resolve())) if not demo else "Demo"
            except ValueError:
                label = str(path)
            items.append({"path": str(path), "label": label, "cards": cards, "demo": demo, "name": name,
                          "restored": restored_from(path.name), "folder": path.name,
                          "current": path == current, "in_data": path.is_relative_to(DATA_DIR.resolve())})
        items.sort(key=lambda i: (i["demo"], not i["in_data"], i["label"].lower()))
        return {"data_dir": str(DATA_DIR), "items": items}

    def _listed_archive(self, path):
        """An archive from the settings list, by path; anything else is refused."""
        want = Path(str(path or "")).resolve() if path else None
        for item in self.archives()["items"]:
            if want and Path(item["path"]) == want:
                return item
        raise ArchiveError("not_found")

    def archive_rename(self, b):
        """Name an archive as shown in the program. The folder on disk keeps its name, so saved copies,
        watched folders and backups that refer to it are not disturbed. An empty name goes back to the folder's."""
        item = self._listed_archive(b.get("path"))
        if item["demo"]:
            raise ArchiveError("archive_protected")
        name = " ".join(str(b.get("name") or "").split())[:40]
        set_archive_name(Path(item["path"]), name, self.archive if item["current"] else None)
        return self.archives()

    def archive_delete(self, b):
        """Move an archive in the Data folder to the Recycle Bin. Never the open one or the demo, and only
        after the word 刪除 (or delete) was typed in the confirmation."""
        item = self._listed_archive(b.get("path"))
        if item["current"]:
            raise ArchiveError("archive_in_use")
        if item["demo"] or not item["in_data"]:
            raise ArchiveError("archive_protected")
        if " ".join(str(b.get("confirm") or "").split()).lower() not in ("刪除", "delete"):
            raise ArchiveError("confirm_mismatch")
        path = Path(item["path"])
        # In use by another window of this program? An exclusive lock tells (it is released at once).
        try:
            con = sqlite3.connect(str(path / DB_NAME), timeout=0.5, isolation_level=None)
            try:
                con.execute("BEGIN EXCLUSIVE"); con.execute("ROLLBACK")
            finally:
                con.close()
        except sqlite3.Error as e:
            raise ArchiveError("archive_in_use") from e
        if not recycle(path):
            # Not on Windows: keep it in Data\.deleted instead of destroying it.
            keep = DATA_DIR / ".deleted"
            keep.mkdir(parents=True, exist_ok=True)
            target, n = keep / path.name, 1
            while target.exists():
                n += 1
                target = keep / f"{path.name}-{n}"
            os.replace(path, target)
        return self.archives()

    def open_data_folder(self, _):
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        self.opener(DATA_DIR)
        return {}

    def _activate(self, archive):
        with self.lock:
            if self.scanning:
                raise ArchiveError("busy")
            if self.inbox:
                self.inbox.cancel.set()
            self.archive, self.inbox = archive, Inbox(archive)
            self.imports = {}                  # previews belong to the archive they were made in (1.9.9)
            self.content = ContentIndex(archive.directory)
            self.render_cache = renders.RenderCache(archive.directory)
            self.render_stalled = None
            self.vault = Vault(archive)
            self.keeping = {"running": False, "last": None}
            self.startup_error, self.last_scan = None, None
            self.data_rev += 1
        if self.persist_location and not is_demo_archive(archive.directory):
            remember_directory(archive.directory)       # the demo is rebuilt on each run, so never reopen it
        self.wake.set()
        self.index_wake.set()
        return self.overview()

    def archive_open(self, b):
        path = b.get("path")
        if not path:
            chosen = self.picker("folder", b.get("title") or "Open archive", DATA_DIR)
            if not chosen:
                return {"cancelled": True}
            path = chosen[0]
        if not (Path(path) / DB_NAME).is_file():
            # A parent folder was chosen: open its only archive, or ask which one.
            inside = [p for p in find_archives(path) if p != Path(path)]
            if len(inside) == 1:
                path = str(inside[0])
            elif inside:
                raise ArchiveError("choose_archive", path, choices="\n".join(str(p) for p in inside))
        try:
            archive = Archive(require_existing(path), allow_upgrade=bool(b.get("upgrade")))
        except ArchiveError as e:
            e.info["path"] = str(path)
            raise
        return self._activate(archive)

    def archive_create(self, b):
        parent = b.get("parent")
        if b.get("in_data"):
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            parent = str(DATA_DIR)
        if not parent:
            chosen = self.picker("folder", b.get("title") or "Create archive", DATA_DIR)
            if not chosen:
                return {"cancelled": True}
            parent = chosen[0]
        return self._activate(create_archive(parent, b.get("name", "")))

    def backup(self, _):
        """Consistent single-file snapshot of the database, beside it, verified after writing."""
        a = self.need()
        folder = a.directory / "backups"
        folder.mkdir(exist_ok=True)
        target = backups.snapshot(a.path, folder / ("workwall-" + datetime.now().strftime("%Y%m%d-%H%M%S") + ".sqlite3"))
        return {"path": str(target), "size": target.stat().st_size}

    # ---- saved views -----------------------------------------------------------------
    def view_save(self, b):
        views = self.need().save_view(b.get("name"), b.get("state", "all"), b.get("query", ""), b.get("filters") or {}, b.get("id") or None)
        return {"views": views}

    # ---- recently opened cards ---------------------------------------------------------
    def recent_open(self, b):
        return {"recent": self.need().note_opened(str(b.get("id", "")))}

    def recent_clear(self, _):
        return {"recent": self.need().clear_recent()}

    def view_delete(self, b):
        return {"views": self.need().delete_view(b.get("id", ""))}

    def view_move(self, b):
        return {"views": self.need().move_view(b.get("id", ""), int(b.get("step") or 0))}

    # ---- updating from a release zip -------------------------------------------------
    def update_info(self, _=None):
        return {"installed": updater.installed(), "current": __version__, "pending": updater.pending(),
                "home": str(updater.HOME) if updater.installed() else ""}

    def update_check(self, b):
        if not updater.installed():
            raise ArchiveError("update_not_installed")
        path = b.get("path")
        if not path:
            chosen = self.picker("file", b.get("title") or "Update", None)
            if not chosen:
                return {"cancelled": True}
            path = chosen[0]
        return {"path": str(path), **updater.check(path)}

    def update_stage(self, b):
        info = updater.stage(b.get("path", ""))
        return {**self.update_info(), "staged": info}

    def update_apply(self, _):
        """Hand over to the helper and exit; it replaces the program and starts it again."""
        updater.start_helper(os.getpid(), relaunch=True)
        self.exit_request.set()
        return {"ok": True}

    def update_cancel(self, _):
        updater.cancel()
        return self.update_info()

    # ---- asking for help ---------------------------------------------------------
    def diagnostics(self, q):
        _, text = diagnostics.report(self, masked=q.get("masked", "1") != "0")
        return {"text": text}

    def diagnostics_save(self, b):
        """Write the report beside the program's logs and show it in the file manager."""
        _, text = diagnostics.report(self, masked=bool(b.get("masked", True)))
        folder = diagnostics.LOG_DIR
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / ("diagnostics-" + datetime.now().strftime("%Y%m%d-%H%M%S") + ".txt")
        target.write_text(text, encoding="utf-8")
        try:
            self.opener(folder)
        except (OSError, ArchiveError):
            pass
        return {"path": str(target)}

    # ---- recently deleted --------------------------------------------------------
    def trash(self, _=None):
        return {"items": self.need().trash_list(), "days": Archive.TRASH_DAYS}

    def trash_restore(self, b):
        card = self.need().trash_restore(b.get("id", ""))
        self.touch()
        return {**self.trash(), "card": card["id"]}

    def trash_forget(self, b):
        if b.get("all"):
            self.need().trash_forget()
        else:
            self.need().trash_forget(b.get("id") or "-")
        return self.trash()

    def backup_restore(self, b):
        """Open one of this archive's database backups as a new archive (the current one stays as it is)."""
        name = b.get("name", "")
        if not isinstance(name, str) or not re.fullmatch(r"workwall-[\w-]{6,40}\.sqlite3", name):
            raise ArchiveError("invalid_request")
        source = self.need().directory / "backups" / name
        if not source.is_file():
            raise ArchiveError("not_found")
        folder = backups.restore_copy(source, DATA_DIR)
        set_archive_name(folder, "")             # it is shown as a restored copy, not under the source's name
        return {"folder": str(folder)}

    def daily_backup(self):
        """Today's automatic backup, once a day while the program is used. Never stops the program."""
        a = self.archive
        if not self.auto_backup or a is None or is_demo_archive(a.directory):
            return None
        today = datetime.now().date()
        if self._backup_day == (str(a.directory), today):
            return None
        try:
            a.trash_purge()
        except (ArchiveError, OSError, sqlite3.Error):
            pass
        try:
            made = backups.daily(a, today)
            self._backup_day = (str(a.directory), today)
            self.backup_error = None
            return made
        except (ArchiveError, OSError) as e:
            self.backup_error = str(e)[:300]
            self._backup_day = (str(a.directory), today)     # try again tomorrow or on the next start
            return None

    # ---- content search -----------------------------------------------------
    def hits(self, q):
        """Every place the search terms appear inside one card's attachments."""
        a = self.need()
        card = a.get(q.get("id", ""))
        terms = query_terms(q.get("q", "")[:500])
        if not terms or not self.content:
            return {"files": []}
        names = {x["id"]: x["name"] for x in card["attachments"]}
        found = self.content.search(terms, limit_per_attachment=12)
        together = self.content.together(terms, found, names)
        files = []
        for x in card["attachments"]:
            aid = x["id"]
            per_term = [[{**h, "term": term} for h in found.get(term, {}).get(aid, [])] for term in terms]
            places = [place for step in zip_longest(*per_term) for place in step if place is not None]
            if places:
                group = together.get(aid)
                if group:
                    overlap = {(h["term"], json.dumps(h["loc"], sort_keys=True)) for h in group["hits"]}
                    places = [h for h in places if (h["term"], json.dumps(h["loc"], sort_keys=True)) not in overlap]
                files.append({"att": aid, "name": x["name"], "hits": places[:24], "together": group})
        files.sort(key=lambda f: not f["together"])
        return {"files": files, "terms": terms}

    def index_status(self, _=None):
        a = self.need()
        supported = sum(1 for x in a.all_attachments() if Path(x["path"]).suffix.lower() in CONTENT_TYPES)
        status = self.content.status() if self.content else {"counts": {}, "problems": []}
        return {**status, "supported": supported, "indexing": dict(self.indexing),
                "file": str(self.content.path) if self.content else "", "types": sorted(t for t in CONTENT_TYPES if t != ".pdf" or pdf_reader())}

    def index_rebuild(self, _):
        self.need()
        self.content.clear()
        self.touch()
        return self.index_status()

    def _table_attachment(self, card_id, att_id):
        att = self.need().attachment(card_id, att_id)
        if suffix(att["name"]) not in TABLE_PROFILE_TYPES:
            raise ArchiveError("index_table_only")
        return att

    def _sheets_for(self, att):
        if suffix(att["name"]) != ".xlsx":
            return []
        source, _ = self.vault.read_source(att)
        try:
            return worksheet_names(source)
        except (OSError, ValueError, KeyError, TooLarge, ParseError, zipfile.BadZipFile):
            return None

    def table_profile(self, q):
        att = self._table_attachment(q.get("card", ""), q.get("att", ""))
        profile = self.need().table_profiles([att["id"]]).get(att["id"])
        return {"profile": profile, "sheets": self._sheets_for(att), "workbook": suffix(att["name"]) == ".xlsx"}

    def table_profile_save(self, b):
        a, card_id, att_id = self.need(), b.get("card", ""), b.get("att", "")
        att = self._table_attachment(card_id, att_id)
        if "profile" not in b:
            raise ArchiveError("invalid_request")
        profile = b.get("profile")
        if profile is not None:
            if not isinstance(profile, dict):
                raise ArchiveError("invalid_request")
            sheet, cols = profile.get("sheet", ""), profile.get("columns", [])
            if not isinstance(sheet, str):
                raise ArchiveError("index_sheet_missing")
            if not isinstance(cols, list) or len(cols) > 100 or any(
                    not isinstance(c, str) or not re.fullmatch(r"[A-Za-z]{1,3}", c.strip()) for c in cols):
                raise ArchiveError("index_invalid_columns")
            if sheet and sheet not in (self._sheets_for(att) or []):
                raise ArchiveError("index_sheet_missing")
            profile = {"sheet": sheet, "columns": list(dict.fromkeys(c.strip().upper() for c in cols))}
        a.set_table_profile(card_id, att_id, profile, b.get("revision"))
        self.touch()
        return {"profile": profile}

    # ---- categories and tags ----------------------------------------------
    def vocabulary(self, _=None):
        return self.need().vocabulary()

    def _vocab_change(self, fn, *args):
        result = fn(*args)
        self.touch()
        return {"result": result, **self.need().vocabulary()}

    def category_create(self, b):
        return self._vocab_change(self.need().create_category, b.get("name"))

    def watch_content(self, b):
        """How much of the files' text one watched folder keeps in the search index."""
        self.inbox.set_content_mode(b.get("id", ""), b.get("mode", ""))
        self.index_wake.set()
        return self.watch()

    def find_in_file(self, q):
        """Search one attachment directly, without the index (books, big data files)."""
        a = self.need()
        card = a.get(q.get("card", ""))
        att = next((x for x in card["attachments"] if x["id"] == q.get("att")), None)
        if att is None:
            raise ArchiveError("not_found")
        terms = query_terms(q.get("q", "")[:300])
        if not terms:
            return {"hits": [], "complete": True}
        extension = suffix(att["name"])
        if extension not in CONTENT_TYPES:
            raise ArchiveError("cannot_search_type")
        source, sha = self.vault.read_source(att)
        try:
            hits, complete = find_in_file(source, terms, extension=extension)
        except FileNotFoundError as e:
            raise ArchiveError("file_missing") from e
        except (Unsupported, NoText):
            return {"hits": [], "complete": True, "no_text": True}
        except (OSError, ValueError, KeyError, zipfile.BadZipFile, TooLarge, Encrypted) as e:
            raise ArchiveError("cannot_read_file", str(e)) from e
        return {"hits": hits, "complete": complete, **({"copy_sha": sha} if sha else {})}

    # ---- file-name rules -------------------------------------------------------
    def namerules(self, _=None):
        a = self.need()
        roots = [{"id": r["id"], "path": path_key(r["path"]), "display": true_case(r["path"])} for r in self.inbox.roots()]
        return {"rules": NameRules(a).readable(), "roots": roots}

    def namerules_save(self, b):
        rid = NameRules(self.need()).save(b.get("rule"), b.get("id") or None)
        self.touch()
        return {**self.namerules(), "id": rid}

    def namerules_delete(self, b):
        NameRules(self.need()).delete(b.get("id", ""))
        return self.namerules()

    def namerules_enable(self, b):
        NameRules(self.need()).set_enabled(b.get("id", ""), bool(b.get("enabled")))
        return self.namerules()

    def namerules_move(self, b):
        NameRules(self.need()).move(b.get("id", ""), int(b.get("step") or 0))
        return self.namerules()

    def namerules_preview(self, b):
        return {"preview": NameRules(self.need()).preview(b.get("rule"), b.get("id") or None)}

    def namerules_apply(self, b):
        changed = NameRules(self.need()).apply(b.get("id", ""), inbox=b.get("inbox", True) is not False,
                                               organized=b.get("organized") is True)
        if changed:
            self.touch()
        return {"changed": changed}

    def tag_create(self, b):
        return self._vocab_change(self.need().create_tag, b.get("name"), b.get("group", ""))

    def category_rename(self, b):
        return self._vocab_change(self.need().rename_category, b.get("id", ""), b.get("name"))

    def category_merge(self, b):
        return self._vocab_change(self.need().merge_categories, b.get("sources"), b.get("target", ""))

    def category_delete(self, b):
        return self._vocab_change(self.need().delete_category, b.get("id", ""))

    def category_place(self, b):
        a = self.need()
        ids = {c["name"]: c["id"] for c in a.vocabulary()["categories"]}
        if b.get("name") not in ids:
            raise ArchiveError("not_found")
        a.place_category(ids[b["name"]], b.get("index"))
        self.touch()
        return {"ok": True}

    def category_move(self, b):
        return self._vocab_change(self.need().move_category, b.get("id", ""), b.get("step"))

    def tag_rename(self, b):
        return self._vocab_change(self.need().rename_tag, b.get("id", ""), b.get("name"), b.get("group", ""))

    def tag_merge(self, b):
        return self._vocab_change(self.need().merge_tags, b.get("sources"), b.get("target", ""))

    def tag_delete(self, b):
        return self._vocab_change(self.need().delete_tag, b.get("id", ""))

    # ---- whole-archive backup and restore -----------------------------------
    def _note(self, key, value):
        with self.need()._db() as con:
            con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key, json.dumps(value, ensure_ascii=False)))

    def fullbackup_status(self, _=None):
        a = self.need()
        try:
            last = json.loads(a.setting("fullbackup:last") or "null")
        except ValueError:
            last = None
        vault = a.directory / fullbackup.VAULT
        return {"last": last, "vault_files": sum(1 for p in vault.glob("??/*")) if vault.is_dir() else 0}

    def fullbackup_create(self, b):
        a = self.need()
        dest = b.get("dest")
        if not dest:
            chosen = self.picker("folder", b.get("title") or "Backup", a.directory.parent)
            if not chosen:
                return {"cancelled": True}
            dest = chosen[0]
        result = fullbackup.create(a, dest, __version__)
        self._note("fullbackup:last", {"path": result["path"], "at": result["created"], "size": result["size"],
                                       "cards": result["cards"]})
        return {**result, "status": self.fullbackup_status()}

    def restore_check(self, b):
        path = b.get("path")
        if not path:
            chosen = self.picker("file", b.get("title") or "Backup", None)
            if not chosen:
                return {"cancelled": True}
            path = chosen[0]
        manifest = fullbackup.check(path)
        return {"path": str(path), "manifest": manifest}

    def restore_apply(self, b):
        path = b.get("path")
        if not path:
            raise ArchiveError("invalid_request")
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        folder, manifest = fullbackup.restore(path, DATA_DIR)
        set_archive_name(folder, "")
        return {"folder": str(folder), "manifest": manifest}

    def duplicates(self, _=None):
        groups = self.need().duplicates()
        return {"groups": groups[:200], "count": len(groups),
                "extra_bytes": sum(g["size"] * (len({os.path.normcase(i["path"]) for i in g["items"]}) - 1) for g in groups)}

    def tag_group_rename(self, b):
        return self._vocab_change(self.need().rename_tag_group, b.get("group"), b.get("new_group"))

    def backups(self, _):
        """Backups made by this program, newest first."""
        folder = self.need().directory / "backups"
        items = []
        if folder.is_dir():
            for p in folder.glob("workwall-*.sqlite3"):
                try:
                    st = p.stat()
                except OSError:
                    continue
                items.append({"name": p.name, "size": st.st_size, "auto": p.name.startswith("workwall-auto-"),
                              "at": datetime.fromtimestamp(st.st_mtime).astimezone().isoformat(timespec="seconds")})
        items.sort(key=lambda x: x["name"], reverse=True)
        items.sort(key=lambda x: x["at"], reverse=True)
        return {"folder": str(folder), "items": items[:20], "count": len(items), "error": self.backup_error,
                "keep": {"days": backups.KEEP_DAYS, "weeks": backups.KEEP_WEEKS}}

    def open_backup_folder(self, _):
        folder = self.need().directory / "backups"
        folder.mkdir(exist_ok=True)
        self.opener(folder)
        return {}

    def open_archive_folder(self, _):
        self.opener(self.need().directory)
        return {}


# The bundled formula typesetter: exactly the files shipped in static/katex, nothing else.
# The interface scripts (static/js/NN-name.js), loaded in order by index.html.
STATIC_FILES.update({"/js/" + p.name: ("js/" + p.name, "text/javascript; charset=utf-8") for p in sorted((STATIC / "js").glob("*.js"))})

KATEX_FILES = {p.relative_to(STATIC / "katex").as_posix() for p in (STATIC / "katex").rglob("*")
               if p.is_file() and p.suffix in (".js", ".css", ".woff2")}

def restored_from(folder_name):
    """What a restored archive's folder name says: (kind, when) for Restored-YYYYMMDD-HHMMSS (a full backup
    restored then) and Restored-YYYYMMDD-HHMMSS-HHMMSS (a daily backup taken then), else None."""
    m = re.fullmatch(r"Restored-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}(-\d{6})?(-\d+)?", folder_name)
    if not m:
        return None
    return {"kind": "daily" if m.group(6) else "full", "at": f"{m.group(1)}-{m.group(2)}-{m.group(3)} {m.group(4)}:{m.group(5)}"}


def set_archive_name(path, name, archive=None):
    """Store (or clear) the name an archive is shown by, inside its own database."""
    try:
        if archive is not None:
            with archive._db() as con:
                _write_name(con, name)
        else:
            con = sqlite3.connect(str(Path(path) / DB_NAME), timeout=2)
            try:
                with con:
                    _write_name(con, name)
            finally:
                con.close()
    except sqlite3.Error as e:
        raise ArchiveError("archive_in_use") from e


def _write_name(con, name):
    if name:
        con.execute("INSERT OR REPLACE INTO settings VALUES ('archive:name', ?)", (name,))
    else:
        con.execute("DELETE FROM settings WHERE key='archive:name'")


GET_ROUTES = {"/api/overview": "overview", "/api/pulse": "pulse", "/api/cards": "cards",
              "/api/card": "card", "/api/cover": "cover", "/api/excerpt": "excerpt", "/api/watch": "watch", "/api/backups": "backups", "/api/archives": "archives",
              "/api/vocabulary": "vocabulary", "/api/namerules": "namerules", "/api/view": "view", "/api/markdown": "markdown", "/api/markdown/image": "markdown_image", "/api/update": "update_info", "/api/diagnostics": "diagnostics", "/api/trash": "trash", "/api/findin": "find_in_file", "/api/hits": "hits", "/api/index": "index_status", "/api/import/prompt": "import_prompt", "/api/presets": "presets",
              "/api/renders": "render_status", "/api/fullbackup": "fullbackup_status", "/api/duplicates": "duplicates",
              "/api/vault": "vault_status", "/api/folders": "folders", "/api/attachment/index-profile": "table_profile"}
POST_ROUTES = {"/api/card/save": "card_save", "/api/card/delete": "card_delete", "/api/card/state": "card_state",
               "/api/cards/merge": "cards_merge", "/api/views/save": "view_save", "/api/views/delete": "view_delete", "/api/views/move": "view_move", "/api/recent/open": "recent_open", "/api/recent/clear": "recent_clear", "/api/update/check": "update_check", "/api/update/stage": "update_stage",
               "/api/update/apply": "update_apply", "/api/update/cancel": "update_cancel", "/api/diagnostics/save": "diagnostics_save", "/api/trash/restore": "trash_restore", "/api/trash/forget": "trash_forget", "/api/backup/restore": "backup_restore", "/api/card/split": "card_split", "/api/cards/batch": "cards_batch",
               "/api/cover/set": "cover_set", "/api/cover/clear": "cover_clear", "/api/cover/pref": "cover_pref", "/api/tag/create": "tag_create",
               "/api/namerules/save": "namerules_save", "/api/watch/content": "watch_content", "/api/watch/fold": "watch_fold", "/api/namerules/delete": "namerules_delete", "/api/namerules/enable": "namerules_enable",
               "/api/namerules/move": "namerules_move", "/api/namerules/preview": "namerules_preview", "/api/namerules/apply": "namerules_apply", "/api/import/card_prompt": "import_card_prompt", "/api/import/card_fill": "import_card_fill",
               "/api/attachment/open": "attachment_open", "/api/attachment/check": "attachment_check", "/api/attachment/accept": "attachment_accept",
               "/api/attachment/relocate": "attachment_relocate", "/api/pick": "pick",
               "/api/watch/preview": "watch_preview", "/api/watch/add": "watch_add",
               "/api/watch/toggle": "watch_toggle", "/api/watch/scan": "watch_scan",
               "/api/watch/restore": "watch_restore", "/api/watch/open": "watch_open",
               "/api/watch/remove": "watch_remove", "/api/watch/defaults": "watch_defaults",
               "/api/watch/rules": "watch_rules", "/api/watch/prune": "watch_prune", "/api/watch/folder_rules": "watch_folder_rules",
               "/api/settings": "settings", "/api/archive/open": "archive_open",
               "/api/archive/create": "archive_create", "/api/archive/rename": "archive_rename", "/api/archive/delete": "archive_delete", "/api/backup": "backup",
               "/api/archive/folder": "open_archive_folder", "/api/backups/folder": "open_backup_folder",
               "/api/data/folder": "open_data_folder",
               "/api/category/create": "category_create", "/api/category/rename": "category_rename",
               "/api/category/merge": "category_merge", "/api/category/delete": "category_delete",
               "/api/category/move": "category_move", "/api/tag/rename": "tag_rename", "/api/tag/merge": "tag_merge",
               "/api/tag/delete": "tag_delete", "/api/tag/group": "tag_group_rename",
               "/api/index/rebuild": "index_rebuild", "/api/attachment/index-profile": "table_profile_save",
               "/api/import/preview": "import_preview", "/api/import/apply": "import_apply", "/api/presets/apply": "presets_apply",
               "/api/renders/settings": "render_settings", "/api/renders/clear": "render_clear", "/api/renders/retry": "render_retry",
               "/api/fullbackup/create": "fullbackup_create", "/api/restore/check": "restore_check",
               "/api/restore/apply": "restore_apply", "/api/card/keep": "card_keep",
               "/api/tagsets/save": "tag_set_save", "/api/tagsets/delete": "tag_set_delete",
               "/api/intake/push": "intake_push", "/api/intake/take": "intake_take", "/api/intake/expand": "intake_expand",
               "/api/intake/cards": "intake_cards", "/api/drop/locate": "drop_locate",
               "/api/category/place": "category_place",
               "/api/version/open": "version_open", "/api/version/save": "version_save", "/api/vault/clean": "vault_clean"}


def sqlite_busy(error):
    """True when an sqlite3 error only means another connection holds the lock (SQLITE_BUSY / SQLITE_LOCKED,
    extended codes included). Python 3.11+ names the code; the message check covers anything else."""
    name = getattr(error, "sqlite_errorname", "") or ""
    if name.startswith(("SQLITE_BUSY", "SQLITE_LOCKED")):
        return True
    return isinstance(error, sqlite3.OperationalError) and "database is locked" in str(error).lower()


class Handler(BaseHTTPRequestHandler):
    server_version = "EngineeringArchive"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # keep the console quiet; errors are printed explicitly
        pass

    def setup(self):
        super().setup()
        # Headers and body go out as separate small writes on a kept-alive connection. With Nagle's algorithm
        # on, the second write waits for the browser's delayed ACK: ~40 ms on Linux and up to ~200 ms on
        # Windows for every small answer (opening a card, each search). Send at once instead.
        try:
            self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except OSError:
            pass

    # ---- plumbing ---------------------------------------------------------
    def _send(self, status, body=b"", content_type="application/json; charset=utf-8", headers=(), framable=False):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        # Only a file shown in the window's own viewer may be framed, and only by the window itself.
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; "
                         "connect-src 'self'; frame-ancestors " + ("'self'" if framable else "'none'") + "; base-uri 'none'; form-action 'none'")
        for key, value in headers:
            self.send_header(key, value)
        self.end_headers()
        if body and self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, payload, status=200):
        self._send(status, json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                   headers=(("Cache-Control", "no-store"),))

    def _error(self, status, code, detail="", info=None):
        self._json({"error": {"code": code, "detail": detail, "info": info or {}, **describe(code)}}, status)

    def _host_ok(self):
        return self.headers.get("Host", "") in self.server.allowed_hosts

    def _authed(self):
        cookies = self.headers.get("Cookie", "")
        for part in cookies.split(";"):
            name, _, value = part.strip().partition("=")
            if name == "ea_t" and secrets.compare_digest(value, self.server.token):
                return True
        return False

    def _run(self, name, argument, call=None):
        session = self.server.session
        try:
            return call() if call else getattr(session, name)(argument)
        except ArchiveError as e:
            info = {k: v for k, v in e.info.items() if isinstance(v, (str, int, float, bool))}
            self._error(404 if e.code == "not_found" else 400, e.code, e.detail, info)
        except sqlite3.Error as e:
            # A busy or locked database (a scan or the index writing at the same moment) is not damage:
            # say "busy, try again" instead of the damaged-database warning.
            if sqlite_busy(e):
                self._error(503, "database_busy", str(e))
            else:
                self._error(500, "damaged_database", str(e))
        except Exception as e:
            traceback.print_exc()
            self._error(500, "internal", str(e))
        return None

    # ---- verbs ------------------------------------------------------------
    def _events(self):
        """A held-open stream. It tells the page about data changes, and its end tells the server the window closed."""
        server = self.server
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.close_connection = True
        server.stream_opened()
        try:
            self.wfile.write(b"retry: 1500\n\n")
            self.wfile.flush()
            sock, last_rev, last_ping = self.connection, None, time.monotonic()
            while not server.stopping.is_set():
                readable, _, _ = select.select([sock], [], [], 0.5)
                if readable:
                    try:
                        if not sock.recv(1024):
                            break                    # the window closed the connection
                    except OSError:
                        break
                rev, now = server.session.data_rev, time.monotonic()
                if rev != last_rev:
                    self.wfile.write(f"event: rev\ndata: {rev}\n\n".encode())
                    self.wfile.flush()
                    last_rev, last_ping = rev, now
                elif now - last_ping > PING_SECONDS:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                    last_ping = now
        except OSError:
            pass
        finally:
            server.stream_closed()

    def do_GET(self):
        self.server.seen()
        if not self._host_ok():
            return self._send(403, b"forbidden", "text/plain")
        url = urlsplit(self.path)
        query = {k: v[-1] for k, v in parse_qs(url.query, keep_blank_values=True).items()}
        if url.path == "/" and "t" in query:
            if not secrets.compare_digest(query["t"], self.server.token):
                return self._send(403, b"forbidden", "text/plain")
            return self._send(302, headers=(("Location", "/"),
                                            ("Set-Cookie", f"ea_t={self.server.token}; HttpOnly; SameSite=Strict; Path=/")))
        if not self._authed():
            return self._send(403, "請從啟動程式開啟這個頁面。 Open this page from the launcher.".encode("utf-8"),
                              "text/plain; charset=utf-8")
        if url.path.startswith("/katex/") and url.path[7:] in KATEX_FILES:
            name = url.path[7:]
            kind = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2"}[Path(name).suffix]
            try:
                return self._send(200, (STATIC / "katex" / name).read_bytes(), kind, (("Cache-Control", "max-age=86400"),))
            except OSError:
                return self._send(404, b"missing", "text/plain")
        if url.path in STATIC_FILES:
            name, kind = STATIC_FILES[url.path]
            try:
                return self._send(200, (STATIC / name).read_bytes(), kind, (("Cache-Control", "no-cache"),))
            except OSError:
                return self._send(404, b"missing", "text/plain")
        if url.path == "/api/events":
            return self._events()
        name = GET_ROUTES.get(url.path)
        if name is None:
            return self._error(404, "not_found")
        if name in ("cover", "view"):
            query["_etag"] = (self.headers.get("If-None-Match") or "").strip('"')
        result = self._run(name, query)
        if result is None:
            return
        if isinstance(result, tuple):
            if result[0] == "unchanged":
                return self._send(304, headers=(("ETag", f'"{result[1]}"'), ("Cache-Control", "private, no-cache")))
            _, data, kind, tag, *extra = result
            framable = bool(extra and extra[0].get("framable"))
            if query.get("_etag") == tag:
                return self._send(304, headers=(("ETag", f'"{tag}"'), ("Cache-Control", "private, no-cache")), framable=framable)
            return self._send(200, data, kind, (("ETag", f'"{tag}"'), ("Cache-Control", "private, no-cache")), framable=framable)
        self._json(result)

    def do_POST(self):
        self.server.seen()
        if not self._host_ok() or not self._authed():
            return self._send(403, b"forbidden", "text/plain")
        origin = self.headers.get("Origin")
        if origin and origin not in self.server.allowed_origins:
            return self._send(403, b"forbidden", "text/plain")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = -1
        url = urlsplit(self.path)
        if url.path == "/api/drop/upload":
            # The bytes of a file dropped into the window, streamed to disk (not JSON, may be large).
            if self.headers.get("Content-Type", "") != "application/octet-stream" or length < 0:
                return self._error(400, "invalid_request")
            name = parse_qs(url.query).get("name", [""])[0]
            self.close_connection = True          # an upload refused half-way leaves unread bytes behind
            result = self._run("drop_upload", None, call=lambda: self.server.session.drop_upload(self.rfile, length, name))
            if result is not None:
                self._json(result)
            return
        if not 0 <= length <= MAX_BODY:
            return self._error(413, "invalid_request")
        raw = self.rfile.read(length) if length else b""
        name = POST_ROUTES.get(url.path)
        if name is None:
            return self._error(404, "not_found")
        if "application/json" not in self.headers.get("Content-Type", ""):
            return self._error(400, "invalid_request")
        try:
            body = json.loads(raw.decode("utf-8") or "{}")
        except (ValueError, UnicodeDecodeError):
            return self._error(400, "invalid_request")
        if not isinstance(body, dict):
            return self._error(400, "invalid_request")
        result = self._run(name, body)
        if result is not None:
            self._json(result)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def __init__(self, session, *, port=0, token=None, auto_exit=True, idle_exit=True,
                 close_grace=CLOSE_GRACE_SECONDS):
        super().__init__(("127.0.0.1", port), Handler)
        self.session = session
        self.token = token or secrets.token_urlsafe(24)
        self.port = self.server_address[1]
        self.allowed_hosts = {f"127.0.0.1:{self.port}", f"localhost:{self.port}"}
        self.allowed_origins = {"http://" + h for h in self.allowed_hosts}
        self.url = f"http://127.0.0.1:{self.port}/?t={self.token}"
        self.close_grace, self.idle_exit = close_grace, idle_exit
        self.state_lock = threading.Lock()
        self.streams, self.had_stream, self.stream_end = 0, False, None
        self.last_seen = time.monotonic()
        self.stopping = threading.Event()
        if auto_exit:
            threading.Thread(target=self._watchdog, name="ea-watchdog", daemon=True).start()

    def seen(self):
        self.last_seen = time.monotonic()

    def stream_opened(self):
        with self.state_lock:
            self.streams += 1
            self.had_stream, self.stream_end = True, None

    def stream_closed(self):
        with self.state_lock:
            self.streams -= 1
            if self.streams == 0:
                self.stream_end = time.monotonic()

    def should_stop(self, now=None):
        now = time.monotonic() if now is None else now
        with self.state_lock:
            if self.had_stream:
                return self.streams == 0 and self.stream_end is not None and now - self.stream_end > self.close_grace
        return self.idle_exit and now - self.last_seen > IDLE_SECONDS

    def _watchdog(self):
        """Exit once every window has closed, or when no window ever arrived."""
        while not self.stopping.is_set():
            time.sleep(0.5)
            if self.session.exit_request.is_set():
                time.sleep(0.8)                          # let the answer reach the window first
                self.stop()
                return
            if self.should_stop():
                self.stop()
                return

    def stop(self):
        if self.stopping.is_set():
            return
        self.stopping.set()
        self.session.close()
        self.shutdown()


def serve(session, *, port=0, auto_exit=True, idle_exit=True, close_grace=CLOSE_GRACE_SECONDS):
    return Server(session, port=port, auto_exit=auto_exit, idle_exit=idle_exit, close_grace=close_grace)
