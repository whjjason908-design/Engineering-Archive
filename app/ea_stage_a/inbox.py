"""Recursive, explicit-root discovery. Read-only source access, no watcher daemon.

Two observations separated by STABLE_SECONDS are required before indexing a new
or changed file. This is a heuristic, not a promise that another app has closed
its file. fingerprint also rejects a file changing during its actual read.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
import os
import re
import sqlite3
from pathlib import Path
import stat
import threading
import time
from uuid import uuid4

from .name_rules import NameRules
from .store import ArchiveError, CODE_ROOT, DB_NAME, fingerprint, folder_fingerprint, is_folder_sha, now

STABLE_SECONDS = 2.0
SCAN_INTERVAL_MS = 60_000
MAX_FILES = 100_000             # per watched folder (10 000 until 1.9.8; scanning was made linear first)
# How new files from a watched folder become cards:
#   file   one card per file
#   top    one card per first-level subfolder (e.g. one per project folder); files directly in the root stay single
#   parent one card per folder that directly holds the files
#   folders (1.9.8) each first-level subfolder becomes a folder card: a link to the folder, searchable by the names
#          inside; files are not collected one by one, and files lying directly in the watched folder are ignored
GROUP_MODES = ("file", "top", "parent", "folders")
MAX_GROUP_FILES = 100
MAX_PREVIEW_FILES = 5000           # files listed one by one when adding a folder


DELETE_GRACE_SECONDS = 600     # a gone file waits this long before its untouched inbox card is tidied away
LAST_SEEN_REFRESH = 86400      # an unchanged file's last_seen is rewritten at most this often (1.9.9)
ALL_SUBFOLDERS = "*"          # in exclude_dirs: leave out every subfolder, also ones made later


def path_key(path):
    return os.path.normcase(os.path.abspath(path))


def display_path(path):
    """Recover on-disk spelling of a Windows path without changing identity."""
    p = Path(path)
    if os.name == "nt":
        try:
            actual = p.resolve(strict=True)
            if path_key(actual) == path_key(p):
                return actual
        except (OSError, RuntimeError):
            pass
    return p


def reparse(path):
    s = path.lstat()
    return stat.S_ISLNK(s.st_mode) or bool(getattr(s, "st_file_attributes", 0) & 0x400)


def signature(s):
    return json.dumps([s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns])


def file_day(mtime_ns):
    """A file's modification date (local time) as YYYY-MM-DD."""
    try:
        return datetime.fromtimestamp(mtime_ns / 1e9).date().isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def temporary(name):
    n = name.lower()
    return n.startswith(("~$", ".~", ".#")) or n.endswith((".tmp", ".temp", ".part", ".crdownload", ".download", ".swp")) or n in ("desktop.ini", "thumbs.db")


