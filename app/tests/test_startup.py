"""Startup and remembered-location tests for the web interface. Synthetic folders only; no window."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from demo import create_demo
from ea_stage_a.store import Archive, ArchiveError, CODE_ROOT
from ea_web import app, config


class StartupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_startup_synthetic_")
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.config = self.base / "config" / "stage-a.json"
        for target in (config, app):
            patcher = patch.object(target, "config_path", return_value=self.config)
            patcher.start()
            self.addCleanup(patcher.stop)

    def open(self, directory=None):
        session = app.open_session(directory, auto_scan=False)
        self.addCleanup(session.close)
        return session

    def test_remember_data_path_outside_program(self):
        path = self.base / "中文 空格資料夾"
        config.remember_directory(path)
        self.assertEqual(config.remembered_directory(), path)
        self.assertFalse(self.config.with_name(self.config.name + ".tmp").exists())

    def test_missing_remembered_archive_is_not_recreated(self):
        path = self.base / "missing_archive"
        config.remember_directory(path)
        session = self.open()
        self.assertIsNone(session.archive)
        self.assertEqual(session.startup_error["code"], "missing_archive")
        self.assertIsNone(session.overview()["archive"])
        self.assertFalse(path.exists())

    def test_damaged_config_is_reported_and_kept(self):
        self.config.parent.mkdir()
        self.config.write_text("invalid synthetic config", encoding="utf-8")
        session = self.open()
        self.assertIsNone(session.archive)
        self.assertEqual(session.startup_error["code"], "invalid_directory")
        self.assertEqual(self.config.read_text(encoding="utf-8"), "invalid synthetic config")

    def test_explicit_folder_opens_without_changing_remembered_location(self):
        Archive(self.base / "explicit")
        session = self.open(str(self.base / "explicit"))
        self.assertEqual(session.archive.directory, (self.base / "explicit").resolve())
        self.assertFalse(session.persist_location)
        self.assertFalse(self.config.exists())

    def test_first_start_creates_default_and_remembers_it(self):
        with patch.object(app, "remembered_directory", return_value=self.base / "first"):
            session = self.open()
        self.assertTrue((self.base / "first" / "workwall.sqlite3").is_file())
        self.assertEqual(config.remembered_directory(), (self.base / "first").resolve())

    def test_synthetic_demo_never_overwrites_existing_folder(self):
        folder = self.base / "existing"
        folder.mkdir()
        file = folder / "preserve.txt"
        file.write_text("preserve", encoding="utf-8")
        with self.assertRaises(FileExistsError):
            create_demo(folder)
        self.assertEqual(list(folder.iterdir()), [file])

    def test_synthetic_demo_rejects_code_directory_before_creating(self):
        path = CODE_ROOT / "must_not_be_created"
        with self.assertRaises(ArchiveError):
            create_demo(path)
        self.assertFalse(path.exists())


if __name__ == "__main__":
    unittest.main()
