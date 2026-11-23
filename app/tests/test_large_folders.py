"""Watching large folders (1.9.8): the limit is 100 000 files, and scanning does not slow down with the
square of the folder's size. Only fictional files."""
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from ea_stage_a import inbox as inbox_module
from ea_stage_a.inbox import Inbox
from ea_stage_a.store import Archive


class LargeFolderTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='ea_large_fictional_')
        self.addCleanup(self.temp.cleanup)
        base = Path(self.temp.name)
        self.root = base / 'fictional_source'
        for i in range(120):
            d = self.root / f'project_{i // 40}'
            d.mkdir(parents=True, exist_ok=True)
            (d / f'fictional_{i:03d}.txt').write_text(f'ENTIRELY FICTIONAL SAMPLE {i}', encoding='utf-8')
        self.archive = Archive(base / 'data')
        self.tick = 1000.0
        self.inbox = Inbox(self.archive, clock=lambda: self.tick)
        self.inbox.add_root(self.root)

    def test_limit_is_one_hundred_thousand(self):
        self.assertEqual(inbox_module.MAX_FILES, 100_000)

    def test_lookup_indexes_exist(self):
        with closing(sqlite3.connect(self.archive.path)) as db:
            names = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='index'")}
        self.assertTrue({'attachments_name', 'attachments_sha'} <= names)

    def test_scans_make_each_card_once_and_then_only_note_files_as_seen(self):
        first = self.inbox.scan()                      # first sight: recorded, no cards yet
        self.assertEqual(first['added'], 0)
        with closing(sqlite3.connect(self.archive.path)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM discovered_items").fetchone()[0], 120)
        self.tick += 3
        self.assertEqual(self.inbox.scan()['added'], 120)
        with closing(sqlite3.connect(self.archive.path)) as db:
            before = dict(db.execute("SELECT path_key,last_seen FROM discovered_items"))
        self.tick += 70
        again = self.inbox.scan()
        self.assertEqual((again['added'], again['joined'], again['updated']), (0, 0, 0))
        self.assertEqual(len(self.archive.list_cards()), 120)
        with closing(sqlite3.connect(self.archive.path)) as db:
            after = dict(db.execute("SELECT path_key,last_seen FROM discovered_items"))
            states = {r[0] for r in db.execute("SELECT DISTINCT disposition FROM discovered_items")}
        self.assertEqual(set(before), set(after))
        self.assertEqual(states, {'tracked'})

    def test_edited_file_is_still_followed(self):
        self.inbox.scan(); self.tick += 3; self.inbox.scan()
        f = next(self.root.rglob('fictional_007.txt'))
        f.write_text('ENTIRELY FICTIONAL SAMPLE 7, edited', encoding='utf-8')
        self.tick += 70; self.inbox.scan(); self.tick += 3
        self.assertEqual(self.inbox.scan()['updated'], 1)


if __name__ == '__main__':
    unittest.main()
