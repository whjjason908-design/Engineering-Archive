"""Starter categories (lazy preset)."""
from pathlib import Path
import tempfile
import unittest

from ea_stage_a import presets
from ea_stage_a.store import Archive, ArchiveError


class PresetTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_presets_")
        self.addCleanup(temp.cleanup)
        self.archive = Archive(Path(temp.name) / "archive")

    def names(self):
        return [c["name"] for c in self.archive.vocabulary()["categories"]]

    def test_nothing_is_created_until_applied(self):
        listing = presets.listing(self.archive)
        self.assertEqual(len(listing["categories"]), 8)
        self.assertFalse(any(c["exists"] for c in listing["categories"]))
        self.assertEqual(self.names(), [])

    def test_apply_chosen_and_renamed_in_order(self):
        result = presets.apply(self.archive, ["工作文件", "Bench data", " 個人備忘 "])
        self.assertEqual(result["created"], ["工作文件", "Bench data", "個人備忘"])
        self.assertEqual(self.names(), ["工作文件", "Bench data", "個人備忘"])
        self.assertTrue(presets.listing(self.archive)["categories"][0]["exists"])

    def test_existing_and_duplicate_names_are_skipped(self):
        self.archive.create_category("工作文件")
        result = presets.apply(self.archive, ["工作文件", "設計審查", "設計審查"])
        self.assertEqual(result, {"created": ["設計審查"], "skipped": ["工作文件"]})
        self.assertEqual(presets.apply(self.archive, ["工作文件", "設計審查"])["created"], [])

    def test_invalid_input(self):
        for bad in (None, "x", [""], ["a" * 81], [1], ["x"] * 31):
            with self.assertRaises(ArchiveError):
                presets.apply(self.archive, bad)
        self.assertEqual(self.names(), [])


if __name__ == "__main__":
    unittest.main()
