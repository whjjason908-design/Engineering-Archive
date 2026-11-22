"""Program-local Data folder, demo rebuilding and archive choice. Uses a fake program home in a temp folder."""
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

from ea_stage_a.store import Archive
from ea_web import config, server
from ea_web.server import Session


class DataLayoutTests(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="ea-home-")).resolve()
        self.addCleanup(shutil.rmtree, self.home, True)
        self.data = self.home / "Data"
        for target in (config, server):
            for name, value in (("DATA_DIR", self.data), ("HOME_DIR", self.home)):
                if hasattr(target, name):
                    p = patch.object(target, name, value)
                    p.start()
                    self.addCleanup(p.stop)

    def session(self, archive=None, **kw):
        s = Session(archive, auto_scan=False, opener=lambda p: None, picker=lambda kind, title, initial=None: [], **kw)
        self.addCleanup(s.close)
        return s

    def test_paths_inside_home_are_remembered_relative(self):
        config.remember_directory(self.data / "Archive")
        self.assertIn('"Data', config.config_path().read_text(encoding="utf-8").replace("\\\\", "/"))
        self.assertEqual(config.remembered_directory(), self.data / "Archive")
        outside = Path(tempfile.mkdtemp(prefix="ea-outside-")).resolve()
        self.addCleanup(shutil.rmtree, outside, True)
        config.remember_directory(outside)
        self.assertEqual(config.remembered_directory(), outside)

    def test_default_is_data_archive(self):
        self.assertEqual(config.default_directory(), self.data / "Archive")
        self.assertEqual(config.remembered_directory(), self.data / "Archive")

    def test_demo_reset_only_removes_a_marked_demo(self):
        demo = config.demo_directory()
        demo.mkdir(parents=True)
        (demo / "something.txt").write_text("not from the demo", encoding="utf-8")
        with self.assertRaises(Exception) as caught:
            config.reset_demo()
        self.assertEqual(caught.exception.code, "not_demo")
        self.assertTrue((demo / "something.txt").exists())
        (demo / config.DEMO_MARKER).write_text("demo", encoding="utf-8")
        config.reset_demo()
        self.assertFalse(demo.exists())

    def test_demo_rebuilds_in_place_and_is_never_remembered(self):
        import demo_ui
        with patch.object(demo_ui, "create_ui_demo", wraps=demo_ui.create_ui_demo):
            first = demo_ui.build_default_demo()
            second = demo_ui.build_default_demo()
        self.assertEqual(first.directory, second.directory)
        self.assertEqual(second.directory, (self.data / "Demo" / "archive").resolve())
        self.assertEqual(sorted(p.name for p in self.data.iterdir()), ["Demo"])
        self.assertTrue(config.is_demo_archive(second.directory))
        main = Archive(self.data / "Archive")
        s = self.session(main, persist_location=True)
        s._activate(Archive(second.directory))
        self.assertFalse(config.config_path().exists())        # switching to the demo is not remembered
        s._activate(Archive(main.directory))
        self.assertEqual(config.remembered_directory().resolve(), main.directory)

    def test_archives_list_and_parent_folder_choice(self):
        a = Archive(self.data / "Archive")
        a.save({"title": "one"})
        Archive(self.data / "Second")
        s = self.session(a)
        items = s.archives()["items"]
        self.assertEqual([(i["label"], i["current"], i["cards"]) for i in items], [("Archive", True, 1), ("Second", False, 0)])
        with self.assertRaises(Exception) as caught:
            s.archive_open({"path": str(self.data)})
        self.assertEqual(caught.exception.code, "choose_archive")
        self.assertEqual(len(caught.exception.info["choices"].split("\n")), 2)
        lone = self.home / "Lone"
        Archive(lone / "Only")
        opened = s.archive_open({"path": str(lone)})
        self.assertEqual(Path(opened["archive"]["path"]), (lone / "Only").resolve())

    def test_create_in_data_without_a_dialog(self):
        s = self.session(Archive(self.data / "Archive"), persist_location=False)
        result = s.archive_create({"name": "Lab notes", "in_data": True})
        self.assertEqual(Path(result["archive"]["path"]), (self.data / "Lab notes").resolve())


if __name__ == "__main__":
    unittest.main()
