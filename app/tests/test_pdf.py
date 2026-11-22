"""PDF text through the bundled pypdf. Hand-built fictional PDFs only."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from ea_stage_a import content
from ea_stage_a.content import ContentIndex, NoText, extract
from ea_stage_a.store import Archive
from tests.pdfgen import make_pdf

PAGES = [["Ripple 12 mV at 1.2 A", "Vendor ACME"], [], [("cjk", "溫度掃描結果"), "Max 85 C"]]


class PdfTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_pdf_")
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)

    def test_bundled_reader_is_used(self):
        reader = content.pdf_reader()
        self.assertIsNotNone(reader)
        self.assertIn("vendor", Path(reader.__file__).parts)

    def test_pages_with_text_and_page_numbers(self):
        segs = list(extract(make_pdf(self.dir / "r.pdf", PAGES)))
        self.assertEqual([s["loc"] for s in segs], [{"type": "page", "n": 1}, {"type": "page", "n": 3}])
        self.assertIn("溫度掃描結果", segs[1]["text"])
        self.assertEqual(content.locate(segs[0], "acme")[1], "Vendor ACME")

    def test_scanned_broken_and_password_cases(self):
        index = ContentIndex(self.dir)
        cases = {"scan.pdf": make_pdf(self.dir / "scan.pdf", [[], []]),
                 "broken.pdf": make_pdf(self.dir / "broken.pdf", [["x"]], broken=True)}
        result = {name: index.index({"id": name, "path": str(p)}, None if False else (p.stat().st_size, p.stat().st_mtime_ns))
                  for name, p in cases.items()}
        self.assertEqual(result, {"scan.pdf": "no_text", "broken.pdf": "error"})
        problems = {Path(p["path"]).name: p["status"] for p in index.status()["problems"]}
        self.assertEqual(problems, {"scan.pdf": "no_text", "broken.pdf": "error"})
        with self.assertRaises(NoText):
            list(extract(cases["scan.pdf"]))

    def test_password_protected_pdf_is_its_own_status(self):
        reader = content.pdf_reader()
        w = reader.PdfWriter(); w.add_blank_page(100, 100); w.encrypt("fictional-secret", algorithm="RC4-128")
        path = self.dir / "locked.pdf"
        with open(path, "wb") as f:
            w.write(f)
        index = ContentIndex(self.dir)
        st = path.stat()
        self.assertEqual(index.index({"id": "locked", "path": str(path)}, (st.st_size, st.st_mtime_ns)), "encrypted")
        self.assertEqual(index.status()["problems"][0]["status"], "encrypted")

    def test_page_limit_keeps_what_was_read(self):
        p = make_pdf(self.dir / "long.pdf", [["page one alpha"], ["page two beta"], ["page three gamma"]])
        index = ContentIndex(self.dir)
        with patch.object(content, "MAX_PDF_PAGES", 2):
            st = p.stat()
            self.assertEqual(index.index({"id": "l", "path": str(p)}, (st.st_size, st.st_mtime_ns)), "partial")
        hits = index.search(["beta", "gamma"])
        self.assertIn("l", hits["beta"])
        self.assertEqual(hits["gamma"], {})

    def test_reader_missing_turns_pdf_off(self):
        p = make_pdf(self.dir / "r.pdf", PAGES)
        index = ContentIndex(self.dir)
        with patch.object(content, "_PYPDF", [None]):
            st = p.stat()
            self.assertEqual(index.index({"id": "r", "path": str(p)}, (st.st_size, st.st_mtime_ns)), "unsupported")

    def test_pdf_inside_zip_and_card_search(self):
        pdf = make_pdf(self.dir / "inner.pdf", PAGES)
        bundle = self.dir / "bundle.zip"
        with zipfile.ZipFile(bundle, "w") as z:
            z.write(pdf, "docs/datasheet.pdf")
            z.writestr("docs/scan.pdf", make_pdf(self.dir / "s.pdf", [[]]).read_bytes())
        segs = list(extract(bundle))
        self.assertEqual({s["loc"]["member"] for s in segs}, {"docs/datasheet.pdf"})
        archive = Archive(self.dir / "archive")
        card = archive.save({"title": "Bundle", "attachments": [{"path": str(bundle)}]})
        index = ContentIndex(archive.directory)
        for a, stamp in index.plan(archive.all_attachments())[0]:
            index.index(a, stamp)
        found = archive.list_cards("溫度", content=index.search)
        self.assertEqual([c["id"] for c in found], [card["id"]])
        m = found[0]["matches"][-1]
        self.assertEqual((m["loc"]["type"], m["loc"]["n"], m["loc"]["member"]), ("page", 3, "docs/datasheet.pdf"))

    def test_existing_unsupported_pdf_rows_are_read_again(self):
        """0.7.1 and earlier recorded PDFs as unsupported; the upgrade must pick them up without a full rebuild."""
        p = make_pdf(self.dir / "old.pdf", PAGES)
        index = ContentIndex(self.dir)
        att = {"id": "o", "path": str(p)}
        with patch.object(content, "_PYPDF", [None]):
            for a, stamp in index.plan([att])[0]:
                index.index(a, stamp)
        self.assertEqual(index.status()["counts"], {"unsupported": 1})
        todo, _ = index.plan([att])
        self.assertEqual(len(todo), 0)          # same stamp: an unchanged file is not retried on its own...
        with index._db() as con:                # ...so simulate what 0.7.1 stored: no stamp for unsupported types
            con.execute("UPDATE sources SET size=NULL, mtime_ns=NULL")
        todo, _ = index.plan([att])
        self.assertEqual(len(todo), 1)
        self.assertEqual(index.index(*todo[0]), "ok")


if __name__ == "__main__":
    unittest.main()
