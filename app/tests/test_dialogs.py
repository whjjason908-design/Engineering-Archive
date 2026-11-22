import subprocess
import unittest
from unittest import mock

from ea_stage_a.store import ArchiveError
from ea_web import dialogs


class PickerFallbackTests(unittest.TestCase):
    def setUp(self):
        dialogs._working = None
        dialogs._failures.clear()

    def test_falls_back_to_powershell_and_remembers_it(self):
        calls = []

        def run(way, kind, title, start):
            calls.append(way)
            if way == "tk":
                raise RuntimeError("exit 1: No module named tkinter")
            return [r"C:\Data\a.txt"]

        with mock.patch.object(dialogs, "ways", side_effect=lambda: (["powershell", "tk"] if dialogs._working == "powershell" else ["tk", "powershell"])), \
             mock.patch.object(dialogs, "_run", side_effect=run):
            self.assertEqual(len(dialogs.pick("file", "t")), 1)
            self.assertEqual(calls, ["tk", "powershell"])
            dialogs.pick("file", "t")
            self.assertEqual(calls, ["tk", "powershell", "powershell"])        # tk is not retried first

    def test_all_ways_failing_reports_why(self):
        with mock.patch.object(dialogs, "ways", return_value=["tk", "powershell"]), \
             mock.patch.object(dialogs, "_run", side_effect=OSError("not found")):
            with self.assertRaises(ArchiveError) as e:
                dialogs.pick("folder", "t")
        self.assertEqual(e.exception.code, "picker_unavailable")
        self.assertIn("tk: not found", e.exception.detail)

    def test_dialog_left_open_counts_as_cancel(self):
        with mock.patch.object(dialogs, "ways", return_value=["tk"]), \
             mock.patch.object(dialogs, "_run", side_effect=subprocess.TimeoutExpired("x", 1)):
            self.assertEqual(dialogs.pick("files", "t"), [])

    def test_bad_kind_and_busy(self):
        with self.assertRaises(ArchiveError):
            dialogs.pick("everything", "t")
        dialogs._lock.acquire()
        try:
            with self.assertRaises(ArchiveError) as e:
                dialogs.pick("file", "t")
            self.assertEqual(e.exception.code, "picker_busy")
        finally:
            dialogs._lock.release()

    def test_child_that_never_answers_is_a_failure(self):
        # A child that exits cleanly without writing an answer (e.g. crashed before showing the dialog).
        with mock.patch.object(dialogs.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, b"", b"")):
            with self.assertRaises(RuntimeError):
                dialogs._run("tk", "file", "t", "")

    def test_powershell_script_is_passed_encoded_with_parameters_in_environment(self):
        seen = {}

        def fake(cmd, **kw):
            seen["cmd"], seen["env"] = cmd, kw["env"]
            with open(kw["env"]["EA_PICK_OUT"], "w", encoding="utf-8") as f:
                f.write("C:\\資料\\一.txt\nC:\\資料\\二.txt\n")
            return subprocess.CompletedProcess(cmd, 0, b"", b"")

        with mock.patch.object(dialogs.subprocess, "run", side_effect=fake):
            out = dialogs._run("powershell", "files", "選擇 '檔案'", "C:\\資料")
        self.assertEqual(out, ["C:\\資料\\一.txt", "C:\\資料\\二.txt"])
        self.assertIn("-EncodedCommand", seen["cmd"])
        self.assertEqual((seen["env"]["EA_PICK_TITLE"], seen["env"]["EA_PICK_KIND"]), ("選擇 '檔案'", "files"))


if __name__ == "__main__":
    unittest.main()
