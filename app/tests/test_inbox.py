"""Synthetic folder lifecycle and SQLite migration tests, no company fixtures."""
from contextlib import closing, contextmanager
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from ea_stage_a.inbox import Inbox, path_key
from ea_stage_a.store import Archive, ArchiveError, APPLICATION_ID, CODE_ROOT


@contextmanager
def windows_direntry_cache():
    """Emulate Windows DirEntry.stat zeros and cached metadata, on any OS.

    Real file reads and Path.stat remain real, so this tests the complete
    discovery -> stability -> hash -> SQLite path, not just a helper function.
    """
    from types import SimpleNamespace
    real_scandir = os.scandir
    cache = {}

    class Entry:
        def __init__(self, entry):
            self.entry, self.path, self.name = entry, entry.path, entry.name
            if self.path not in cache:
                s = entry.stat(follow_symlinks=False)
                cache[self.path] = SimpleNamespace(st_dev=0, st_ino=0,
                    st_size=s.st_size, st_mtime_ns=s.st_mtime_ns, st_mode=s.st_mode)

        def is_dir(self, **kwargs): return self.entry.is_dir(**kwargs)
        def is_file(self, **kwargs): return self.entry.is_file(**kwargs)
        def stat(self, **kwargs): return cache[self.path]
        def __getattr__(self, name): return getattr(self.entry, name)
        def __fspath__(self): return self.path

    @contextmanager
    def scanned(path):
        with real_scandir(path) as entries:
            yield iter([Entry(e) for e in entries])

    with patch('ea_stage_a.inbox.os.scandir', side_effect=scanned):
        yield cache


class InboxTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='ea_b1_synthetic_')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / '虛構來源'
        self.root.mkdir()
        self.archive = Archive(self.base / 'data')
        self.tick = 1000.0
        self.inbox = Inbox(self.archive, clock=lambda: self.tick)
        self.inbox.add_root(self.root)

    def file(self, name='note.txt', content='Synthetic content'):
        p = self.root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding='utf-8')
        return p

    def settle(self):
        self.inbox.scan()
        self.tick += 3
        return self.inbox.scan()

    def test_relocate_preserves_links_rules_and_rescan(self):
        original = self.file("sub/item.txt")
        self.settle()
        r = self.inbox.roots()[0]
        self.inbox.set_content_mode(r["id"], "none")
        card = self.archive.list_cards()[0]
        dest = self.base / "moved"
        self.root.rename(dest)
        self.inbox.scan()
        self.assertEqual(self.inbox.relocate_roots({r["id"]: r["path"]}, str(dest)), 1)
        self.assertEqual(self.settle()["added"], 0)
        new = self.archive.get(card["id"])
        self.assertEqual(new["attachments"][0]["id"], card["attachments"][0]["id"])
        self.assertEqual(Path(new["attachments"][0]["path"]), dest / "sub/item.txt")
        self.assertEqual(self.inbox.content_mode(r["id"]), "none")
        self.assertEqual(self.archive.list_cards()[0]["id"], card["id"])
        self.assertTrue(list((self.archive.directory / "backups").glob("before-relocate-*.sqlite3")))

    def test_relocate_siblings_atomic(self):
        self.file()
        other = self.base / "second"
        other.mkdir()
        self.inbox.add_root(other)
        (other / "test.txt").write_text("original")
        self.settle()
        sources = {r["id"]: r["path"] for r in self.inbox.roots()}
        dest = self.base / "new"
        dest.mkdir()
        self.root.rename(dest / self.root.name)
        other.rename(dest / other.name)
        changed = dest / other.name / "test.txt"
        changed.write_text("modified")
        with self.assertRaisesRegex(ArchiveError, "watch_mismatch"):
            self.inbox.relocate_roots(sources, str(dest))
        self.assertEqual(sources, {r["id"]: r["path"] for r in self.inbox.roots()})
        changed.write_text("original")
        self.assertEqual(self.inbox.relocate_roots(sources, str(dest)), 2)
        self.assertEqual(self.settle()["added"], 0)
        with self.assertRaisesRegex(ArchiveError, "conflict"):
            self.inbox.relocate_roots(sources, str(dest))

    def test_unchanged_files_refresh_last_seen_once_a_day(self):
        self.file()
        self.settle()
        def last_seen():
            with closing(sqlite3.connect(self.archive.path)) as con:
                return con.execute("SELECT last_seen FROM discovered_items").fetchone()[0]
        with closing(sqlite3.connect(self.archive.path)) as con, con:
            con.execute("UPDATE discovered_items SET last_seen='2000-01-01T00:00:00+00:00'")
        self.inbox.scan()                                                  # older than a day: refreshed
        fresh = last_seen()
        self.assertGreater(fresh, '2000-01-01')
        with closing(sqlite3.connect(self.archive.path)) as con, con:
            con.execute("UPDATE discovered_items SET last_seen=?", (fresh[:-6] + ".5" + fresh[-6:],))
        marked = last_seen()
        self.inbox.scan()                                                  # within a day: not rewritten
        self.assertEqual(last_seen(), marked)

    def test_preview_does_not_import_until_confirmed(self):
        self.file()
        other = Inbox(self.archive)
        self.assertEqual(other.preview(self.root)['count'], 1)
        self.assertEqual(self.archive.list_cards(), [])

    def test_nested_new_folder_after_first_scan(self):
        self.file()
        self.assertEqual(self.settle()['added'], 1)
        p = self.file('new/deep/image.png', 'Fictional image placeholder')
        self.assertEqual(self.settle()['added'], 1)
        self.assertEqual(self.archive.counts()['unclassified'], 2)
        self.assertEqual(self.inbox.status(p), 'ok')

    def test_two_observations_and_file_still_being_written(self):
        p = self.file()
        self.inbox.scan()
        self.tick += 1
        self.inbox.scan()
        self.assertEqual(self.archive.list_cards(), [])
        p.write_text('Synthetic extended content')
        self.tick += 3
        self.inbox.scan()
        self.assertEqual(self.archive.list_cards(), [])
        self.tick += 3
        self.assertEqual(self.inbox.scan()['added'], 1)

    def test_repeat_and_overlapping_roots_no_duplicates(self):
        self.file('child/one.txt')
        self.inbox.add_root(self.root / 'child')
        self.settle()
        self.settle()
        self.assertEqual(len(self.archive.list_cards()), 1)

    def test_same_name_or_same_bytes_different_paths_stay_distinct(self):
        self.file('a/same.txt')
        self.file('b/same.txt')
        self.settle()
        self.assertEqual(len(self.archive.list_cards()), 2)

    def test_manual_existing_link_no_duplicate_or_state_change(self):
        p = self.file()
        c = self.archive.save({'attachments': [{'path': str(p)}], 'notes': 'Synthetic manual note'})
        self.settle()
        self.assertEqual(self.archive.get(c['id'])['organize_state'], 'classified')
        self.assertEqual(len(self.archive.list_cards()), 1)

    def test_restart_catches_files_added_while_closed(self):
        self.file('old.txt'); self.settle()
        self.file('after-close.txt')
        self.archive = Archive(self.archive.directory)
        self.inbox = Inbox(self.archive, clock=lambda: self.tick)
        self.assertEqual(self.settle()['added'], 1)
        self.assertEqual(len(self.archive.list_cards()), 2)

    def test_complete_without_tags_filter_and_return(self):
        self.file(); self.settle()
        c = self.archive.list_cards()[0]
        c = self.archive.set_organize_state(c['id'], 'classified', c['revision'])
        self.assertEqual(self.archive.list_cards(state='unclassified'), [])
        self.assertEqual(len(self.archive.list_cards(state='classified')), 1)
        self.assertEqual(c['tags'], [])
        self.archive.set_organize_state(c['id'], 'unclassified', c['revision'])
        self.assertEqual(len(self.archive.list_cards(state='unclassified')), 1)

    def test_ignore_persists_and_unignore(self):
        p = self.file(); self.settle()
        c = self.archive.list_cards()[0]
        c = self.archive.set_organize_state(c['id'], 'ignored', c['revision'])
        self.archive = Archive(self.archive.directory)
        self.inbox = Inbox(self.archive, clock=lambda: self.tick)
        p.write_text('Synthetic changed ignored content')
        self.settle()
        self.assertEqual(self.archive.list_cards(), [])
        self.assertEqual(len(self.archive.list_cards(state='ignored')), 1)
        self.archive.set_organize_state(c['id'], 'unclassified', c['revision'])
        self.settle()
        self.assertEqual(self.inbox.status(p), 'ok')          # 1.6.9: the card follows the edited file

    def test_delete_suppresses_until_release(self):
        p = self.file(); self.settle()
        c = self.archive.list_cards()[0]
        self.archive.delete(c['id'], c['revision'])
        self.settle()
        self.assertEqual(self.archive.list_cards(), [])
        self.assertEqual(len(self.inbox.suppressed()), 1)
        self.inbox.restore_suppressed(path_key(p))
        self.settle()
        self.assertEqual(len(self.archive.list_cards()), 1)

    def test_source_changed_does_not_rewrite_notes_or_classification(self):
        p = self.file(); self.settle()
        c = self.archive.list_cards()[0]
        c['notes'] = 'My synthetic observation'
        c['organize_state'] = 'classified'
        c['content_date'] = ''
        c = self.archive.save(c, c['id'], c['revision'])
        p.write_text('Changed synthetic bytes')
        self.settle()
        self.assertEqual(self.inbox.status(p), 'ok')          # 1.6.9: the card takes the new version...
        after = self.archive.get(c['id'])
        from ea_stage_a.store import fingerprint
        self.assertEqual(after['attachments'][0]['sha256'], fingerprint(p)['sha256'])
        for k in ('title', 'summary', 'notes', 'organize_state', 'categories', 'tags', 'content_date'):
            self.assertEqual(after[k], c[k])                  # ...and nothing the person wrote changes
        self.assertEqual(len(self.archive.list_cards()), 1)

    def test_missing_restored_and_offline_root_preserves_cards(self):
        p = self.file(); self.settle()
        c = self.archive.list_cards()[0]                    # a card with the user's own notes stays when its file goes
        c['notes'] = 'My synthetic observation'
        self.archive.save(c, c['id'], c['revision'])
        data = p.read_bytes(); p.unlink()
        self.inbox.scan()
        self.assertEqual(self.inbox.status(p), 'missing')
        self.assertEqual(len(self.archive.list_cards()), 1)
        p.write_bytes(data); self.settle()
        self.assertEqual(self.inbox.status(p), 'ok')
        moved = self.base / 'offline'
        self.root.rename(moved)
        self.assertTrue(self.inbox.scan()['errors'])
        self.assertEqual(len(self.archive.list_cards()), 1)
        self.assertTrue(self.inbox.roots()[0]['error'])

    def test_permission_error_is_not_treated_as_empty_directory(self):
        p = self.file(); self.settle()
        with patch('ea_stage_a.inbox.os.scandir', side_effect=PermissionError('synthetic denied')):
            result = self.inbox.scan()
        self.assertTrue(result['errors'])
        self.assertEqual(self.inbox.status(p), 'ok')
        self.assertEqual(len(self.archive.list_cards()), 1)

    def test_failed_read_retries_without_false_success(self):
        self.file(); self.inbox.scan(); self.tick += 3
        with patch('ea_stage_a.inbox.fingerprint', side_effect=ArchiveError('file_unstable')):
            self.assertTrue(self.inbox.scan()['errors'])
        self.assertEqual(self.archive.list_cards(), [])
        self.assertEqual(self.inbox.scan()['added'], 1)

    def test_temp_and_archive_and_program_exclusions(self):
        self.file('~$draft.xlsx'); self.file('pending.crdownload'); self.file('normal.txt')
        nested = Archive(self.root / 'another-archive')
        self.file('another-archive/extra.txt')
        self.settle()
        self.assertEqual(len(self.archive.list_cards()), 1)
        for p in (CODE_ROOT, self.archive.directory):
            with self.assertRaises(ArchiveError): self.inbox.add_root(p)

    def test_symlink_loop_and_file_link_not_followed(self):
        self.file()
        try:
            (self.root / 'loop').symlink_to(self.root, target_is_directory=True)
            (self.root / 'alias.txt').symlink_to(self.root / 'note.txt')
        except OSError:
            # Windows may deny symlink creation without elevation. Exercise traversal
            # with a reparse-marked fake directory instead; do not skip the suite.
            from ea_stage_a.inbox import reparse
            alias = self.root / 'junction-adapter'
            alias.mkdir()
            self.file('junction-adapter/must-not-index.txt')
            with patch('ea_stage_a.inbox.reparse', side_effect=lambda p: Path(p) == alias or reparse(p)):
                self.settle()
                self.assertEqual(len(self.archive.list_cards()), 1)
                with self.assertRaises(ArchiveError): self.inbox.add_root(alias)
            return
        self.settle()
        self.assertEqual(len(self.archive.list_cards()), 1)
        with self.assertRaises(ArchiveError): self.inbox.add_root(self.root / 'loop')

    def test_windows_reparse_attribute_rejected(self):
        from types import SimpleNamespace
        from ea_stage_a.inbox import reparse
        with patch.object(Path, 'lstat', return_value=SimpleNamespace(st_mode=0o40755, st_file_attributes=0x400)):
            self.assertTrue(reparse(self.root))

    def test_pause_keeps_cards_and_resume_catches_up(self):
        self.file(); self.settle()
        root = self.inbox.roots()[0]
        self.inbox.enable(root['id'], False)
        self.file('new.txt'); self.settle()
        self.assertEqual(len(self.archive.list_cards()), 1)
        self.inbox.enable(root['id'], True); self.settle()
        self.assertEqual(len(self.archive.list_cards()), 2)

    def test_unchanged_scan_does_not_rehash(self):
        self.file(); self.settle()
        with patch('ea_stage_a.inbox.fingerprint', side_effect=AssertionError('Unnecessary rehash')):
            self.assertEqual(self.inbox.scan()['added'], 0)

    def test_all_operations_preserve_original_bytes_and_mtime(self):
        p = self.file()
        before = (hashlib.sha256(p.read_bytes()).hexdigest(), p.stat().st_mtime_ns)
        self.settle(); c = self.archive.list_cards()[0]
        c = self.archive.set_organize_state(c['id'], 'classified', c['revision'])
        self.archive.delete(c['id'], c['revision']); self.settle()
        self.assertEqual((hashlib.sha256(p.read_bytes()).hexdigest(), p.stat().st_mtime_ns), before)
        self.assertEqual(list(self.root.iterdir()), [p])

    def test_merge_preserves_sources_and_does_not_rediscover(self):
        self.file('a.txt'); self.file('b.txt'); self.settle()
        cards = self.archive.list_cards()
        for c in cards:
            c['notes'] = 'Synthetic note ' + c['title']; c['content_date'] = ''
            self.archive.save(c, c['id'], c['revision'])
        cards = self.archive.list_cards()
        c = self.archive.merge_unclassified([(c['id'], c['revision']) for c in cards])
        self.assertEqual(len(c['attachments']), 2)
        self.assertIn('Synthetic note a.txt', c['notes'])
        self.assertIn('Synthetic note b.txt', c['notes'])
        self.settle()
        self.assertEqual(len(self.archive.list_cards()), 1)
        self.assertEqual(self.archive.counts()['unclassified'], 1)

    def test_stale_merge_and_state_changes_rejected(self):
        self.file('a.txt'); self.file('b.txt'); self.settle()
        cards = self.archive.list_cards()
        self.archive.set_organize_state(cards[0]['id'], 'classified', cards[0]['revision'])
        with self.assertRaises(ArchiveError): self.archive.merge_unclassified([(c['id'], c['revision']) for c in cards])
        with self.assertRaises(ArchiveError): self.archive.set_organize_state(cards[0]['id'], 'ignored', cards[0]['revision'])
        self.assertEqual(len(self.archive.list_cards()), 2)

    def test_scan_insert_failure_rolls_back_whole_card(self):
        self.file(); self.inbox.scan(); self.tick += 3
        with self.archive._db() as db:
            db.execute("CREATE TRIGGER fail_scan BEFORE INSERT ON attachments BEGIN SELECT RAISE(ABORT,'synthetic'); END")
        with self.assertRaises(sqlite3.IntegrityError): self.inbox.scan()
        self.assertEqual(self.archive.list_cards(), [])
        self.assertEqual(self.inbox.pending(), 1)

    def test_remove_link_does_not_reappear_after_source_change(self):
        p = self.file(); self.settle(); c = self.archive.list_cards()[0]
        c['attachments'] = []; c['content_date'] = ''
        self.archive.save(c, c['id'], c['revision'])
        p.write_text('Synthetic updated'); self.settle()
        self.assertEqual(len(self.archive.list_cards()), 1)
        self.assertEqual(self.archive.list_cards()[0]['attachments'], [])

    def test_relocation_refreshes_scan_status_and_preserves_classification(self):
        p = self.file(); self.settle(); c = self.archive.list_cards()[0]
        p.write_text('Synthetic changed replacement')
        self.settle()
        self.assertEqual(self.inbox.status(p), 'ok')
        c = self.archive.get(c['id'])
        a = c['attachments'][0]
        from ea_stage_a.store import fingerprint
        c = self.archive.relocate(c['id'], a['id'], p, c['revision'], fingerprint(p)['sha256'])
        self.settle()
        self.assertEqual(self.inbox.status(p), 'ok')
        self.assertEqual(c['organize_state'], 'unclassified')

    def test_concurrent_scanners_create_only_one_card(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from ea_stage_a.store import fingerprint
        p = self.file(); self.inbox.scan(); self.tick += 3
        second = Inbox(Archive(self.archive.directory), clock=lambda: self.tick)
        barrier = Barrier(2)
        def synchronized(path):
            barrier.wait(timeout=5)
            return fingerprint(path)
        with patch('ea_stage_a.inbox.fingerprint', side_effect=synchronized):
            with ThreadPoolExecutor(max_workers=2) as pool:
                a, b = pool.submit(self.inbox.scan), pool.submit(second.scan)
                self.assertEqual(a.result()['added'] + b.result()['added'], 1)
        self.assertEqual(len(self.archive.list_cards()), 1)

    def test_merge_failure_rolls_back_cards_and_discovery_links(self):
        self.file('a.txt'); self.file('b.txt'); self.settle()
        cards = self.archive.list_cards()
        with self.archive._db() as db:
            db.execute("CREATE TRIGGER fail_merge BEFORE DELETE ON cards BEGIN SELECT RAISE(ABORT,'synthetic failure'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.archive.merge_unclassified([(c['id'], c['revision']) for c in cards])
        self.assertEqual(self.archive.list_cards(), cards)
        self.settle()
        self.assertEqual(len(self.archive.list_cards()), 2)

    def test_paused_pending_items_do_not_trigger_fast_polling(self):
        self.file(); self.inbox.scan()
        self.inbox.enable(self.inbox.roots()[0]['id'], False)
        self.assertEqual(self.inbox.pending(), 1)
        self.assertEqual(self.inbox.pending(active_only=True), 0)

    def test_b1_demo_is_synthetic_and_never_overwrites(self):
        from demo_b1 import create_b1_demo
        folder = self.base / 'demo'
        a = create_b1_demo(folder)
        self.assertEqual(a.counts(), {'classified': 3, 'unclassified': 2, 'ignored': 0})
        self.assertEqual(len(Inbox(a).roots()), 1)
        with self.assertRaises(FileExistsError): create_b1_demo(folder)


    def test_windows_direntry_zero_identity_does_not_block_discovery(self):
        p = self.file()
        with windows_direntry_cache():
            result = self.settle()
        self.assertEqual(result['errors'], [])
        self.assertEqual(result['added'], 1)
        self.assertEqual(self.inbox.status(p), 'ok')

    def test_stale_directory_cache_does_not_hide_source_updates(self):
        p = self.file()
        self.settle()
        with windows_direntry_cache() as cached:
            self.inbox.scan()  # Prime the simulated directory cache.
            p.write_text('Synthetic externally updated file, longer than before')
            result = self.settle()
        self.assertFalse(result['errors'])
        self.assertEqual(self.inbox.status(p), 'ok')
        self.assertEqual(len(self.archive.list_cards()), 1)

    def test_old_zero_identity_pending_records_recover_without_reset(self):
        import json
        p = self.file()
        self.inbox.scan()
        with self.archive._db() as db:
            r = db.execute('SELECT signature FROM discovered_items').fetchone()
            old = json.loads(r[0]); old[0:2] = [0, 0]
            db.execute("UPDATE discovered_items SET signature=?,source_state='file_unstable'", (json.dumps(old),))
        self.archive = Archive(self.archive.directory)
        self.inbox = Inbox(self.archive, clock=lambda: self.tick)
        with windows_direntry_cache():
            result = self.settle()
        self.assertEqual(result['added'], 1)
        self.assertFalse(result['errors'])
        self.assertEqual(self.inbox.status(p), 'ok')

    def test_real_identity_change_before_accept_is_still_rejected(self):
        import json
        from ea_stage_a.inbox import signature
        p = self.file()
        sig = json.loads(signature(p.stat()))
        sig[1] += 1  # Same size/time, different real file identity.
        with self.assertRaises(ArchiveError) as cm:
            self.inbox._accept(path_key(p), str(p), json.dumps(sig))
        self.assertEqual(cm.exception.code, 'file_unstable')
        self.assertEqual(self.archive.list_cards(), [])

    def test_demo_failure_reports_scan_reason_and_archive_location(self):
        import json
        from demo_b1 import create_b1_demo
        folder = self.base / 'failed-demo'
        with patch('demo_b1.Inbox.scan', return_value={'added': 0, 'errors': ['synthetic unreadable source']}):
            with self.assertRaises(ArchiveError) as cm:
                create_b1_demo(folder)
        self.assertEqual(cm.exception.code, 'demo_incomplete')
        # Compare decoded values: JSON escapes Windows path backslashes.
        detail = json.loads(cm.exception.detail)
        self.assertEqual(detail['archive'], str((folder / 'archive').resolve()))
        self.assertEqual(detail['watch_folder'], str((folder / 'watched_synthetic').absolute()))
        self.assertEqual(detail['scan'], {'added': 0, 'errors': ['synthetic unreadable source']})
        self.assertEqual(detail['counts'], {'classified': 3, 'unclassified': 0, 'ignored': 0})
        self.assertTrue((folder / 'archive' / 'workwall.sqlite3').exists())



class MigrationTests(unittest.TestCase):
    """Upgrades from the exact v1 and v2 formats (see legacy_schema.py) to the current one."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='ea_upgrade_synthetic_')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)

    def build(self, version):
        from tests.legacy_schema import build
        directory = build(self.base / f'v{version}', version)
        return directory, directory / 'workwall.sqlite3'

    def test_upgrade_requires_confirmation_and_decline_does_not_mutate(self):
        for version in (1, 2):
            with self.subTest(version=version):
                directory, path = self.build(version)
                before = path.read_bytes()
                with self.assertRaises(ArchiveError) as cm: Archive(directory)
                self.assertEqual((cm.exception.code, cm.exception.info['from_version']), ('upgrade_required', version))
                self.assertEqual(path.read_bytes(), before)
                self.assertEqual(list(directory.iterdir()), [path])

    def test_v2_upgrade_keeps_every_card_detail(self):
        directory, path = self.build(2)
        a = Archive(directory, allow_upgrade=True)
        c1, c2, c3 = (a.get(c) for c in ('c1', 'c2', 'c3'))
        self.assertEqual((c1['title'], c1['summary'], c1['notes'], c1['content_date'], c1['revision']), ('Synthetic sweep', 'overview', 'notes one', '2026-10-01', 3))
        self.assertEqual(c1['tags'], [{'name': 'Thermal', 'group': 'Topic'}, {'name': 'draft', 'group': '自訂'}])
        self.assertEqual(c1['categories'], ['Lab log', 'Shared'])
        self.assertEqual([x['name'] for x in c1['attachments']], ['sweep.csv'])
        self.assertEqual((c2['tags'], c2['categories'], c2['organize_state']), ([{'name': 'Thermal', 'group': 'Topic'}], ['Lab log'], 'unclassified'))
        self.assertEqual((c3['tags'], c3['categories']), ([], []))
        self.assertEqual(a.remembered_categories(), ['Lab log', 'Shared', 'Unused bucket'])
        self.assertEqual(a.remembered_tags(), [{'name': 'Colleague A', 'group': 'Person'}, {'name': 'Thermal', 'group': 'Topic'}, {'name': 'draft', 'group': '自訂'}])
        self.assertEqual(a.setting('language'), 'en')
        self.assertEqual(a.setting('cover:c1'), 'iVBORw0KGgo=')
        with closing(sqlite3.connect(path)) as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 4)
            self.assertNotIn('tags_json', [r[1] for r in db.execute('PRAGMA table_info(cards)')])
            self.assertIsNone(db.execute("SELECT name FROM sqlite_master WHERE name='remembered_tags'").fetchone())
            self.assertEqual(db.execute("SELECT count(*) FROM settings WHERE key LIKE 'categor%'").fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT card_id FROM discovered_items').fetchone()[0], 'c1')
        # The snapshot is the untouched v2 database, listed with the other backups.
        self.assertEqual(a.upgrade_backup.parent, directory / 'backups')
        self.assertTrue(a.upgrade_backup.name.startswith('workwall-') and a.upgrade_backup.name.endswith('-before-upgrade-v2.sqlite3'))
        with closing(sqlite3.connect(a.upgrade_backup)) as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 2)
            self.assertEqual(db.execute('PRAGMA quick_check').fetchone()[0], 'ok')
            self.assertEqual(db.execute("SELECT tags_json FROM cards WHERE id='c2'").fetchone()[0], json.dumps([{'name': 'thermal', 'group': 'topic', 'remember': True}]))
        Archive(directory)                       # opens without asking again
        self.assertEqual(len(list((directory / 'backups').iterdir())), 1)

    def test_v1_upgrades_through_every_step(self):
        directory, path = self.build(1)
        a = Archive(directory, allow_upgrade=True)
        self.assertEqual(a.counts(), {'classified': 3, 'unclassified': 0, 'ignored': 0})
        self.assertEqual(a.get('c1')['tags'][0], {'name': 'Thermal', 'group': 'Topic'})
        self.assertEqual(a.get('c1')['categories'], [])
        a.save({'title': 'after upgrade', 'categories': ['New']})
        with closing(sqlite3.connect(a.upgrade_backup)) as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 1)

    def test_failed_upgrade_rolls_back_and_keeps_snapshot(self):
        directory, path = self.build(2)
        with patch.object(Archive, '_migrate_vocabulary', side_effect=sqlite3.OperationalError('synthetic failure')):
            with self.assertRaises(sqlite3.OperationalError): Archive(directory, allow_upgrade=True)
        with closing(sqlite3.connect(path)) as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 2)
            self.assertIn('tags_json', [r[1] for r in db.execute('PRAGMA table_info(cards)')])
            self.assertIsNone(db.execute("SELECT name FROM sqlite_master WHERE name='tags'").fetchone())
            self.assertEqual(db.execute("SELECT count(*) FROM settings WHERE key LIKE 'categories:%'").fetchone()[0], 2)
        self.assertEqual(len(list((directory / 'backups').iterdir())), 1)
        a = Archive(directory, allow_upgrade=True)            # a later attempt still works
        self.assertEqual(a.get('c1')['categories'], ['Lab log', 'Shared'])


if __name__ == '__main__': unittest.main()
