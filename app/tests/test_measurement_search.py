"""Search and table settings use generated files in a temporary archive."""
import json
from pathlib import Path
import tempfile
import unittest

from ea_stage_a import fullbackup
from ea_stage_a.store import Archive, ArchiveError
from ea_web.server import Session
from tests.ooxml import pptx, xlsx


class MeasurementSearchTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea-measurement-")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.archive = Archive(self.root / "archive")
        self.session = self.session_for(self.archive)

    def session_for(self, archive):
        session = Session(archive, auto_scan=False, persist_location=False, renderer=None)
        self.addCleanup(session.close)
        return session

    def add(self, title, *paths):
        return self.archive.save({"title": title, "attachments": [{"path": str(p)} for p in paths]})

    def test_complete_working_point_precedes_terms_in_separate_rows(self):
        together = self.root / "one.xlsx"
        apart = self.root / "two.xlsx"
        earlier = [(f"A{i}", "inlineStr", "10uH") for i in range(1, 20)]
        xlsx(together, [("Run", earlier + [
            ("A65", "inlineStr", "10 µH"), ("B65", "inlineStr", "30 mA"), ("C65", "inlineStr", "Voltage Drop")
        ])])
        xlsx(apart, [("Run", [
            ("A2", "inlineStr", "10uH"), ("A3", "inlineStr", "30mA"), ("B3", "inlineStr", "Voltage Drop")
        ])])
        other = self.root / "readme.txt"
        other.write_text("Fictional notes", encoding="utf-8")
        match = self.add("Z same row", other, together)
        loose = self.add("A different rows", apart)
        self.session.index_once()
        query = "10µH、30mA Voltage Drop"
        cards = self.session.cards({"q": query})["cards"]
        self.assertEqual([c["id"] for c in cards], [match["id"], loose["id"]])
        best = cards[0]["matches"][0]
        self.assertEqual((best["att"], best["loc"]["row"], best["loc"]["sheet"]),
                         (match["attachments"][1]["id"], 65, "Run"))
        self.assertTrue(best["together"])
        # Explicit sorts still take precedence over relevance.
        cards = self.session.cards({"q": query, "filters": json.dumps({"sort": "title"})})["cards"]
        self.assertEqual([c["id"] for c in cards], [loose["id"], match["id"]])
        detail = self.session.hits({"id": match["id"], "q": query})["files"][0]["together"]
        self.assertEqual({h["loc"]["cell"] for h in detail["hits"]}, {"A65", "B65", "C65"})
        self.assertIsNone(self.session.hits({"id": loose["id"], "q": query})["files"][0]["together"])

    def test_slide_and_its_notes_can_match_together(self):
        both = self.root / "both.pptx"
        apart = self.root / "apart.pptx"
        pptx(both, [(["Synthetic introduction"], None), (["Switching interval"], "Voltage Drop")])
        pptx(apart, [(["Switching interval"], None), (["Voltage Drop"], None)])
        same = self.add("Slide and speaker notes", both)
        different = self.add("Distinct slides", apart)
        self.session.index_once()
        q = "switching voltage"
        cards = self.session.cards({"q": q})["cards"]
        self.assertEqual([c["id"] for c in cards], [same["id"], different["id"]])
        match = cards[0]["matches"][0]
        self.assertEqual(match["loc"], {"type": "slide", "n": 2})
        hits = self.session.hits({"id": same["id"], "q": q})["files"][0]["together"]["hits"]
        self.assertEqual({h["loc"]["type"] for h in hits}, {"slide", "notes"})
        self.assertIsNone(self.session.hits({"id": different["id"], "q": q})["files"][0]["together"])

    def test_profile_keeps_late_values_and_survives_a_restore(self):
        workbook = self.root / "readings.xlsx"
        prefix = [(f"A{i}", "n", str(i)) for i in range(1, 61)]
        xlsx(workbook, [("Results", prefix + [("A61", "n", "78321"), ("B61", "n", "98767")]),
                        ("Log", prefix + [("A61", "n", "54321")])])
        original = workbook.read_bytes()
        card = self.add("Fictional readings", workbook)
        args = {"card": card["id"], "att": card["attachments"][0]["id"], "revision": card["revision"]}
        self.session.index_once()
        self.assertEqual(self.session.cards({"q": "78321"})["cards"], [])
        self.assertEqual(self.session.table_profile(args)["sheets"], ["Results", "Log"])
        profile = self.session.table_profile_save({**args, "profile": {"sheet": "Results", "columns": ["a"]}})["profile"]
        self.assertEqual(profile, {"sheet": "Results", "columns": ["A"]})
        self.assertEqual(self.session.index_once(), 1)
        self.assertEqual(self.session.index_once(), 0)
        hit, = self.session.cards({"q": "78321"})["cards"]
        self.assertEqual(hit["matches"][0]["loc"]["cell"], "A61")
        for other in ("98767", "54321"):
            self.assertEqual(self.session.cards({"q": other})["cards"], [])
        with self.assertRaises(ArchiveError) as error:
            self.session.table_profile_save({**args, "profile": {"sheet": "Imaginary", "columns": []}})
        self.assertEqual(error.exception.code, "index_sheet_missing")
        self.assertEqual(self.session.table_profile(args)["profile"], profile)
        self.archive.set_keep(card["id"], True)
        self.session.keep_once()
        backup = fullbackup.create(self.archive, self.root, "test")
        moved = workbook.rename(self.root / "moved.xlsx")
        restored_dir, _ = fullbackup.restore(backup["path"], self.root / "restore")
        restored = self.session_for(Archive(restored_dir))
        restored.index_once()
        hit, = restored.cards({"q": "78321"})["cards"]
        self.assertEqual(hit["matches"][0]["loc"]["cell"], "A61")
        self.assertTrue(hit["matches"][0]["copy_sha"])
        self.assertEqual(restored.table_profile(args)["profile"], profile)
        restored.table_profile_save({**args, "profile": None})
        self.assertEqual(restored.index_once(), 1)
        self.assertEqual(restored.cards({"q": "78321"})["cards"], [])
        self.assertEqual(moved.read_bytes(), original)

    def test_csv_profile_can_be_recovered_with_its_deleted_card(self):
        path = self.root / "table.csv"
        path.write_text("name,value\n" + "\n".join(f"line,{i}" for i in range(60)) + "\nlate,654321\n", encoding="utf-8")
        card = self.add("Synthetic CSV", path)
        args = {"card": card["id"], "att": card["attachments"][0]["id"], "revision": card["revision"]}
        profile = self.session.table_profile_save({**args, "profile": {"columns": ["B"]}})["profile"]
        self.archive.delete(card["id"], card["revision"])
        self.archive.trash_restore(card["id"])
        self.assertEqual(self.session.table_profile(args)["profile"], profile)
        self.session.index_once()
        hit, = self.session.cards({"q": "654321"})["cards"]
        self.assertEqual(hit["matches"][0]["loc"]["cell"], "B62")
