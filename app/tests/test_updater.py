"""Updating from a release zip: the zip is checked, unpacked beside the program, and the helper swaps
app\\ for the new one once the program has exited, keeping the old one as app-previous. Data is never touched."""
import io
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from ea_stage_a.store import ArchiveError
from ea_web import updater


def release(version, extra=None):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("EngineeringArchive/app/launch.py", "print('new')\n")
        z.writestr("EngineeringArchive/app/ea_web/__init__.py", f'__version__ = "{version}"\n')
        z.writestr("EngineeringArchive/Launch_Windows.cmd", "@echo new\n")
        z.writestr("EngineeringArchive/README.md", "new readme\n")
        for name, data in (extra or {}).items():
            z.writestr(name, data)
    return buf.getvalue()


class UpdaterTests(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="ea-update-"))
        self.addCleanup(shutil.rmtree, self.home, True)
        app = self.home / "app"
        (app / "ea_web").mkdir(parents=True)
        (app / "launch.py").write_text("print('old')\n")
        (app / "ea_web" / "__init__.py").write_text('__version__ = "1.0.0"\n')
        (self.home / "Data" / "Archive").mkdir(parents=True)
        (self.home / "Data" / "Archive" / "workwall.sqlite3").write_bytes(b"cards")
        (self.home / "Launch_Windows.cmd").write_text("@echo old\n")
        for name, value in (("APP", app), ("HOME", self.home), ("STAGING", self.home / "update")):
            patcher = mock.patch.object(updater, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def write(self, name, data):
        p = self.home / name
        p.write_bytes(data)
        return p

    def test_checks(self):
        info = updater.check(self.write("new.zip", release("9.1.0")))
        self.assertEqual((info["version"], info["newer"]), ("9.1.0", True))
        self.assertFalse(updater.check(self.write("old.zip", release("0.1.0")))["newer"])
        for bad in (b"not a zip", release("2.0.0", {"EngineeringArchive/Data/x": "x"}), release("2.0.0", {"Other/x": "x"}),
                    release("2.0.0", {"EngineeringArchive/../evil": "x"})):
            with self.assertRaises(ArchiveError):
                updater.check(self.write("bad.zip", bad))

    def test_stage_then_helper_swaps_and_keeps_the_old_version(self):
        updater.stage(self.write("new.zip", release("9.1.0")))
        self.assertEqual(updater.pending()["version"], "9.1.0")
        gone = subprocess.Popen([sys.executable, "-c", "pass"]); gone.wait()      # a process that has already exited
        done = subprocess.run([sys.executable, str(self.home / "update" / "apply_update.py"), "--home", str(self.home), "--pid", str(gone.pid)],
                              cwd=self.home / "update", capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual((self.home / "app" / "launch.py").read_text(), "print('new')\n")
        self.assertEqual((self.home / "app-previous" / "launch.py").read_text(), "print('old')\n")
        self.assertEqual((self.home / "Launch_Windows.cmd").read_text(), "@echo new\n")
        self.assertEqual((self.home / "Data" / "Archive" / "workwall.sqlite3").read_bytes(), b"cards")
        self.assertIsNone(updater.pending())
        self.assertIn("-> 9.1.0", (self.home / "logs" / "update.log").read_text())

    def test_cancel(self):
        updater.stage(self.write("new.zip", release("9.1.0")))
        updater.cancel()
        self.assertIsNone(updater.pending())
        self.assertFalse((self.home / "update" / "new").exists())


if __name__ == "__main__":
    unittest.main()
