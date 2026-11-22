"""Folder default categories and following moved files. Fake clock, fictional files only."""
import os
from pathlib import Path
import shutil
import tempfile
import unittest

from ea_stage_a.inbox import Inbox
from ea_stage_a.store import Archive


class WatchDefaultTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_watchdefaults_")
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.archive = Archive(self.base / "archive")
        self.watched = self.base / "watched"
        self.watched.mkdir()
        self.tick = [1000.0]
        self.inbox = Inbox(self.archive, clock=lambda: self.tick[0])
        self.inbox.add_root(self.watched)
        self.root = self.inbox.roots()[0]

    def scan(self):
        first = self.inbox.scan()
        self.tick[0] += 3
        second = self.inbox.scan()
        return {k: first[k] + second[k] for k in ("added", "relocated")}

    def drop(self, name, text):
        p = self.watched / name
        p.write_text(text, encoding="utf-8")
        return p

    def test_new_files_get_folder_categories_by_id(self):
        self.inbox.set_defaults(self.root["id"], ["實驗紀錄", "Bench"], False)
        self.drop("a.txt", "one")
        self.assertEqual(self.scan()["added"], 1)
        card = self.archive.list_cards(state="unclassified")[0]
        self.assertEqual(card["categories"], ["實驗紀錄", "Bench"])
        bench = next(c for c in self.archive.vocabulary()["categories"] if c["name"] == "Bench")
        self.archive.rename_category(bench["id"], "Lab bench")             # a rename keeps the default
        lab = next(c for c in self.archive.vocabulary()["categories"] if c["name"] == "實驗紀錄")
        self.archive.delete_category(lab["id"])                            # a deleted one is skipped
        self.inbox.set_defaults(self.root["id"], ["Lab bench"], True)
        self.drop("b.txt", "two")
        self.scan()
        b = next(c for c in self.archive.list_cards() if c["title"] == "b.txt")
        self.assertEqual((b["categories"], b["organize_state"]), (["Lab bench"], "classified"))
        self.assertEqual(self.inbox.defaults(self.root["id"])["classify"], True)

    def test_defaults_go_with_the_folder(self):
        self.inbox.set_defaults(self.root["id"], ["X"], True)
        self.inbox.remove_root(self.root["id"])
        self.assertIsNone(self.archive.setting("watchdefaults:" + self.root["id"]))
        with self.assertRaises(Exception) as caught:
            self.inbox.set_defaults("missing", ["X"], True)
        self.assertEqual(caught.exception.code, "not_found")

    def test_moved_file_is_followed_not_duplicated(self):
        outside = self.base / "desk"
        outside.mkdir()
        original = outside / "report.txt"
        original.write_text("fictional report body", encoding="utf-8")
        card = self.archive.save({"title": "My report", "notes": "kept", "attachments": [{"path": str(original)}]})
        shutil.move(original, self.watched / "renamed report.txt")
        self.assertEqual(self.scan(), {"added": 0, "relocated": 1})
        moved = self.archive.get(card["id"])
        self.assertEqual(Path(moved["attachments"][0]["path"]), (self.watched / "renamed report.txt").absolute())
        self.assertEqual((moved["title"], moved["notes"], moved["revision"]), ("My report", "kept", card["revision"] + 1))
        self.assertEqual(self.archive.counts()["unclassified"], 0)
        self.assertEqual(self.scan(), {"added": 0, "relocated": 0})            # settled

    def test_copies_and_ambiguous_matches_make_new_cards(self):
        outside = self.base / "desk"
        outside.mkdir()
        kept = outside / "kept.txt"
        kept.write_text("same body", encoding="utf-8")
        self.archive.save({"title": "still there", "attachments": [{"path": str(kept)}]})
        shutil.copy2(kept, self.watched / "copy.txt")
        self.assertEqual(self.scan(), {"added": 1, "relocated": 0})            # the original exists: this is a copy
        for i in (1, 2):
            p = outside / f"twin{i}.txt"
            p.write_text("twin body", encoding="utf-8")
            self.archive.save({"title": f"twin {i}", "attachments": [{"path": str(p)}]})
        shutil.move(outside / "twin1.txt", self.watched / "twin.txt")
        os.remove(outside / "twin2.txt")
        self.assertEqual(self.scan(), {"added": 1, "relocated": 0})            # two candidates: do not guess


if __name__ == "__main__":
    unittest.main()


