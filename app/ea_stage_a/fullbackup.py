"""Whole-archive backup to one .zip, and restore into a new folder.

What goes in: a consistent snapshot of the database (cards, links, categories, tags, settings,
custom covers), saved copies in vault/ and linked files managed in Dropped/. What stays out: derived data
that is rebuilt on its own (content index, slide covers) and the small database snapshots in
backups/. Original files that only have a link are NOT in the zip; the card keeps its link.

Restore never touches an existing archive: it always unpacks into a fresh folder and opens that.
"""
from contextlib import closing
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
import tempfile
import zipfile

from .store import Archive, ArchiveError, DB_NAME, SCHEMA_VERSION, fingerprint, folder_key, now as utc_now

FORMAT = "engineering-archive-backup"
VAULT = "vault"
MAX_MEMBERS = 1_000_000
_VAULT_NAME = re.compile(r"^vault/[0-9a-f]{2}/[0-9a-f]{64}$")


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _snapshot(db_path, target):
    source = sqlite3.connect(Path(db_path).as_uri() + "?mode=ro", uri=True)
    try:
        copy = sqlite3.connect(target)
        try:
            source.backup(copy)
            copy.execute("PRAGMA journal_mode=DELETE")         # one self-contained file, whatever the archive uses
            if copy.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise ArchiveError("damaged_database")
            cards = copy.execute("SELECT COUNT(*) FROM cards").fetchone()[0]
            attachments = copy.execute("SELECT COUNT(*) FROM attachments").fetchone()[0]
            schema = copy.execute("PRAGMA user_version").fetchone()[0]
        finally:
            copy.close()
    finally:
        source.close()
    return {"cards": cards, "attachments": attachments, "schema": schema}


def _include_dropped(db_copy, folder, blobs):
    """Add Dropped files as vault versions in the snapshot, without copying into the live vault."""
    captured = missing = 0
    con = sqlite3.connect(db_copy)
    con.row_factory = sqlite3.Row
    try:
        with con:
            paths = {Path(a["path"]) for a in Archive._retained_attachments(con)}
            for path in sorted(paths):
                if path.parent != folder:
                    continue
                try:
                    if path.is_symlink():
                        raise ArchiveError("not_file", path)
                    file = fingerprint(path)
                except ArchiveError as e:
                    if e.code == "file_unstable":
                        raise
                    known = con.execute("SELECT sha256 FROM file_versions WHERE path_key=?", (folder_key(str(path)),))
                    missing += not any(row[0] in blobs for row in known)
                    continue
                blobs.setdefault(file["sha256"], path)
                con.execute("INSERT OR IGNORE INTO file_versions VALUES (?,?,?,?,?,?)",
                            (folder_key(file["path"]), file["path"], file["sha256"],
                             file["size"], file["mtime_ns"], utc_now()))
                captured += 1
    finally:
        con.close()
    return captured, missing


def _write_blob(z, sha, path):
    """Verify the bytes being written are still the expected version."""
    digest = hashlib.sha256()
    with open(path, "rb") as source, z.open(f"{VAULT}/{sha[:2]}/{sha}", "w", force_zip64=True) as target:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            target.write(chunk)
            digest.update(chunk)
    if digest.hexdigest() != sha:
        raise ArchiveError("backup_invalid", f"saved content {sha[:12]} changed during backup or is damaged")


def _registered(db_path):
    """sha256 -> one path, for every saved copy the database says exists."""
    with closing(sqlite3.connect(db_path)) as con:
        return {sha: path for sha, path in con.execute("SELECT sha256, min(path) FROM file_versions GROUP BY sha256")}


def create(archive, dest_dir, app_version, *, now=None, progress=None):
    """Write <dest_dir>/EngineeringArchive-backup-<time>.zip and return its path and summary."""
    dest_dir = Path(dest_dir)
    if not dest_dir.is_dir():
        raise ArchiveError("folder_unavailable", dest_dir)
    try:
        dest_dir.resolve().relative_to(Path(archive.directory).resolve())
        inside = True
    except ValueError:
        inside = False
    stamp = (now or datetime.now()).strftime("%Y%m%d-%H%M%S")
    target = dest_dir / f"EngineeringArchive-backup-{stamp}.zip"
    part = target.with_suffix(".zip.part")
    vault = Path(archive.directory) / VAULT
    with archive.vault_lock, tempfile.TemporaryDirectory(prefix="ea-fullbackup-") as tmp:
        if target.exists():
            raise ArchiveError("busy")
        blobs = {p.name: p for p in vault.glob("??/*") if p.is_file()
                 and _VAULT_NAME.fullmatch(f"{VAULT}/{p.parent.name}/{p.name}") and p.parent.name == p.name[:2]}
        db_copy = Path(tmp) / DB_NAME
        try:
            info = _snapshot(archive.path, db_copy)
        except sqlite3.Error as e:
            raise ArchiveError("damaged_database", str(e)) from e
        dropped, dropped_missing = _include_dropped(db_copy, archive.directory.parent / "Dropped", blobs)
        # Saved copies the database lists but the vault folder no longer has (1.9.9). They are already gone
        # from this PC, so the backup cannot hold them; it is still made, but says so instead of passing as complete.
        missing = {sha: path for sha, path in _registered(db_copy).items() if sha not in blobs}
        manifest = {"format": FORMAT, "version": 1, "app": app_version, "created": (now or datetime.now()).astimezone().isoformat(timespec="seconds"),
                    "source": str(archive.directory), "database_sha256": _sha256(db_copy), **info,
                    "vault_files": len(blobs), "vault_bytes": sum(p.stat().st_size for p in blobs.values()),
                    "dropped_files": dropped, "dropped_missing": dropped_missing,
                    "vault_sha256": sorted(blobs), "vault_missing": len(missing),
                    "vault_missing_files": sorted(missing.values())[:50]}
        try:
            with zipfile.ZipFile(part, "w", allowZip64=True) as z:
                z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2), zipfile.ZIP_DEFLATED)
                z.write(db_copy, DB_NAME, compress_type=zipfile.ZIP_DEFLATED)
                for i, (sha, source) in enumerate(sorted(blobs.items()), 1):
                    # Saved copies are mostly already-compressed Office files: store them as they are.
                    _write_blob(z, sha, source)
                    if progress:
                        progress(i, len(blobs))
            check(part)
            os.replace(part, target)
        except BaseException:
            part.unlink(missing_ok=True)
            raise
    return {"path": str(target), "size": target.stat().st_size, "inside_archive": inside, **manifest}


