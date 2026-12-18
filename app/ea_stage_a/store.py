"""Local metadata storage. Source files are ONLY opened with mode 'rb'.

No copying, moving, chmod, writing or deleting source files occurs here.
Each operation owns its SQLite connection, allowing a GUI worker thread.
"""
from __future__ import annotations

from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import threading
from uuid import uuid4
from .catalog import TYPES, card_kinds
from .evidence import Query
from .search import maybe_contains, norm, wall_literal

APPLICATION_ID = 0x45415741
SCHEMA_VERSION = 4
DB_NAME = "workwall.sqlite3"
CODE_ROOT = Path(__file__).resolve().parents[1]


class ArchiveError(Exception):
    def __init__(self, code, detail="", **info):
        super().__init__(code + (": " + str(detail) if detail else ""))
        self.code, self.detail, self.info = code, str(detail), info


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def on_network_drive(path):
    """True when a path lies on a network share: a UNC path (two leading backslashes) or a mapped network drive.
    SQLite's WAL mode keeps its lock state in shared memory, which only works between programs on one PC,
    so databases there stay in the classic journal mode."""
    p = str(path)
    if p.startswith("\\\\?\\"):                   # long-path prefix: \\?\UNC\... is a share, \\?\C:\... is not
        if p[4:8].upper() == "UNC\\":
            return True
        p = p[4:]
    if p.startswith(("\\\\", "//")):
        return True
    if os.name == "nt":
        drive = os.path.splitdrive(os.path.abspath(p))[0]
        if drive:
            try:
                import ctypes
                return ctypes.windll.kernel32.GetDriveTypeW(drive + "\\") == 4   # DRIVE_REMOTE
            except (OSError, AttributeError):
                return False
    return False


def journal_mode(directory):
    """WAL (readers never wait for a scan that is writing) unless the folder is on a network share."""
    return "DELETE" if on_network_drive(directory) else "WAL"


def text(value, limit):
    if not isinstance(value, str) or len(value) > limit:
        raise ArchiveError("invalid_text")
    return value.strip()


# ---- folder cards (1.9.8) -----------------------------------------------------------------------------------
# A card can link a folder instead of a file: one attachment row whose path is the folder. Its sha256 column holds
# FOLDER_SHA + a hash of the names inside (not their contents), its size the number of files in it and mtime_ns the
# folder's own time. No schema change; everything that would read, copy or compare file contents skips these rows.
FOLDER_SHA = "folder:"
MAX_CARD_FILES = 300              # files on one card: saving, merging and AI import share this limit (1.9.9)
MAX_FOLDER_NAMES = 20_000          # names remembered for search; a bigger folder is cut there
_SKIP_NAMES = frozenset((".git", "__pycache__", "desktop.ini", "thumbs.db", ".ds_store"))


def is_folder_sha(value):
    return isinstance(value, str) and value.startswith(FOLDER_SHA)


def is_folder_attachment(a):
    return is_folder_sha(a.get("sha256") if isinstance(a, dict) else a["sha256"])


def folder_listing(path, limit=MAX_FOLDER_NAMES):
    """Names inside a folder (files, and subfolders ending in "/"), relative, "/"-separated, sorted per folder.
    Names only: nothing is opened. Junctions and links are not followed. Returns (names, files, truncated)."""
    names, files = [], 0
    stack = [(str(path), "")]
    while stack:
        folder, rel = stack.pop()
        try:
            with os.scandir(folder) as it:
                entries = sorted(it, key=lambda e: e.name.casefold())
        except OSError:
            continue
        subdirs = []
        for e in entries:
            if e.name.casefold() in _SKIP_NAMES or e.name.startswith("~$"):
                continue
            try:
                if e.is_symlink() or getattr(e.stat(follow_symlinks=False), "st_file_attributes", 0) & 0x400:
                    continue                                   # link or junction (FILE_ATTRIBUTE_REPARSE_POINT)
                is_dir = e.is_dir(follow_symlinks=False)
            except OSError:
                continue
            if is_dir:
                names.append(rel + e.name + "/")
                subdirs.append((e.path, rel + e.name + "/"))
            else:
                names.append(rel + e.name)
                files += 1
            if len(names) >= limit:
                return names, files, True
        stack.extend(reversed(subdirs))
    return names, files, False


def folder_fingerprint(path):
    p = Path(path).expanduser().absolute()
    try:
        info = p.stat()
    except FileNotFoundError as e:
        raise ArchiveError("missing", p) from e
    except OSError as e:
        raise ArchiveError("unreadable", p) from e
    if not stat.S_ISDIR(info.st_mode):
        raise ArchiveError("not_folder", p)
    names, files, _ = folder_listing(p)
    digest = hashlib.sha256("\n".join(names).encode("utf-8", "surrogatepass")).hexdigest()
    return {"path": str(p), "sha256": FOLDER_SHA + digest, "size": files, "mtime_ns": info.st_mtime_ns, "name": p.name or str(p)}


def link_fingerprint(path):
    """A file's fingerprint, or a folder's (folder cards)."""
    p = Path(path).expanduser().absolute()
    try:
        is_dir = p.is_dir()
    except OSError:
        is_dir = False
    return folder_fingerprint(p) if is_dir else fingerprint(p)


def fingerprint(path):
    """Streaming read, reject directories/devices; detect changes during read."""
    p = Path(path).expanduser().absolute()
    try:
        before = p.stat()
        if not stat.S_ISREG(before.st_mode):
            raise ArchiveError("not_file", p)
        h = hashlib.sha256()
        with p.open("rb") as stream:
            start = os.fstat(stream.fileno())
            if not stat.S_ISREG(start.st_mode):
                raise ArchiveError("not_file", p)
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                h.update(block)
            end = os.fstat(stream.fileno())
        after = p.stat()
        signature = lambda s: (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns)
        if not signature(before) == signature(start) == signature(end) == signature(after):
            raise ArchiveError("file_unstable", p)
        return {"path": str(p), "sha256": h.hexdigest(), "size": after.st_size,
                "mtime_ns": after.st_mtime_ns, "name": p.name}
    except FileNotFoundError as e:
        raise ArchiveError("missing", p) from e
    except PermissionError as e:
        raise ArchiveError("unreadable", p) from e
    except OSError as e:
        raise ArchiveError("unreadable", p) from e


def normalize_tags(items):
    if not isinstance(items, list) or len(items) > 100:
        raise ArchiveError("invalid_tags")
    out, seen = [], set()
    for tag in items:
        if not isinstance(tag, dict):
            raise ArchiveError("invalid_tags")
        name = text(tag.get("name", ""), 80).lstrip("#").strip()
        group = text(tag.get("group", ""), 40) or "自訂"
        if not name:
            raise ArchiveError("invalid_tags")
        key = (norm(group), norm(name))
        if key not in seen:
            seen.add(key)
            out.append({"name": name, "group": group})
    return out


# A subcategory is stored as one category named "Parent › Child" (one level only).
# Every place that already works with category names keeps working; the sidebar
# shows the tree, and filtering by a parent also matches its subcategories.
CATEGORY_SEP = " › "
_CATEGORY_SPLIT = re.compile(r"\s*›\s*|\s+>\s+")


def folder_key(path):
    """How paths compare: absolute, and on Windows without regard to case or slash direction."""
    return os.path.normcase(os.path.abspath(path.strip()))


def folder_tree(cards, limit=2000):
    """The folders that hold the cards' files, as a tree with the number of cards under each folder.
    Chains of single folders are joined into one step (C:\\Users\\me\\Desktop\\Project shows as one row)."""
    root = {"children": {}, "cards": set(), "path": "", "label": ""}
    for card in cards:
        for a in card["attachments"]:
            folder = os.path.dirname(os.path.abspath(a["path"]))
            drive, rest = os.path.splitdrive(folder)
            parts = [drive + os.sep if drive else os.sep] + [x for x in rest.split(os.sep) if x]
            node, path = root, ""
            for part in parts:
                path = os.path.join(path, part) if path else part
                key = os.path.normcase(part)
                node = node["children"].setdefault(key, {"children": {}, "cards": set(), "path": path, "label": part})
                node["cards"].add(card["id"])
    count = [0]

    def build(node):
        while len(node["children"]) == 1:
            only = next(iter(node["children"].values()))
            if len(only["cards"]) != len(node["cards"]) and node is not root:
                break
            if node is not root:
                only = {**only, "label": os.path.join(node["label"], only["label"])}
            node = only
            if node is not root and not node["children"]:
                break
        return node

    def emit(node):
        count[0] += 1
        kids = [build(k) for k in node["children"].values()] if count[0] < limit else []
        kids.sort(key=lambda k: k["label"].lower())
        return {"path": node["path"], "label": node["label"], "count": len(node["cards"]), "children": [emit(k) for k in kids]}

    # Start below the drive: the first rows read like "C:\\Users\\me\\Desktop\\FirstProject".
    tops = []
    for drive in root["children"].values():
        for child in drive["children"].values():
            node = build(child)
            tops.append({**node, "label": os.path.join(drive["label"], node["label"])})
    return [emit(n) for n in sorted(tops, key=lambda k: k["label"].lower())]


def category_name(value):
    """Canonical spelling of a category name: "A › B" for a subcategory."""
    if not isinstance(value, str) or not value.strip():
        raise ArchiveError('invalid_categories')
    parts = [p.strip() for p in _CATEGORY_SPLIT.split(value.strip())]
    if any(not p or len(p) > 80 for p in parts):
        raise ArchiveError('invalid_categories')
    if len(parts) > 2:
        raise ArchiveError('category_too_deep')
    return CATEGORY_SEP.join(parts)


def category_parent(name):
    return name.split(CATEGORY_SEP, 1)[0] if CATEGORY_SEP in name else None


def category_under(name, chosen):
    """True when a card's category matches a chosen one, counting subcategories of a chosen parent."""
    a, b = norm(name), norm(chosen)
    return a == b or a.startswith(b + CATEGORY_SEP)


def normalize_categories(items):
    if not isinstance(items, list) or len(items) > 30:
        raise ArchiveError('invalid_categories')
    out, seen = [], set()
    for item in items:
        if not isinstance(item, str) or not item.strip() or len(item) > 170:
            raise ArchiveError('invalid_categories')
        name = category_name(item)
        if norm(name) not in seen:
            seen.add(norm(name))
            out.append(name)
    return out