class FolderGroupingTests(unittest.TestCase):
    """One card per folder (stage 3B)."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_group_")
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.archive = Archive(self.base / "archive")
        self.watched = self.base / "watched"
        self.watched.mkdir()
        self.tick = [1000.0]
        self.inbox = Inbox(self.archive, clock=lambda: self.tick[0])
        self.inbox.add_root(self.watched)
        self.root = self.inbox.roots()[0]

    def scan(self):
        first = self.inbox.scan()
        self.tick[0] += 3
        second = self.inbox.scan()
        return {k: first[k] + second[k] for k in ("added", "joined", "relocated")}

    def drop(self, rel, text=None):
        p = self.watched / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text or ("synthetic " + rel), encoding="utf-8")
        return p

    def cards(self, state="unclassified"):
        return {c["title"]: sorted(a["name"] for a in c["attachments"]) for c in self.archive.list_cards(state=state)}

    def test_default_is_one_card_per_file(self):
        self.assertEqual(self.inbox.defaults(self.root["id"])["group"], "file")
        self.drop("P1/a.txt"); self.drop("P1/b.txt")
        self.assertEqual(self.scan()["added"], 2)

    def test_top_level_subfolder_groups_deeper_files(self):
        self.inbox.set_defaults(self.root["id"], ["實驗紀錄"], False, "top")
        self.drop("ProjectA/plan.txt"); self.drop("ProjectA/data/run1.csv"); self.drop("ProjectB/x.txt"); self.drop("loose.txt")
        result = self.scan()
        self.assertEqual((result["added"], result["joined"]), (3, 1))
        self.assertEqual(self.cards(), {"ProjectA": ["plan.txt", "run1.csv"], "ProjectB": ["x.txt"], "loose.txt": ["loose.txt"]})
        card = next(c for c in self.archive.list_cards(state="unclassified") if c["title"] == "ProjectA")
        self.assertEqual(card["categories"], ["實驗紀錄"])
        # Later files keep joining while the card is in the inbox.
        self.drop("ProjectA/data/run2.csv")
        self.assertEqual(self.scan()["joined"], 1)
        self.assertEqual(self.cards()["ProjectA"], ["plan.txt", "run1.csv", "run2.csv"])

    def test_parent_mode_splits_subfolders(self):
        self.inbox.set_defaults(self.root["id"], [], False, "parent")
        self.drop("P/a.txt"); self.drop("P/b.txt"); self.drop("P/raw/c.csv")
        self.scan()
        self.assertEqual(self.cards(), {"P": ["a.txt", "b.txt"], "raw": ["c.csv"]})

    def test_organised_and_edited_cards_are_left_alone(self):
        self.inbox.set_defaults(self.root["id"], [], False, "top")
        self.drop("P/a.txt")
        self.scan()
        card = self.archive.list_cards(state="unclassified")[0]
        self.archive.set_organize_state(card["id"], "classified", card["revision"])
        self.drop("P/b.txt")
        self.assertEqual(self.scan(), {"added": 1, "joined": 0, "relocated": 0})
        self.assertEqual(self.cards(), {"P": ["b.txt"]})
        self.assertEqual(self.cards("classified"), {"P": ["a.txt"]})
        # A card that also links a file from elsewhere is someone's own card: do not grow it.
        other = self.base / "elsewhere.txt"
        other.write_text("synthetic", encoding="utf-8")
        inbox_card = self.archive.list_cards(state="unclassified")[0]
        self.archive.save({"attachments": [{"id": a["id"]} for a in inbox_card["attachments"]] + [{"path": str(other)}]},
                          inbox_card["id"], inbox_card["revision"])
        self.drop("P/c.txt")
        self.assertEqual(self.scan()["added"], 1)

    def test_classify_mode_keeps_joining_classified_folder_cards(self):
        self.inbox.set_defaults(self.root["id"], [], True, "top")
        self.drop("P/a.txt"); self.drop("P/b.txt")
        self.scan()
        self.drop("P/c.txt")
        self.scan()
        self.assertEqual(self.cards("classified"), {"P": ["a.txt", "b.txt", "c.txt"]})

    def test_ignored_card_is_not_reused_and_invalid_mode_rejected(self):
        self.inbox.set_defaults(self.root["id"], [], False, "top")
        self.drop("P/a.txt")
        self.scan()
        card = self.archive.list_cards(state="unclassified")[0]
        self.archive.set_organize_state(card["id"], "ignored", card["revision"])
        self.drop("P/b.txt")
        self.assertEqual(self.scan()["added"], 1)
        with self.assertRaises(Exception):
            self.inbox.set_defaults(self.root["id"], [], False, "weird")