class Inbox:
    def __init__(self, archive, *, clock=time.time):
        self.archive, self.clock = archive, clock
        self._missing_since = None        # path key -> clock when a watched file was first seen gone;
                                          # kept in settings so closing the program does not restart the wait
        self.lock = threading.Lock()
        self.cancel = threading.Event()

    def _excluded(self, path):
        resolved = path.resolve()
        return resolved.is_relative_to(self.archive.directory) or resolved.is_relative_to(CODE_ROOT)

    @staticmethod
    def _program_folder(path):
        return (path / 'PACKAGE_MANIFEST.json').is_file() and (path / 'launch.py').is_file()

    def validate_root(self, path):
        p = Path(os.path.abspath(Path(path).expanduser()))
        if not p.is_dir():
            raise ArchiveError("invalid_directory", p)
        # Reject an aliased root, including a symlink/junction in any parent.
        if self._excluded(p) or any(reparse(q) for q in (p, *p.parents)):
            raise ArchiveError("watch_excluded", p)
        if (p / DB_NAME).exists() or self._program_folder(p):
            raise ArchiveError("watch_excluded", p)
        return display_path(p)

    @staticmethod
    def exclusion(root, rules):
        """A test for paths a watched folder should skip: chosen subfolders (relative, any depth) and file types.
        The subfolder "*" (ALL_SUBFOLDERS) means only files lying directly in the folder are collected,
        including subfolders created later."""
        rules = rules or {}
        base = path_key(root)
        named = [d for d in rules.get("exclude_dirs", []) if d != ALL_SUBFOLDERS]
        top_only = ALL_SUBFOLDERS in rules.get("exclude_dirs", [])
        dirs = {path_key(os.path.join(base, d)) for d in named}
        exts = {e.lower() for e in rules.get("exclude_exts", [])}

        def skip(path, is_dir=False):
            key = path_key(path)
            if top_only and key != base and (is_dir or os.path.dirname(key) != base):
                return True
            if any(key == d or key.startswith(d + os.sep) for d in dirs):
                return True
            return not is_dir and os.path.splitext(key)[1].lower() in exts
        skip.active = bool(dirs or exts or top_only)
        return skip

    def walk(self, root, rules=None):
        """Return stat-only inventory and explicit errors; never follow reparse points."""
        root = self.validate_root(root)
        skip = self.exclusion(root, rules)
        files, errors = {}, []
        stack = [root]
        while stack:
            if self.cancel.is_set():
                raise ArchiveError("scan_cancelled")
            folder = stack.pop()
            try:
                if self._excluded(folder) or reparse(folder) or (folder / DB_NAME).exists() or self._program_folder(folder):
                    continue
                with os.scandir(folder) as entries:
                    for entry in entries:
                        p = Path(entry.path)
                        try:
                            if temporary(entry.name) or reparse(p):
                                continue
                            if entry.is_dir(follow_symlinks=False):
                                if entry.name not in (".git", "__pycache__") and not skip(p, True):
                                    stack.append(p)
                            elif entry.is_file(follow_symlinks=False) and not self._excluded(p) and not skip(p):
                                # Windows DirEntry.stat() caches metadata and sets
                                # st_dev/st_ino to zero. Use a fresh path stat, as
                                # fingerprint/_accept do, so identity is comparable.
                                current = p.stat(follow_symlinks=False)
                                if not stat.S_ISREG(current.st_mode):
                                    continue
                                files[path_key(p)] = (str(p), signature(current))
                                if len(files) >= MAX_FILES:
                                    errors.append("scan_limit: " + str(MAX_FILES))
                                    return files, errors
                        except OSError as e:
                            errors.append(f"{p}: {e}")
            except OSError as e:
                errors.append(f"{folder}: {e}")
        return files, errors

    def walk_folders(self, root, rules=None):
        """Folder-card mode: the watched folder's first-level subfolders, each with the signature of the names inside
        (store.folder_fingerprint). Loose files in the watched folder are not collected. Never follows junctions."""
        root = self.validate_root(root)
        skip = self.exclusion(root, rules)
        found, errors = {}, []
        try:
            with os.scandir(root) as it:
                entries = sorted(it, key=lambda e: e.name.casefold())
        except OSError as e:
            return {}, [f"{root}: {e}"]
        for entry in entries:
            if self.cancel.is_set():
                raise ArchiveError("scan_cancelled")
            p = Path(entry.path)
            try:
                if (not entry.is_dir(follow_symlinks=False) or temporary(entry.name) or reparse(p)
                        or entry.name in (".git", "__pycache__") or skip(p, True) or self._excluded(p)
                        or (p / DB_NAME).exists() or self._program_folder(p)):
                    continue
                found[path_key(p)] = (str(p), folder_fingerprint(p)["sha256"])
            except (OSError, ArchiveError) as e:
                errors.append(f"{p}: {getattr(e, 'code', e)}")
            if len(found) >= MAX_FILES:
                errors.append("scan_limit: " + str(MAX_FILES))
                break
        return found, errors

    def preview(self, path):
        """What watching a folder would collect, plus its layout for choosing what to leave out:
        "layout" counts files per (subfolder, file type), so the window can show the folder tree and
        work out how many files remain for any choice without asking again."""
        p = self.validate_root(path)
        files, errors = self.walk(p)
        layout = {}
        for full, sig in files.values():
            rel = os.path.relpath(os.path.dirname(full), p)
            rel = "" if rel == "." else rel.replace(os.sep, "/")
            ext = os.path.splitext(full)[1].lower()
            day = file_day(json.loads(sig)[3]) or ""
            layout[(rel, ext, day)] = layout.get((rel, ext, day), 0) + 1
        listed = []
        for full, sig in files.values():
            if len(listed) >= MAX_PREVIEW_FILES:
                break
            rel = os.path.relpath(full, p).replace(os.sep, "/")
            listed.append({"rel": rel, "day": file_day(json.loads(sig)[3]) or ""})
        listed.sort(key=lambda x: x["rel"].lower())
        mine = path_key(p)
        nested = [r["path"] for r in self.roots()
                  if r["path"] != mine and (r["path"].startswith(mine + os.sep) or mine.startswith(r["path"].rstrip(os.sep) + os.sep))]
        return {"path": str(p), "count": len(files), "sample": [v[0] for v in list(files.values())[:8]], "errors": errors,
                "layout": [{"dir": d, "ext": e, "day": day, "count": n} for (d, e, day), n in sorted(layout.items())][:20000],
                "overlaps": nested, "files": listed, "files_complete": len(files) <= MAX_PREVIEW_FILES}

    @staticmethod
    def clean_rules(exclude_dirs, exclude_exts):
        """Validate what a folder should leave out. Subfolders are relative paths with "/"; types look like ".png"."""
        dirs, exts = [], []
        if not isinstance(exclude_dirs, list) or not isinstance(exclude_exts, list) or len(exclude_dirs) > 500 or len(exclude_exts) > 100:
            raise ArchiveError("invalid_request")
        for d in exclude_dirs:
            if not isinstance(d, str):
                raise ArchiveError("invalid_request")
            if d == ALL_SUBFOLDERS:
                dirs.append(d)
                continue
            parts = [x for x in d.replace("\\", "/").split("/") if x]
            if not parts or any(x in (".", "..") for x in parts) or os.path.isabs(d) or ":" in d:
                raise ArchiveError("invalid_request")
            dirs.append("/".join(parts))
        for e in exclude_exts:
            if not isinstance(e, str) or not re.fullmatch(r"\.?[\w-]{1,15}", e.strip()):
                raise ArchiveError("invalid_request")
            e = e.strip().lower()
            exts.append(e if e.startswith(".") else "." + e)
        return sorted(set(dirs)), sorted(set(exts))

    def add_root(self, path):
        p = self.validate_root(path)
        with self.archive._db() as con:
            con.execute("INSERT INTO watch_folders(id,path) VALUES (?,?) ON CONFLICT(path) DO UPDATE SET enabled=1",
                        (uuid4().hex, path_key(p)))

    def roots(self):
        with self.archive._db() as con:
            return [dict(r) for r in con.execute("SELECT * FROM watch_folders ORDER BY path")]

    def enable(self, root_id, enabled):
        with self.archive._db() as con:
            con.execute("UPDATE watch_folders SET enabled=? WHERE id=?", (int(bool(enabled)), root_id))

    def relocate_roots(self, sources, destination):
        """Rebase a root or sibling roots without re-importing cards or touching originals."""
        from .backups import snapshot
        if not isinstance(sources, dict) or not sources or not isinstance(destination, str) or not Path(destination).is_absolute():
            raise ArchiveError("invalid_directory")
        with self.lock, self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            roots = dict(con.execute("SELECT id,path FROM watch_folders"))
            if any(roots.get(i) != p or not p for i, p in sources.items()):
                raise ArchiveError("conflict")
            if len({Path(p).parent for p in sources.values()}) != 1:
                raise ArchiveError("watch_overlap")
            base = self.validate_root(destination)
            moves = {}
            for i, old in sources.items():
                target = base if len(sources) == 1 else self.validate_root(base / Path(old).name)
                key = path_key(target)
                for j, other in roots.items():
                    if (self._under(key, other) or self._under(other, key) or
                            (i != j and (self._under(old, other) or self._under(other, old)))):
                        raise ArchiveError("watch_overlap", other)
                moves[old] = target

            def mapped(path):
                p = Path(path)
                for parent in (p, *p.parents):
                    target = moves.get(path_key(parent))
                    if target:
                        return str(target / p.relative_to(parent))
                return str(p)

            # Even a manual link can collide with a watched attachment.
            links = list(con.execute("SELECT id,card_id,path,sha256 FROM attachments"))
            occupied = {path_key(a["path"]) for a in links}
            changes, cards, checked = [], set(), {}
            for a in links:
                new = mapped(a["path"])
                if new == a["path"]:
                    continue
                key = path_key(new)
                if key in occupied:
                    raise ArchiveError("already_linked", new)
                if key not in checked:
                    p = self.archive._safe_source(new)
                    try:
                        if any(reparse(q) for q in (p, *p.parents)):
                            raise ArchiveError("watch_excluded", p)
                        read = folder_fingerprint if is_folder_sha(a["sha256"]) else fingerprint
                        checked[key] = read(p)["sha256"]
                    except (OSError, ArchiveError) as exc:
                        raise ArchiveError("watch_mismatch", new) from exc
                if checked[key] != a["sha256"]:
                    raise ArchiveError("watch_mismatch", new)
                changes.append((new, a["id"]))
                cards.add(a["card_id"])

            records = list(con.execute("SELECT path_key,path FROM discovered_items"))
            known = {r[0] for r in records}
            updates = []
            for old, path in records:
                new = mapped(path)
                if new != path:
                    key = path_key(new)
                    if key in known or key in occupied:
                        raise ArchiveError("already_linked", new)
                    updates.append((key, new, old))
            if checked.keys() & known:
                raise ArchiveError("already_linked")

            folder = self.archive.directory / "backups"
            folder.mkdir(exist_ok=True)
            snapshot(self.archive.path, folder / ("before-relocate-" + uuid4().hex + ".sqlite3"))
            con.executemany("UPDATE attachments SET path=? WHERE id=?", changes)
            con.executemany("UPDATE cards SET revision=revision+1,updated_at=? WHERE id=?",
                            [(now(), cid) for cid in cards])
            con.executemany("UPDATE discovered_items SET path_key=?,path=? WHERE path_key=?", updates)
            for row in list(con.execute("SELECT DISTINCT path FROM file_versions")):
                new = mapped(row[0])
                if new != row[0]:
                    self.archive._carry_versions(con, row[0], new)
            for setting in ("namerules", "savedviews"):
                row = con.execute("SELECT value FROM settings WHERE key=?", (setting,)).fetchone()
                if row:
                    data = json.loads(row[0])
                    for entry in data:
                        obj, field = (entry, "roots") if setting == "namerules" else (entry.get("filters", {}), "folders")
                        if field in obj:
                            obj[field] = [path_key(mapped(p)) if os.path.isabs(p) else p for p in obj[field]]
                    con.execute("UPDATE settings SET value=? WHERE key=?", (json.dumps(data), setting))
            missing = self._missing_since if self._missing_since is not None else self._load_missing()
            missing = {k: v for k, v in missing.items() if mapped(k) == k}
            con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (self.MISSING_KEY, json.dumps(missing)))
            for i, old in sources.items():
                con.execute("UPDATE watch_folders SET path=?,last_scan=NULL,error='' WHERE id=?", (path_key(moves[old]), i))
            con.commit()
            self._missing_since = missing
            return len(cards)

    def remove_root(self, root_id):
        """Stop watching a folder. Cards, links and the record of seen files are kept,
        so adding the folder again later does not duplicate cards."""
        with self.archive._db() as con:
            if con.execute("DELETE FROM watch_folders WHERE id=?", (root_id,)).rowcount != 1:
                raise ArchiveError("not_found")
            con.execute("DELETE FROM settings WHERE key=?", ("watchdefaults:" + root_id,))
            con.execute("DELETE FROM settings WHERE key=?", ("watchcontent:" + root_id,))

    # ---- watched folders inside other watched folders ---------------------------
    def nesting(self):
        """{root id: {"inside": parent id or None, "contains": [child ids]}} for folders watched inside others.
        Files in the overlap are collected once, by whichever folder scans them first, so whose settings apply
        is not defined: the interface points this out and offers fold_into_parent()."""
        roots = self.roots()
        keys = {r["id"]: path_key(r["path"]).rstrip(os.sep) + os.sep for r in roots}
        out = {r["id"]: {"inside": None, "contains": []} for r in roots}
        for r in roots:
            parents = [o for o in roots if o["id"] != r["id"] and keys[r["id"]].startswith(keys[o["id"]])]
            if parents:
                parent = max(parents, key=lambda o: len(keys[o["id"]]))
                out[r["id"]]["inside"] = parent["id"]
                out[parent["id"]]["contains"].append(r["id"])
        return out

    def fold_into_parent(self, child_id):
        """Stop watching a folder that lies inside another watched folder, and keep its settings there as a
        subfolder rule (categories, tags, finishing). Returns (parent id, notes about what could not be kept).
        Cards and the record of seen files stay, so nothing is collected twice."""
        nest = self.nesting()
        if child_id not in nest:
            raise ArchiveError("not_found")
        parent_id = nest[child_id]["inside"]
        if parent_id is None:
            raise ArchiveError("invalid_request")
        roots = {r["id"]: r for r in self.roots()}
        rel = os.path.relpath(display_path(roots[child_id]["path"]),
                              display_path(roots[parent_id]["path"])).replace(os.sep, "/")
        child = self.readable(self.defaults(child_id))
        parent = self.readable(self.defaults(parent_id))
        under = lambda d, top: d == top or d.startswith(top + "/")
        fold = lambda d: os.path.normcase(d).replace(os.sep, "/")
        if any(d != "*" and under(fold(rel), fold(d)) and fold(d) != fold(rel) for d in parent["exclude_dirs"]) or "*" in parent["exclude_dirs"]:
            raise ArchiveError("fold_parent_excludes")
        notes = []
        # The parent left this subfolder out because it was watched on its own: let it in now.
        dirs = [d for d in parent["exclude_dirs"] if fold(d) != fold(rel)]
        for d in child["exclude_dirs"]:
            if d == "*":
                notes.append("top_only")
            else:
                dirs.append(rel + "/" + d)
        if child["exclude_exts"]:
            notes.append("exts")
        if child["group"] != parent["group"]:
            notes.append("group")
        if self.content_mode(child_id) != self.content_mode(parent_id):
            notes.append("content")
        rules = [r for r in parent["folder_rules"] if fold(r["dir"]) != fold(rel)]
        if child["categories"] or child["tags"] or child["classify"]:
            rules.append({"dir": rel, "categories": child["categories"], "tags": child["tags"], "classify": child["classify"]})
        for r in child["folder_rules"]:
            rules.append({**r, "dir": rel + "/" + r["dir"]})
        self.set_defaults(parent_id, parent["categories"], parent["classify"], parent["group"], parent["keep"], dirs, None,
                          folder_rules=rules)
        self.remove_root(child_id)
        return parent_id, notes

    # ---- how much of the files' text the search index keeps ------------------
    # full: everything (within the limits on measurement data); head: book details, contents and the
    # first pages (e-books, big reference folders); none: names and folders only.
    CONTENT_MODES = ("full", "head", "none")

    def content_mode(self, root_id):
        with self.archive._db() as con:
            row = con.execute("SELECT value FROM settings WHERE key=?", ("watchcontent:" + root_id,)).fetchone()
        return row[0] if row and row[0] in self.CONTENT_MODES else "full"

    def set_content_mode(self, root_id, mode):
        if mode not in self.CONTENT_MODES:
            raise ArchiveError("invalid_request")
        if not any(r["id"] == root_id for r in self.roots()):
            raise ArchiveError("not_found")
        with self.archive._db() as con:
            if mode == "full":
                con.execute("DELETE FROM settings WHERE key=?", ("watchcontent:" + root_id,))
            else:
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("watchcontent:" + root_id, mode))

    def content_modes(self):
        """(folder prefix, mode) for watched folders that do not keep everything; the deepest folder first."""
        with self.archive._db() as con:
            modes = {r[0][len("watchcontent:"):]: r[1] for r in con.execute("SELECT key, value FROM settings WHERE key LIKE 'watchcontent:%'")}
        out = [(path_key(r["path"]).rstrip(os.sep) + os.sep, modes[r["id"]]) for r in self.roots() if modes.get(r["id"]) in self.CONTENT_MODES]
        return sorted(out, key=lambda x: -len(x[0]))

    # ---- what new files from a folder start with ---------------------------
    def defaults(self, root_id, con=None):
        """{"category_ids": [...], "classify": bool, "group": one of GROUP_MODES} for new files from this folder."""
        def read(c):
            row = c.execute("SELECT value FROM settings WHERE key=?", ("watchdefaults:" + root_id,)).fetchone()
            try:
                value = json.loads(row[0]) if row else {}
            except ValueError:
                value = {}
            alive = {r[0] for r in c.execute("SELECT id FROM categories")}
            alive_tags = {r[0] for r in c.execute("SELECT id FROM tags")}
            keep_ids = lambda ids, pool: [i for i in (ids if isinstance(ids, list) else []) if isinstance(i, str) and i in pool]
            group = value.get("group") if value.get("group") in GROUP_MODES else "file"
            rules = []
            for rule in value.get("folder_rules", []) if isinstance(value.get("folder_rules"), list) else []:
                if isinstance(rule, dict) and isinstance(rule.get("dir"), str):
                    rules.append({"dir": rule["dir"], "category_ids": keep_ids(rule.get("category_ids"), alive),
                                  "tag_ids": keep_ids(rule.get("tag_ids"), alive_tags), "classify": bool(rule.get("classify"))})
            return {"category_ids": keep_ids(value.get("category_ids"), alive), "tag_ids": keep_ids(value.get("tag_ids"), alive_tags),
                    "classify": bool(value.get("classify")), "group": group, "keep": bool(value.get("keep")),
                    "exclude_dirs": [d for d in value.get("exclude_dirs", []) if isinstance(d, str)],
                    "exclude_exts": [e for e in value.get("exclude_exts", []) if isinstance(e, str)],
                    "folder_rules": rules}
        if con is not None:
            return read(con)
        with self.archive._db() as c:
            return read(c)

    def set_defaults(self, root_id, category_names, classify, group="file", keep=False, exclude_dirs=None, exclude_exts=None,
                     tags=None, folder_rules=None):
        """Categories and tags are stored by id, so renaming one later keeps the folder's default.
        Exclusions, tags and folder rules left as None keep what was set before.
        folder_rules: [{"dir": "W37/buck", "categories": [...names], "tags": [{"name", "group"}], "classify": bool}]"""
        from .store import normalize_categories, normalize_tags
        names = normalize_categories(category_names)
        if group not in GROUP_MODES:
            raise ArchiveError("invalid_request")
        clean_tags = None if tags is None else normalize_tags(tags)
        clean_rules = None
        if folder_rules is not None:
            if not isinstance(folder_rules, list) or len(folder_rules) > 200:
                raise ArchiveError("invalid_request")
            clean_rules, seen = [], set()
            for rule in folder_rules:
                if not isinstance(rule, dict):
                    raise ArchiveError("invalid_request")
                rel = self.clean_rules([rule.get("dir")], [])[0][0]
                if os.path.normcase(rel) in seen:
                    raise ArchiveError("invalid_request")
                seen.add(os.path.normcase(rel))
                clean_rules.append((rel, normalize_categories(rule.get("categories", [])), normalize_tags(rule.get("tags", [])),
                                    bool(rule.get("classify"))))
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if not con.execute("SELECT 1 FROM watch_folders WHERE id=?", (root_id,)).fetchone():
                raise ArchiveError("not_found")
            before = self.defaults(root_id, con)
            dirs, exts = self.clean_rules(before["exclude_dirs"] if exclude_dirs is None else exclude_dirs,
                                          before["exclude_exts"] if exclude_exts is None else exclude_exts)
            stamp = now()
            ids = [self.archive._category_id(con, n, stamp) for n in names]
            tag_ids = before["tag_ids"] if clean_tags is None else [self.archive._tag_id(con, x["name"], x["group"], stamp) for x in clean_tags]
            rules = before["folder_rules"] if clean_rules is None else [
                {"dir": rel, "category_ids": [self.archive._category_id(con, n, stamp) for n in cats],
                 "tag_ids": [self.archive._tag_id(con, x["name"], x["group"], stamp) for x in tg], "classify": cl}
                for rel, cats, tg, cl in clean_rules]
            con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("watchdefaults:" + root_id,
                        json.dumps({"category_ids": ids, "tag_ids": tag_ids, "classify": bool(classify), "group": group, "keep": bool(keep),
                                    "exclude_dirs": dirs, "exclude_exts": exts, "folder_rules": rules})))

    def _names(self):
        with self.archive._db() as con:
            cats = {r[0]: r[1] for r in con.execute("SELECT id,name FROM categories")}
            tags = {r[0]: {"name": r[1], "group": r[2]} for r in con.execute("SELECT id,name,group_name FROM tags")}
        return cats, tags

    def readable(self, preset):
        """A folder's defaults with names instead of ids, as the interface shows them."""
        cats, tags = self._names()
        return {"categories": [cats[i] for i in preset["category_ids"] if i in cats],
                "tags": [tags[i] for i in preset["tag_ids"] if i in tags],
                "classify": preset["classify"], "group": preset["group"], "keep": preset["keep"],
                "exclude_dirs": preset["exclude_dirs"], "exclude_exts": preset["exclude_exts"],
                "folder_rules": [{"dir": r["dir"], "categories": [cats[i] for i in r["category_ids"] if i in cats],
                                  "tags": [tags[i] for i in r["tag_ids"] if i in tags], "classify": r["classify"]}
                                 for r in preset["folder_rules"]]}

    def set_rules(self, root_id, exclude_dirs, exclude_exts):
        d = self.readable(self.defaults(root_id))
        self.set_defaults(root_id, d["categories"], d["classify"], d["group"], d["keep"], exclude_dirs, exclude_exts)

    @staticmethod
    def rules_for(root_path, preset, file_path):
        """Category ids, tag ids and whether to classify, for a new file: the folder's own defaults plus
        every subfolder rule whose folder contains the file."""
        base = path_key(root_path).rstrip(os.sep) + os.sep
        here = path_key(os.path.dirname(file_path)) + os.sep
        cats, tags, classify = list(preset["category_ids"]), list(preset["tag_ids"]), preset["classify"]
        for rule in preset.get("folder_rules", []):
            folder = base + os.path.normcase(rule["dir"].replace("/", os.sep)) + os.sep
            if here.startswith(folder):
                cats += [c for c in rule["category_ids"] if c not in cats]
                tags += [x for x in rule["tag_ids"] if x not in tags]
                classify = classify or rule["classify"]
        return cats, tags, classify

    def apply_rules_to_existing(self, root_id):
        """Give cards already collected from each subfolder its rule's categories and tags (nothing is removed).
        Only cards whose files all sit inside that subfolder; ignored cards are left alone. Returns how many changed."""
        root = next((r for r in self.roots() if r["id"] == root_id), None)
        if root is None:
            raise ArchiveError("not_found")
        preset = self.readable(self.defaults(root_id))
        base = root["path"].rstrip(os.sep) + os.sep
        changed = 0
        for card in self.archive.list_cards(state=None):
            paths = [path_key(a["path"]) for a in card["attachments"]]
            if not paths:
                continue
            cats, tags, classify = [], [], False
            for rule in preset["folder_rules"]:
                folder = base + os.path.normcase(rule["dir"].replace("/", os.sep)) + os.sep
                if all(x.startswith(folder) for x in paths):
                    cats += rule["categories"]; tags += rule["tags"]; classify = classify or rule["classify"]
            if not (cats or tags or classify):
                continue
            from .store import norm
            new_cats = [c for c in cats if norm(c) not in {norm(x) for x in card["categories"]}]
            have = {(norm(x["group"]), norm(x["name"])) for x in card["tags"]}
            new_tags = [x for x in tags if (norm(x["group"]), norm(x["name"])) not in have]
            to_classify = classify and card["organize_state"] == "unclassified"
            if not (new_cats or new_tags or to_classify):
                continue
            data = {"title": card["title"], "summary": card["summary"], "notes": card["notes"],
                    "content_date": card["content_date"] or "", "tags": (card["tags"] + new_tags)[:100],
                    "categories": list(dict.fromkeys(card["categories"] + new_cats))[:30],
                    "attachments": [{"id": a["id"]} for a in card["attachments"]]}
            if to_classify:
                data["organize_state"] = "classified"
            try:
                self.archive.save(data, card["id"], card["revision"])
                changed += 1
            except ArchiveError:
                continue
        return changed

    def retag_existing(self, root_id, before, classify=False):
        """After a folder's defaults or subfolder rules change: cards already collected from it lose the categories and
        tags the old settings gave them and get the new ones (1.9.10). `before` is defaults() from before the change.
        Only cards whose files all sit in this folder; ignored cards are left alone; what the old and new settings both
        give stays. A name the user also added by hand goes too if the old settings gave it. classify: a card the new
        subfolder rules mark as classified leaves the inbox. Returns how many cards changed."""
        from .store import norm
        root = next((r for r in self.roots() if r["id"] == root_id), None)
        if root is None:
            raise ArchiveError("not_found")
        after = self.defaults(root_id)
        cat_names, tag_names = self._names()
        base = path_key(root["path"]).rstrip(os.sep) + os.sep
        tag_key = lambda x: (norm(x["group"]), norm(x["name"]))

        def given(preset, paths):
            """Category ids, tag ids and classify that the settings give every one of these files."""
            sets = [self.rules_for(root["path"], preset, p) for p in paths]
            cats = set.intersection(*(set(c) for c, _, _ in sets))
            tags = set.intersection(*(set(t) for _, t, _ in sets))
            return cats, tags, all(k for _, _, k in sets)

        changed = 0
        for card in self.archive.list_cards(state=None):
            if card["organize_state"] == "ignored":
                continue
            paths = [a["path"] for a in card["attachments"]]
            if not paths or not all(path_key(p).startswith(base) for p in paths):
                continue
            old_c, old_t, _ = given(before, paths)
            new_c, new_t, new_k = given(after, paths)
            drop_c = {norm(cat_names[i]) for i in old_c - new_c if i in cat_names}
            drop_t = {tag_key(tag_names[i]) for i in old_t - new_t if i in tag_names}
            cats = [c for c in card["categories"] if norm(c) not in drop_c]
            tags = [x for x in card["tags"] if tag_key(x) not in drop_t]
            have_c, have_t = {norm(c) for c in cats}, {tag_key(x) for x in tags}
            cats += [cat_names[i] for i in after["category_ids"] + [i for r in after["folder_rules"] for i in r["category_ids"]]
                     if i in new_c and i in cat_names and norm(cat_names[i]) not in have_c and not have_c.add(norm(cat_names[i]))]
            tags += [tag_names[i] for i in after["tag_ids"] + [i for r in after["folder_rules"] for i in r["tag_ids"]]
                     if i in new_t and i in tag_names and tag_key(tag_names[i]) not in have_t and not have_t.add(tag_key(tag_names[i]))]
            to_classify = classify and new_k and card["organize_state"] == "unclassified"
            if cats == card["categories"] and tags == card["tags"] and not to_classify:
                continue
            data = {"title": card["title"], "summary": card["summary"], "notes": card["notes"],
                    "content_date": card["content_date"] or "", "tags": tags[:100], "categories": cats[:30],
                    "attachments": [{"id": a["id"]} for a in card["attachments"]]}
            if to_classify:
                data["organize_state"] = "classified"
            try:
                self.archive.save(data, card["id"], card["revision"])
                changed += 1
            except ArchiveError:
                continue
        return changed

    def excluded_inbox_cards(self, root_id):
        """Inbox cards whose files all sit where this folder now leaves out."""
        root = next((r for r in self.roots() if r["id"] == root_id), None)
        if root is None:
            raise ArchiveError("not_found")
        skip = self.exclusion(root["path"], self.defaults(root_id))
        if not skip.active:
            return []
        out = []
        for card in self.archive.list_cards(state="unclassified"):
            paths = [a["path"] for a in card["attachments"]]
            if paths and all(path_key(x).startswith(root["path"].rstrip(os.sep) + os.sep) and skip(x) for x in paths):
                out.append(card)
        return out

    def prune(self, root_id):
        """Remove inbox cards from left-out places, and forget those files were seen,
        so including the place again later collects them afresh."""
        removed = 0
        for card in self.excluded_inbox_cards(root_id):
            try:
                self.archive.delete(card["id"], card["revision"])
            except ArchiveError:
                continue
            removed += 1
            with self.archive._db() as con:
                for a in card["attachments"]:
                    con.execute("DELETE FROM discovered_items WHERE path_key=? AND card_id IS NULL", (path_key(a["path"]),))
        return removed

    def pending(self, active_only=False):
        with self.archive._db() as con:
            paths = [r[0] for r in con.execute("SELECT path FROM discovered_items WHERE disposition='pending'")]
            if not active_only:
                return len(paths)
            roots = [Path(r[0]) for r in con.execute("SELECT path FROM watch_folders WHERE enabled=1")]
            return sum(any(Path(p).is_relative_to(root) for root in roots) for p in paths)

    def status(self, path):
        with self.archive._db() as con:
            row = con.execute("SELECT source_state FROM discovered_items WHERE path_key=?", (path_key(path),)).fetchone()
            return row[0] if row else None

    def suppressed(self):
        with self.archive._db() as con:
            return [dict(r) for r in con.execute("SELECT * FROM discovered_items WHERE disposition='ignored' AND card_id IS NULL ORDER BY path")]

    def restore_suppressed(self, key):
        with self.archive._db() as con:
            con.execute("UPDATE discovered_items SET disposition='pending',stable_since=?,source_state='pending' WHERE path_key=? AND card_id IS NULL",
                        (self.clock(), key))

    def skip_existing(self, root, rules, before, files=None):
        """When a folder is added: record files last changed before a moment (a timestamp) as already seen,
        so only newer files become cards. They are listed as "old files left out" and can be collected later.
        `files`: the result of walk(root, rules) when the caller already has it (one walk for both skips)."""
        if files is None:
            files, _ = self.walk(root, rules)
        skipped = 0
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            for key, (path, sig) in files.items():
                if json.loads(sig)[3] / 1e9 >= before:
                    continue
                cur = con.execute("INSERT OR IGNORE INTO discovered_items(path_key,path,signature,stable_since,first_seen,last_seen,disposition) VALUES (?,?,?,?,?,?,'old')",
                                  (key, path, sig, self.clock(), now(), now()))
                skipped += cur.rowcount
        return skipped

    def skip_files(self, root, rels, rules=None, files=None):
        """When a folder is added: leave these files (relative paths with "/") out for now, like old files.
        `files`: the result of walk(root, rules) when the caller already has it."""
        wanted = {os.path.normcase(r.replace("/", os.sep)) for r in rels}
        if not wanted:
            return 0
        root = self.validate_root(root)
        if files is None:
            files, _ = self.walk(root, rules)
        n = 0
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            for key, (path, sig) in files.items():
                if os.path.normcase(os.path.relpath(path, root)) in wanted:
                    cur = con.execute("INSERT OR IGNORE INTO discovered_items(path_key,path,signature,stable_since,first_seen,last_seen,disposition) VALUES (?,?,?,?,?,?,'old')",
                                      (key, path, sig, self.clock(), now(), now()))
                    n += cur.rowcount
        return n

    def old_files(self, limit=3000):
        with self.archive._db() as con:
            rows = con.execute("SELECT path_key,path FROM discovered_items WHERE disposition='old' AND card_id IS NULL AND source_state<>'missing' ORDER BY path").fetchall()
        return [dict(r) for r in rows[:limit]], len(rows)

    @staticmethod
    def _under(key, folder_key):
        return folder_key is None or key == folder_key or key.startswith(folder_key.rstrip(os.sep) + os.sep)

    def suppressed_under(self, folder):
        """How many skipped files sit in this folder or below it."""
        fk = path_key(folder)
        return sum(self._under(s["path_key"], fk) for s in self.suppressed())

    def restore_under(self, folder=None, which="ignored"):
        """Collect again every skipped file in a folder (and below), or all of them. Returns how many.
        which: "ignored" (cards deleted earlier) or "old" (left out when the folder was added)."""
        if which not in ("ignored", "old"):
            raise ArchiveError("invalid_request")
        fk = None if folder is None else path_key(folder)
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            keys = [r[0] for r in con.execute("SELECT path_key FROM discovered_items WHERE disposition=? AND card_id IS NULL", (which,))
                    if self._under(r[0], fk)]
            stamp = self.clock()
            for key in keys:
                con.execute("UPDATE discovered_items SET disposition='pending',stable_since=?,source_state='pending' WHERE path_key=?", (stamp, key))
        return len(keys)

    def restore_paths(self, paths):
        """Collect these files again (used when cards are deleted but their files should come back)."""
        for p in paths:
            self.restore_suppressed(path_key(p))

    def _observe(self, key, path, sig, timestamp):
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT * FROM discovered_items WHERE path_key=?", (key,)).fetchone()
            if row is None:
                con.execute("INSERT INTO discovered_items(path_key,path,signature,stable_since,first_seen,last_seen) VALUES (?,?,?,?,?,?)",
                            (key, path, sig, timestamp, now(), now()))
                return None
            changed = row['signature'] != sig
            # Missing/unreadable paths must be retried even when the metadata matches.
            state = 'pending' if changed else row['source_state']
            con.execute("UPDATE discovered_items SET signature=?,stable_since=?,last_seen=?,source_state=? WHERE path_key=?",
                        (sig, timestamp if changed else row['stable_since'], now(), state, key))
            if row['disposition'] == 'ignored':
                return None
            if row['disposition'] == 'old':
                # Left out when the folder was added; a later edit makes it new work, so it is collected then.
                if changed:
                    con.execute("UPDATE discovered_items SET disposition='pending' WHERE path_key=?", (key,))
                return None
            if changed or timestamp - row['stable_since'] < STABLE_SECONDS:
                return None
            if row['disposition'] == 'tracked' and state == 'ok':
                return None
            # 'changed' (left by versions before 1.6.9, which did not follow edits) falls through once,
            # so the card takes the current version.
            return dict(row)

    @staticmethod
    def _group_folder(root, path, mode):
        """The folder whose files share one card under this mode, or None for a card of its own."""
        if mode not in ("top", "parent"):
            return None
        base, p = Path(root['path']), Path(path)
        try:
            rel = p.relative_to(base)
        except ValueError:                     # same folder spelled with other letter case (Windows)
            if not path_key(p).startswith(path_key(base).rstrip(os.sep) + os.sep):
                return None
            rel = Path(str(p)[len(str(base)):].lstrip("\\/"))
        if len(rel.parts) < 2:
            return None                        # directly in the watched folder: one card per file
        return base / rel.parts[0] if mode == "top" else p.parent

    @staticmethod
    def _group_card(con, folder, preset):
        """The card that already collects files from this folder, if new files may still join it:
        it must hold only discovered files from that folder, be in the inbox (or the folder sends
        files straight to the wall), and have room. A card the person already organised is left alone."""
        prefix = path_key(folder).rstrip(os.sep) + os.sep
        candidates = {}
        # path_key is the primary key and begins with the folder: a range read, not every file ever seen (1.9.8)
        upper = prefix[:-1] + chr(ord(prefix[-1]) + 1)
        for row in con.execute("SELECT card_id, path FROM discovered_items WHERE path_key>=? AND path_key<? "
                               "AND card_id IS NOT NULL AND disposition='tracked'", (prefix, upper)):
            if path_key(row['path']).startswith(prefix):
                candidates.setdefault(row['card_id'], 0)
        best = None
        for cid in candidates:
            card = con.execute("SELECT organize_state, created_at FROM cards WHERE id=?", (cid,)).fetchone()
            if card is None or card['organize_state'] == 'ignored':
                continue
            if card['organize_state'] == 'classified' and not preset['classify']:
                continue
            paths = [r['path'] for r in con.execute("SELECT path FROM attachments WHERE card_id=?", (cid,))]
            if len(paths) >= MAX_GROUP_FILES or any(not path_key(x).startswith(prefix) for x in paths):
                continue
            if best is None or card['created_at'] > best[1]:
                best = (cid, card['created_at'])
        return best[0] if best else None

    def _accept(self, key, path, sig, root=None):
        """Returns "added", "joined" (added to a folder's card), "relocated", "updated" (a linked file
        was saved over with new content: its card takes the new version) or None."""
        # Do not follow a path that was replaced with a junction after enumeration.
        p = Path(path)
        if self._excluded(p) or any(reparse(q) for q in (p, *p.parents)):
            raise ArchiveError("watch_excluded", p)
        fp = fingerprint(p)
        if signature(p.stat()) != sig or fp['size'] != json.loads(sig)[2] or fp['mtime_ns'] != json.loads(sig)[3]:
            raise ArchiveError("file_unstable", p)
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            item = con.execute("SELECT * FROM discovered_items WHERE path_key=?", (key,)).fetchone()
            if item is None or item['disposition'] in ('ignored', 'old') or item['signature'] != sig:
                return None
            # Check current attachments inside this transaction, so a concurrent manual
            # save or relink does not create another auto-discovered card.
            # Same file name first (indexed), then the exact path test: reading every attachment for every new
            # file made adding a large folder take time growing with the square of its size (1.9.8).
            matches = [dict(a) for a in con.execute("SELECT * FROM attachments WHERE name=? COLLATE NOCASE", (os.path.basename(path),))
                       if path_key(a['path']) == key]
            if matches:
                cid = matches[0]['card_id']
                stale = [a for a in matches if a['sha256'] != fp['sha256']]
                result = None
                if stale:
                    # Files in a watched folder are expected to be edited and saved again: the card simply
                    # follows the new version (saved copies keep the old one). Cover and text index follow
                    # the file's size and time, so they refresh by themselves.
                    for a in stale:
                        con.execute("UPDATE attachments SET sha256=?,size=?,mtime_ns=? WHERE id=?",
                                    (fp['sha256'], fp['size'], fp['mtime_ns'], a['id']))
                    for owner in {a['card_id'] for a in stale}:
                        con.execute("UPDATE cards SET revision=revision+1, updated_at=? WHERE id=?", (now(), owner))
                        self.archive._mark_summary_stale(con, owner)
                    result = 'updated'
                state = 'ok'
                disposition = 'tracked'
                card = self.archive._card(con, cid)
                if card['organize_state'] == 'ignored':
                    disposition = 'ignored'
            else:
                # A linked file whose original is gone and whose content is identical has moved here:
                # follow it instead of making a second card. Only when exactly one link fits.
                moved = [dict(a) for a in con.execute("SELECT * FROM attachments WHERE sha256=? AND size=?", (fp['sha256'], fp['size']))
                         if not os.path.exists(a['path'])]
                if len(moved) == 1:
                    a = moved[0]
                    cid = a['card_id']
                    con.execute("UPDATE attachments SET path=?,name=?,mtime_ns=? WHERE id=?", (fp['path'], fp['name'], fp['mtime_ns'], a['id']))
                    self.archive._carry_versions(con, a['path'], fp['path'])
                    con.execute("UPDATE cards SET revision=revision+1 WHERE id=?", (cid,))
                    state, result = 'ok', 'relocated'
                    disposition = 'ignored' if self.archive._card(con, cid)['organize_state'] == 'ignored' else 'tracked'
                else:
                    aid, stamp = uuid4().hex, now()
                    preset = self.defaults(root['id'], con) if root else {"category_ids": [], "tag_ids": [], "classify": False, "group": "file", "keep": False, "folder_rules": []}
                    folder = self._group_folder(root, fp['path'], preset['group']) if root else None
                    cid = self._group_card(con, folder, preset) if folder else None
                    named = NameRules.for_file(NameRules(self.archive).active(con), fp['path'],
                                               [dict(r) for r in con.execute("SELECT id,path FROM watch_folders")])
                    if cid:
                        con.execute("INSERT INTO attachments VALUES (?,?,?,?,?,?,?)",
                                    (aid, cid, fp['path'], fp['name'], fp['sha256'], fp['size'], fp['mtime_ns']))
                        # A file-name rule that matches a file joining a folder card adds to that card too.
                        for category_id in named[0]:
                            con.execute("INSERT OR IGNORE INTO card_categories VALUES (?,?,(SELECT coalesce(max(position),-1)+1 FROM card_categories WHERE card_id=?))", (cid, category_id, cid))
                        for tag_id in named[1]:
                            con.execute("INSERT OR IGNORE INTO card_tags VALUES (?,?,(SELECT coalesce(max(position),-1)+1 FROM card_tags WHERE card_id=?))", (cid, tag_id, cid))
                        con.execute("UPDATE cards SET revision=revision+1,updated_at=? WHERE id=?", (stamp, cid))
                        state, disposition, result = 'ok', 'tracked', 'joined'
                    else:
                        cid = uuid4().hex
                        cats, tags, classify = self.rules_for(root['path'], preset, fp['path']) if root else ([], [], False)
                        # File-name rules come on top of the folder's own defaults (nothing is replaced).
                        cats += [c for c in named[0] if c not in cats]
                        tags += [x for x in named[1] if x not in tags]
                        classify = classify or named[2]
                        # The file's date starts as the card's content date, so the inbox can be sorted and
                        # filtered by when files were made. It can be changed like any other field.
                        day = file_day(fp['mtime_ns'])
                        con.execute("INSERT INTO cards(id,title,summary,notes,content_date,created_at,updated_at,organize_state,keep_copies) VALUES (?,?,'','',?,?,?,?,?)",
                                    (cid, folder.name if folder else fp['name'], day, stamp, stamp, 'classified' if classify else 'unclassified', int(preset['keep'])))
                        con.execute("INSERT INTO attachments VALUES (?,?,?,?,?,?,?)",
                                    (aid, cid, fp['path'], fp['name'], fp['sha256'], fp['size'], fp['mtime_ns']))
                        for position, category_id in enumerate(cats):
                            con.execute("INSERT OR IGNORE INTO card_categories VALUES (?,?,?)", (cid, category_id, position))
                        for position, tag_id in enumerate(tags):
                            con.execute("INSERT OR IGNORE INTO card_tags VALUES (?,?,?)", (cid, tag_id, position))
                        state, disposition, result = 'ok', 'tracked', 'added'
            con.execute("UPDATE discovered_items SET card_id=?,disposition=?,source_state=? WHERE path_key=?", (cid, disposition, state, key))
            return result

    def _accept_folder(self, key, path, sig, root):
        """Folder-card mode: make (or update) the card that links this subfolder. Returns "added", "updated" or None."""
        p = Path(path)
        if self._excluded(p) or any(reparse(q) for q in (p, *p.parents)):
            raise ArchiveError("watch_excluded", p)
        fp = folder_fingerprint(p)
        if fp["sha256"] != sig:
            raise ArchiveError("file_unstable", p)              # names changed again since the walk: next pass
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            item = con.execute("SELECT * FROM discovered_items WHERE path_key=?", (key,)).fetchone()
            if item is None or item['disposition'] in ('ignored', 'old') or item['signature'] != sig:
                return None
            matches = [dict(a) for a in con.execute("SELECT * FROM attachments WHERE name=? COLLATE NOCASE", (fp['name'],))
                       if path_key(a['path']) == key and is_folder_sha(a['sha256'])]
            if matches:
                cid, result = matches[0]['card_id'], None
                stale = [a for a in matches if a['sha256'] != fp['sha256']]
                for a in stale:            # files added or removed inside: the names for search follow
                    con.execute("UPDATE attachments SET sha256=?,size=?,mtime_ns=? WHERE id=?", (fp['sha256'], fp['size'], fp['mtime_ns'], a['id']))
                for owner in {a['card_id'] for a in stale}:
                    con.execute("UPDATE cards SET revision=revision+1 WHERE id=?", (owner,))
                if stale:
                    result = 'updated'
                disposition = 'ignored' if self.archive._card(con, cid)['organize_state'] == 'ignored' else 'tracked'
            else:
                cid, aid, stamp = uuid4().hex, uuid4().hex, now()
                preset = self.defaults(root['id'], con)
                cats, tags, classify = self.rules_for(root['path'], preset, fp['path'])
                named = NameRules.for_file(NameRules(self.archive).active(con), fp['path'],
                                           [dict(r) for r in con.execute("SELECT id,path FROM watch_folders")])
                cats += [c for c in named[0] if c not in cats]
                tags += [x for x in named[1] if x not in tags]
                classify = classify or named[2]
                con.execute("INSERT INTO cards(id,title,summary,notes,content_date,created_at,updated_at,organize_state,keep_copies) VALUES (?,?,'','',?,?,?,?,0)",
                            (cid, fp['name'], file_day(fp['mtime_ns']), stamp, stamp, 'classified' if classify else 'unclassified'))
                con.execute("INSERT INTO attachments VALUES (?,?,?,?,?,?,?)",
                            (aid, cid, fp['path'], fp['name'], fp['sha256'], fp['size'], fp['mtime_ns']))
                for position, category_id in enumerate(cats):
                    con.execute("INSERT OR IGNORE INTO card_categories VALUES (?,?,?)", (cid, category_id, position))
                for position, tag_id in enumerate(tags):
                    con.execute("INSERT OR IGNORE INTO card_tags VALUES (?,?,?)", (cid, tag_id, position))
                result, disposition = 'added', 'tracked'
            con.execute("UPDATE discovered_items SET card_id=?,disposition=?,source_state='ok' WHERE path_key=?", (cid, disposition, key))
            return result

    def backfill_dates(self):
        """Once per archive (1.3.1): inbox cards made by earlier scans had no date. Give each the date of its
        newest file, the same as new scans do now, so the inbox can be sorted and filtered by date."""
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if con.execute("SELECT 1 FROM settings WHERE key='backfill:file-dates'").fetchone():
                return 0
            rows = con.execute("""SELECT c.id, max(a.mtime_ns) FROM cards c JOIN attachments a ON a.card_id=c.id
                                   WHERE c.organize_state='unclassified' AND (c.content_date IS NULL OR c.content_date='')
                                     AND c.id IN (SELECT card_id FROM discovered_items WHERE card_id IS NOT NULL)
                                   GROUP BY c.id""").fetchall()
            n = 0
            for cid, mtime in rows:
                day = file_day(mtime) if mtime else None
                if day:
                    con.execute("UPDATE cards SET content_date=?, revision=revision+1 WHERE id=?", (day, cid))
                    n += 1
            con.execute("INSERT OR REPLACE INTO settings VALUES ('backfill:file-dates', ?)", (now(),))
            return n

    MISSING_KEY = "watchmissing"

    def _load_missing(self):
        try:
            with self.archive._db() as con:
                row = con.execute("SELECT value FROM settings WHERE key=?", (self.MISSING_KEY,)).fetchone()
            data = json.loads(row[0]) if row else {}
            return {str(k): float(v) for k, v in data.items()} if isinstance(data, dict) else {}
        except (ValueError, TypeError, ArchiveError, sqlite3.Error):
            return {}

    def _save_missing(self):
        try:
            with self.archive._db() as con:
                if self._missing_since:
                    con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (self.MISSING_KEY, json.dumps(self._missing_since)))
                else:
                    con.execute("DELETE FROM settings WHERE key=?", (self.MISSING_KEY,))
        except (ArchiveError, sqlite3.Error):
            pass

    def forget_deleted(self, keys):
        """Files deleted from a watched folder: cards nobody has written on follow them.
        A card whose files are all gone moves to "recently deleted" (kept 30 days, can be put back),
        whether it was still in the inbox or already organized. An inbox card that still has other
        files loses only the deleted ones (organized by hand or by a rule alike: the trash can give
        them back). Cards with a summary or notes, cards that keep copies and ignored cards stay,
        with their missing links, because they hold the user's own writing. The files are
        forgotten, so if they come back they are collected again as new."""
        keys = set(keys)
        if not keys:
            return 0
        changed = 0
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            rows, keylist = [], sorted(keys)
            for start in range(0, len(keylist), 500):           # a whole deleted folder can be many files
                part = keylist[start:start + 500]
                rows += con.execute(f"SELECT path_key, card_id FROM discovered_items WHERE path_key IN ({','.join('?' * len(part))})",
                                    tuple(part)).fetchall()
            by_card = {}
            for r in rows:
                if r['card_id']:
                    by_card.setdefault(r['card_id'], set()).add(r['path_key'])
                else:
                    con.execute("DELETE FROM discovered_items WHERE path_key=? AND disposition IN ('pending','old')", (r['path_key'],))
            for cid, missing in by_card.items():
                card = con.execute("SELECT * FROM cards WHERE id=?", (cid,)).fetchone()
                if (card is None or card['organize_state'] not in ('unclassified', 'classified') or card['keep_copies']
                        or (card['summary'] or '').strip() or (card['notes'] or '').strip()):
                    continue
                attachments = con.execute("SELECT id,path,name FROM attachments WHERE card_id=?", (cid,)).fetchall()
                dead = [a for a in attachments if path_key(a['path']) in missing and not os.path.exists(a['path'])]
                if not dead:
                    continue
                if len(dead) == len(attachments):
                    self.archive._trash(con, self.archive._card(con, cid), "files_deleted")
                    con.execute("DELETE FROM discovered_items WHERE card_id=?", (cid,))
                    for a in dead:
                        con.execute("DELETE FROM discovered_items WHERE path_key=?", (path_key(a['path']),))
                    self.archive._remove_card(con, cid)
                elif card['organize_state'] == 'unclassified':
                    for a in dead:
                        self.archive._remove_attachment(con, a['id'])
                        con.execute("DELETE FROM discovered_items WHERE path_key=?", (path_key(a['path']),))
                    con.execute("UPDATE cards SET revision=revision+1, updated_at=? WHERE id=?", (now(), cid))
                else:
                    continue
                changed += 1
        return changed

    def scan(self):
        try:
            self.backfill_dates()
        except Exception:
            pass                                   # never let this one-time tidy-up stop a scan
        if not self.lock.acquire(blocking=False):
            return {"added": 0, "joined": 0, "relocated": 0, "updated": 0, "errors": [], "busy": True}
        added, joined, relocated, updated, removed, errors = 0, 0, 0, 0, 0, []
        observed = set()
        try:
            for root in self.roots():
                if not root['enabled']:
                    continue
                rules = self.defaults(root['id'])
                skip = self.exclusion(root['path'], rules)
                folders_mode = rules.get('group') == 'folders'
                try:
                    files, root_errors = (self.walk_folders if folders_mode else self.walk)(root['path'], rules)
                except (ArchiveError, OSError) as e:
                    if isinstance(e, ArchiveError) and e.code == 'scan_cancelled':
                        raise
                    files, root_errors = {}, [str(e)]
                # What is already known, read once: a file whose signature has not changed and that needs no
                # work only gets its last-seen time, written for all such files in one transaction at the end.
                # Before 1.9.8 every file of every watched folder was its own write transaction every minute.
                with self.archive._db() as con:
                    known = {r['path_key']: (r['signature'], r['disposition'], r['source_state'], r['stable_since'], r['last_seen'])
                             for r in con.execute("SELECT path_key,signature,disposition,source_state,stable_since,last_seen FROM discovered_items")}
                # last_seen of an unchanged file is refreshed at most once a day (1.9.9): nothing reads it for
                # decisions (deleted files use _missing_since), and rewriting tens of thousands of rows every
                # minute only held the write lock and wore the disk.
                stale = (datetime.now(timezone.utc) - timedelta(seconds=LAST_SEEN_REFRESH)).isoformat(timespec="seconds")
                quiet, fresh = [], []
                for key, (path, sig) in files.items():
                    if self.cancel.is_set():
                        raise ArchiveError('scan_cancelled')
                    if key in observed:
                        continue
                    observed.add(key)
                    seen = known.get(key)
                    if seen is None:
                        fresh.append((key, path, sig, self.clock()))   # first sight: recorded together below
                        continue
                    if seen[0] == sig:
                        # Unchanged: exactly what _observe would conclude, without its own write.
                        if (seen[4] or "") < stale:
                            quiet.append(key)
                        if seen[1] in ('ignored', 'old') or (seen[1] == 'tracked' and seen[2] == 'ok'):
                            continue
                        if self.clock() - seen[3] < STABLE_SECONDS:
                            continue                   # still settling
                        item = True                    # stable and waiting: _accept re-reads it in its transaction
                    else:
                        item = self._observe(key, path, sig, self.clock())
                    if item is None:
                        continue
                    try:
                        outcome = (self._accept_folder if folders_mode else self._accept)(key, path, sig, root)
                        added += outcome == 'added'
                        joined += outcome == 'joined'
                        relocated += outcome == 'relocated'
                        updated += outcome == 'updated'

                    except (ArchiveError, OSError) as e:
                        code = e.code if isinstance(e, ArchiveError) else 'unreadable'
                        with self.archive._db() as con:
                            con.execute("UPDATE discovered_items SET source_state=? WHERE path_key=?", (code, key))
                        root_errors.append(f"{path}: {code}")
                if quiet or fresh:
                    stamp = now()
                    with self.archive._db() as con:
                        con.executemany("UPDATE discovered_items SET last_seen=? WHERE path_key=?", [(stamp, k) for k in quiet])
                        con.executemany("INSERT OR IGNORE INTO discovered_items(path_key,path,signature,stable_since,first_seen,last_seen) VALUES (?,?,?,?,?,?)",
                                        [(k, pth, sg, ts, stamp, stamp) for k, pth, sg, ts in fresh])
                gone = []
                with self.archive._db() as con:
                    if not root_errors and os.path.isdir(root['path']):
                        # Only rows under this folder: a range on the primary key, compared as text (1.9.8);
                        # path_key is normcase'd, so on Windows this ignores letter case like is_relative_to did.
                        lo = path_key(root['path']).rstrip(os.sep) + os.sep
                        hi = lo[:-1] + chr(ord(lo[-1]) + 1)
                        for item in con.execute("SELECT path_key,path,signature FROM discovered_items WHERE path_key>=? AND path_key<?", (lo, hi)).fetchall():
                            # Only entries of this folder's kind: switching a folder between file cards and folder
                            # cards must not make the other kind look deleted (their cards would go to the trash).
                            if is_folder_sha(item['signature']) != folders_mode:
                                continue
                            if item['path_key'] not in files and not skip(item['path']):
                                con.execute("UPDATE discovered_items SET source_state='missing' WHERE path_key=?", (item['path_key'],))
                                gone.append(item['path_key'])
                    con.execute("UPDATE watch_folders SET last_scan=?,error=? WHERE id=?",
                                (now(), '\n'.join(root_errors[:20]), root['id']))
                errors.extend(root_errors)
                # A file that left may have only moved: wait a while before its inbox card goes, so the move
                # can be recognized when the file settles in its new place (relocation keeps its card).
                if self._missing_since is None:
                    self._missing_since = self._load_missing()
                before = dict(self._missing_since)
                stale = self.clock() - 30 * 86400            # left over from a folder no longer watched
                for k in [k for k, t in self._missing_since.items() if k in files or t < stale]:
                    del self._missing_since[k]
                due = []
                for key in gone:
                    since = self._missing_since.setdefault(key, self.clock())
                    if self.clock() - since >= DELETE_GRACE_SECONDS:
                        due.append(key)
                for key in due:
                    self._missing_since.pop(key, None)
                if self._missing_since != before:
                    self._save_missing()
                if due:
                    try:
                        removed += self.forget_deleted(due)
                    except (ArchiveError, OSError):
                        pass                       # tidying up never stops a scan; the next one tries again
            return {"added": added, "joined": joined, "relocated": relocated, "updated": updated, "removed": removed, "errors": errors, "busy": False}
        finally:
            self.lock.release()
