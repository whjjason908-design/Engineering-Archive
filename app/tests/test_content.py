"""Searching inside attachments: extraction, locations, the index lifecycle and card search. Fictional files only."""
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
import zipfile

from ea_stage_a import content
from ea_stage_a.content import ContentIndex, decode_text, extract
from ea_stage_a.store import Archive
from tests.ooxml import docx, pptx, xlsx


class Base(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_content_")
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)

    def write(self, name, data):
        p = self.dir / name
        p.write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))
        return p


class ExtractionTests(Base):
    def test_nothing_to_forget_keeps_the_search_cache(self):
        import tempfile
        from ea_stage_a.content import ContentIndex
        with tempfile.TemporaryDirectory(prefix="ea-cache-") as d:
            index = ContentIndex(d)
            index._cache[("ripple", 1)] = {"cached": True}
            index.forget([])
            self.assertIn(("ripple", 1), index._cache)
            index.forget(["0" * 32])                          # something to forget: cache cleared
            self.assertEqual(index._cache, {})

    def test_decoding(self):
        self.assertEqual(decode_text("溫度 ok".encode("utf-8")), "溫度 ok")
        self.assertEqual(decode_text(b"\xef\xbb\xbf" + "溫度".encode("utf-8")), "溫度")
        self.assertEqual(decode_text("溫度".encode("utf-16")), "溫度")
        self.assertEqual(decode_text("溫度,電流".encode("cp950")), "溫度,電流")          # Big5 from Excel on Taiwanese Windows
        with self.assertRaises(ValueError):
            decode_text(b"\x89PNG\x00\x00\x00binary")

    def test_text_lines_are_numbered(self):
        p = self.write("log.txt", "\n".join(f"line {i}" for i in range(1, 101)) + "\nneedle on 101\n")
        segments = list(extract(p))
        self.assertEqual([s["loc"]["start"] for s in segments], [1, 41, 81])
        hit = content.locate(segments[-1], "needle")
        self.assertEqual(hit[0], 101)

    def test_csv_and_tsv_cells_with_big5(self):
        p = self.write("t.csv", "電流,溫升\n100,0.6\n1200,9.9\n".encode("cp950"))
        rows = list(extract(p))
        self.assertEqual(rows[0]["cells"], [["A1", "電流"], ["B1", "溫升"]])
        self.assertEqual(content.locate(rows[2], "1200"), ("A3", "1200"))
        tsv = list(extract(self.write("t.tsv", "a\tb\nx\ty\n")))
        self.assertEqual(tsv[1]["cells"], [["A2", "x"], ["B2", "y"]])

    def test_xlsx_sheets_shared_and_inline_strings(self):
        p = self.dir / "book.xlsx"
        xlsx(p, [("Budget", [("A1", "s", 0), ("B1", "s", 1), ("A2", "inlineStr", "Radio"), ("B2", "n", "120"), ("C2", "b", "1")]),
                 ("第二頁", [("D7", "str", "量測備註")])], shared=["Block", "Max mA"])
        rows = list(extract(p))
        self.assertEqual([(r["loc"]["sheet"], r["loc"]["row"]) for r in rows], [("Budget", 1), ("Budget", 2), ("第二頁", 7)])
        self.assertEqual(rows[1]["cells"], [["A2", "Radio"], ["B2", "120"], ["C2", "TRUE"]])
        self.assertEqual(content.locate(rows[2], "量測")[0], "D7")

    def test_pptx_follows_presentation_order_and_reads_notes(self):
        p = self.dir / "deck.pptx"
        pptx(p, [(["Second in file"], None), (["First shown", "探棒 位置"], "記得接地")], order=[2, 1])
        segs = list(extract(p))
        self.assertEqual([(s["loc"]["type"], s["loc"]["n"]) for s in segs], [("slide", 1), ("notes", 1), ("slide", 2)])
        self.assertEqual(segs[0]["text"], "First shown\n探棒 位置")
        self.assertEqual(segs[1]["text"], "記得接地")                              # the slide-number placeholder is left out

    def test_docx_paragraphs_and_tables(self):
        p = self.dir / "proc.docx"
        docx(p, ["量測程序", ""] + [f"步驟 {i}" for i in range(1, 32)] + [[["項目", "數值"], ["VOUT", "3.3 V"]], "結尾 探棒"])
        segs = list(extract(p))
        self.assertEqual([s["loc"]["type"] for s in segs], ["paras", "paras", "table", "table", "paras"])
        self.assertEqual(content.locate(segs[1], "步驟 30")[0], 31)                 # empty paragraphs are not counted
        self.assertEqual(content.locate(segs[3], "3.3")[0], "2,2")
        self.assertEqual(content.locate(segs[4], "探棒")[0], 33)

    def test_zip_reads_supported_files_with_windows_names(self):
        import zipfile as zf
        p = self.dir / "bundle.zip"
        raw = "資料/說明.txt".encode("cp950").decode("cp437")
        # Written in one pass: reopening with "a" makes some Python versions (3.11/3.12 on Windows)
        # re-encode the name as UTF-8, which is not what Windows Explorer produces.
        with patch.object(zf.ZipInfo, "_encodeFilenameFlags", lambda info: (info.filename.encode("cp437"), info.flag_bits & ~0x800)):
            with zf.ZipFile(p, "w") as z:
                z.writestr(raw, "orbit note ORBIT-5\n")
                z.writestr("data/table.csv", "a,b\nPROBE,1\n")
                z.writestr("photo.png", b"\x89PNG")
                z.writestr("inner.zip", b"PK\x03\x04")
                z.writestr("broken.xlsx", b"not a zip")
        segs = list(extract(p))
        self.assertEqual(sorted({s["loc"]["member"] for s in segs}), ["data/table.csv", "資料/說明.txt"])
        with patch.object(content, "MAX_ZIP_MEMBERS", 1):
            with self.assertRaises(content.TooLarge):
                list(extract(p))

    def test_unsupported_and_unsafe_inputs(self):
        with self.assertRaises(content.Unsupported):
            extract(self.write("a.doc", b"\xd0\xcf\x11\xe0"))
        bad = self.dir / "evil.xlsx"
        with zipfile.ZipFile(bad, "w") as z:
            z.writestr("xl/workbook.xml", '<!DOCTYPE x [<!ENTITY a "aaaa">]><workbook/>')
        with self.assertRaises(ValueError):
            list(extract(bad))
        big = self.dir / "big.xlsx"
        xlsx(big, [("S", [("A1", "inlineStr", "x" * 5000)])])
        with patch.object(content, "MAX_MEMBER_BYTES", 1000):
            with self.assertRaises(content.TooLarge):
                list(extract(big))
        with patch.object(content, "MAX_FILE_BYTES", 10):
            with self.assertRaises(content.TooLarge):
                list(extract(self.write("long.txt", "x" * 100)))