def validate_filters(filters=None):
    """OR within a facet; AND across facets. Dates are content dates, inclusive."""
    f = dict(filters or {})
    if set(f) - {'categories', 'uncategorized', 'tags', 'kinds', 'folders', 'date_from', 'date_to', 'sort'}:
        raise ArchiveError('invalid_filter')
    folders = f.get('folders', [])
    if not isinstance(folders, list) or len(folders) > 20 or any(not isinstance(x, str) or not x.strip() or len(x) > 1000 for x in folders):
        raise ArchiveError('invalid_filter')
    f['folders'] = [folder_key(x) for x in folders]
    f['categories'] = normalize_categories(f.get('categories', []))
    if not isinstance(f.get('uncategorized', False), bool):
        raise ArchiveError('invalid_filter')
    f['uncategorized'] = f.get('uncategorized', False)
    f['tags'] = normalize_tags(f.get('tags', []))
    kinds = f.get('kinds', [])
    if not isinstance(kinds, list) or any(not isinstance(k, str) or k not in TYPES for k in kinds):
        raise ArchiveError('invalid_filter')
    f['kinds'] = list(dict.fromkeys(kinds))
    for key in ('date_from', 'date_to'):
        value = text(f.get(key, ''), 10)
        if value:
            try:
                if date.fromisoformat(value).isoformat() != value:
                    raise ValueError()
            except ValueError as e:
                raise ArchiveError('invalid_date') from e
        f[key] = value
    if f['date_from'] and f['date_to'] and f['date_from'] > f['date_to']:
        raise ArchiveError('invalid_date_range')
    f['sort'] = f.get('sort', 'relevance')
    if f['sort'] not in ('relevance', 'updated', 'content_newest', 'content_oldest', 'title'):
        raise ArchiveError('invalid_filter')
    return f


def accepts_filters(card, filters):
    f = filters
    if f['categories'] or f.get('uncategorized'):      # "no category" is one more choice in the same facet
        named = any(category_under(c, x) for x in f['categories'] for c in card['categories'])
        if not (named or (f.get('uncategorized') and not card['categories'])):
            return False
    if f['tags'] and not {(norm(t['group']), norm(t['name'])) for t in f['tags']} & {(norm(t['group']), norm(t['name'])) for t in card['tags']}:
        return False
    if f['kinds'] and not set(f['kinds']) & card_kinds(card['attachments']):
        return False
    if f.get('folders'):
        keys = [folder_key(a['path']) for a in card['attachments']]
        if not any(k.startswith(d.rstrip(os.sep) + os.sep) for k in keys for d in f['folders']):
            return False
    value = card.get('date', card['content_date'])
    if (f['date_from'] or f['date_to']) and not value:
        return False
    return not ((f['date_from'] and value < f['date_from']) or (f['date_to'] and value > f['date_to']))


def shown_date(card):
    """The date a card is shown, sorted and filtered by: the content date when one was given, otherwise the
    newest file's modification date, otherwise the day the card was made. Every card has one.
    Returns (YYYY-MM-DD, 'content' | 'file' | 'created')."""
    if card.get("content_date"):
        return card["content_date"], "content"
    newest = max((a.get("mtime_ns") or 0 for a in card.get("attachments") or ()), default=0)
    if newest:
        try:
            return datetime.fromtimestamp(newest / 1e9).date().isoformat(), "file"
        except (OverflowError, OSError, ValueError):
            pass
    try:
        return datetime.fromisoformat(str(card.get("created_at"))).astimezone().date().isoformat(), "created"
    except (TypeError, ValueError, OverflowError, OSError):
        return "", "created"


