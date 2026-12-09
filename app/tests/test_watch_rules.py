import os
import shutil
import tempfile
import unittest
from pathlib import Path

from ea_stage_a import inbox as inbox_mod
from ea_stage_a.store import Archive, ArchiveError
from ea_web.server import Session


class WatchRuleTests(unittest.TestCase):
    """Leaving subfolders and file types out of a watched folder. Fictional files only."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="ea-rules-"))
        self.addCleanup(shutil.rmtree, self.root, True)
        self.src = self.root / "FirstProject"
        for rel in ("W37/buck/a.txt", "W37/buck/scope.png", "W38/b.csv", "W39/c.txt", "W39/deep/d.txt", "notes.md"):
            p = self.src / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("fictional", encoding="utf-8")
        self.s = Session(Archive(self.root / "archive"), persist_location=False, auto_scan=False,
                         opener=lambda p: None, picker=lambda *a: [])
        self.tick = [1000.0]
        self.s.inbox.clock = lambda: self.tick[0]

    def scan(self):
        self.s.scan_once(); self.tick[0] += 3; return self.s.scan_once()

    def titles(self):
        return sorted(a["name"] for c in self.s.archive.list_cards(state="unclassified") for a in c["attachments"])

    def test_preview_layout_counts_by_folder_and_type(self):
        p = self.s.watch_preview({"path": str(self.src)})["preview"]
        layout = {(x["dir"], x["ext"]): x["count"] for x in p["layout"]}
        self.assertEqual(layout, {("", ".md"): 1, ("W37/buck", ".png"): 1, ("W37/buck", ".txt"): 1,
                                  ("W38", ".csv"): 1, ("W39", ".txt"): 1, ("W39/deep", ".txt"): 1})
        self.assertEqual(p["overlaps"], [])

    def test_add_with_exclusions_then_change_and_prune(self):
        self.s.watch_add({"path": str(self.src), "exclude_dirs": ["W39"], "exclude_exts": ["png"]})
        self.scan()
        self.assertEqual(self.titles(), ["a.txt", "b.csv", "notes.md"])
        root = self.s.watch()["roots"][0]
        self.assertEqual((root["defaults"]["exclude_dirs"], root["defaults"]["exclude_exts"]), (["W39"], [".png"]))
        self.assertEqual(self.s.watch()["pending"], 0)
        # nothing excluded is reported missing
        self.assertEqual(self.scan()["added"], 0)
        # now include W39 again but leave out W37/buck
        r = self.s.watch_rules({"id": root["id"], "exclude_dirs": ["W37/buck"], "exclude_exts": []})
        self.assertEqual(r["excluded_inbox"], 1)
        self.assertEqual(self.s.watch_prune({"id": root["id"]})["removed"], 1)
        self.scan()
        self.assertEqual(self.titles(), ["b.csv", "c.txt", "d.txt", "notes.md"])
        self.assertEqual(self.s.watch()["suppressed"], [])                    # pruned files are not "skipped"
        # including it again brings the pruned file back as new
        self.s.watch_rules({"id": root["id"], "exclude_dirs": [], "exclude_exts": []})
        self.scan()
        self.assertEqual(self.titles(), ["a.txt", "b.csv", "c.txt", "d.txt", "notes.md", "scope.png"])

    def test_rules_are_checked_and_overlaps_reported(self):
        for bad in (["../x"], ["C:/Windows"], [""], "W39"):
            with self.subTest(bad=bad), self.assertRaises(ArchiveError):
                self.s.watch_add({"path": str(self.src), "exclude_dirs": bad})
        self.assertEqual(self.s.watch()["roots"], [])                         # nothing half-added
        with self.assertRaises(ArchiveError):
            self.s.watch_add({"path": str(self.src), "exclude_exts": ["*.png"]})
        self.s.watch_add({"path": str(self.src / "W39")})
        self.assertEqual(len(self.s.watch_preview({"path": str(self.src)})["preview"]["overlaps"]), 1)


    def test_folder_filter_and_tree(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        ids = lambda folders: sorted(a["name"] for c in self.s.archive.list_cards(filters={"folders": folders}) for a in c["attachments"])
        self.assertEqual(ids([str(self.src / "W39")]), ["c.txt", "d.txt"])
        self.assertEqual(ids([str(self.src / "W37"), str(self.src / "W38")]), ["a.txt", "b.csv", "scope.png"])
        self.assertEqual(ids([str(self.src / "W3")]), [])                      # a folder, not a name prefix
        tree = self.s.folders({"state": "unclassified"})["tree"]
        self.assertEqual(len(tree), 1)
        self.assertEqual((Path(tree[0]["path"]), tree[0]["count"]), (self.src, 6))
        self.assertEqual([c["label"] for c in tree[0]["children"]], [os.path.join("W37", "buck"), "W38", "W39"])   # W37 holds only buck: one row
        with self.assertRaises(ArchiveError):
            self.s.archive.list_cards(filters={"folders": "W39"})

    def age(self, rel, days):
        import os, time
        when = time.time() - days * 86400
        os.utime(self.src / rel, (when, when))

    def test_only_new_files_or_since_a_date(self):
        import datetime, time
        for rel in ("W37/buck/a.txt", "W37/buck/scope.png", "W38/b.csv"):
            self.age(rel, 100)
        self.age("W39/c.txt", 10)
        since = (datetime.date.today() - datetime.timedelta(days=30)).isoformat()
        self.s.watch_add({"path": str(self.src), "existing": "since", "since": since})
        self.scan()
        self.assertEqual(self.titles(), ["c.txt", "d.txt", "notes.md"])
        w = self.s.watch()
        self.assertEqual(w["old_count"], 3)
        self.assertEqual(w["pending"], 0)
        # a new file arrives, an old one is edited: both are collected
        (self.src / "W38" / "new.txt").write_text("fictional", encoding="utf-8")
        (self.src / "W38" / "b.csv").write_text("fictional, edited", encoding="utf-8")
        self.scan(); self.scan()
        self.assertIn("new.txt", self.titles()); self.assertIn("b.csv", self.titles())
        self.assertEqual(self.s.watch()["old_count"], 2)
        # left-out old files can be collected later, by folder
        self.assertEqual(self.s.watch_restore({"folder": str(self.src / "W37"), "which": "old"})["restored"], 2)
        self.scan()
        self.assertIn("scope.png", self.titles())
        self.assertEqual(self.s.watch()["old_count"], 0)
        with self.assertRaises(ArchiveError):
            self.s.watch_add({"path": str(self.src / "W38"), "existing": "since", "since": "yesterday"})

    def test_only_new_files(self):
        self.s.watch_add({"path": str(self.src), "existing": "new"})
        self.scan()
        self.assertEqual(self.titles(), [])
        self.assertEqual(self.s.watch()["old_count"], 6)

    def test_cards_start_with_the_file_date(self):
        import datetime
        self.age("notes.md", 3)
        self.s.watch_add({"path": str(self.src)}); self.scan()
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["attachments"][0]["name"] == "notes.md")
        self.assertEqual(card["content_date"], (datetime.date.today() - datetime.timedelta(days=3)).isoformat())

    def test_older_inbox_cards_get_a_date_once(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        with self.s.archive._db() as con:
            con.execute("UPDATE cards SET content_date=NULL")
            con.execute("DELETE FROM settings WHERE key='backfill:file-dates'")
        self.assertEqual(self.s.inbox.backfill_dates(), 6)
        self.assertTrue(all(c["content_date"] for c in self.s.archive.list_cards(state="unclassified")))
        self.assertEqual(self.s.inbox.backfill_dates(), 0)                     # only once

    def test_folder_tags_and_subfolder_rules(self):
        self.s.watch_add({"path": str(self.src)})
        root = self.s.watch()["roots"][0]
        self.s.watch_defaults({"id": root["id"], "categories": [], "classify": False, "group": "file", "keep": False,
                               "tags": [{"name": "FirstProject", "group": "專案"}]})
        w = self.s.watch_folder_rules({"id": root["id"], "rules": [
            {"dir": "W37/buck", "categories": ["Boost converter › 測試"], "tags": [{"name": "10uH", "group": "電感"}], "classify": True}]})
        rule = w["roots"][0]["defaults"]["folder_rules"][0]
        self.assertEqual((rule["dir"], rule["categories"], rule["tags"], rule["classify"]),
                         ("W37/buck", ["Boost converter › 測試"], [{"name": "10uH", "group": "電感"}], True))
        self.scan()
        cards = {c["attachments"][0]["name"]: c for c in self.s.archive.list_cards(state=None)}
        a = cards["a.txt"]
        self.assertEqual((a["organize_state"], a["categories"]), ("classified", ["Boost converter › 測試"]))
        self.assertEqual(sorted(x["name"] for x in a["tags"]), ["10uH", "FirstProject"])
        b = cards["b.csv"]
        self.assertEqual((b["organize_state"], b["categories"], [x["name"] for x in b["tags"]]), ("unclassified", [], ["FirstProject"]))
        # a new rule can be applied to cards that are already there
        w = self.s.watch_folder_rules({"id": root["id"], "apply_existing": True, "rules": [
            {"dir": "W37/buck", "categories": ["Boost converter › 測試"], "tags": [{"name": "10uH", "group": "電感"}], "classify": True},
            {"dir": "W39", "categories": [], "tags": [{"name": "波形", "group": ""}], "classify": False}]})
        self.assertEqual(w["changed"], 2)                                     # c.txt and deep/d.txt
        d = next(c for c in self.s.archive.list_cards(state=None) if c["attachments"][0]["name"] == "d.txt")
        self.assertIn("波形", [x["name"] for x in d["tags"]])
        for bad in ([{"dir": "../x"}], [{"dir": "W39"}, {"dir": "W39/"}], "W39"):
            with self.subTest(bad=bad), self.assertRaises(ArchiveError):
                self.s.watch_folder_rules({"id": root["id"], "rules": bad})

    def test_changed_defaults_can_switch_cards_already_collected(self):
        """1.9.10: new settings apply only to new files, or also swap the old ones on collected cards."""
        self.s.watch_add({"path": str(self.src)})
        root = self.s.watch()["roots"][0]
        base = {"id": root["id"], "classify": False, "group": "file", "keep": False}
        self.s.watch_defaults({**base, "categories": ["Old project"], "tags": [{"name": "old", "group": "專案"}]})
        self.scan()
        card = lambda name: next(c for c in self.s.archive.list_cards(state=None) if c["attachments"][0]["name"] == name)
        mine = card("b.csv")                                                     # a tag added by hand stays
        self.s.archive.save({"title": mine["title"], "tags": mine["tags"] + [{"name": "mine", "group": ""}],
                             "categories": mine["categories"], "attachments": [{"id": x["id"]} for x in mine["attachments"]]},
                            mine["id"], mine["revision"])
        ignored = card("notes.md")
        self.s.archive.set_organize_state(ignored["id"], "ignored", ignored["revision"])
        # only new files: collected cards keep the old defaults
        w = self.s.watch_defaults({**base, "categories": ["New project"], "tags": [{"name": "new", "group": "專案"}], "existing": "new"})
        self.assertEqual(w["changed"], 0)
        self.assertEqual(card("a.txt")["categories"], ["Old project"])
        self.s.watch_defaults({**base, "categories": ["Old project"], "tags": [{"name": "old", "group": "專案"}], "existing": "new"})   # back again
        # switch: old ones off, new ones on, the rest kept, ignored cards untouched
        w = self.s.watch_defaults({**base, "categories": ["New project"], "tags": [{"name": "new", "group": "專案"}, {"name": "kept", "group": ""}],
                                   "existing": "replace"})
        self.assertEqual(w["changed"], 5)
        b = card("b.csv")
        self.assertEqual((b["categories"], sorted(x["name"] for x in b["tags"])), (["New project"], ["kept", "mine", "new"]))
        n = next(c for c in self.s.archive.list_cards(state="ignored") if c["attachments"][0]["name"] == "notes.md")
        self.assertEqual((n["organize_state"], n["categories"], [x["name"] for x in n["tags"]]), ("ignored", ["Old project"], ["old"]))
        # running the same settings again changes nothing
        self.assertEqual(self.s.watch_defaults({**base, "categories": ["New project"], "tags": [{"name": "new", "group": "專案"}, {"name": "kept", "group": ""}],
                                                "existing": "replace"})["changed"], 0)
        # subfolder rules swap too: W39's tag replaced, other folders untouched
        self.s.watch_folder_rules({"id": root["id"], "apply_existing": True, "rules": [{"dir": "W39", "categories": [], "tags": [{"name": "波形", "group": ""}], "classify": False}]})
        w = self.s.watch_folder_rules({"id": root["id"], "apply_existing": True, "rules": [{"dir": "W39", "categories": [], "tags": [{"name": "頻譜", "group": ""}], "classify": False}]})
        self.assertEqual(w["changed"], 2)
        d = card("d.txt")
        self.assertEqual(sorted(x["name"] for x in d["tags"]), ["kept", "new", "頻譜"])
        self.assertNotIn("頻譜", [x["name"] for x in card("b.csv")["tags"]])

    def test_preview_lists_files_and_add_can_skip_some_and_set_defaults(self):
        p = self.s.watch_preview({"path": str(self.src)})["preview"]
        self.assertTrue(p["files_complete"])
        self.assertIn("W37/buck/scope.png", [f["rel"] for f in p["files"]])
        self.s.watch_add({"path": str(self.src), "skip_files": ["W37/buck/scope.png", "notes.md"],
                          "categories": ["Boost converter"], "tags": [{"name": "10uH", "group": ""}], "classify": False})
        self.scan()
        self.assertEqual(self.titles(), ["a.txt", "b.csv", "c.txt", "d.txt"])
        self.assertEqual(self.s.watch()["old_count"], 2)
        card = self.s.archive.list_cards(state="unclassified")[0]
        self.assertEqual((card["categories"], [x["name"] for x in card["tags"]]), (["Boost converter"], ["10uH"]))
        with self.assertRaises(ArchiveError):
            self.s.watch_add({"path": str(self.src / "W38"), "skip_files": "notes.md"})

    def test_add_new_only_with_skipped_files_walks_the_folder_once(self):
        walks, real = [], self.s.inbox.walk
        self.s.inbox.walk = lambda *a, **k: walks.append(a) or real(*a, **k)
        self.s.watch_add({"path": str(self.src), "existing": "new", "skip_files": ["notes.md"]})
        self.assertEqual(len(walks), 1)
        self.s.inbox.walk = real
        self.assertEqual(self.s.watch()["old_count"], 6)                      # every file now there is "old"
        self.scan()
        self.assertEqual(self.titles(), [])

    def test_cards_from_groups_of_files(self):
        r = self.s.intake_cards({"items": [{"paths": [str(self.src / "W39" / "c.txt"), str(self.src / "W39" / "deep" / "d.txt")], "title": "W39 · 文字檔"},
                                           {"path": str(self.src / "notes.md")}, {"paths": []}], "state": "unclassified"})
        self.assertEqual((r["made"], len(r["failed"])), (2, 1))
        titles = sorted(c["title"] for c in self.s.archive.list_cards(state="unclassified"))
        self.assertIn("W39 · 文字檔", titles)

    def test_search_finds_folder_names(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        found = sorted(a["name"] for c in self.s.archive.list_cards("buck") for a in c["attachments"])
        self.assertEqual(found, ["a.txt", "scope.png"])
        hit = self.s.archive.list_cards("W39")[0]["matches"]
        self.assertIn("folder", [m["field"] for m in hit])

    def test_deleted_files_take_untouched_inbox_cards_with_them(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["attachments"][0]["name"] == "a.txt")
        with self.s.archive._db() as con:                     # the user wrote something on this one
            con.execute("UPDATE cards SET summary='量測紀錄' WHERE id=?", (card["id"],))
        (self.src / "W38" / "b.csv").unlink()
        (self.src / "W37" / "buck" / "a.txt").unlink()
        rev = self.s.data_rev
        self.assertEqual(self.s.scan_once()["removed"], 0)           # it may only have moved: wait first
        self.tick[0] += inbox_mod.DELETE_GRACE_SECONDS
        self.assertEqual(self.s.scan_once()["removed"], 1)
        self.assertGreater(self.s.data_rev, rev)
        self.assertEqual(self.titles(), ["a.txt", "c.txt", "d.txt", "notes.md", "scope.png"])
        self.assertEqual(self.s.scan_once()["removed"], 0)
        # a deleted file that comes back is collected again as new
        (self.src / "W38" / "b.csv").write_text("fictional", encoding="utf-8")
        self.scan()
        self.assertIn("b.csv", self.titles())

    def test_deleted_files_move_untouched_organized_cards_to_recently_deleted(self):
        self.s.watch_add({"path": str(self.src), "tags": [{"name": "帳單", "group": ""}], "classify": True})
        self.scan()
        card = next(c for c in self.s.archive.list_cards(state="classified") if c["attachments"][0]["name"] == "b.csv")
        (self.src / "W38" / "b.csv").unlink()
        self.s.scan_once(); self.tick[0] += inbox_mod.DELETE_GRACE_SECONDS
        self.assertEqual(self.s.scan_once()["removed"], 1)
        self.assertNotIn("b.csv", self.titles())
        trash = self.s.archive.trash_list()
        entry = next(e for e in trash if e["id"] == card["id"])
        self.assertEqual(entry["reason"], "files_deleted")
        back = self.s.archive.trash_restore(card["id"])                 # can be put back, still organized
        self.assertEqual((back["organize_state"], [t["name"] for t in back["tags"]]), ("classified", ["帳單"]))

    def test_cards_organized_by_hand_also_go_to_recently_deleted_and_come_back_whole(self):
        self.s.watch_add({"path": str(self.src)})
        self.scan()
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["title"] == "b.csv")
        self.s.cards_batch({"items": [{"id": card["id"], "revision": card["revision"]}],
                            "add_tags": [{"name": "虛構同事", "group": "人物"}], "state": "classified"})
        (self.src / "W38" / "b.csv").rename(self.root / "moved.csv")      # out of the watched folder
        self.s.scan_once()
        self.tick[0] += inbox_mod.DELETE_GRACE_SECONDS
        self.assertEqual(self.s.scan_once()["removed"], 1)
        self.assertEqual(self.s.cards({"q": "虛構同事"})["cards"], [])
        back = self.s.archive.trash_restore(card["id"])
        self.assertEqual((back["organize_state"], [t["name"] for t in back["tags"]]), ("classified", ["虛構同事"]))

    def test_cards_made_before_1_7_with_rule_tags_are_cleaned_too(self):
        self.s.watch_add({"path": str(self.src), "tags": [{"name": "帳單", "group": ""}], "classify": True})
        self.scan()
        with self.s.archive._db() as con:            # 1.7.0 kept these forever when it found no record of who tagged them
            con.execute("DELETE FROM settings WHERE key LIKE 'curated:%'")
        (self.src / "W38" / "b.csv").unlink()
        self.s.scan_once(); self.tick[0] += inbox_mod.DELETE_GRACE_SECONDS
        self.assertEqual(self.s.scan_once()["removed"], 1)

    def test_cards_with_the_users_own_writing_stay(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["title"] == "b.csv")
        self.s.card_save({"id": card["id"], "revision": card["revision"], "data": {
            "notes": "Fictional note.", "attachments": [{"id": card["attachments"][0]["id"]}]}})
        (self.src / "W38" / "b.csv").unlink()
        self.s.scan_once(); self.tick[0] += inbox_mod.DELETE_GRACE_SECONDS
        self.assertEqual(self.s.scan_once()["removed"], 0)
        self.assertFalse(self.s.card({"id": card["id"]})["card"]["attachments"][0]["present"])

    def test_the_wait_for_deleted_files_survives_a_restart(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        (self.src / "W38" / "b.csv").unlink()
        self.assertEqual(self.s.scan_once()["removed"], 0)
        self.s.inbox._missing_since = None                 # as if the program was closed and opened again
        self.tick[0] += inbox_mod.DELETE_GRACE_SECONDS
        self.assertEqual(self.s.scan_once()["removed"], 1)
        with self.s.archive._db() as con:
            self.assertIsNone(con.execute("SELECT value FROM settings WHERE key='watchmissing'").fetchone())

    def test_a_file_saved_again_with_new_content_is_followed_by_its_card(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["attachments"][0]["name"] == "b.csv")
        edited = self.s.card_save({"id": card["id"], "revision": card["revision"], "data": {
            "summary": "Fictional reading from the original version.", "attachments": [{"id": card["attachments"][0]["id"]}],
        }})["card"]
        self.assertFalse(edited["summary_stale"])
        path = self.src / "W38" / "b.csv"
        path.write_text("fictional, second version", encoding="utf-8")
        st = path.stat(); os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns + 5_000_000_000))
        rev = self.s.data_rev
        result = self.scan()
        self.assertEqual((result["updated"], result["added"]), (1, 0))
        self.assertGreater(self.s.data_rev, rev)
        att = self.s.archive.get(card["id"])["attachments"][0]
        self.assertEqual(self.s.archive.check_attachment(card["id"], att["id"])["state"], "ok")
        detail = self.s.card({"id": card["id"]})["card"]
        self.assertEqual(detail["summary"], edited["summary"])
        self.assertTrue(detail["summary_stale"])
        self.assertEqual(self.titles().count("b.csv"), 1)                  # no second card
        self.assertEqual(self.scan()["updated"], 0)

    def test_files_left_marked_changed_by_older_versions_are_brought_up_to_date(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["attachments"][0]["name"] == "b.csv")
        path = self.src / "W38" / "b.csv"
        path.write_text("fictional, edited before 1.6.9", encoding="utf-8")
        with self.s.archive._db() as con:            # what 1.6.8 left behind: tracked, marked changed, signature current
            con.execute("UPDATE discovered_items SET source_state='changed', signature=?, stable_since=0 WHERE card_id=?",
                        (inbox_mod.signature(path.stat()), card["id"]))
        self.assertEqual(self.s.scan_once()["updated"], 1)
        att = self.s.archive.get(card["id"])["attachments"][0]
        self.assertEqual(self.s.archive.check_attachment(card["id"], att["id"])["state"], "ok")

    def test_deleting_a_card_can_let_its_files_come_back(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["attachments"][0]["name"] == "b.csv")
        view = self.s.card_view(self.s.archive.get(card["id"]), set(), full=True)
        self.assertTrue(view["watched"])
        self.s.card_delete({"id": card["id"], "revision": card["revision"], "forget": False})
        self.assertNotIn("b.csv", self.titles())
        self.tick[0] += 10; self.scan()
        self.assertIn("b.csv", self.titles())
        card = next(c for c in self.s.archive.list_cards(state="unclassified") if c["attachments"][0]["name"] == "b.csv")
        self.s.card_delete({"id": card["id"], "revision": card["revision"]})           # default: stays out
        self.tick[0] += 10; self.scan()
        self.assertNotIn("b.csv", self.titles())

    def test_an_unreachable_folder_removes_nothing(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        moved = self.root / "elsewhere"
        self.src.rename(moved)
        self.scan()
        self.assertEqual(len(self.titles()), 6)

    def test_only_the_files_lying_in_the_folder(self):
        self.s.watch_add({"path": str(self.src), "exclude_dirs": ["*"]})
        self.scan()
        self.assertEqual(self.titles(), ["notes.md"])
        (self.src / "W37" / "later.txt").write_text("fictional", encoding="utf-8")
        (self.src / "NEW").mkdir(); (self.src / "NEW" / "x.txt").write_text("fictional", encoding="utf-8")
        (self.src / "loose.txt").write_text("fictional", encoding="utf-8")
        self.scan()
        self.assertEqual(self.titles(), ["loose.txt", "notes.md"])
        root = self.s.watch()["roots"][0]
        self.assertEqual(root["defaults"]["exclude_dirs"], ["*"])

    def test_adding_a_watched_folder_again_reports_cards_from_places_now_left_out(self):
        self.assertEqual(self.s.watch_add({"path": str(self.src)})["excluded_inbox"], 0)
        self.scan()
        res = self.s.watch_add({"path": str(self.src), "exclude_dirs": ["*"]})
        self.assertEqual(res["excluded_inbox"], 5)
        self.assertEqual(self.s.watch_prune({"id": res["root_id"]})["removed"], 5)
        self.assertEqual(self.titles(), ["notes.md"])

    def test_a_file_moved_out_of_a_folder_card_stays_on_that_card(self):
        rid = self.s.watch_add({"path": str(self.src)})["root_id"]
        self.s.watch_defaults({"id": rid, "group": "top", "categories": []})
        self.scan()
        card = next(c for c in self.s.archive.list_cards(state=None) if c["title"] == "W37")
        names = sorted(a["name"] for a in card["attachments"])
        (self.src / "W37" / "buck" / "a.txt").rename(self.src / "W39" / "a.txt")
        self.s.scan_once(); self.tick[0] += 3; self.s.scan_once(); self.tick[0] += 3; self.s.scan_once()
        card = self.s.archive.get(card["id"])
        self.assertEqual(sorted(a["name"] for a in card["attachments"]), names)
        self.assertTrue(any(a["path"].endswith(str(Path("W39") / "a.txt")) for a in card["attachments"]))
        self.tick[0] += inbox_mod.DELETE_GRACE_SECONDS
        self.assertEqual(self.s.scan_once()["removed"], 0)

    def test_files_split_out_of_a_folder_card_are_followed_on_their_new_card(self):
        rid = self.s.watch_add({"path": str(self.src)})["root_id"]
        self.s.watch_defaults({"id": rid, "group": "top", "categories": []})
        self.scan()
        card = next(c for c in self.s.archive.list_cards(state=None) if c["title"] == "W37")
        att = next(a for a in card["attachments"] if a["name"] == "a.txt")
        res = self.s.card_split({"id": card["id"], "revision": card["revision"], "parts": [{"attachments": [att["id"]], "keep": ["categories"]}]})
        new = res["made"][0]
        with self.s.archive._db() as con:
            owner = con.execute("SELECT card_id FROM discovered_items WHERE path=?", (att["path"],)).fetchone()[0]
        self.assertEqual(owner, new)
        # the split-out file is deleted: its own untouched inbox card follows it, the folder card stays
        Path(att["path"]).unlink()
        self.s.scan_once(); self.tick[0] += inbox_mod.DELETE_GRACE_SECONDS; self.s.scan_once()
        ids = {c["id"] for c in self.s.archive.list_cards(state=None)}
        self.assertNotIn(new, ids)
        self.assertIn(card["id"], ids)

    def test_a_restored_card_takes_its_watched_files_back(self):
        self.s.watch_add({"path": str(self.src)}); self.scan()
        card = next(c for c in self.s.archive.list_cards(state=None) if c["attachments"][0]["name"] == "a.txt")
        self.s.archive.delete(card["id"], card["revision"])
        self.scan()
        self.assertNotIn("a.txt", self.titles())                      # deleted cards are not collected again
        self.s.trash_restore({"id": card["id"]})
        with self.s.archive._db() as con:
            row = con.execute("SELECT card_id, disposition FROM discovered_items WHERE path=?", (card["attachments"][0]["path"],)).fetchone()
        self.assertEqual(tuple(row), (card["id"], "tracked"))
        self.scan()
        self.assertEqual(self.titles().count("a.txt"), 1)

    def test_a_folder_watched_inside_another_folds_into_a_subfolder_rule(self):
        outer = self.s.watch_add({"path": str(self.src), "exclude_dirs": ["W37"]})["root_id"]
        inner = self.s.watch_add({"path": str(self.src / "W37"), "categories": ["量測"], "tags": [{"name": "buck", "group": ""}],
                                  "classify": True, "exclude_dirs": ["old"], "content": "head"})["root_id"]
        view = {r["id"]: r for r in self.s.watch()["roots"]}
        self.assertEqual((view[inner]["inside"], view[outer]["contains"]), (outer, [inner]))
        res = self.s.watch_fold({"id": inner})
        self.assertEqual(res["notes"], ["content"])
        root = res["roots"][0]
        self.assertEqual(len(res["roots"]), 1)
        self.assertEqual(root["defaults"]["exclude_dirs"], ["W37/old"])
        self.assertEqual(root["defaults"]["folder_rules"], [{"dir": "W37", "categories": ["量測"], "tags": [{"name": "buck", "group": "自訂"}], "classify": True}])
        self.scan()
        card = next(c for c in self.s.archive.list_cards(state=None) if c["attachments"][0]["name"] == "a.txt")
        self.assertEqual((card["categories"], card["organize_state"]), (["量測"], "classified"))

    def test_folding_refuses_when_the_outer_folder_leaves_it_out(self):
        self.s.watch_add({"path": str(self.src), "exclude_dirs": ["*"]})
        inner = self.s.watch_add({"path": str(self.src / "W37")})["root_id"]
        with self.assertRaises(ArchiveError) as e:
            self.s.watch_fold({"id": inner})
        self.assertEqual(e.exception.code, "fold_parent_excludes")

if __name__ == "__main__":
    unittest.main()