class IndexTests(Base):
    def setUp(self):
        super().setUp()
        self.index = ContentIndex(self.dir)

    def att(self, name, text, aid="a1"):
        return {"id": aid, "path": str(self.write(name, text))}

    def run_plan(self, attachments):
        todo, gone = self.index.plan(attachments)
        self.index.forget(gone)
        return [self.index.index(a, stamp) for a, stamp in todo]

    def test_repeated_searches_reuse_results_until_the_index_changes(self):
        a = self.att("n.txt", "mentions ALPHA here\n")
        self.run_plan([a])
        first = self.index.search(["alpha"])
        with patch.object(self.index, "_db", side_effect=AssertionError("read again")):
            self.assertEqual(self.index.search(["alpha"]), first)      # same words: no second read
        self.index.forget(["a1"])
        self.assertEqual(self.index.search(["alpha"])["alpha"], {})

    def test_lifecycle_change_missing_and_removed(self):
        a = self.att("n.txt", "first version mentions ALPHA\n")
        before = (Path(a["path"]).read_bytes(), os.stat(a["path"]).st_mtime_ns)
        self.assertEqual(self.run_plan([a]), ["ok"])
        self.assertEqual(self.run_plan([a]), [])                          # unchanged: nothing to do
        self.assertEqual(before, (Path(a["path"]).read_bytes(), os.stat(a["path"]).st_mtime_ns))
        self.assertIn("a1", self.index.search(["alpha"])["alpha"])
        time.sleep(0.02)
        Path(a["path"]).write_text("second version mentions BETA\n", encoding="utf-8")
        os.utime(a["path"], ns=(time.time_ns(), time.time_ns() + 5_000_000))
        self.assertEqual(self.run_plan([a]), ["ok"])
        hits = self.index.search(["alpha", "beta"])
        self.assertEqual((hits["alpha"], list(hits["beta"])), ({}, ["a1"]))
        os.remove(a["path"])
        self.run_plan([a])
        self.assertIn("a1", self.index.search(["beta"])["beta"])           # earlier text stays searchable while the file is away
        self.run_plan([])                                                 # the attachment was unlinked
        self.assertEqual(self.index.search(["beta"])["beta"], {})
        self.assertEqual(self.index.status()["counts"], {})

    def test_status_reports_problems(self):
        broken = self.att("broken.pptx", b"not a zip", "b1")
        image = self.att("photo.png", b"\x89PNG", "p1")
        self.assertEqual(sorted(self.run_plan([broken, image])), ["error", "unsupported"])
        status = self.index.status()
        self.assertEqual(status["counts"], {"error": 1, "unsupported": 1})
        self.assertTrue(status["problems"][0]["path"].endswith("broken.pptx"))
        self.assertEqual(self.run_plan([broken, image]), [])                  # not retried until the file changes

    def test_number_and_word_matching(self):
        self.run_plan([self.att("n.csv", "id,value\nR1,11200\nR2,1200\nR3,1200.5\n")])
        hits = self.index.search(["1200", "1200.0"], limit_per_attachment=10)
        self.assertEqual([h["loc"]["cell"] for h in hits["1200"]["a1"]], ["B3"])
        self.assertEqual([h["loc"]["cell"] for h in hits["1200.0"]["a1"]], ["B3"])
        self.run_plan([self.att("w.txt", "Max mA and maximum\n", "a2")])
        self.assertEqual(len(self.index.search(["ma"])["ma"].get("a2", [])), 1)
        self.assertEqual(self.index.search(["max*"], limit_per_attachment=5)["max*"]["a2"][0]["loc"]["line"], 1)


