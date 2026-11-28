"""Backups of the card database (workwall.sqlite3): one made by hand ("Back up now") and one made
automatically each day the program is used. Only the database is copied: it holds the cards, categories,
tags, links and settings; the content index and covers are rebuilt from the files.

Automatic backups are named workwall-auto-YYYYMMDD.sqlite3 and kept for the last KEEP_DAYS days, plus the
newest one of each of the last KEEP_WEEKS weeks. Backups made by hand are never deleted by the program.
"""
from datetime import date, datetime, timedelta
from pathlib import Path
import re
import sqlite3

from .store import ArchiveError

KEEP_DAYS = 7
KEEP_WEEKS = 8
_AUTO = re.compile(r"workwall-auto-(\d{8})\.sqlite3$")


def snapshot(database, target):
    """Consistent single-file copy of a live SQLite database, checked after writing."""
    target = Path(target)
    if target.exists():
        raise ArchiveError("busy")
    tmp = target.with_name(target.name + ".part")
    tmp.unlink(missing_ok=True)
    try:
        source = sqlite3.connect(Path(database).as_uri() + "?mode=ro", uri=True)
        try:
            copy = sqlite3.connect(tmp)
            try:
                source.backup(copy)
                copy.execute("PRAGMA journal_mode=DELETE")     # one self-contained file, whatever the archive uses
                ok = copy.execute("PRAGMA quick_check").fetchone()[0] == "ok"
            finally:
                copy.close()
        finally:
            source.close()
    except sqlite3.Error as e:
        tmp.unlink(missing_ok=True)
        raise ArchiveError("damaged_database", str(e)) from e
    if not ok:
        tmp.unlink(missing_ok=True)
        raise ArchiveError("damaged_database")
    tmp.replace(target)                    # a half-written copy never carries a backup's name
    return target


def daily(archive, today=None):
    """Make today's automatic backup if there is none yet, then thin out old ones. Returns the new file or None."""
    today = today or date.today()
    folder = archive.directory / "backups"
    folder.mkdir(exist_ok=True)
    target = folder / f"workwall-auto-{today:%Y%m%d}.sqlite3"
    made = None
    if not target.exists():
        made = snapshot(archive.path, target)
    prune(folder, today)
    return made


def prune(folder, today):
    """Keep the automatic backups of the last KEEP_DAYS days and the newest one of each of the last KEEP_WEEKS weeks."""
    autos = []
    for p in Path(folder).glob("workwall-auto-*.sqlite3"):
        m = _AUTO.match(p.name)
        if m:
            try:
                autos.append((datetime.strptime(m.group(1), "%Y%m%d").date(), p))
            except ValueError:
                continue
    autos.sort(reverse=True)
    keep, weeks = set(), set()
    for day, p in autos:
        if (today - day).days < KEEP_DAYS:
            keep.add(p)
        week = day.isocalendar()[:2]
        if week not in weeks and (today - day).days < KEEP_WEEKS * 7:
            weeks.add(week)
            keep.add(p)
    for day, p in autos:
        if p not in keep:
            try:
                p.unlink()
            except OSError:
                pass
    for p in Path(folder).glob("*.part"):    # left over from a copy that was interrupted
        try:
            if datetime.now().timestamp() - p.stat().st_mtime > 3600:
                p.unlink()
        except OSError:
            pass


def restore_copy(backup, parent, *, now=None):
    """Make a new archive folder under `parent` from one database backup; the current archive is not touched.
    Kept copies of files are not in these backups (Full backup has them); covers and the text index rebuild."""
    from .store import DB_NAME
    backup = Path(backup)
    con = sqlite3.connect(backup.as_uri() + "?mode=ro", uri=True)
    try:
        if con.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ArchiveError("backup_invalid", "database check failed")
    except sqlite3.Error as e:
        raise ArchiveError("backup_invalid", str(e)) from e
    finally:
        con.close()
    parent = Path(parent)
    parent.mkdir(parents=True, exist_ok=True)
    base = "Restored-" + backup.stem.replace("workwall-", "") + "-" + (now or datetime.now()).strftime("%H%M%S")
    folder, n = parent / base, 1
    while folder.exists():
        n += 1
        folder = parent / f"{base}-{n}"
    folder.mkdir()
    try:
        snapshot(backup, folder / DB_NAME)
    except BaseException:
        import shutil
        shutil.rmtree(folder, ignore_errors=True)
        raise
    return folder
