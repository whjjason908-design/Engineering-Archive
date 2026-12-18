"""Bounded, local search state for Motion Lab 16.

The local app uses a fresh loopback port at launch. A browser origin would
lose the history, so keep this preference with the matching lab archive.
Do not touch cards, open files or publish an archive change when saving it.
"""
from __future__ import annotations

import json
import math

from ea_stage_a.store import ArchiveError, validate_filters

_KEY = 'ui:lab-search-history-v1'
_LIMITS = (30, 50, 100, 200, 500)
_FIELDS = {'entries', 'index', 'revision', 'limit', 'retain'}
_STEP = {'query', 'filters', 'state', 'at', 'scroll', 'detail', 'count'}


def _entry(item):
    if not isinstance(item, dict) or set(item) != _STEP:
        raise ArchiveError('invalid_setting')
    q, f, detail = item['query'], item['filters'], item['detail']
    stamp, y, count = item['at'], item['scroll'], item['count']
    if not (isinstance(q, str) and len(q) <= 8192 and isinstance(f, dict)
            and isinstance(detail, str) and len(detail) <= 128
            and item['state'] in ('all', 'classified', 'unclassified', 'ignored')
            and type(stamp) is int and 0 <= stamp <= 253402300799999
            and type(y) in (int, float) and 0 <= y <= 2**42 and math.isfinite(y)
            and type(count) is int and -1 <= count < 2**32):
        raise ArchiveError('invalid_setting')
    # Use the very same type, date and tag validation as the wall. Preserve
    # display casing of folder names rather than the normalized lookup keys.
    filters = validate_filters(f)
    filters['folders'] = f.get('folders', [])
    return {**item, 'filters': filters}


def _record(data):
    if not isinstance(data, dict) or set(data) != _FIELDS:
        raise ArchiveError('invalid_setting')
    limit, retain = data['limit'], data['retain']
    rows, idx, revision = data['entries'], data['index'], data['revision']
    if not (type(limit) is int and limit in _LIMITS and type(retain) is bool
            and isinstance(rows, list) and len(rows) <= limit and type(idx) is int
            and (0 <= idx < len(rows) if rows else idx == -1)
            and type(revision) is int and 0 <= revision < 2**53 - 1):
        raise ArchiveError('invalid_setting')
    clean = [_entry(item) for item in rows] if retain else []
    return {'entries': clean, 'index': idx if clean else -1, 'revision': revision,
            'limit': limit, 'retain': retain}


def _stored(connection):
    row = connection.execute('SELECT value FROM settings WHERE key=?', (_KEY,)).fetchone()
    if row:
        try:
            return _record(json.loads(row[0]))
        except (ValueError, TypeError, ArchiveError, RecursionError):
            # A malformed preference must not prevent use of the archive.
            pass
    return {'entries': [], 'index': -1, 'revision': 0, 'limit': 100, 'retain': True}


def read(archive):
    with archive._db() as con:
        return _stored(con)


def save(archive, data):
    record = _record(data)
    with archive._db() as con:
        con.execute('BEGIN IMMEDIATE')
        if record['revision'] != _stored(con)['revision']:
            raise ArchiveError('history_conflict')
        record['revision'] += 1
        try:
            value = json.dumps(record, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
            value.encode('utf-8')
        except (ValueError, UnicodeError) as exc:
            raise ArchiveError('invalid_setting') from exc
        con.execute('INSERT OR REPLACE INTO settings (key,value) VALUES(?,?)', (_KEY, value))
    return {'revision': record['revision']}
