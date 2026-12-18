"""Resolve selected attachment IDs to current original files in this archive.

The browser never supplies a path. Listing a picker has no clipboard effects.
Handlers recheck membership, revision and all content before handing anything
to the Windows Shell. The originals are never opened for writing or executed.
"""
import os
from pathlib import Path
import threading
import time

from ea_stage_a.catalog import attachment_kind, file_suffix
from ea_stage_a.native import EXECUTABLE_SUFFIXES
from ea_stage_a.store import ArchiveError, fingerprint, is_folder_attachment
from . import winfiles

LIMIT = 300
EXCLUDED = EXECUTABLE_SUFFIXES | {'.pif', '.cpl', '.msc', '.appref-ms', '.appx', '.msix', '.scf'}


def _id(value):
    return isinstance(value, str) and 0 < len(value) <= 128 and '\0' not in value


def _selection(body):
    if not isinstance(body, dict) or set(body) != {'action', 'cards'}:
        raise ArchiveError('invalid_request')
    action, cards = body['action'], body['cards']
    if action not in ('inspect', 'copy', 'drag') or not isinstance(cards, list) or not cards:
        raise ArchiveError('invalid_request')
    if len(cards) > LIMIT:
        raise ArchiveError('transfer_limit')
    keys = {'id', 'revision'} if action == 'inspect' else {'id', 'revision', 'files'}
    selected, count = {}, 0
    for c in cards:
        if (not isinstance(c, dict) or set(c) != keys or not _id(c['id']) or c['id'] in selected
                or type(c['revision']) is not int or not 0 <= c['revision'] < 2**53):
            raise ArchiveError('invalid_request')
        if action != 'inspect':
            ids = c['files']
            if not isinstance(ids, list) or not ids or not all(_id(k) for k in ids) or len(set(ids)) != len(ids):
                raise ArchiveError('invalid_request')
            count += len(ids)
            if count > LIMIT:
                raise ArchiveError('transfer_limit')
        selected[c['id']] = c
    return action, selected


def _read(archive, selected):
    # Read only the attachment portion of each card, in its original order.
    # Keep all rows in a single snapshot, including in a multi-card transfer.
    marks = ','.join('?' for _ in selected)
    records = {}
    with archive._db() as db:
        db.execute('BEGIN')
        for card in db.execute(f'SELECT id,revision,title,content_date FROM cards WHERE id IN ({marks})', tuple(selected)):
            if card['revision'] != selected[card['id']]['revision']:
                raise ArchiveError('conflict')
            records[card['id']] = {**dict(card), 'files': {}}
        if len(records) != len(selected):
            raise ArchiveError('conflict')
        for row in db.execute(f'SELECT id,card_id,name,path,sha256,size,mtime_ns FROM attachments '
                              f'WHERE card_id IN ({marks}) ORDER BY rowid', tuple(selected)):
            records[row['card_id']]['files'][row['id']] = dict(row)
    return records


def _reason(att, *, copy_exe=False):
    # Only the clipboard may receive a registered .exe. Keep program
    # launching, drag-and-drop, shortcuts and scripts on their own paths.
    if is_folder_attachment(att):
        return 'folder'
    path = Path(att['path'])
    named, actual = file_suffix(att['name']), path.suffix.lower()
    if (named in EXCLUDED or actual in EXCLUDED) and not (copy_exe and named == actual == '.exe'):
        return 'program'
    try:
        if (not path.is_absolute() or path.name != att['name'] or not path.is_file()
                or path.resolve(strict=True) != path):
            return 'unavailable'
    except (OSError, ValueError, RuntimeError):
        return 'unavailable'
    return ''


def _listing(records, selected):
    listed, seen = [], set()
    for key in selected:
        card = records[key]
        files = []
        for att in card['files'].values():
            reason = _reason(att, copy_exe=True)
            normalized = os.path.normcase(os.path.normpath(att['path']))
            if not reason:
                if normalized in seen:
                    reason = 'duplicate'
                seen.add(normalized)
            files.append({'id': att['id'], 'name': att['name'], 'path': att['path'],
                          'size': att['size'], 'kind': attachment_kind(att),
                          'ext': file_suffix(att['name'])[1:].upper(), 'reason': reason})
        listed.append({'id': key, 'title': card['title'], 'revision': card['revision'],
                       'date': card['content_date'] or '', 'files': files})
    return {'cards': listed}


def _paths(records, selected, *, copy_exe=False):
    seen = {}
    for key, spec in selected.items():
        files = records[key]['files']
        for aid in spec['files']:
            if aid not in files:
                raise ArchiveError('attachment_missing')
            att = files[aid]
            if _reason(att, copy_exe=copy_exe):
                raise ArchiveError('transfer_original')
            path = att['path']
            normalized = os.path.normcase(os.path.normpath(path))
            if normalized not in seen:
                seen[normalized] = fingerprint(path)
            if seen[normalized]['sha256'] != att['sha256']:
                raise ArchiveError('transfer_changed')
    return [item['path'] for item in seen.values()]


class Transfers:
    def __init__(self):
        self.send = winfiles.transfer
        self.busy = threading.Lock()

    def handle(self, active_archive, body):
        archive = active_archive()
        action, selected = _selection(body)
        if action == 'inspect':
            return _listing(_read(archive, selected), selected)
        if not self.busy.acquire(blocking=False):
            raise ArchiveError('transfer_busy')
        try:
            start = time.monotonic()
            snapshot = _read(archive, selected)
            paths = _paths(snapshot, selected, copy_exe=action == 'copy')
            if archive is not active_archive() or snapshot != _read(archive, selected):
                raise ArchiveError('conflict')
            # A slow storage device must not start a drag on a later click.
            if action == 'drag' and time.monotonic() - start > 1.5:
                raise ArchiveError('transfer_slow')
            accepted = self.send(action, paths)
            return {'done': len(paths) if accepted else 0}
        finally:
            self.busy.release()
