"""Merging cards in any state into a chosen card, and splitting files out of a card. Fictional data."""
import shutil
import tempfile
import unittest
from pathlib import Path

from ea_stage_a.store import Archive, ArchiveError


class MergeSplitTests(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp(prefix="ea-merge-"))
        self.addCleanup(shutil.rmtree, self.base, True)
        self.archive = Archive(self.base / "data")
        self.files = []
        for name in ("京都行程.pptx", "車票.pdf", "住宿.xlsx", "照片.png"):
            p = self.base / name
            p.write_text("fictional " + name, encoding="utf-8")
            self.files.append(p)

    def card(self, files, **kw):
        return self.archive.save({"attachments": [{"path": str(p)} for p in files], **kw})

    def test_merge_organized_cards_into_the_chosen_one(self):
        a = self.card(self.files[:1], title="京都旅行", summary="三天兩夜。", categories=["旅行 › 日本"],
                      tags=[{"name": "京都", "group": "地點"}], organize_state="classified")
        b = self.card(self.files[1:3], title="交通與住宿", summary="車票和飯店。", notes="飯店要先付訂金。", content_date="2026-04-02",
                      categories=["帳單"], tags=[{"name": "京都", "group": "地點"}, {"name": "訂金", "group": ""}], organize_state="unclassified")
        dup = self.card([self.files[0]], title="重複的行程")
        merged = self.archive.merge_cards(a["id"], [(b["id"], b["revision"]), (a["id"], a["revision"]), (dup["id"], dup["revision"])])
        self.assertEqual(merged["id"], a["id"])
        self.assertEqual((merged["title"], merged["summary"], merged["organize_state"]), ("京都旅行", "三天兩夜。", "classified"))
        self.assertIn("── 合併自「交通與住宿」 [2026-04-02]\n車票和飯店。\n飯店要先付訂金。", merged["notes"])
        self.assertIn("── 合併自「重複的行程」", merged["notes"])
        self.assertEqual(sorted(x["name"] for x in merged["attachments"]), ["京都行程.pptx", "住宿.xlsx", "車票.pdf"])
        self.assertEqual(merged["categories"], ["旅行 › 日本", "帳單"])
        self.assertEqual(sorted(t["name"] for t in merged["tags"]), ["京都", "訂金"])
        moved = next(x for x in merged["attachments"] if x["name"] == "車票.pdf")
        self.assertEqual(moved["id"], b["attachments"][0]["id"] if b["attachments"][0]["name"] == "車票.pdf" else b["attachments"][1]["id"])
        self.assertEqual(len(self.archive.list_cards(state=None)), 1)

    def test_merge_checks(self):
        a, b = self.card(self.files[:1]), self.card(self.files[1:2])
        with self.assertRaises(ArchiveError):
            self.archive.merge_cards("nope", [(a["id"], a["revision"]), (b["id"], b["revision"])])
        with self.assertRaises(ArchiveError) as e:
            self.archive.merge_cards(a["id"], [(a["id"], a["revision"]), (b["id"], b["revision"] + 1)])
        self.assertEqual(e.exception.code, "conflict")

    def test_split_with_per_card_choices(self):
        c = self.card(self.files, title="京都旅行", summary="三天兩夜。", notes="記得帶護照。", content_date="2026-04-01",
                      categories=["旅行 › 日本"], tags=[{"name": "京都", "group": "地點"}], organize_state="classified")
        ids = {x["name"]: x["id"] for x in c["attachments"]}
        left, made = self.archive.split_card(c["id"], c["revision"], [
            {"attachments": [ids["車票.pdf"]], "keep": ["categories", "tags"], "state": "classified"},
            {"attachments": [ids["住宿.xlsx"], ids["照片.png"]], "keep": ["title", "summary"], "state": "unclassified"}])
        self.assertEqual([x["name"] for x in left["attachments"]], ["京都行程.pptx"])
        self.assertEqual((left["summary"], left["notes"]), ("三天兩夜。", "記得帶護照。"))
        one, two = made
        self.assertEqual((one["title"], one["summary"], one["categories"], [t["name"] for t in one["tags"]], one["organize_state"]),
                         ("車票.pdf", "", ["旅行 › 日本"], ["京都"], "classified"))
        self.assertEqual((two["title"], two["summary"], two["notes"], two["categories"], two["tags"], two["organize_state"]),
                         ("京都旅行", "三天兩夜。", "", [], [], "unclassified"))
        self.assertEqual(sorted(x["name"] for x in two["attachments"]), ["住宿.xlsx", "照片.png"])
        self.assertEqual(one["content_date"], "2026-04-01")

    def test_splitting_every_file_out_removes_the_card(self):
        c = self.card(self.files[:2], title="兩份")
        ids = [x["id"] for x in c["attachments"]]
        left, made = self.archive.split_card(c["id"], c["revision"], [{"attachments": [i], "keep": []} for i in ids])
        self.assertIsNone(left)
        self.assertEqual(len(made), 2)
        self.assertEqual(len(self.archive.list_cards(state=None)), 2)

    def test_split_checks(self):
        c = self.card(self.files[:2])
        aid = c["attachments"][0]["id"]
        for parts in ([], [{"attachments": ["x"], "keep": []}], [{"attachments": [aid], "keep": ["cover"]}],
                      [{"attachments": [aid], "keep": []}, {"attachments": [aid], "keep": []}]):
            with self.assertRaises(ArchiveError):
                self.archive.split_card(c["id"], c["revision"], parts)
        with self.assertRaises(ArchiveError) as e:
            self.archive.split_card(c["id"], c["revision"] + 1, [{"attachments": [aid], "keep": []}])
        self.assertEqual(e.exception.code, "conflict")


