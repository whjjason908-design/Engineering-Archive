"""Starting without a console (pythonw.exe from the desktop shortcut)."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import launch


class QuietLaunchTests(unittest.TestCase):
    def test_output_goes_to_a_log_and_the_previous_run_is_kept(self):
        with tempfile.TemporaryDirectory(prefix="ea_launch_") as tmp:
            log = Path(tmp) / "logs" / "engineering-archive.log"
            saved = sys.stdout, sys.stderr
            try:
                with patch.object(launch, "LOG", log):
                    launch.quiet_mode()
                    print("first run")
                    sys.stdout.close()
                    launch.quiet_mode()
                    print("second run")
                    sys.stdout.close()
            finally:
                sys.stdout, sys.stderr = saved
            self.assertEqual(log.read_text(encoding="utf-8"), "second run\n")
            self.assertEqual(log.with_suffix(".old.log").read_text(encoding="utf-8"), "first run\n")

    def test_failure_message_is_printed_with_a_console(self):
        with patch("builtins.print") as p:
            launch.tell("could not start")
        p.assert_called_once()


class TaskbarIdentityTests(unittest.TestCase):
    def test_relaunch_command_runs_this_program(self):
        from ea_web import winshell
        cmd = winshell.relaunch_command()
        self.assertTrue(cmd.endswith('launch.py"'))
        self.assertEqual(cmd.count('"'), 4)
        self.assertLessEqual(len(winshell.APP_ID), 128)
        self.assertNotIn(" ", winshell.APP_ID)

    def test_off_windows_nothing_is_attempted(self):
        from ea_web import winshell
        if sys.platform != "win32":
            self.assertFalse(winshell.tag_window(1))
            self.assertFalse(winshell.tag_shortcut("x.lnk"))


class SingleInstanceTests(unittest.TestCase):
    def test_running_copy_is_found_and_stale_files_ignored(self):
        import json
        import threading
        from ea_web import app
        from ea_stage_a.store import Archive
        from ea_web.server import Session, serve
        with tempfile.TemporaryDirectory(prefix="ea_single_") as tmp:
            marker = Path(tmp) / "running.json"
            with patch.object(app, "RUNNING", marker):
                self.assertIsNone(app.running_instance())                     # no file
                marker.write_text(json.dumps({"port": 1, "token": "x"}), encoding="utf-8")
                self.assertIsNone(app.running_instance())                     # nobody listening
                session = Session(Archive(Path(tmp) / "a"), persist_location=False, auto_scan=False, renderer=None)
                server = serve(session, auto_exit=False)
                threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
                try:
                    marker.write_text(json.dumps({"port": server.port, "token": "wrong"}), encoding="utf-8")
                    self.assertIsNone(app.running_instance())                 # someone else's server
                    marker.write_text(json.dumps({"port": server.port, "token": server.token}), encoding="utf-8")
                    self.assertEqual(app.running_instance(), server.url)
                finally:
                    server.shutdown(); server.server_close(); session.close()


if __name__ == "__main__":
    unittest.main()
