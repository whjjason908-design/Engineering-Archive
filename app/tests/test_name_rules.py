"""File-name rules: keywords, exclusions, scope, applying to new and existing inbox cards. Fictional data."""
import os
import shutil
import tempfile
import unittest
from pathlib import Path

from ea_stage_a.name_rules import NameRules, fold, matches
from ea_stage_a.store import Archive, ArchiveError
from ea_web.server import Session


class NameRuleTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="ea-names-"))
        self.addCleanup(shutil.rmtree, self.root, True)
        self.src = self.root / "desk"
        (self.src / "1").mkdir(parents=True)
        for name in ("9月新品推薦.pptx", "10月新品推荐_v2.pptx", "新品規格.xlsx", "Q3績效表.xlsx", "隨手記.txt"):
            (self.src / name).write_text("fictional", encoding="utf-8")
        (self.src / "1" / "設計稿A.png").write_text("fictional", encoding="utf-8")
        self.s = Session(Archive(self.root / "archive"), persist_location=False, auto_scan=False,
                         opener=lambda p: None, picker=lambda *a: [])
        self.tick = [1000.0]
        self.s.inbox.clock = lambda: self.tick[0]

    def scan(self):
        self.s.scan_once(); self.tick[0] += 3; return self.s.scan_once()

    def rule(self, **kw):
        body = {"keywords": [], "exclude": [], "categories": [], "tags": [], **kw}
        return self.s.namerules_save({"rule": body})["id"]

    def card(self, file_name):
        return next(c for c in self.s.archive.list_cards(state=None) if c["attachments"][0]["name"] == file_name)

    def tagnames(self, file_name):
        return sorted(t["name"] for t in self.card(file_name)["tags"])

    def test_matching_is_plain_text_without_case_or_width(self):
        r = {"keywords": ["ＰＰＴ", "績效"], "exclude": ["草稿"], "folders": False, "roots": []}
        self.assertTrue(matches(r, "週報.ppt", "", None))
        self.assertTrue(matches(r, "Q3績效表.xlsx", "", None))
        self.assertFalse(matches(r, "績效草稿.xlsx", "", None))
        self.assertFalse(matches(r, "週報.docx", "績效", None))           # folders only when asked
        self.assertTrue(matches({**r, "folders": True}, "週報.docx", "績效/2026", None))
        self.assertEqual(fold("ＡＢＣ"), "abc")

    def test_new_files_get_rule_tags_and_exclusions_keep_rules_apart(self):
        self.rule(keywords=["新品推薦", "新品推荐"], tags=[{"name": "新品推薦PPT", "group": ""}])
        self.rule(keywords=["新品"], exclude=["新品推薦", "新品推荐"], tags=[{"name": "新品", "group": ""}])
        self.rule(keywords=["績效"], categories=["績效表"], classify=True)
        self.rule(keywords=["設計稿"], tags=[{"name": "設計稿", "group": ""}], folders=True)
        self.s.watch_add({"path": str(self.src)})
        self.scan()
        self.assertEqual(self.tagnames("9月新品推薦.pptx"), ["新品推薦PPT"])
        self.assertEqual(self.tagnames("10月新品推荐_v2.pptx"), ["新品推薦PPT"])
        self.assertEqual(self.tagnames("新品規格.xlsx"), ["新品"])
        perf = self.card("Q3績效表.xlsx")
        self.assertEqual((perf["categories"], perf["organize_state"]), (["績效表"], "classified"))
        self.assertEqual(self.tagnames("設計稿A.png"), ["設計稿"])
        self.assertEqual(self.tagnames("隨手記.txt"), [])

    def test_rules_limited_to_some_folders_and_disabled_rules(self):
        other = self.root / "other"; other.mkdir()
        (other / "新品推薦_11月.pptx").write_text("fictional", encoding="utf-8")
        self.s.watch_add({"path": str(self.src)}); self.s.watch_add({"path": str(other)})
        roots = {Path(r["display"]).name: r["path"] for r in self.s.namerules()["roots"]}
        self.rule(keywords=["新品推"], tags=[{"name": "只有桌面", "group": ""}], roots=[roots["desk"]], scope="some")
        off = self.rule(keywords=["隨手"], tags=[{"name": "停用", "group": ""}])
        self.s.namerules_enable({"id": off, "enabled": False})
        self.scan()
        self.assertEqual(self.tagnames("9月新品推薦.pptx"), ["只有桌面"])
        self.assertEqual(self.tagnames("新品推薦_11月.pptx"), [])
        self.assertEqual(self.tagnames("隨手記.txt"), [])

    def test_preview_overlaps_and_applying_to_cards_already_in_the_inbox(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        first = self.rule(keywords=["新品推"], tags=[{"name": "新品推薦PPT", "group": ""}])
        p = self.s.namerules_preview({"rule": {"keywords": ["新品"], "tags": [{"name": "新品", "group": ""}]}})["preview"]
        self.assertEqual((p["total"], p["inbox"]), (3, 3))
        self.assertEqual([(o["id"], o["count"]) for o in p["overlaps"]], [(first, 2)])
        p = self.s.namerules_preview({"rule": {"keywords": ["新品"], "exclude": ["新品推"], "tags": [{"name": "新品", "group": ""}]}})["preview"]
        self.assertEqual((p["total"], p["overlaps"]), (1, []))
        rev = self.s.data_rev
        self.assertEqual(self.s.namerules_apply({"id": first})["changed"], 2)
        self.assertGreater(self.s.data_rev, rev)
        self.assertEqual(self.tagnames("9月新品推薦.pptx"), ["新品推薦PPT"])
        self.assertEqual(self.s.namerules_apply({"id": first})["changed"], 0)

    def test_a_new_rule_can_also_be_added_to_cards_already_organized(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["attachments"][0]["name"] == "9月新品推薦.pptx")
        self.s.archive.save({"title": card["title"], "summary": "", "notes": "", "content_date": "", "tags": card["tags"],
                             "categories": card["categories"], "attachments": [{"id": a["id"]} for a in card["attachments"]],
                             "organize_state": "classified"}, card["id"], card["revision"])
        rid = self.rule(keywords=["新品推"], tags=[{"name": "樣品冊", "group": ""}], classify=True)
        p = self.s.namerules_preview({"id": rid, "rule": NameRules(self.s.archive).readable()[0]})["preview"]
        self.assertEqual((p["inbox"], p["organized"]), (1, 1))
        self.assertEqual(self.s.namerules_apply({"id": rid})["changed"], 1)            # inbox only by default
        self.assertEqual(self.tagnames("9月新品推薦.pptx"), [])
        self.assertEqual(self.s.namerules_apply({"id": rid, "inbox": False, "organized": True})["changed"], 1)
        self.assertEqual(self.tagnames("9月新品推薦.pptx"), ["樣品冊"])
        self.assertEqual(self.s.archive.get(card["id"])["organize_state"], "classified")
        self.assertEqual(self.s.namerules_apply({"id": rid, "organized": True})["changed"], 0)

    def test_rules_must_say_what_to_match_and_what_to_add(self):
        with self.assertRaises(ArchiveError) as e:
            self.rule(keywords=["  "], tags=[{"name": "x", "group": ""}])
        self.assertEqual(e.exception.code, "rule_needs_keyword")
        with self.assertRaises(ArchiveError) as e:
            self.rule(keywords=["績效"])
        self.assertEqual(e.exception.code, "rule_needs_result")
        rid = self.rule(keywords=["績效"], tags=[{"name": "績效", "group": ""}])
        self.s.archive.rename_tag(next(t["id"] for t in self.s.archive.vocabulary()["tags"] if t["name"] == "績效"), "績效表", "自訂")
        self.assertEqual(NameRules(self.s.archive).readable()[0]["tags"][0]["name"], "績效表", "自訂")   # follows the rename
        self.s.namerules_delete({"id": rid})
        self.assertEqual(self.s.namerules()["rules"], [])


    def test_rules_follow_folders_not_watch_entries(self):
        rid = self.s.watch_add({"path": str(self.src)})["root_id"]
        # a rule saved by 1.4 named the watched folder by id
        with self.s.archive._db() as con:
            con.execute("INSERT OR REPLACE INTO settings VALUES ('namerules', ?)", (
                '[{"id": "r1", "keywords": ["新品"], "roots": ["%s", "%s"], "tag_ids": [], "category_ids": [], "classify": true}]' % (rid, "0" * 32),))
        rule = NameRules(self.s.archive).readable()[0]
        self.assertEqual(rule["roots"], [os.path.normcase(os.path.abspath(self.src))])     # the removed one is gone
        # removing the watch and adding the folder again keeps the rule working
        self.s.watch_remove({"id": rid})
        self.s.watch_add({"path": str(self.src)})
        self.scan()
        self.assertEqual(self.card("新品規格.xlsx")["organize_state"], "classified")
        # "only these" needs a folder
        with self.assertRaises(ArchiveError) as e:
            self.rule(keywords=["x"], classify=True, scope="some", roots=[])
        self.assertEqual(e.exception.code, "rule_needs_folder")

    def test_a_folder_scope_covers_files_collected_by_a_watched_subfolder(self):
        sub = self.src / "1"
        self.s.watch_add({"path": str(sub)})
        self.rule(keywords=["設計稿"], tags=[{"name": "設計稿", "group": ""}], roots=[str(self.src)], scope="some")
        self.scan()
        self.assertEqual(self.tagnames("設計稿A.png"), ["設計稿"])

if __name__ == "__main__":
    unittest.main()