def check(path):
    """Open a backup zip and confirm it is complete. Returns its manifest."""
    path = Path(path)
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            if "manifest.json" not in names or DB_NAME not in names:
                raise ArchiveError("backup_invalid", "missing parts")
            manifest = json.loads(z.read("manifest.json").decode("utf-8"))
            if manifest.get("format") != FORMAT:
                raise ArchiveError("backup_invalid", "not an Engineering Archive backup")
            if manifest.get("schema", 0) > SCHEMA_VERSION:
                raise ArchiveError("backup_newer", manifest.get("schema"))
            if len(names) > MAX_MEMBERS:
                raise ArchiveError("backup_invalid", "too many files")
            if len(set(names)) != len(names):
                raise ArchiveError("backup_invalid", "duplicate entries")
            for n in names:
                if n not in ("manifest.json", DB_NAME) and (not _VAULT_NAME.fullmatch(n) or n[6:8] != n[9:11]):
                    raise ArchiveError("backup_invalid", f"unexpected entry {n!r}")
            h = hashlib.sha256()
            with z.open(DB_NAME) as f:
                for chunk in iter(lambda: f.read(1024 * 1024), b""):
                    h.update(chunk)
            if h.hexdigest() != manifest.get("database_sha256"):
                raise ArchiveError("backup_invalid", "database checksum differs")
            inside = {n.rsplit("/", 1)[1] for n in names if n.startswith(VAULT + "/")}
            promised = manifest.get("vault_sha256")
            if isinstance(promised, list):                     # 1.9.9+: every listed copy must be inside
                gone = set(promised) - inside
                if gone:
                    raise ArchiveError("backup_invalid", f"{len(gone)} saved copies missing from the zip")
            elif isinstance(manifest.get("vault_files"), int) and len(inside) < manifest["vault_files"]:
                raise ArchiveError("backup_invalid", "saved copies missing from the zip")
            bad = z.testzip()
            if bad:
                raise ArchiveError("backup_invalid", f"damaged entry {bad!r}")
    except (zipfile.BadZipFile, OSError, ValueError, KeyError) as e:
        raise ArchiveError("backup_invalid", str(e)) from e
    return manifest


def restore(path, parent, *, now=None):
    """Unpack a checked backup into a new folder under `parent`; returns that folder."""
    manifest = check(path)
    parent = Path(parent)
    parent.mkdir(parents=True, exist_ok=True)
    base = "Restored-" + (now or datetime.now()).strftime("%Y%m%d-%H%M%S")
    folder, n = parent / base, 1
    while folder.exists():
        n += 1
        folder = parent / f"{base}-{n}"
    work = Path(tempfile.mkdtemp(prefix=folder.name + "-", suffix=".part", dir=parent))
    try:
        with zipfile.ZipFile(path) as z:
            for name in z.namelist():
                if name == "manifest.json":
                    continue
                rel = PurePosixPath(name)
                out = work.joinpath(*rel.parts)          # names were checked against a strict pattern
                out.parent.mkdir(parents=True, exist_ok=True)
                with z.open(name) as src, open(out, "wb") as dst:
                    shutil.copyfileobj(src, dst, 1024 * 1024)
                if rel.parts[0] == VAULT and _sha256(out) != rel.name:
                    raise ArchiveError("backup_invalid", f"saved copy {rel.name[:12]} is damaged")
        con = sqlite3.connect(work / DB_NAME)
        try:
            if con.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise ArchiveError("backup_invalid", "database check failed")
            # Every copy the restored database lists is in the zip, or the backup said up front it was missing.
            listed = {r[0] for r in con.execute("SELECT DISTINCT sha256 FROM file_versions")}
            present = {p.name for p in (work / VAULT).glob("??/*")} if (work / VAULT).is_dir() else set()
            unexplained = len(listed - present) - int(manifest.get("vault_missing") or 0)
            if unexplained > 0:
                raise ArchiveError("backup_invalid", f"{unexplained} saved copies listed in the database are not in the zip")
            # Settings that point at this PC's folders still apply; slide covers and the content
            # index are rebuilt on their own.
        finally:
            con.close()
        os.replace(work, folder)
    except BaseException:
        shutil.rmtree(work, ignore_errors=True)
        raise
    return folder, manifest
