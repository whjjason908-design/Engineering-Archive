"""Explicit archive creation/opening. Never convert a source folder in place."""
from pathlib import Path
import re
from .store import Archive, ArchiveError, CODE_ROOT, DB_NAME


def create_archive(parent, name):
    parent = Path(parent).expanduser().resolve()
    if not isinstance(name, str):
        raise ArchiveError('invalid_archive_name')
    name = name.strip()
    if (not name or len(name)>80 or name in ('.','..') or
        re.search(r'[<>:"/\\|?*\x00-\x1f]',name) or name.endswith(('.', ' ')) or
        re.fullmatch(r'(?i)(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?',name)):
        raise ArchiveError('invalid_archive_name')
    target=parent/name
    if target.resolve().is_relative_to(CODE_ROOT):
        raise ArchiveError('data_in_code')
    if not parent.is_dir():
        raise ArchiveError('invalid_directory',parent)
    try:
        target.mkdir(exist_ok=False)
    except FileExistsError as exc:
        raise ArchiveError('archive_exists',target) from exc
    return Archive(target)


def require_existing(directory):
    directory=Path(directory).expanduser().resolve()
    if not (directory/DB_NAME).is_file():
        raise ArchiveError('archive_not_found',directory)
    return directory


def view_mode(archive):
    value=archive.setting('ui:view-mode','compact')
    return value if value in ('compact','comfortable','dense','list') else 'compact'


def save_view_mode(archive,value):
    if value not in ('compact','comfortable','dense','list'):
        raise ArchiveError('invalid_setting')
    with archive._db() as con:
        con.execute('INSERT OR REPLACE INTO settings VALUES (?,?)',('ui:view-mode',value))
