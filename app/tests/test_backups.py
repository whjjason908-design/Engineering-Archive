"""Automatic daily backups of the card database: made once a day, thinned out, manual ones kept."""
from datetime import date, timedelta
import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path

from ea_stage_a import backups
from ea_stage_a.store import Archive
from ea_web.server import Session


class BackupTests(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp(prefix="ea-backup-"))
        self.addCleanup(shutil.rmtree, self.base, True)
        self.archive = Archive(self.base / "data")
        self.archive.save({"title": "旅行清單", "summary": "虛構"})

    def names(self):
        return sorted(p.name for p in (self.archive.directory / "backups").glob("*.sqlite3"))

    def test_one_copy_a_day_that_opens(self):
        made = backups.daily(self.archive, date(2026, 11, 19))
        self.assertEqual(made.name, "workwall-auto-20261119.sqlite3")
        self.assertIsNone(backups.daily(self.archive, date(2026, 11, 19)))
        con = sqlite3.connect(made)
        self.assertEqual(con.execute("SELECT title FROM cards").fetchone()[0], "旅行清單")
        con.close()

    def test_thinning_keeps_a_week_of_days_and_weekly_copies(self):
        folder = self.archive.directory / "backups"
        folder.mkdir()
        start = date(2026, 8, 1)
        for i in range(120):
            (folder / f"workwall-auto-{start + timedelta(days=i):%Y%m%d}.sqlite3").write_bytes(b"x")
        (folder / "workwall-20260801-120000.sqlite3").write_bytes(b"by hand")
        today = start + timedelta(days=119)
        backups.prune(folder, today)
        autos = sorted(p.name[14:22] for p in folder.glob("workwall-auto-*"))
        recent = [f"{today - timedelta(days=d):%Y%m%d}" for d in range(7)]
        self.assertTrue(set(recent) <= set(autos))
        self.assertLessEqual(len(autos), 7 + 8)
        self.assertGreaterEqual(len(autos), 12)
        self.assertTrue((folder / "workwall-20260801-120000.sqlite3").exists())   # made by hand: never deleted
        self.assertTrue(all((today - date(int(n[:4]), int(n[4:6]), int(n[6:]))).days < 56 for n in autos))

    def test_the_program_makes_it_once_and_lists_it(self):
        s = Session(self.archive, persist_location=False, auto_scan=False, opener=lambda p: None, picker=lambda *a: [], auto_backup=True)
        self.addCleanup(s.close)
        self.assertIsNotNone(s.daily_backup())
        self.assertIsNone(s.daily_backup())
        listed = s.backups(None)
        self.assertTrue(listed["items"][0]["auto"])
        self.assertIsNone(listed["error"])
        off = Session(self.archive, persist_location=False, auto_scan=False, opener=lambda p: None, picker=lambda *a: [])
        self.addCleanup(off.close)
        self.assertIsNone(off.daily_backup())                    # tests and the demo never write backups

    def test_restore_as_a_new_archive(self):
        made = backups.daily(self.archive, date(2026, 11, 19))
        self.archive.save({"title": "之後才加的"})
        folder = backups.restore_copy(made, self.base / "restored")
        restored = Archive(folder)
        self.assertEqual([c["title"] for c in restored.list_cards(state=None)], ["旅行清單"])
        self.assertEqual(len(self.archive.list_cards(state=None)), 2)        # the current one is untouched


if __name__ == "__main__":
    unittest.main()
