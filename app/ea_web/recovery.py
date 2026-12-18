"""Local recovery journal. Never opens or edits a linked file.

The journal lives beside the installation's settings. A library copy, a
restored backup and a replacement file at the same path are distinct. Only
editable fields, attachment display names and comparison state are accepted.
"""
from contextlib import closing
import hashlib
import json
import os
import re
import sqlite3
import threading
import time

from ea_stage_a.store import ArchiveError

LIMIT = 20
MAX_BYTES = 512 * 1024
TTL = 30 * 86400
KEY = re.compile(r"[0-9a-f]{32}")


def valid_editor(d):
    strings = ("title", "summary", "notes", "content_date", "pendingCategory", "pendingTag", "pendingGroup")
    keys = set(strings) | {"id", "revision", "note", "tags", "categories", "files"}
    if not isinstance(d, dict) or set(d) != keys or type(d["note"]) is not bool:
        return False
    if d["id"] is not None or d["revision"] is not None:
        if not (isinstance(d["id"], str) and re.fullmatch(r"[\w-]{1,128}", d["id"])
                and type(d["revision"]) is int and 1 <= d["revision"] < 2**53):
            return False
    if not all(isinstance(d[k], str) for k in strings):
        return False
    if not all(isinstance(d[k], list) and len(d[k]) <= 4096 for k in ("tags", "categories", "files")):
        return False
    return (all(isinstance(s, str) for s in d["categories"])
            and all(isinstance(s, str) and not re.search(r"[\\/]", s) for s in d["files"])
            and all(isinstance(t, dict) and set(t) == {"name", "group"}
                    and all(isinstance(v, str) for v in t.values()) for t in d["tags"]))


def identity(archive):
    st = archive.path.stat()
    label = [os.path.normcase(str(archive.path)), st.st_dev, st.st_ino,
             getattr(st, "st_birthtime_ns", 0)]
    return hashlib.sha256(json.dumps(label).encode()).hexdigest()


class LocalDrafts:
    def __init__(self, folder):
        self.folder = folder
        self.lock = threading.Lock()

    def handle(self, archive, body, desk_valid):
        action = body.get("action")
        if body.get("archive") != str(archive.directory):
            raise ArchiveError("archive_changed")
        key, seq = body.get("key"), body.get("sequence")
        if action not in ("list", "get", "save", "discard"):
            raise ArchiveError("invalid_request")
        if action != "list" and not (isinstance(key, str) and KEY.fullmatch(key)):
            raise ArchiveError("invalid_request")
        if action in ("save", "discard") and (type(seq) is not int or not 0 < seq < 2**53):
            raise ArchiveError("invalid_request")
        if action == "save":
            kind, data = body.get("kind"), body.get("data")
            if not ((kind == "editor" and valid_editor(data)) or (kind == "desk" and desk_valid(data))):
                raise ArchiveError("invalid_request")
            try:
                raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
                if len(raw.encode("utf-8")) > MAX_BYTES:
                    raise ArchiveError("draft_full")
            except (UnicodeError, ValueError):
                raise ArchiveError("invalid_request") from None
        scope, now = identity(archive), int(time.time())
        path = self.folder / "local-drafts.sqlite3"
        with self.lock:
            if not path.exists() and action in ("list", "get"):
                return {"items": []} if action == "list" else {"item": None}
            self.folder.mkdir(parents=True, exist_ok=True)
            if path.is_symlink() or self.folder.is_symlink():
                raise ArchiveError("draft_unavailable")
            with closing(sqlite3.connect(path, timeout=2)) as con, con:
                con.execute("PRAGMA secure_delete=ON")
                con.execute("CREATE TABLE IF NOT EXISTS recovery (scope TEXT, key TEXT, seq INTEGER, "
                            "updated INTEGER, kind TEXT, data TEXT, PRIMARY KEY(scope,key))")
                con.execute("BEGIN IMMEDIATE")
                con.execute("DELETE FROM recovery WHERE updated < ? OR (data IS NULL AND updated < ?)",
                            (now - TTL, now - 86400))
                if action == "list":
                    rows = con.execute("SELECT key,seq,updated,kind,data FROM recovery WHERE scope=? AND data IS NOT NULL "
                                       "ORDER BY updated DESC,rowid DESC LIMIT ?", (scope, LIMIT))
                    items = []
                    for k, s, stamp, typ, encoded in rows:
                        entry = json.loads(encoded)
                        text = entry.get("title") or entry.get("notes") or entry.get("text") or entry.get("summary") or ""
                        items.append(dict(key=k, sequence=s, updated=stamp, kind=typ, label=text.strip()[:90]))
                    return {"items": items}
                row = con.execute("SELECT seq,kind,data FROM recovery WHERE scope=? AND key=?", (scope, key)).fetchone()
                if action == "get":
                    if not row or not row[2]:
                        return {"item": None}
                    data = json.loads(row[2])
                    if not ((row[1] == "editor" and valid_editor(data)) or (row[1] == "desk" and desk_valid(data))):
                        raise ArchiveError("draft_unavailable")
                    return {"item": dict(key=key, sequence=row[0], kind=row[1], data=data)}
                # Keep short-lived empty records so a late save cannot bring a
                # deliberately discarded draft back to life.
                # A lost acknowledgement for an identical local snapshot can
                # be retried safely. A different edit with the same seq forks.
                if action == "save" and row == (seq, kind, raw):
                    return {"ok": True}
                if row and (row[2] is None or seq <= row[0]):
                    if action == "discard" and row[2] is None:
                        return {"ok": True}
                    return {"conflict": True}
                if action == "save" and not row:
                    n = con.execute("SELECT COUNT(*) FROM recovery WHERE scope=? AND data IS NOT NULL", (scope,)).fetchone()[0]
                    if n >= LIMIT:
                        raise ArchiveError("draft_full")
                if action == "discard":
                    kind, raw = "", None
                con.execute("INSERT OR REPLACE INTO recovery VALUES (?,?,?,?,?,?)", (scope, key, seq, now, kind, raw))
                return {"ok": True}