if __name__ == "__main__":
    unittest.main()


class TrashTests(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp(prefix="ea-trash-"))
        self.addCleanup(shutil.rmtree, self.base, True)
        self.archive = Archive(self.base / "data")
        self.files = []
        for name in ("收據.pdf", "照片.png"):
            p = self.base / name
            p.write_text("fictional " + name, encoding="utf-8")
            self.files.append(p)

    def test_delete_and_restore_everything(self):
        c = self.archive.save({"attachments": [{"path": str(p)} for p in self.files], "title": "京都收據", "summary": "虛構",
                               "categories": ["帳單"], "tags": [{"name": "京都", "group": "地點"}], "organize_state": "classified"})
        with self.archive._db() as con:
            con.execute("INSERT INTO settings VALUES (?,?)", ("coverpref:" + c["id"], "照片.png"))
        self.archive.delete(c["id"], c["revision"])
        self.assertEqual(self.archive.list_cards(state=None), [])
        listed = self.archive.trash_list()
        self.assertEqual((listed[0]["title"], listed[0]["reason"], listed[0]["file_count"]), ("京都收據", "deleted", 2))
        back = self.archive.trash_restore(c["id"])
        self.assertEqual(back["id"], c["id"])
        self.assertEqual([a["id"] for a in back["attachments"]], [a["id"] for a in c["attachments"]])
        self.assertEqual((back["categories"], back["tags"], back["summary"], back["organize_state"]),
                         (["帳單"], c["tags"], "虛構", "classified"))
        self.assertEqual(self.archive.setting("coverpref:" + c["id"], None), "照片.png")
        self.assertEqual(self.archive.trash_list(), [])

    def test_merged_cards_and_old_entries(self):
        a = self.archive.save({"attachments": [{"path": str(self.files[0])}], "title": "主卡"})
        b = self.archive.save({"attachments": [{"path": str(self.files[1])}], "title": "被併掉的"})
        self.archive.merge_cards(a["id"], [(a["id"], a["revision"]), (b["id"], b["revision"])])
        entry = self.archive.trash_list()[0]
        self.assertEqual((entry["title"], entry["reason"], entry["note"]), ("被併掉的", "merged", "主卡"))
        back = self.archive.trash_restore(b["id"])                 # comes back beside the merged card
        self.assertEqual([x["name"] for x in back["attachments"]], ["照片.png"])
        self.assertNotEqual(back["attachments"][0]["id"], b["attachments"][0]["id"])   # that id now belongs to the main card
        c = self.archive.save({"title": "很久以前刪的"})
        self.archive.delete(c["id"], c["revision"])
        from datetime import datetime, timedelta, timezone
        self.assertEqual(self.archive.trash_purge(datetime.now(timezone.utc) + timedelta(days=31)), 1)
        self.assertEqual(self.archive.trash_count(), 0)


class SavedViewTests(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp(prefix="ea-views-"))
        self.addCleanup(shutil.rmtree, self.base, True)
        self.archive = Archive(self.base / "data")

    def test_save_replace_order_delete(self):
        f = {"categories": ["旅行 › 日本"], "tags": [{"name": "京都", "group": "地點"}], "kinds": ["image"], "folders": [], "date_from": "2026-01-01"}
        views = self.archive.save_view("京都照片", "all", "寺廟", f)
        self.assertEqual((views[0]["name"], views[0]["query"], views[0]["filters"]["tags"][0]["name"]), ("京都照片", "寺廟", "京都"))
        views = self.archive.save_view("帳單", "unclassified", "", {})
        views = self.archive.save_view(" 京都照片 ", "all", "神社", f)                 # same name: replaced in place
        self.assertEqual([(v["name"], v["query"]) for v in views], [("京都照片", "神社"), ("帳單", "")])
        views = self.archive.move_view(views[1]["id"], -1)
        self.assertEqual([v["name"] for v in views], ["帳單", "京都照片"])
        self.assertEqual([v["name"] for v in self.archive.delete_view(views[0]["id"])], ["京都照片"])
        for bad in (("", "all", "", {}), ("x", "deleted", "", {}), ("x", "all", "", {"kinds": "image"})):
            with self.assertRaises(ArchiveError):
                self.archive.save_view(*bad)
