"""1.5 index: compact storage, limits on measurement data, per-folder reading depth, e-books,
searching one file directly. Fictional files only."""
import io
from pathlib import Path
import tempfile
import unittest
import zipfile

from ea_stage_a import content
from ea_stage_a.content import ContentIndex, extract, find_in_file, numeric


def epub(chapters, title="海邊的旅行筆記", author="王小明"):
    """A small EPUB 2 book with a toc.ncx and an EPUB 3 nav page."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        items = "".join(f'<item id="c{i}" href="text/c{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(len(chapters)))
        spine = "".join(f'<itemref idref="c{i}"/>' for i in range(len(chapters)))
        z.writestr("OEBPS/content.opf", f'''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{title}</dc:title><dc:creator>{author}</dc:creator>
<dc:publisher>虛構出版社</dc:publisher><dc:description>&lt;p&gt;一本關於海邊散步的書。&lt;/p&gt;</dc:description></metadata>
<manifest>{items}<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest><spine toc="ncx">{spine}</spine></package>''')
        points = "".join(f'<navPoint id="n{i}"><navLabel><text>{name}</text></navLabel><content src="text/c{i}.xhtml"/></navPoint>'
                         for i, (name, _) in enumerate(chapters))
        z.writestr("OEBPS/toc.ncx", f'<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>{points}</navMap></ncx>')
        for i, (name, paras) in enumerate(chapters):
            body = "".join(f"<p>{p}&nbsp;</p>" for p in paras)
            z.writestr(f"OEBPS/text/c{i}.xhtml", f'<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml">'
                       f'<head><title>x</title><style>p {{}}</style></head><body><h1>{name}</h1>{body}</body></html>')
    return buf.getvalue()


class Base(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_limits_")
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)

    def write(self, name, data):
        p = self.dir / name
        p.write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))
        return p


class LimitTests(Base):
    def test_what_counts_as_a_number(self):
        for v in ("1200", "-0.5", "1.2E-3", "12%", "2026/11/18 08:14:00.123", "(3.3)"):
            self.assertTrue(numeric(v), v)
        for v in ("Vin (V)", "MSO44", "3.3V", "efficiency", "E", " "):
            self.assertFalse(numeric(v), v)

    def test_measurement_data_keeps_headers_and_the_first_rows(self):
        rows = ["Model,MSO44", "Time (s),Vout (V),Note"] + [f"{i * 1e-6:.6f},{3.3 + i % 7 / 1000:.4f}," for i in range(5000)]
        rows[3000] = "0.003,3.3001,ringing seen here"
        p = self.write("scope.csv", "\n".join(rows))
        index = ContentIndex(self.dir)
        self.assertEqual(index.index({"id": "a1", "path": str(p)}, None if False else (p.stat().st_size, p.stat().st_mtime_ns)), "ok")
        st = index.status()
        self.assertEqual(st["largest"][0]["detail"], "data_trimmed")
        self.assertLess(st["largest"][0]["chars"], 3000)
        self.assertIn("a1", index.search(["mso44"])["mso44"])
        self.assertIn("a1", index.search(["ringing"])["ringing"])           # words far down are still found
        self.assertEqual(index.search(["3.3001"])["3.3001"], {})              # numbers far down are not kept
        # ... but looking inside that one file still finds them
        hits, complete = find_in_file(p, ["3.3001"])
        self.assertTrue(complete)
        self.assertEqual(hits[0]["loc"]["cell"], "B3001")

    def test_compact_storage_round_trip_and_size(self):
        rows = ["Name,Value,Unit"] + [f"item {i},{i * 3},V" for i in range(40)]
        p = self.write("t.csv", "\n".join(rows))
        index = ContentIndex(self.dir)
        index.index({"id": "a1", "path": str(p)}, (p.stat().st_size, p.stat().st_mtime_ns))
        hit = index.search(["item 7"], limit_per_attachment=3)["item 7"]["a1"][0]
        self.assertEqual((hit["loc"]["cell"], hit["snippet"]), ("A9", "item 7"))
        self.assertEqual(index.search(["v"])["v"]["a1"][0]["loc"]["cell"], "C2")

    def test_reading_depth_per_folder(self):
        long_text = "\n".join(f"第 {i} 行的內容，提到海鷗" for i in range(8000)) + "\n最後一行有燈塔\n"
        p = self.write("long.txt", long_text)
        index = ContentIndex(self.dir)
        stamp = (p.stat().st_size, p.stat().st_mtime_ns)
        index.index({"id": "a1", "path": str(p), "mode": "head"}, stamp)
        self.assertIn("a1", index.search(["海鷗"])["海鷗"])
        self.assertEqual(index.search(["燈塔"])["燈塔"], {})
        todo, _ = index.plan([{"id": "a1", "path": str(p), "mode": "full"}])
        self.assertEqual(len(todo), 1)                                         # a changed setting reads it again
        index.index(todo[0][0], todo[0][1])
        self.assertIn("a1", index.search(["燈塔"])["燈塔"])
        todo, _ = index.plan([{"id": "a1", "path": str(p), "mode": "none"}])
        self.assertEqual(index.index(todo[0][0], todo[0][1]), "skipped")
        self.assertEqual(index.search(["海鷗"])["海鷗"], {})
        self.assertEqual(index.plan([{"id": "a1", "path": str(p), "mode": "none"}])[0], [])

    def test_the_old_index_file_is_removed(self):
        old = self.write("content-index.sqlite3", b"old copies")
        self.write("content-index.sqlite3-wal", b"old")
        ContentIndex(self.dir)
        self.assertFalse(old.exists())
        self.assertFalse((self.dir / "content-index.sqlite3-wal").exists())
        self.assertTrue((self.dir / "content-index-2.sqlite3").exists())


class BookTests(Base):
    def test_epub_details_contents_and_chapters(self):
        p = self.write("book.epub", epub([("第一章 出發", ["清晨的火車站。", "我們帶了一本地圖。"]),
                                           ("第二章 燈塔", ["燈塔在小島的北邊。"] * 3)]))
        segs = list(extract(p))
        self.assertEqual(segs[0]["loc"]["type"], "meta")
        self.assertIn("作者：王小明", segs[0]["text"])
        self.assertIn("簡介：一本關於海邊散步的書。", segs[0]["text"])
        self.assertEqual((segs[1]["loc"]["type"], segs[1]["text"]), ("toc", "第一章 出發\n第二章 燈塔"))
        chapter = next(s for s in segs if s["loc"]["type"] == "chapter" and "燈塔在" in s["text"])
        self.assertEqual((chapter["loc"]["n"], chapter["loc"]["title"]), (2, "第二章 燈塔"))
        self.assertNotIn("p {}", "\n".join(s["text"] for s in segs))          # styles are not text

    def test_books_in_a_contents_only_folder(self):
        chapters = [(f"第 {i} 章", [f"第 {i} 章的第 {k} 段，關於潮汐。" for k in range(400)]) for i in range(1, 21)]
        chapters[-1][1].append("最後一章才提到的珊瑚礁")
        p = self.write("tides.epub", epub(chapters, title="潮汐之書"))
        index = ContentIndex(self.dir)
        index.index({"id": "b1", "path": str(p), "mode": "head"}, (p.stat().st_size, p.stat().st_mtime_ns))
        self.assertIn("b1", index.search(["潮汐之書"])["潮汐之書"])              # title
        self.assertIn("b1", index.search(["第 20 章"])["第 20 章"])              # contents
        self.assertEqual(index.search(["珊瑚礁"])["珊瑚礁"], {})
        hits, _ = find_in_file(p, ["珊瑚礁"])
        self.assertEqual((hits[0]["loc"]["type"], hits[0]["loc"]["title"]), ("chapter", "第 20 章"))


if __name__ == "__main__":
    unittest.main()


class ServiceTests(Base):
    def setUp(self):
        super().setUp()
        from ea_stage_a.store import Archive
        from ea_web.server import Session
        self.books = self.dir / "books"
        self.books.mkdir()
        (self.books / "tides.epub").write_bytes(epub([("第一章", ["潮汐的開始。"]), ("第二章", [f"第 {k} 段，海浪一直拍打著岸邊的礁石。" for k in range(3000)] + ["最後的珊瑚礁。"] * 250)], title="潮汐之書"))
        self.s = Session(Archive(self.dir / "archive"), persist_location=False, auto_scan=False,
                         opener=lambda p: None, picker=lambda *a: [])
        self.addCleanup(self.s.close)
        self.tick = [1000.0]
        self.s.inbox.clock = lambda: self.tick[0]

    def test_folder_setting_and_finding_inside_one_book(self):
        res = self.s.watch_add({"path": str(self.books), "content": "head"})
        self.assertEqual(res["roots"][0]["content"], "head")
        self.s.scan_once(); self.tick[0] += 3; self.s.scan_once()
        self.s.index_once()
        card = self.s.archive.list_cards(state=None)[0]
        self.assertEqual([c["id"] for c in self.s.archive.list_cards("潮汐之書", content=self.s.content_hits)], [card["id"]])
        self.assertEqual(self.s.archive.list_cards("珊瑚礁", content=self.s.content_hits), [])
        found = self.s.find_in_file({"card": card["id"], "att": card["attachments"][0]["id"], "q": "珊瑚礁"})
        self.assertEqual(len(found["hits"]), 200)
        self.assertFalse(found["complete"])                       # stopped at the first 200 places
        self.assertEqual(found["hits"][0]["loc"]["title"], "第二章")
        # the whole book after changing the folder's setting
        self.s.watch_content({"id": res["roots"][0]["id"], "mode": "full"})
        self.s.index_once()
        self.assertEqual(len(self.s.archive.list_cards("珊瑚礁", content=self.s.content_hits)), 1)
        st = self.s.index_status()
        self.assertGreater(st["bytes"], 0)
        self.assertEqual(st["largest"][0]["path"], str(self.books / "tides.epub"))
