"""Tag sets and text covers for decks, Word files and PDFs. Fictional data only."""
from pathlib import Path
import tempfile
import unittest

from ea_stage_a.excerpts import read_excerpt
from ea_stage_a.store import Archive, ArchiveError
from ea_web.server import Session
from tests.ooxml import docx, pptx
from tests.pdfgen import make_pdf


class TagSetTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_sets_")
        self.addCleanup(temp.cleanup)
        self.archive = Archive(Path(temp.name) / "archive")

    def test_save_replace_rename_and_delete(self):
        sets = self.archive.save_tag_set("波形資料", [{"name": "波形", "group": ""}, {"name": "測試", "group": "類型"}])
        self.assertEqual([(t["name"], t["group"]) for t in sets[0]["tags"]], [("波形", "自訂"), ("測試", "類型")])
        # Saving under the same name replaces the set.
        sets = self.archive.save_tag_set("波形資料", [{"name": "波形", "group": ""}])
        self.assertEqual(len(sets), 1)
        self.assertEqual(len(sets[0]["tags"]), 1)
        # Renaming a tag keeps it in the set; deleting it drops it.
        self.archive.save_tag_set("熱", [{"name": "散熱", "group": "主題"}, {"name": "溫度", "group": "主題"}])
        ids = {t["name"]: t["id"] for t in self.archive.vocabulary()["tags"]}
        self.archive.rename_tag(ids["溫度"], "溫升", "主題")
        heat = next(s for s in self.archive.tag_sets() if s["name"] == "熱")
        self.assertEqual([t["name"] for t in heat["tags"]], ["散熱", "溫升"])
        self.archive.delete_tag(ids["散熱"])
        heat = next(s for s in self.archive.tag_sets() if s["name"] == "熱")
        self.assertEqual([t["name"] for t in heat["tags"]], ["溫升"])
        self.assertEqual([s["name"] for s in self.archive.delete_tag_set(heat["id"])], ["波形資料"])

    def test_invalid_sets(self):
        for name, tags in (("", [{"name": "a", "group": ""}]), ("x", []), ("x", [{"name": str(i), "group": ""} for i in range(31)])):
            with self.assertRaises(ArchiveError):
                self.archive.save_tag_set(name, tags)

    def test_sets_reach_the_interface(self):
        s = Session(self.archive, persist_location=False, auto_scan=False, renderer=None)
        try:
            r = s.tag_set_save({"name": "波形資料", "tags": [{"name": "波形", "group": ""}]})
            self.assertEqual(r["tag_sets"][0]["name"], "波形資料")
            self.assertEqual(s.overview()["options"]["tag_sets"][0]["name"], "波形資料")
            self.assertEqual(s.tag_set_delete({"id": r["tag_sets"][0]["id"]})["tag_sets"], [])
        finally:
            s.close()


class TextCoverTests(unittest.TestCase):
    def test_deck_word_and_pdf_openings(self):
        with tempfile.TemporaryDirectory(prefix="ea_textcover_") as tmp:
            tmp = Path(tmp)
            deck = tmp / "d.pptx"
            pptx(deck, [(["", ""], None), (["Thermal review", "Hot spot near U3"], None)])
            ex = read_excerpt(deck)
            self.assertEqual((ex["kind"], ex["title"], ex["label"]), ("doc", "Thermal review", "PPTX · 02"))
            self.assertIn("U3", ex["text"])
            word = tmp / "w.docx"
            docx(word, ["量測程序", "確認治具接地"])
            ex = read_excerpt(word)
            self.assertEqual((ex["title"], ex["text"]), ("量測程序", "確認治具接地"))
            ex = read_excerpt(make_pdf(tmp / "p.pdf", [[], ["Datasheet X-100", "3.3 V out"]]))
            self.assertEqual((ex["title"], ex["label"]), ("Datasheet X-100", "PDF · P02"))
            with self.assertRaises(Exception):
                pptx(tmp / "empty.pptx", [([""], None)])
                read_excerpt(tmp / "empty.pptx")


if __name__ == "__main__":
    unittest.main()