class CardSearchTests(Base):
    def test_cards_match_through_file_text(self):
        archive = Archive(self.dir / "archive")
        sheet = self.dir / "budget.xlsx"
        xlsx(sheet, [("Budget", [("A3", "inlineStr", "Radio"), ("C3", "n", "120")])])
        note = self.write("note.txt", "unrelated words\n")
        with_sheet = archive.save({"title": "電源預算", "attachments": [{"path": str(sheet)}]})
        archive.save({"title": "other", "attachments": [{"path": str(note)}]})
        index = ContentIndex(archive.directory)
        for a, stamp in index.plan(archive.all_attachments())[0]:
            index.index(a, stamp)
        found = archive.list_cards("radio", content=index.search)
        self.assertEqual([c["id"] for c in found], [with_sheet["id"]])
        m = found[0]["matches"][-1]
        self.assertEqual((m["field"], m["name"], m["loc"]["sheet"], m["loc"]["cell"]), ("content", "budget.xlsx", "Budget", "A3"))
        self.assertEqual(len(archive.list_cards("電源 radio", content=index.search)), 1)       # title term AND file term
        self.assertEqual(archive.list_cards("電源 missing", content=index.search), [])
        self.assertEqual(archive.list_cards("radio"), [])                                     # without the index, as before


if __name__ == "__main__":
    unittest.main()
