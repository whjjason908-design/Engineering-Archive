"""The help report: it is made even when parts fail, and masked names leave nothing readable."""
import shutil
import tempfile
import unittest
from pathlib import Path

from ea_stage_a.store import Archive
from ea_web import diagnostics
from ea_web.server import Session


class DiagnosticsTests(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp(prefix="ea-diag-"))
        self.addCleanup(shutil.rmtree, self.base, True)
        folder = self.base / "王小明的資料" / "京都旅行"
        folder.mkdir(parents=True)
        (folder / "秘密報價單.xlsx").write_text("fictional", encoding="utf-8")
        self.archive = Archive(self.base / "data")
        self.s = Session(self.archive, persist_location=False, auto_scan=False, opener=lambda p: None, picker=lambda *a: [])
        self.addCleanup(self.s.close)
        self.s.watch_add({"path": str(folder), "categories": ["報價"], "tags": [{"name": "客戶甲", "group": ""}]})
        self.s.namerules_save({"rule": {"keywords": ["報價單"], "tags": [{"name": "報價", "group": ""}]}})
        self.s.scan_once()

    def test_masked_report_has_no_names(self):
        data, text = diagnostics.report(self.s, masked=True)
        for secret in ("王小明", "京都旅行", "秘密報價單", "客戶甲", "報價"):
            self.assertNotIn(secret, text)
        self.assertEqual(data["environment"]["program"], diagnostics.__version__)
        self.assertEqual(len(data["watch"]), 1)
        self.assertEqual(data["name_rules"][0]["keywords"][0], diagnostics.Masker(True).name("報價單"))
        self.assertIn("## text_index", text)

    def test_plain_report_and_masking_free_text(self):
        _, text = diagnostics.report(self.s, masked=False)
        self.assertIn("京都旅行", text)
        m = diagnostics.Masker(True)
        line = m.text(r"Error: cannot open D:\Users\小明\Desktop\報價.pdf now")
        self.assertNotIn("小明", line)
        self.assertTrue(line.startswith("Error: cannot open D:\\") and line.endswith(".pdf now"))
        self.assertEqual(m.name("報價.PDF"), m.name("報價.pdf"))

    def test_saved_to_a_file(self):
        old = diagnostics.LOG_DIR
        diagnostics.LOG_DIR = self.base / "logs"
        self.addCleanup(setattr, diagnostics, "LOG_DIR", old)
        path = Path(self.s.diagnostics_save({"masked": True})["path"])
        self.assertTrue(path.read_text(encoding="utf-8").startswith("Engineering Archive diagnostics"))


if __name__ == "__main__":
    unittest.main()