class Archive:
    def __init__(self, directory, *, allow_upgrade=False):
        self.vault_lock = threading.RLock()
        self.allow_upgrade = allow_upgrade
        self.directory = Path(directory).expanduser().resolve()
        if self.directory.is_relative_to(CODE_ROOT):
            raise ArchiveError("data_in_code")
        if self.directory.exists() and not self.directory.is_dir():
            raise ArchiveError("invalid_directory", self.directory)
        self.path = self.directory / DB_NAME
        # Refuse to initialize a directory with unrelated files, including old archives.
        if not self.path.exists() and self.directory.exists() and any(self.directory.iterdir()):
            raise ArchiveError("not_empty", self.directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        if self.path.exists():
            self._validate_existing()
        else:
            self._create()
        self.journal = journal_mode(self.directory)
        self._set_journal()
        self._lookup_indexes()

    def _set_journal(self):
        """Switch the database file to WAL, or back to the classic journal on a network share (1.9.9).
        The mode is stored in the file, so this only does work the first time. Busy (another window has it
        open): left as it is, everything still works."""
        try:
            con = sqlite3.connect(self.path.as_uri() + "?mode=rw", uri=True, timeout=15)
            try:
                con.execute("PRAGMA journal_mode=" + self.journal)
            finally:
                con.close()
        except sqlite3.Error:
            pass

    def _lookup_indexes(self):
        """Indexes for finding an attachment by file name or content (1.9.8). Not part of the schema version:
        older versions open the file as before (they only check tables and columns), and the indexes are
        rebuilt here if missing. Watching folders of tens of thousands of files needs them."""
        try:
            with self._db() as con:
                con.execute("CREATE INDEX IF NOT EXISTS attachments_name ON attachments(name COLLATE NOCASE)")
                con.execute("CREATE INDEX IF NOT EXISTS attachments_sha ON attachments(sha256)")
        except sqlite3.Error:
            pass                                   # read-only or busy: everything still works, only slower

    @contextmanager
    def _db(self):
        # mode=rw: a removed database must not silently become a new empty archive.
        # timeout 15 s (was 5): a scan's write transaction may take a few seconds on a large folder.
        con = sqlite3.connect(self.path.as_uri() + "?mode=rw", uri=True, timeout=15)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys=ON")
        if getattr(self, "journal", "") == "WAL":
            con.execute("PRAGMA synchronous=NORMAL")   # safe with WAL: a power cut can lose the last commit, never corrupt
        try:
            with con:
                yield con
        finally:
            con.close()

    def _validate_existing(self):
        try:
            con = sqlite3.connect(self.path.as_uri() + "?mode=ro", uri=True)
            try:
                if con.execute("PRAGMA application_id").fetchone()[0] != APPLICATION_ID:
                    raise ArchiveError("wrong_database")
                version = con.execute("PRAGMA user_version").fetchone()[0]
                if version not in (1, 2, 3, SCHEMA_VERSION):
                    raise ArchiveError("schema_version")
                if con.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise ArchiveError("damaged_database")
                for table in ("cards", "attachments", "settings"):
                    con.execute("SELECT * FROM " + table + " LIMIT 0")
                # Validate every older column before offering any mutation.
                con.execute("SELECT id,title,summary,notes,content_date,created_at,updated_at,revision FROM cards LIMIT 0")
                if version < 3:
                    con.execute("SELECT tags_json FROM cards LIMIT 0")
                    con.execute("SELECT * FROM remembered_tags LIMIT 0")
                if version >= 2:
                    con.execute("SELECT organize_state FROM cards LIMIT 0")
                    con.execute("SELECT * FROM watch_folders LIMIT 0")
                    con.execute("SELECT * FROM discovered_items LIMIT 0")
                if version >= 3:
                    for table in ("categories", "card_categories", "tags", "card_tags"):
                        con.execute("SELECT * FROM " + table + " LIMIT 0")
                if version >= 4:
                    con.execute("SELECT keep_copies FROM cards LIMIT 0")
                    con.execute("SELECT * FROM file_versions LIMIT 0")
            finally:
                con.close()
        except sqlite3.Error as e:
            raise ArchiveError("damaged_database", str(e)) from e
        if version < SCHEMA_VERSION:
            if not self.allow_upgrade:
                raise ArchiveError("upgrade_required", self.directory, from_version=version)
            self._upgrade(version)

    def _create(self):
        # Exclusive file creation prevents overwriting a concurrent or unrelated DB.
        try:
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.close(fd)
        except FileExistsError:
            self._validate_existing()
            return
        with self._db() as con:
            con.executescript(f"""
                BEGIN IMMEDIATE;
                PRAGMA application_id={APPLICATION_ID};
                PRAGMA user_version={SCHEMA_VERSION};
                CREATE TABLE cards (
                    id TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL,
                    notes TEXT NOT NULL, content_date TEXT,
                    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
                    revision INTEGER NOT NULL DEFAULT 1,
                    organize_state TEXT NOT NULL DEFAULT 'classified' CHECK(organize_state IN ('classified','unclassified','ignored')),
                    keep_copies INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE attachments (
                    id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
                    path TEXT NOT NULL, name TEXT NOT NULL, sha256 TEXT NOT NULL,
                    size INTEGER NOT NULL, mtime_ns INTEGER NOT NULL,
                    UNIQUE(card_id,path)
                );
                CREATE INDEX attachments_card ON attachments(card_id);
                CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """)
            self._create_inbox_tables(con)
            self._create_vocabulary_tables(con)
            self._create_version_tables(con)

    @staticmethod
    def _create_version_tables(con):
        """Schema 4: saved copies. Versions belong to a file location, not to a card, so editing,
        merging or re-linking cards never loses them. The bytes live in vault/<sha[:2]>/<sha>."""
        con.execute("""CREATE TABLE file_versions (
            path_key TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL,
            mtime_ns INTEGER NOT NULL, captured_at TEXT NOT NULL, PRIMARY KEY(path_key, sha256))""")
        con.execute("CREATE INDEX file_versions_sha ON file_versions(sha256)")

    @staticmethod
    def _create_inbox_tables(con):
        con.execute("""CREATE TABLE watch_folders (
            id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1,
            last_scan TEXT, error TEXT NOT NULL DEFAULT '')""")
        con.execute("""CREATE TABLE discovered_items (
            path_key TEXT PRIMARY KEY, path TEXT NOT NULL, signature TEXT NOT NULL,
            stable_since REAL NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
            disposition TEXT NOT NULL DEFAULT 'pending', source_state TEXT NOT NULL DEFAULT 'pending',
            card_id TEXT REFERENCES cards(id) ON DELETE SET NULL)""")
        con.execute("CREATE INDEX discovered_card ON discovered_items(card_id)")

    @staticmethod
    def _create_vocabulary_tables(con):
        """Schema 3: categories and tags are their own records, linked to cards in order."""
        con.execute("""CREATE TABLE categories (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
            position INTEGER NOT NULL, created_at TEXT NOT NULL)""")
        con.execute("""CREATE TABLE card_categories (
            card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
            category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
            position INTEGER NOT NULL, PRIMARY KEY(card_id, category_id))""")
        con.execute("CREATE INDEX card_categories_category ON card_categories(category_id)")
        con.execute("""CREATE TABLE tags (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, group_name TEXT NOT NULL,
            name_key TEXT NOT NULL, group_key TEXT NOT NULL, created_at TEXT NOT NULL,
            UNIQUE(group_key, name_key))""")
        con.execute("""CREATE TABLE card_tags (
            card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
            tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
            position INTEGER NOT NULL, PRIMARY KEY(card_id, tag_id))""")
        con.execute("CREATE INDEX card_tags_tag ON card_tags(tag_id)")

    def _upgrade(self, version):
        """Explicitly authorized. A consistent snapshot of the old database goes to backups/
        first (SQLite backup, not a file copy); then every step runs in one transaction."""
        from contextlib import closing
        folder = self.directory / "backups"
        folder.mkdir(exist_ok=True)
        backup_path = folder / f"workwall-{datetime.now().strftime('%Y%m%d-%H%M%S')}-before-upgrade-v{version}.sqlite3"
        if backup_path.exists():
            backup_path = backup_path.with_name(backup_path.stem + "-" + uuid4().hex[:6] + ".sqlite3")
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if con.execute("PRAGMA user_version").fetchone()[0] != version:
                raise ArchiveError("schema_version")
            # A separate read-only connection sees the consistent committed old database.
            with closing(sqlite3.connect(self.path.as_uri() + "?mode=ro", uri=True)) as source:
                with closing(sqlite3.connect(backup_path)) as target:
                    source.backup(target)
                    target.execute("PRAGMA journal_mode=DELETE")    # a backup is one self-contained file
            if version == 1:
                con.execute("ALTER TABLE cards ADD COLUMN organize_state TEXT NOT NULL DEFAULT 'classified' CHECK(organize_state IN ('classified','unclassified','ignored'))")
                self._create_inbox_tables(con)
            if version <= 2:
                self._migrate_vocabulary(con)
            if version <= 3:
                con.execute("ALTER TABLE cards ADD COLUMN keep_copies INTEGER NOT NULL DEFAULT 0")
                self._create_version_tables(con)
            con.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
        self.upgrade_backup = backup_path

    def _migrate_vocabulary(self, con):
        """Move tags (JSON in each card) and categories (settings keys) into their own tables."""
        self._create_vocabulary_tables(con)
        stamp = now()
        for r in con.execute("SELECT group_name,name FROM remembered_tags ORDER BY group_key,name_key").fetchall():
            self._tag_id(con, r["name"], r["group_name"], stamp)
        for r in con.execute("SELECT value FROM settings WHERE key LIKE 'category-name:%' ORDER BY key").fetchall():
            self._category_id(con, r[0], stamp)
        for card in con.execute("SELECT id,tags_json FROM cards ORDER BY rowid").fetchall():
            self._link_tags(con, card["id"], normalize_tags(json.loads(card["tags_json"] or "[]")), stamp)
            row = con.execute("SELECT value FROM settings WHERE key=?", ("categories:" + card["id"],)).fetchone()
            self._link_categories(con, card["id"], normalize_categories(json.loads(row[0])) if row else [], stamp)
        con.execute("DELETE FROM settings WHERE substr(key,1,11)='categories:' OR substr(key,1,14)='category-name:'")
        con.execute("DROP TABLE remembered_tags")
        con.execute("ALTER TABLE cards DROP COLUMN tags_json")

    # ---- vocabulary records ------------------------------------------------
    @staticmethod
    def _category_id(con, name, stamp):
        key = norm(name)
        row = con.execute("SELECT id FROM categories WHERE name_key=?", (key,)).fetchone()
        if row:
            return row[0]
        parent = category_parent(name)
        if parent:
            Archive._category_id(con, parent, stamp)          # a subcategory always has its parent
        cid = uuid4().hex
        position = con.execute("SELECT coalesce(max(position),-1)+1 FROM categories").fetchone()[0]
        con.execute("INSERT INTO categories VALUES (?,?,?,?,?)", (cid, name, key, position, stamp))
        return cid

    @staticmethod
    def _tag_id(con, name, group, stamp):
        keys = (norm(group), norm(name))
        row = con.execute("SELECT id FROM tags WHERE group_key=? AND name_key=?", keys).fetchone()
        if row:
            return row[0]
        tid = uuid4().hex
        con.execute("INSERT INTO tags VALUES (?,?,?,?,?,?)", (tid, name, group, keys[1], keys[0], stamp))
        return tid

    def _link_categories(self, con, card_id, names, stamp):
        con.execute("DELETE FROM card_categories WHERE card_id=?", (card_id,))
        for i, name in enumerate(names):
            con.execute("INSERT OR IGNORE INTO card_categories VALUES (?,?,?)", (card_id, self._category_id(con, name, stamp), i))

    def _link_tags(self, con, card_id, tags, stamp):
        con.execute("DELETE FROM card_tags WHERE card_id=?", (card_id,))
        for i, tag in enumerate(tags):
            con.execute("INSERT OR IGNORE INTO card_tags VALUES (?,?,?)", (card_id, self._tag_id(con, tag["name"], tag["group"], stamp), i))

    def merge_cards(self, main, choices):
        """Merge cards in any state into one of them (main). The main card keeps its title, summary, date,
        state and cover; the others' titles, summaries and notes are added after its notes, their files,
        categories and tags join it, and they are removed. Attachments move as they are (same ids), so kept
        copies, the text index and watched-folder tracking follow them. Originals are never touched."""
        if not 2 <= len(choices) <= 100 or len({c[0] for c in choices}) != len(choices) or main not in {c[0] for c in choices}:
            raise ArchiveError('merge_selection')
        with self._db() as con:
            con.execute('BEGIN IMMEDIATE')
            cards = {}
            for cid, revision in choices:
                c = self._card(con, cid)
                if c['revision'] != revision:
                    raise ArchiveError('conflict')
                cards[cid] = c
            keep, others = cards[main], [cards[c[0]] for c in choices if c[0] != main]
            if sum(len(c['attachments']) for c in cards.values()) > MAX_CARD_FILES:
                raise ArchiveError('merge_selection')
            seen = {os.path.normcase(a['path']) for a in keep['attachments']}
            notes = [keep['notes']] if keep['notes'] else []
            for c in others:
                head = f"── 合併自「{c['title']}」" + (f" [{c['content_date']}]" if c['content_date'] else '')
                notes.append('\n'.join(x for x in (head, c['summary'], c['notes']) if x))
            stamp = now()
            categories = normalize_categories(list(dict.fromkeys(keep['categories'] + [x for c in others for x in c['categories']])))
            tags = normalize_tags(keep['tags'] + [t for c in others for t in c['tags']])
            for c in others:
                self._trash(con, c, 'merged', keep['title'])
                for a in c['attachments']:
                    if os.path.normcase(a['path']) in seen:
                        self._remove_attachment(con, a['id'])
                    else:
                        seen.add(os.path.normcase(a['path']))
                        con.execute('UPDATE attachments SET card_id=? WHERE id=?', (main, a['id']))
                con.execute('UPDATE discovered_items SET card_id=? WHERE card_id=?', (main, c['id']))
                self._remove_card(con, c['id'])
            con.execute('UPDATE cards SET notes=?, keep_copies=?, revision=revision+1, updated_at=? WHERE id=?',
                        (text('\n\n'.join(notes), 100000), int(any(c.get('keep_copies') for c in cards.values())), stamp, main))
            self._link_categories(con, main, categories, stamp)
            self._link_tags(con, main, tags, stamp)
            return self._card(con, main)

    def merge_unclassified(self, choices):
        """Older name: merge inbox cards into the first one."""
        return self.merge_cards(choices[0][0] if choices else None, choices)

    SPLIT_KEEP = ('title', 'categories', 'tags', 'summary', 'notes')

    def split_card(self, card_id, revision, parts):
        """Move some files of a card to new cards. parts: [{"attachments": [ids], "keep": [fields to copy from
        the card], "state": "classified"|"unclassified"}]. A field not kept starts empty (the title then is the
        first file's name). The card keeps its other files; if none are left it is removed.
        Returns (card or None, [new cards])."""
        if not isinstance(parts, list) or not 1 <= len(parts) <= 300:
            raise ArchiveError('invalid_request')
        with self._db() as con:
            con.execute('BEGIN IMMEDIATE')
            card = self._card(con, card_id)
            if card['revision'] != revision:
                raise ArchiveError('conflict')
            by_id = {a['id']: a for a in card['attachments']}
            used, plan = set(), []
            for part in parts:
                ids = part.get('attachments') if isinstance(part, dict) else None
                keep = part.get('keep', []) if isinstance(part, dict) else None
                if (not isinstance(ids, list) or not ids or any(i not in by_id or i in used for i in ids)
                        or not isinstance(keep, list) or any(k not in self.SPLIT_KEEP for k in keep)
                        or part.get('state', card['organize_state']) not in ('classified', 'unclassified', 'ignored')):
                    raise ArchiveError('invalid_request')
                used.update(ids)
                plan.append((ids, set(keep), part.get('state', card['organize_state'])))
            stamp, made = now(), []
            for ids, keep, state in plan:
                nid = uuid4().hex
                first = by_id[ids[0]]
                con.execute("INSERT INTO cards(id,title,summary,notes,content_date,created_at,updated_at,organize_state,keep_copies) VALUES (?,?,?,?,?,?,?,?,?)",
                            (nid, card['title'] if 'title' in keep else first['name'], card['summary'] if 'summary' in keep else '',
                             card['notes'] if 'notes' in keep else '', card['content_date'], stamp, stamp, state, int(bool(card.get('keep_copies')))))
                for aid in ids:
                    con.execute('UPDATE attachments SET card_id=? WHERE id=?', (nid, aid))
                    key = os.path.normcase(os.path.abspath(by_id[aid]['path']))
                    for item in con.execute('SELECT path_key,path FROM discovered_items WHERE card_id=?', (card_id,)).fetchall():
                        if os.path.normcase(os.path.abspath(item['path'])) == key:
                            con.execute('UPDATE discovered_items SET card_id=? WHERE path_key=?', (nid, item['path_key']))
                self._link_categories(con, nid, card['categories'] if 'categories' in keep else [], stamp)
                self._link_tags(con, nid, card['tags'] if 'tags' in keep else [], stamp)
                made.append(nid)
            left = len(by_id) - len(used)
            if left:
                con.execute('UPDATE cards SET revision=revision+1, updated_at=? WHERE id=?', (stamp, card_id))
                remaining = self._card(con, card_id)
            else:
                self._trash(con, card, 'split')
                con.execute('UPDATE discovered_items SET card_id=NULL WHERE card_id=?', (card_id,))
                self._remove_card(con, card_id)
                remaining = None
            return remaining, [self._card(con, n) for n in made]

    @staticmethod
    def _detach_discoveries(con, card_id, retained_paths=()):
        retained = {os.path.normcase(p) for p in retained_paths}
        items = con.execute('SELECT * FROM discovered_items WHERE card_id=?', (card_id,)).fetchall()
        for item in items:
            if os.path.normcase(item['path']) in retained:
                continue
            other = next((a for a in con.execute('SELECT card_id,path FROM attachments WHERE card_id<>?', (card_id,))
                          if os.path.normcase(a['path']) == os.path.normcase(item['path'])), None)
            if other:
                con.execute("UPDATE discovered_items SET card_id=?,disposition='tracked',source_state='pending' WHERE path_key=?", (other['card_id'], item['path_key']))
            else:
                con.execute("UPDATE discovered_items SET card_id=NULL,disposition='ignored' WHERE path_key=?", (item['path_key'],))

    def counts(self):
        with self._db() as con:
            result = dict.fromkeys(("unclassified", "classified", "ignored"), 0)
            result.update({r[0]: r[1] for r in con.execute("SELECT organize_state,count(*) FROM cards GROUP BY organize_state")})
            return result

    def set_organize_state(self, card_id, state, expected_revision):
        if state not in ("classified", "unclassified", "ignored"):
            raise ArchiveError("invalid_state")
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            card = self._card(con, card_id)
            if card["revision"] != expected_revision:
                raise ArchiveError("conflict")
            con.execute("UPDATE cards SET organize_state=?,revision=revision+1,updated_at=? WHERE id=?",
                        (state, now(), card_id))
            con.execute("UPDATE discovered_items SET disposition=? WHERE card_id=?",
                        ("ignored" if state == "ignored" else "tracked", card_id))
        return self.get(card_id)

    def _safe_source(self, path):
        p = Path(path).expanduser().absolute()
        if p.resolve().is_relative_to(self.directory):
            raise ArchiveError("internal_attachment")
        return p

    @staticmethod
    def _load_cards(con, card_id=None):
        """All cards (newest first) or one card, each with attachments, tags and categories in order.
        The four queries share one read transaction (1.9.9): a scan adding a card between them must not
        leave an attachment whose card was not read (KeyError)."""
        if con.in_transaction:
            return Archive._read_cards(con, card_id)
        con.execute("BEGIN")
        try:
            return Archive._read_cards(con, card_id)
        finally:
            con.commit()

    @staticmethod
    def _wall_candidates(con, plan, hits):
        """Optional conservative first pass inside the normal read snapshot.

        Keep any record which might satisfy one necessary word. Check every
        field used by list_cards plus indexed hits. The original matcher will
        check *all* terms, sort, filters and snippets. On a broad query, stop
        early and let the unmodified full read do that work.
        """
        if not con.execute("SELECT 1 FROM cards LIMIT 1 OFFSET 4096").fetchone():
            return None
        maximum = 512
        formatted = plan.shortlist(con, maximum)
        if formatted is not None or not plan.words:
            return formatted
        term = max(plan.words, key=lambda t: len(wall_literal(t)))
        key = wall_literal(term)
        if len(key) < 2:
            return None
        possible = set()
        for row in con.execute("SELECT id, title, summary, notes FROM cards"):
            if maybe_contains("\n".join(row[1:]), key):
                possible.add(row[0])
                if len(possible) > maximum:
                    return None
        for card, name, group in con.execute("SELECT x.card_id,t.name,t.group_name FROM card_tags x JOIN tags t ON t.id=x.tag_id"):
            if maybe_contains(name + " " + group, key):
                possible.add(card)
                if len(possible) > maximum:
                    return None
        for card, name in con.execute("SELECT x.card_id,c.name FROM card_categories x JOIN categories c ON c.id=x.category_id"):
            if maybe_contains(name, key):
                possible.add(card)
                if len(possible) > maximum:
                    return None
        indexed = hits.get(term, {})
        for card, aid, name, path in con.execute("SELECT card_id,id,name,path FROM attachments"):
            if aid in indexed or maybe_contains(name + "\n" + os.path.dirname(path), key):
                possible.add(card)
                if len(possible) > maximum:
                    return None
        return tuple(possible)

    @staticmethod
    def _read_cards(con, card_id=None, *, candidates=None):
        where, args = ("WHERE id=?", (card_id,)) if card_id else ("", ())
        if candidates is not None:
            if not candidates:
                return []
            slots = ",".join("?" for _ in candidates)
            where, args = f"WHERE id IN ({slots})", candidates
        cards = {r["id"]: {**dict(r), "tags": [], "categories": [], "attachments": []}
                 for r in con.execute(f"SELECT * FROM cards {where} ORDER BY updated_at DESC,rowid DESC", args)}
        if not cards:
            return []
        where = "WHERE x.card_id=?" if card_id else ""
        if candidates is not None:
            where = f"WHERE x.card_id IN ({slots})"
        for r in con.execute(f"SELECT * FROM attachments x {where} ORDER BY rowid", args):
            cards[r["card_id"]]["attachments"].append(dict(r))
        for r in con.execute(f"SELECT x.card_id,t.name,t.group_name FROM card_tags x JOIN tags t ON t.id=x.tag_id {where} ORDER BY x.position", args):
            cards[r["card_id"]]["tags"].append({"name": r["name"], "group": r["group_name"]})
        for r in con.execute(f"SELECT x.card_id,c.name FROM card_categories x JOIN categories c ON c.id=x.category_id {where} ORDER BY x.position", args):
            cards[r["card_id"]]["categories"].append(r["name"])
        for card in cards.values():
            card["date"], card["date_source"] = shown_date(card)
        return list(cards.values())

    @classmethod
    def _card(cls, con, card_id):
        found = cls._load_cards(con, card_id)
        if not found:
            raise ArchiveError("card_missing")
        return found[0]

    def get(self, card_id):
        with self._db() as con:
            return self._card(con, card_id)

    def save(self, data, card_id=None, expected_revision=None, *, preserve_notes=False):
        title = text(data.get("title", ""), 300)
        summary = text(data.get("summary", ""), 10000)
        notes = text(data.get("notes", ""), 100000)
        content_date = text(data.get("content_date", ""), 10) or None
        if content_date:
            try:
                if date.fromisoformat(content_date).isoformat() != content_date:
                    raise ValueError()
            except ValueError as e:
                raise ArchiveError("invalid_date") from e
        state = data.get("organize_state", None)
        if state is not None and state not in ("unclassified", "classified", "ignored"):
            raise ArchiveError("invalid_state")
        tags = normalize_tags(data.get("tags", []))
        specs = data.get("attachments", [])
        if not isinstance(specs, list) or len(specs) > MAX_CARD_FILES:
            raise ArchiveError("invalid_attachments")
        old = self.get(card_id) if card_id else None
        # A metadata-only edit (including an AI import) must preserve legacy Markdown verbatim.
        if old and (preserve_notes or data.get("notes") == old["notes"]):
            notes = old["notes"]
        # A caller that does not yet expose categories must not erase them.
        categories = normalize_categories(data.get('categories', (old or {}).get('categories', [])))
        originals = {a["id"]: a for a in old["attachments"]} if old else {}
        attachments, seen = [], set()
        for spec in specs:
            if not isinstance(spec, dict):
                raise ArchiveError("invalid_attachments")
            if "id" in spec:
                if spec["id"] not in originals:
                    raise ArchiveError("invalid_attachments")
                attachment = originals[spec["id"]]
            else:
                p = self._safe_source(text(spec.get("path", ""), 32768))
                attachment = {"id": uuid4().hex, **link_fingerprint(p)}
            key = os.path.normcase(attachment["path"])
            if key not in seen:
                seen.add(key)
                attachments.append(attachment)
        if not (title or summary or notes or tags or attachments or categories):
            raise ArchiveError("empty_card")
        title = title or (attachments[0]["name"] if attachments else
                          (summary or notes).split("\n")[0][:80] or (tags[0]["name"] if tags else categories[0]))
        card_id = card_id or uuid4().hex
        timestamp = now()
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if old:
                current = self._card(con, card_id)
                if current["revision"] != expected_revision:
                    raise ArchiveError("conflict")
                if preserve_notes:
                    notes = current["notes"]
                con.execute("""UPDATE cards SET title=?,summary=?,notes=?,content_date=?,
                    updated_at=?,revision=revision+1,organize_state=? WHERE id=?""",
                    (title, summary, notes, content_date, timestamp, state or old["organize_state"], card_id))
                self._detach_discoveries(con, card_id, [a["path"] for a in attachments])
                kept_ids = {a["id"] for a in attachments}
                con.executemany("DELETE FROM settings WHERE key=?",
                                (("tableindex:" + aid,) for aid in originals if aid not in kept_ids))
                con.execute("DELETE FROM attachments WHERE card_id=?", (card_id,))
            else:
                con.execute("INSERT INTO cards (id,title,summary,notes,content_date,created_at,updated_at,revision,organize_state) VALUES (?,?,?,?,?,?,?,1,?)",
                            (card_id, title, summary, notes, content_date, timestamp, timestamp, state or "classified"))
            for a in attachments:
                con.execute("INSERT INTO attachments VALUES (?,?,?,?,?,?,?)",
                            (a["id"], card_id, a["path"], a["name"], a["sha256"], a["size"], a["mtime_ns"]))
            self._link_tags(con, card_id, tags, timestamp)
            self._link_categories(con, card_id, categories, timestamp)
            if old:
                if summary != current["summary"]:
                    con.execute("DELETE FROM settings WHERE key=?", ("summary_stale:" + card_id,))
                elif summary and {a["sha256"] for a in attachments} != {a["sha256"] for a in current["attachments"]}:
                    self._mark_summary_stale(con, card_id)
            con.execute("UPDATE discovered_items SET disposition=? WHERE card_id=?",
                        ("ignored" if (state or (old or {}).get("organize_state")) == "ignored" else "tracked", card_id))
            return self._card(con, card_id)

    @staticmethod
    def _mark_summary_stale(con, card_id):
        con.execute("""INSERT OR REPLACE INTO settings
                       SELECT ?, '1' FROM cards WHERE id=? AND summary<>''""",
                    ("summary_stale:" + card_id, card_id))

    def summary_stale(self, card_id):
        with self._db() as con:
            return con.execute("SELECT 1 FROM settings WHERE key=?", ("summary_stale:" + card_id,)).fetchone() is not None

    @staticmethod
    def _table_profiles(con, attachment_ids=None):
        if attachment_ids is None:
            rows = con.execute("SELECT key,value FROM settings WHERE key LIKE 'tableindex:%'")
        else:
            keys = tuple("tableindex:" + aid for aid in attachment_ids)
            if not keys:
                return {}
            marks = ",".join("?" for _ in keys)
            rows = con.execute(f"SELECT key,value FROM settings WHERE key IN ({marks})", keys)
        profiles = {}
        for key, value in rows:
            try:
                profile = json.loads(value)
            except ValueError:
                continue
            if (isinstance(profile, dict) and isinstance(profile.get("sheet"), str)
                    and isinstance(profile.get("columns"), list) and all(isinstance(c, str) for c in profile["columns"])):
                profiles[key.removeprefix("tableindex:")] = profile
        return profiles

    def table_profiles(self, attachment_ids=None):
        with self._db() as con:
            return self._table_profiles(con, attachment_ids)

    def set_table_profile(self, card_id, attachment_id, profile, expected_revision):
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            card = self._card(con, card_id)
            if not any(a["id"] == attachment_id for a in card["attachments"]):
                raise ArchiveError("attachment_missing")
            if card["revision"] != expected_revision:
                raise ArchiveError("conflict")
            key = "tableindex:" + attachment_id
            if profile is None:
                con.execute("DELETE FROM settings WHERE key=?", (key,))
            else:
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key, json.dumps(profile, ensure_ascii=False)))

    @staticmethod
    def _remove_attachment(con, attachment_id):
        con.execute("DELETE FROM settings WHERE key=?", ("tableindex:" + attachment_id,))
        con.execute("DELETE FROM attachments WHERE id=?", (attachment_id,))

    # ---- tag sets: named groups of tags applied with one click --------------
    MAX_TAG_SETS = 50

    def _read_tag_sets(self, con):
        row = con.execute("SELECT value FROM settings WHERE key='tagsets'").fetchone()
        try:
            data = json.loads(row[0]) if row else []
        except ValueError:
            data = []
        return [d for d in data if isinstance(d, dict) and isinstance(d.get("tags"), list)]

    def tag_sets(self):
        """Saved sets with their tags resolved; tags deleted since are left out."""
        with self._db() as con:
            names = {r["id"]: {"name": r["name"], "group": r["group_name"]} for r in con.execute("SELECT * FROM tags")}
            out = []
            for d in self._read_tag_sets(con):
                tags = [names[t] for t in d["tags"] if t in names]
                if tags:
                    out.append({"id": d.get("id"), "name": d.get("name", ""), "tags": tags})
            return out

    def save_tag_set(self, name, tags):
        """Create or replace (same name) a set. Tags are stored by identity, so renaming a tag keeps the set."""
        name = " ".join(str(name or "").split())[:40]
        tags = normalize_tags(tags)
        if not name or not tags or len(tags) > 30:
            raise ArchiveError("invalid_tag_set")
        stamp = now()
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            ids = [self._tag_id(con, t["name"], t["group"], stamp) for t in tags]
            sets = [d for d in self._read_tag_sets(con) if norm(d.get("name", "")) != norm(name)]
            if len(sets) >= self.MAX_TAG_SETS:
                raise ArchiveError("invalid_tag_set")
            sets.append({"id": uuid4().hex, "name": name, "tags": ids})
            con.execute("INSERT OR REPLACE INTO settings VALUES ('tagsets',?)", (json.dumps(sets, ensure_ascii=False),))
        return self.tag_sets()

    # ---- saved views: a search and its filters kept under a name, shown in the side rail ----
    MAX_VIEWS = 30
    VIEW_STATES = ("all", "classified", "unclassified", "ignored")   # classified: the wall without the inbox

    RECENT = 5

    def recent_cards(self):
        """The cards opened most recently (newest first), as [{id, title}]; deleted ones drop out."""
        with self._db() as con:
            row = con.execute("SELECT value FROM settings WHERE key='recentcards'").fetchone()
            try:
                ids = [x for x in json.loads(row[0]) if isinstance(x, str)] if row else []
            except ValueError:
                ids = []
            if not ids:
                return []
            found = {r["id"]: r["title"] for r in con.execute(
                f"SELECT id,title FROM cards WHERE id IN ({','.join('?' * len(ids))})", ids)}
        return [{"id": i, "title": found[i]} for i in ids if i in found]

    def note_opened(self, card_id):
        """Put a card at the front of the recently opened list (kept to RECENT entries)."""
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if not con.execute("SELECT 1 FROM cards WHERE id=?", (card_id,)).fetchone():
                raise ArchiveError("card_missing")
            row = con.execute("SELECT value FROM settings WHERE key='recentcards'").fetchone()
            try:
                ids = [x for x in json.loads(row[0]) if isinstance(x, str)] if row else []
            except ValueError:
                ids = []
            ids = ([card_id] + [x for x in ids if x != card_id])[:self.RECENT * 3]   # a few spare for deleted ones
            con.execute("INSERT OR REPLACE INTO settings VALUES ('recentcards', ?)", (json.dumps(ids),))
        return self.recent_cards()[:self.RECENT]

    def clear_recent(self):
        with self._db() as con:
            con.execute("DELETE FROM settings WHERE key='recentcards'")
        return []

    def saved_views(self):
        with self._db() as con:
            row = con.execute("SELECT value FROM settings WHERE key='savedviews'").fetchone()
        try:
            data = json.loads(row[0]) if row else []
        except ValueError:
            data = []
        return [d for d in data if isinstance(d, dict) and isinstance(d.get("id"), str) and isinstance(d.get("name"), str)]

    def save_view(self, name, state, query, filters, view_id=None):
        """Create (or replace, by id or same name) a saved view. Filters keep names, as the window uses them."""
        name = " ".join(str(name or "").split())[:40]
        if not name or state not in self.VIEW_STATES or not isinstance(filters, dict):
            raise ArchiveError("invalid_view")
        keep = {}
        for key in ("categories", "kinds", "folders"):
            v = filters.get(key, [])
            if not isinstance(v, list) or len(v) > 100 or any(not isinstance(x, str) for x in v):
                raise ArchiveError("invalid_view")
            keep[key] = [x[:600] for x in v]
        keep["tags"] = normalize_tags(filters.get("tags", []))
        keep["uncategorized"] = bool(filters.get("uncategorized"))
        for key in ("date_from", "date_to", "sort"):
            keep[key] = str(filters.get(key) or "")[:20]
        query = str(query or "")[:300]
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT value FROM settings WHERE key='savedviews'").fetchone()
            views = json.loads(row[0]) if row else []
            views = [v for v in views if isinstance(v, dict)]
            vid = view_id or next((v["id"] for v in views if norm(v.get("name", "")) == norm(name)), None) or uuid4().hex
            entry = {"id": vid, "name": name, "state": state, "query": query, "filters": keep}
            at = next((i for i, v in enumerate(views) if v.get("id") == vid), None)
            if at is None:
                if len(views) >= self.MAX_VIEWS:
                    raise ArchiveError("too_many_views")
                views.append(entry)
            else:
                views[at] = entry
            con.execute("INSERT OR REPLACE INTO settings VALUES ('savedviews',?)", (json.dumps(views, ensure_ascii=False),))
        return self.saved_views()

    def delete_view(self, view_id):
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT value FROM settings WHERE key='savedviews'").fetchone()
            views = [v for v in (json.loads(row[0]) if row else []) if isinstance(v, dict) and v.get("id") != view_id]
            con.execute("INSERT OR REPLACE INTO settings VALUES ('savedviews',?)", (json.dumps(views, ensure_ascii=False),))
        return self.saved_views()

    def move_view(self, view_id, step):
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT value FROM settings WHERE key='savedviews'").fetchone()
            views = [v for v in (json.loads(row[0]) if row else []) if isinstance(v, dict)]
            i = next((k for k, v in enumerate(views) if v.get("id") == view_id), None)
            if i is None:
                raise ArchiveError("not_found")
            j = max(0, min(len(views) - 1, i + (1 if step > 0 else -1)))
            views[i], views[j] = views[j], views[i]
            con.execute("INSERT OR REPLACE INTO settings VALUES ('savedviews',?)", (json.dumps(views, ensure_ascii=False),))
        return self.saved_views()

    def delete_tag_set(self, set_id):
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            sets = [d for d in self._read_tag_sets(con) if d.get("id") != set_id]
            con.execute("INSERT OR REPLACE INTO settings VALUES ('tagsets',?)", (json.dumps(sets, ensure_ascii=False),))
        return self.tag_sets()

    # ---- saved copies (schema 4) --------------------------------------------
    def set_keep(self, card_id, keep):
        """Turn saved copies on or off for a card. Turning off keeps the copies already saved."""
        with self._db() as con:
            if con.execute("UPDATE cards SET keep_copies=? WHERE id=?", (1 if keep else 0, card_id)).rowcount == 0:
                raise ArchiveError("not_found")
            return self._card(con, card_id)

    def kept_attachments(self):
        with self._db() as con:
            return [dict(r) for r in con.execute(
                "SELECT a.* FROM attachments a JOIN cards c ON c.id=a.card_id WHERE c.keep_copies=1 "
                "AND a.sha256 NOT LIKE 'folder:%' ORDER BY a.rowid")]

    def latest_version(self, path):
        with self._db() as con:
            r = con.execute("SELECT * FROM file_versions WHERE path_key=? ORDER BY captured_at DESC, rowid DESC LIMIT 1",
                            (os.path.normcase(os.path.abspath(path)),)).fetchone()
            return dict(r) if r else None

    def record_version(self, path, sha256, size, mtime_ns):
        """Returns True when this content is new for this location."""
        with self._db() as con:
            cur = con.execute("INSERT OR IGNORE INTO file_versions VALUES (?,?,?,?,?,?)",
                              (os.path.normcase(os.path.abspath(path)), str(path), sha256, size, mtime_ns, now()))
            if cur.rowcount == 0:      # back to an earlier content: remember when it was seen again
                con.execute("UPDATE file_versions SET mtime_ns=? WHERE path_key=? AND sha256=?",
                            (mtime_ns, os.path.normcase(os.path.abspath(path)), sha256))
            return cur.rowcount > 0

    @staticmethod
    def _carry_versions(con, old_path, new_path):
        """A relink keeps the saved history reachable from the new location."""
        con.execute("""INSERT OR IGNORE INTO file_versions
                       SELECT ?, ?, sha256, size, mtime_ns, captured_at FROM file_versions WHERE path_key=?""",
                    (folder_key(new_path), new_path, folder_key(old_path)))

    def versions_for(self, paths):
        keys = {os.path.normcase(os.path.abspath(p)): p for p in paths}
        out = {p: [] for p in paths}
        if not keys:
            return out
        with self._db() as con:
            marks = ",".join("?" * len(keys))
            for r in con.execute(f"SELECT * FROM file_versions WHERE path_key IN ({marks}) ORDER BY captured_at DESC, rowid DESC", list(keys)):
                out[keys[r["path_key"]]].append({"sha256": r["sha256"], "size": r["size"], "captured_at": r["captured_at"], "mtime_ns": r["mtime_ns"]})
        return out

    def version_known(self, sha256):
        with self._db() as con:
            return con.execute("SELECT 1 FROM file_versions WHERE sha256=? LIMIT 1", (sha256,)).fetchone() is not None

    def forget_unlinked_versions(self):
        """Drop version records for locations no card links any more. Returns the hashes still in use."""
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            linked = {folder_key(a["path"]) for a in self._retained_attachments(con)}
            gone = [r[0] for r in con.execute("SELECT DISTINCT path_key FROM file_versions") if r[0] not in linked]
            for key in gone:
                con.execute("DELETE FROM file_versions WHERE path_key=?", (key,))
            return {r[0] for r in con.execute("SELECT DISTINCT sha256 FROM file_versions")}

    def duplicates(self, sha256=None):
        """Files linked more than once (same content), grouped; optionally only one content hash."""
        with self._db() as con:
            rows = con.execute(
                "SELECT a.sha256, a.size, a.id AS att, a.name, a.path, c.id AS card, c.title, c.organize_state "
                "FROM attachments a JOIN cards c ON c.id=a.card_id "
                "WHERE a.sha256 NOT LIKE 'folder:%' AND a.sha256 IN (SELECT sha256 FROM attachments GROUP BY sha256 HAVING COUNT(*) > 1)"
                + (" AND a.sha256=?" if sha256 else "") + " ORDER BY a.size DESC, a.sha256, c.title",
                (sha256,) if sha256 else ()).fetchall()
        groups = {}
        for r in rows:
            g = groups.setdefault(r["sha256"], {"sha256": r["sha256"], "size": r["size"], "items": []})
            g["items"].append({"card": r["card"], "title": r["title"], "state": r["organize_state"],
                               "att": r["att"], "name": r["name"], "path": r["path"]})
        return list(groups.values())

    def _all_cards(self):
        with self._db() as con:
            return self._load_cards(con)

    def all_attachments(self):
        with self._db() as con:
            return [dict(r) for r in con.execute("SELECT id,path,name,sha256,card_id FROM attachments")]

    def wall_catalog(self, state, filters):
        """Take a narrow snapshot for an unsearched, very large work wall.

        Keep the secondary order of list_cards (rowid DESC), its filtering
        semantics and all category/tag memberships. Other orders and filters
        use list_cards unless their equivalence can be proved here. No cache,
        temporary table, schema change or open cursor between HTTP calls.
        """
        f = validate_filters(filters)
        if f["sort"] not in ("updated", "relevance", "title") or any(v for k, v in f.items() if k != "sort"):
            return None
        predicate, args = ("organize_state != 'ignored'", ()) if state is None else ("organize_state=?", (state,))
        order = "updated_at DESC,rowid DESC"
        with self._db() as con:
            con.execute("BEGIN")
            if not con.execute(f"SELECT 1 FROM cards WHERE {predicate} LIMIT 1 OFFSET 8191", args).fetchone():
                return None
            if f["sort"] == "title":
                # Same Unicode normalisation and tie-break as the regular API.
                con.create_function("wall_title", 1, norm)
                order = "wall_title(title),id"
            cur = con.cursor()
            cur.row_factory = None
            rows = cur.execute(f"SELECT id,revision,title,organize_state FROM cards WHERE {predicate} ORDER BY {order}", args).fetchall()
            # Most memberships are sparse. Allocate no per-card arrays for
            # empty cells. Row order within a group is the user's own order.
            categories, tags = {}, {}
            for key, name in cur.execute("SELECT x.card_id,c.name FROM card_categories x JOIN categories c ON c.id=x.category_id ORDER BY x.position"):
                categories.setdefault(key, []).append(name)
            for key, name, group in cur.execute("SELECT x.card_id,t.name,t.group_name FROM card_tags x JOIN tags t ON t.id=x.tag_id ORDER BY x.position"):
                tags.setdefault(key, []).append({"name": name, "group": group})
            first = [item[0] for item in rows[:96] + rows[-48:]]
            pages, covers = self._wall_page(con, first)
        return rows, categories, tags, pages, covers

    @classmethod
    def _wall_page(cls, con, ids):
        assert 0 < len(ids) <= 192
        cards = cls._read_cards(con, candidates=ids)
        keys = ["cover:" + key for key in ids]
        slots = ",".join("?" for key in keys)
        manual = {r[0][6:] for r in con.execute(f"SELECT key FROM settings WHERE key IN ({slots})", keys)}
        return cards, manual

    def wall_page(self, ids):
        """Read a single viewport and its linked records at the same instant."""
        with self._db() as con:
            con.execute("BEGIN")
            return self._wall_page(con, ids)

    def list_cards(self, query="", state=None, *, filters=None, content=None, same_locations=None, wall_read=False):
        """content: optional callable(terms) -> {term: {attachment_id: [hit, ...]}} from the content index.
        Every term must match the card's own fields or the text of one of its attachments."""
        filters = validate_filters(filters)
        query = text(query, 500)
        plan = Query(query)
        if query and not plan:
            return []
        hits = content(plan.words) if content and plan.words else {}
        with self._db() as con:
            result = []
            if wall_read and plan:
                # Include the shortlist and all four relation queries in one
                # read transaction. Nothing is persisted or kept across reads.
                con.execute("BEGIN")
                try:
                    candidates = self._wall_candidates(con, plan, hits)
                    snapshot = self._read_cards(con, candidates=candidates)
                finally:
                    con.commit()
            else:
                snapshot = self._load_cards(con)
            for card in snapshot:
                if state is not None and card["organize_state"] != state:
                    continue
                if state is None and card["organize_state"] == "ignored":
                    continue
                if not accepts_filters(card, filters):
                    continue
                # The unsearched wall still applies filters and the sort below. There are
                # no snippets to build, even if a card contains pages of rich notes.
                if not plan:
                    card["matches"] = []
                    result.append(card)
                elif plan.explain(card, hits):
                    result.append(card)
            if result and same_locations and len(plan.words) > 1:
                ids = {aid for c in result for aid in c['proof']['best']}
                if ids:
                    grouped = same_locations(plan.words, hits, ids)
                    for card in result:
                        plan.together(card, grouped)
            if filters['sort'] == 'relevance':
                if plan:
                    result.sort(key=lambda c: c['date'] or '', reverse=True)
                    result.sort(key=lambda c: (c['proof']['tier'],
                                               not any(m.get('together') for m in c['matches'])))
            elif filters['sort'] == 'title':
                result.sort(key=lambda c: (norm(c['title']), c['id']))
            elif filters['sort'] in ('content_newest', 'content_oldest'):
                dated = sorted((c for c in result if c['date']), key=lambda c: c['date'],
                               reverse=filters['sort'] == 'content_newest')
                result = dated + [c for c in result if not c['date']]
            return result

    def delete(self, card_id, expected_revision):
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            card = self._card(con, card_id)
            if card["revision"] != expected_revision:
                raise ArchiveError("conflict")
            self._trash(con, card, "deleted")
            # Suppress rediscovery of deleted watched links; originals remain untouched.
            self._detach_discoveries(con, card_id)
            self._remove_card(con, card_id)

    # ---- recently deleted ------------------------------------------------------
    # A card removed by the user (deleted, merged into another, emptied by a split) is kept for
    # TRASH_DAYS days as a snapshot in the settings table ("trash:<id>"), so it can be put back.
    # Older versions of the program simply ignore these rows.
    TRASH_DAYS = 30
    TRASH_MAX = 2000
    _CARD_FLAGS = ("curated:", "summary_stale:")    # curated: left by 1.7.0, no longer used; removed with the card

    @classmethod
    def _remove_card(cls, con, card_id):
        con.execute("DELETE FROM settings WHERE key IN (SELECT 'tableindex:' || id FROM attachments WHERE card_id=?)",
                    (card_id,))
        con.executemany("DELETE FROM settings WHERE key=?",
                        ((prefix + card_id,) for prefix in ("cover:", "coverpref:", *cls._CARD_FLAGS)))
        con.execute("DELETE FROM cards WHERE id=?", (card_id,))

    @classmethod
    def _trash(cls, con, card, reason, note=""):
        covers = {r[0]: r[1] for r in con.execute("SELECT key,value FROM settings WHERE key IN (?,?)",
                                                   ("cover:" + card["id"], "coverpref:" + card["id"]))}
        flags = {r[0]: r[1] for r in con.execute("SELECT key,value FROM settings WHERE key IN (?,?)",
                                                tuple(prefix + card["id"] for prefix in cls._CARD_FLAGS))}
        snap = {k: card[k] for k in ("id", "title", "summary", "notes", "content_date", "created_at", "organize_state",
                                     "keep_copies", "categories", "tags")}
        snap["attachments"] = [{k: a[k] for k in ("id", "path", "name", "sha256", "size", "mtime_ns")} for a in card["attachments"]]
        entry = {"deleted_at": now(), "reason": reason, "note": note[:300], "card": snap, "covers": covers, "flags": flags,
                 "profiles": cls._table_profiles(con, (a["id"] for a in snap["attachments"]))}
        con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("trash:" + card["id"], json.dumps(entry, ensure_ascii=False)))

    @staticmethod
    def _trash_rows(con):
        out = []
        for key, value in con.execute("SELECT key,value FROM settings WHERE key LIKE 'trash:%'"):
            try:
                entry = json.loads(value)
                entry["key"] = key
                out.append(entry)
            except (ValueError, TypeError):
                continue
        out.sort(key=lambda e: e.get("deleted_at", ""), reverse=True)
        return out

    @classmethod
    def _retained_attachments(cls, con):
        yield from con.execute("SELECT * FROM attachments")
        for entry in cls._trash_rows(con):
            for attachment in (entry.get("card") or {}).get("attachments", []):
                if isinstance(attachment, dict) and isinstance(attachment.get("path"), str):
                    yield attachment

    def trash_purge(self, today=None):
        """Forget what was deleted more than TRASH_DAYS days ago (and keep at most TRASH_MAX)."""
        limit = ((today or datetime.now(timezone.utc)) - timedelta(days=self.TRASH_DAYS)).isoformat(timespec="seconds")
        with self._db() as con:
            rows = self._trash_rows(con)
            gone = [e["key"] for i, e in enumerate(rows) if e.get("deleted_at", "") < limit or i >= self.TRASH_MAX]
            for key in gone:
                con.execute("DELETE FROM settings WHERE key=?", (key,))
        return len(gone)

    def trash_list(self):
        self.trash_purge()
        with self._db() as con:
            rows = self._trash_rows(con)
        return [{"id": e["card"]["id"], "title": e["card"]["title"], "deleted_at": e["deleted_at"], "reason": e["reason"],
                 "note": e.get("note", ""), "files": [a["name"] for a in e["card"]["attachments"]][:20],
                 "file_count": len(e["card"]["attachments"]), "categories": e["card"]["categories"],
                 "summary": e["card"]["summary"][:200], "state": e["card"]["organize_state"]} for e in rows]

    def trash_count(self):
        with self._db() as con:
            return con.execute("SELECT count(*) FROM settings WHERE key LIKE 'trash:%'").fetchone()[0]

    def trash_restore(self, card_id):
        """Put a deleted card back, with its files, categories, tags, cover and watched-folder tracking."""
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT value FROM settings WHERE key=?", ("trash:" + card_id,)).fetchone()
            if not row:
                raise ArchiveError("not_found")
            entry = json.loads(row[0])
            c = entry["card"]
            nid = c["id"] if not con.execute("SELECT 1 FROM cards WHERE id=?", (c["id"],)).fetchone() else uuid4().hex
            stamp = now()
            con.execute("INSERT INTO cards(id,title,summary,notes,content_date,created_at,updated_at,organize_state,keep_copies) VALUES (?,?,?,?,?,?,?,?,?)",
                        (nid, c["title"], c["summary"], c["notes"], c["content_date"], c["created_at"], stamp, c["organize_state"], int(bool(c["keep_copies"]))))
            for a in c["attachments"]:
                aid = a["id"] if not con.execute("SELECT 1 FROM attachments WHERE id=?", (a["id"],)).fetchone() else uuid4().hex
                con.execute("INSERT OR IGNORE INTO attachments VALUES (?,?,?,?,?,?,?)",
                            (aid, nid, a["path"], a["name"], a["sha256"], a["size"], a["mtime_ns"]))
                if profile := (entry.get("profiles") or {}).get(a["id"]):
                    con.execute("INSERT INTO settings VALUES (?,?)", ("tableindex:" + aid, json.dumps(profile, ensure_ascii=False)))
                # A watched file let go when the card was deleted belongs to the card again.
                key = os.path.normcase(os.path.abspath(a["path"]))
                for item in con.execute("SELECT path_key,path FROM discovered_items WHERE card_id IS NULL").fetchall():
                    if os.path.normcase(os.path.abspath(item["path"])) == key:
                        con.execute("UPDATE discovered_items SET card_id=?,disposition='tracked' WHERE path_key=?", (nid, item["path_key"]))
            self._link_categories(con, nid, normalize_categories(c["categories"]), stamp)
            self._link_tags(con, nid, normalize_tags(c["tags"]), stamp)
            for key, value in {**entry.get("covers", {}), **entry.get("flags", {})}.items():
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key.split(":", 1)[0] + ":" + nid, value))
            con.execute("DELETE FROM settings WHERE key=?", ("trash:" + card_id,))
            return self._card(con, nid)

    def trash_forget(self, card_id=None):
        """Delete one entry for good, or all of them."""
        with self._db() as con:
            if card_id:
                con.execute("DELETE FROM settings WHERE key=?", ("trash:" + card_id,))
            else:
                con.execute("DELETE FROM settings WHERE key LIKE 'trash:%'")

    def remembered_categories(self):
        """Every category, in the user's order. Categories outlive the cards that used them."""
        with self._db() as con:
            return [r[0] for r in con.execute("SELECT name FROM categories ORDER BY position,name_key")]

    def remembered_tags(self):
        with self._db() as con:
            return [{"name": r["name"], "group": r["group_name"]} for r in
                    con.execute("SELECT * FROM tags ORDER BY group_key,name_key")]

    def filter_options(self):
        return {"categories": self.remembered_categories(), "tags": self.remembered_tags()}

    # ---- managing categories and tags --------------------------------------
    # Each change bumps the revision of every card it touches, so an editor that
    # still shows the old name cannot save it back over the change.
    @staticmethod
    def _bump(con, card_ids):
        for cid in set(card_ids):
            con.execute("UPDATE cards SET revision=revision+1 WHERE id=?", (cid,))

    def vocabulary(self):
        with self._db() as con:
            categories = [dict(r) for r in con.execute("""
                SELECT c.id,c.name,c.position,count(x.card_id) AS count,
                       sum(CASE WHEN k.organize_state<>'ignored' THEN 1 ELSE 0 END) AS visible
                FROM categories c LEFT JOIN card_categories x ON x.category_id=c.id LEFT JOIN cards k ON k.id=x.card_id
                GROUP BY c.id ORDER BY c.position,c.name_key""")]
            tags = [dict(r) for r in con.execute("""
                SELECT t.id,t.name,t.group_name AS "group",count(x.card_id) AS count
                FROM tags t LEFT JOIN card_tags x ON x.tag_id=t.id
                GROUP BY t.id ORDER BY t.group_key,t.name_key""")]
            # A parent's total counts each card once, whether it sits in the parent or a subcategory.
            links = con.execute("""SELECT c.name_key, x.card_id FROM card_categories x JOIN categories c ON c.id=x.category_id
                                    JOIN cards k ON k.id=x.card_id WHERE k.organize_state<>'ignored'""").fetchall()
        sep = CATEGORY_SEP
        for c in categories:
            c["visible"] = c["visible"] or 0
            c["parent"] = category_parent(c["name"])
            key = norm(c["name"])
            c["total"] = len({cid for k, cid in links if k == key or k.startswith(key + sep)}) if not c["parent"] else c["visible"]
        return {"categories": categories, "tags": tags}

    @staticmethod
    def _one_name(value, limit, code):
        if not isinstance(value, str) or not value.strip() or len(value) > limit:
            raise ArchiveError(code)
        return value.strip()

    def create_category(self, name):
        name = category_name(self._one_name(name, 170, "invalid_categories"))
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if con.execute("SELECT 1 FROM categories WHERE name_key=?", (norm(name),)).fetchone():
                raise ArchiveError("name_exists", name)
            return self._category_id(con, name, now())

    @staticmethod
    def _children(con, name):
        prefix = norm(name) + CATEGORY_SEP
        return [r for r in con.execute("SELECT id,name,name_key FROM categories") if r["name_key"].startswith(prefix)]

    def create_tag(self, name, group=""):
        """A tag on its own, before any card uses it. The same name may exist in other groups
        (e.g. #Boost converter under 專案 and under 主題): they are different tags."""
        tag = normalize_tags([{"name": name if isinstance(name, str) else "", "group": group if isinstance(group, str) else ""}])[0]
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if con.execute("SELECT 1 FROM tags WHERE group_key=? AND name_key=?", (norm(tag["group"]), norm(tag["name"]))).fetchone():
                raise ArchiveError("name_exists", tag["name"])
            return self._tag_id(con, tag["name"], tag["group"], now())

    def rename_category(self, category_id, name):
        """Rename, or move: "Parent › Name" puts a category under a parent, a plain name makes it top-level.
        Renaming a parent renames its subcategories with it."""
        name = category_name(self._one_name(name, 170, "invalid_categories"))
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT name FROM categories WHERE id=?", (category_id,)).fetchone()
            if not row:
                raise ArchiveError("not_found")
            other = con.execute("SELECT id FROM categories WHERE name_key=? AND id<>?", (norm(name), category_id)).fetchone()
            if other:
                raise ArchiveError("name_exists", name)
            children = self._children(con, row["name"])
            if children and category_parent(name):
                raise ArchiveError("category_has_children")          # only one level of subcategories
            parent = category_parent(name)
            if parent and norm(parent) == norm(row["name"]):
                raise ArchiveError("invalid_categories")
            if parent:
                self._category_id(con, parent, now())
            moved = [(category_id, name)] + [(c["id"], name + c["name"][len(row["name"]):]) for c in children]
            touched = []
            for cid, new_name in moved:
                con.execute("UPDATE categories SET name=?,name_key=? WHERE id=?", (new_name, norm(new_name), cid))
                touched += [r[0] for r in con.execute("SELECT card_id FROM card_categories WHERE category_id=?", (cid,))]
            self._bump(con, touched)

    def _no_children(self, ids):
        with self._db() as con:
            for vid in ids:
                row = con.execute("SELECT name FROM categories WHERE id=?", (vid,)).fetchone()
                if row and self._children(con, row["name"]):
                    raise ArchiveError("category_has_children")

    def merge_categories(self, source_ids, target_id):
        if isinstance(source_ids, list):
            self._no_children(source_ids)
        return self._merge(source_ids, target_id, "categories", "card_categories", "category_id")

    def delete_category(self, category_id):
        self._no_children([category_id])
        return self._delete(category_id, "categories", "card_categories", "category_id")

    def place_category(self, category_id, index):
        """Move a category to a place among its siblings (dragging it in the sidebar).
        Top-level categories are ordered among themselves, subcategories within their parent."""
        if not isinstance(index, int) or isinstance(index, bool) or index < 0:
            raise ArchiveError("invalid_request")
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            rows = con.execute("SELECT id,name FROM categories ORDER BY position,name_key").fetchall()
            me = next((r for r in rows if r["id"] == category_id), None)
            if me is None:
                raise ArchiveError("not_found")
            parent = norm(category_parent(me["name"]) or "")
            same = lambda r: norm(category_parent(r["name"]) or "") == parent
            slots = [i for i, r in enumerate(rows) if same(r)]
            siblings = [rows[i]["id"] for i in slots]
            siblings.remove(category_id)
            siblings.insert(min(index, len(siblings)), category_id)
            order = [r["id"] for r in rows]
            for slot, cid in zip(slots, siblings):
                order[slot] = cid
            for position, cid in enumerate(order):
                con.execute("UPDATE categories SET position=? WHERE id=?", (position, cid))

    def move_category(self, category_id, step):
        """One place up or down among its siblings."""
        if step not in (-1, 1):
            raise ArchiveError("invalid_request")
        with self._db() as con:
            rows = con.execute("SELECT id,name FROM categories ORDER BY position,name_key").fetchall()
        me = next((r for r in rows if r["id"] == category_id), None)
        if me is None:
            raise ArchiveError("not_found")
        parent = norm(category_parent(me["name"]) or "")
        siblings = [r["id"] for r in rows if norm(category_parent(r["name"]) or "") == parent]
        j = siblings.index(category_id) + step
        if 0 <= j < len(siblings):
            self.place_category(category_id, j)

    def rename_tag(self, tag_id, name, group):
        tag = normalize_tags([{"name": name, "group": group if isinstance(group, str) else ""}])[0]
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if not con.execute("SELECT 1 FROM tags WHERE id=?", (tag_id,)).fetchone():
                raise ArchiveError("not_found")
            other = con.execute("SELECT id FROM tags WHERE group_key=? AND name_key=? AND id<>?",
                                (norm(tag["group"]), norm(tag["name"]), tag_id)).fetchone()
            if other:
                raise ArchiveError("name_exists", tag["name"])
            con.execute("UPDATE tags SET name=?,group_name=?,name_key=?,group_key=? WHERE id=?",
                        (tag["name"], tag["group"], norm(tag["name"]), norm(tag["group"]), tag_id))
            self._bump(con, [r[0] for r in con.execute("SELECT card_id FROM card_tags WHERE tag_id=?", (tag_id,))])

    def rename_tag_group(self, group, new_group):
        """Rename a whole group. A tag that already exists under the new group name is merged into it."""
        old_key = norm(self._one_name(group, 40, "invalid_tags"))
        new_group = self._one_name(new_group, 40, "invalid_tags")
        merged = 0
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            rows = con.execute("SELECT id,name_key FROM tags WHERE group_key=?", (old_key,)).fetchall()
            if not rows:
                raise ArchiveError("not_found")
            touched = []
            for r in rows:
                touched += [x[0] for x in con.execute("SELECT card_id FROM card_tags WHERE tag_id=?", (r["id"],))]
                twin = con.execute("SELECT id FROM tags WHERE group_key=? AND name_key=? AND id<>?",
                                   (norm(new_group), r["name_key"], r["id"])).fetchone()
                if twin:
                    self._move_links(con, "card_tags", "tag_id", r["id"], twin[0])
                    con.execute("DELETE FROM tags WHERE id=?", (r["id"],))
                    merged += 1
                else:
                    con.execute("UPDATE tags SET group_name=?,group_key=? WHERE id=?", (new_group, norm(new_group), r["id"]))
            self._bump(con, touched)
        return {"merged": merged}

    def merge_tags(self, source_ids, target_id):
        return self._merge(source_ids, target_id, "tags", "card_tags", "tag_id")

    def delete_tag(self, tag_id):
        return self._delete(tag_id, "tags", "card_tags", "tag_id")

    @staticmethod
    def _move_links(con, link_table, column, source, target):
        # A card already linked to the target keeps that link; its source link is dropped.
        con.execute(f"UPDATE OR IGNORE {link_table} SET {column}=? WHERE {column}=?", (target, source))
        con.execute(f"DELETE FROM {link_table} WHERE {column}=?", (source,))

    def _merge(self, source_ids, target_id, table, link_table, column):
        if not isinstance(source_ids, list) or not source_ids or len(source_ids) > 200 or target_id in source_ids:
            raise ArchiveError("merge_choice")
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            for vid in [target_id, *source_ids]:
                if not con.execute(f"SELECT 1 FROM {table} WHERE id=?", (vid,)).fetchone():
                    raise ArchiveError("not_found")
            touched = []
            for source in dict.fromkeys(source_ids):
                touched += [r[0] for r in con.execute(f"SELECT card_id FROM {link_table} WHERE {column}=?", (source,))]
                self._move_links(con, link_table, column, source, target_id)
                con.execute(f"DELETE FROM {table} WHERE id=?", (source,))
            self._bump(con, touched)
            return len(set(touched))

    def _delete(self, vid, table, link_table, column):
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            if not con.execute(f"SELECT 1 FROM {table} WHERE id=?", (vid,)).fetchone():
                raise ArchiveError("not_found")
            touched = [r[0] for r in con.execute(f"SELECT card_id FROM {link_table} WHERE {column}=?", (vid,))]
            con.execute(f"DELETE FROM {table} WHERE id=?", (vid,))      # links go with it (ON DELETE CASCADE)
            self._bump(con, touched)
            return len(touched)

    def setting(self, key, default=None):
        with self._db() as con:
            row = con.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
            return row[0] if row else default

    def set_setting(self, key, value):
        allowed = {"language": ("zh-TW", "zh-CN", "en"), "covers:powerpoint": ("0", "1")}
        if value not in allowed.get(key, ()):
            raise ArchiveError("invalid_setting")
        with self._db() as con:
            con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key, value))

    def attachment(self, card_id, attachment_id):
        card = self.get(card_id)
        for a in card["attachments"]:
            if a["id"] == attachment_id:
                return a
        raise ArchiveError("attachment_missing")

    def check_attachment(self, card_id, attachment_id):
        a = self.attachment(card_id, attachment_id)
        if is_folder_attachment(a):
            # A folder's contents are expected to change: no "changed" question, the names are just followed.
            try:
                current = folder_fingerprint(a["path"])
            except ArchiveError as e:
                if e.code not in ("missing", "unreadable", "not_folder"):
                    raise
                return {"state": "missing" if e.code == "not_folder" else e.code, "attachment": a, "current": None}
            if current["sha256"] != a["sha256"]:
                with self._db() as con:
                    con.execute("UPDATE attachments SET sha256=?,size=?,mtime_ns=? WHERE id=?",
                                (current["sha256"], current["size"], current["mtime_ns"], a["id"]))
            return {"state": "ok", "attachment": a, "current": current}
        try:
            current = fingerprint(a["path"])
            return {"state": "ok" if current["sha256"] == a["sha256"] else "changed",
                    "attachment": a, "current": current}
        except ArchiveError as e:
            if e.code not in ("missing", "unreadable", "not_file", "file_unstable"):
                raise
            return {"state": e.code, "attachment": a, "current": None}

    def accept_version(self, card_id, attachment_id):
        """The linked file was edited on purpose: remember its current content, so it is no longer
        reported as changed. Every link to the same location follows. Returns the card."""
        a = self.attachment(card_id, attachment_id)
        if is_folder_attachment(a):
            return self.get(card_id)            # folders are always followed (check_attachment)
        current = fingerprint(a["path"])
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            key = os.path.normcase(os.path.abspath(a["path"]))
            owners = set()
            for row in con.execute("SELECT id,card_id,path,sha256 FROM attachments").fetchall():
                if os.path.normcase(os.path.abspath(row["path"])) == key and row["sha256"] != current["sha256"]:
                    con.execute("UPDATE attachments SET sha256=?,size=?,mtime_ns=? WHERE id=?",
                                (current["sha256"], current["size"], current["mtime_ns"], row["id"]))
                    owners.add(row["card_id"])
            for owner in owners:
                con.execute("UPDATE cards SET revision=revision+1, updated_at=? WHERE id=?", (now(), owner))
                self._mark_summary_stale(con, owner)
            con.execute("UPDATE discovered_items SET source_state='ok' WHERE card_id=? AND source_state='changed'", (card_id,))
            return self._card(con, card_id)

    def relocate(self, card_id, attachment_id, new_path, expected_revision,
                 confirmed_hash=None):
        old = self.attachment(card_id, attachment_id)
        new = link_fingerprint(self._safe_source(new_path))
        if is_folder_sha(new["sha256"]) != is_folder_sha(old["sha256"]):
            raise ArchiveError("relocate_kind", new_path)       # a file link takes a file, a folder link a folder
        if is_folder_sha(new["sha256"]):
            confirmed_hash = new["sha256"]                     # a folder's names may differ: never a content question
        if new["sha256"] != old["sha256"] and confirmed_hash != new["sha256"]:
            raise ArchiveError("different_content", new_path, sha256=new["sha256"])
        with self._db() as con:
            con.execute("BEGIN IMMEDIATE")
            card = self._card(con, card_id)
            if card["revision"] != expected_revision:
                raise ArchiveError("conflict")
            if any(a["id"] != attachment_id and os.path.normcase(a["path"]) == os.path.normcase(new["path"])
                   for a in card["attachments"]):
                raise ArchiveError("already_linked")
            self._detach_discoveries(con, card_id, [a["path"] for a in card["attachments"] if a["id"] != attachment_id] + [new["path"]])
            con.execute("UPDATE attachments SET path=?,name=?,sha256=?,size=?,mtime_ns=? WHERE id=? AND card_id=?",
                        (new["path"], new["name"], new["sha256"], new["size"], new["mtime_ns"], attachment_id, card_id))
            self._carry_versions(con, old["path"], new["path"])
            if old["sha256"] != new["sha256"]:
                self._mark_summary_stale(con, card_id)
            con.execute("UPDATE discovered_items SET card_id=?,disposition='tracked',source_state='pending',stable_since=0 WHERE path_key=?",
                        (card_id, os.path.normcase(os.path.abspath(new['path']))))
            con.execute("UPDATE cards SET revision=revision+1,updated_at=? WHERE id=?", (now(), card_id))
        return self.get(card_id)
