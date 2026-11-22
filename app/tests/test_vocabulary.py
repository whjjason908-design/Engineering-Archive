"""Managing categories and tags: rename, merge, delete, order. Fictional cards only."""
from pathlib import Path
import tempfile
import unittest

from ea_stage_a.store import Archive, ArchiveError


class VocabularyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_vocab_")
        self.addCleanup(temp.cleanup)
        self.a = Archive(Path(temp.name) / "data")

    def cat(self, name):
        return next(c for c in self.a.vocabulary()["categories"] if c["name"] == name)

    def tag(self, name, group="自訂"):
        return next(t for t in self.a.vocabulary()["tags"] if t["name"] == name and t["group"] == group)

    def code(self, fn, *args):
        with self.assertRaises(ArchiveError) as caught:
            fn(*args)
        return caught.exception.code

    def test_create_tag_same_name_in_other_groups(self):
        a = self.archive if hasattr(self, "archive") else self.a
        a.create_tag("Boost converter", "專案")
        a.create_tag("Boost converter", "主題")
        a.create_tag("#Boost converter", "")
        tags = sorted((t["group"], t["name"]) for t in a.vocabulary()["tags"] if t["name"] == "Boost converter")
        self.assertEqual(tags, sorted([("主題", "Boost converter"), ("自訂", "Boost converter"), ("專案", "Boost converter")]))
        with self.assertRaises(ArchiveError) as e:
            a.create_tag("boost converter", "專案")
        self.assertEqual(e.exception.code, "name_exists")
        with self.assertRaises(ArchiveError):
            a.create_tag("", "專案")

    def test_rename_category_updates_cards_and_blocks_stale_editor(self):
        card = self.a.save({"title": "x", "categories": ["Lab log", "Shared"]})
        self.a.rename_category(self.cat("Lab log")["id"], "Experiments")
        fresh = self.a.get(card["id"])
        self.assertEqual(fresh["categories"], ["Experiments", "Shared"])
        self.assertEqual(fresh["revision"], card["revision"] + 1)
        self.assertEqual(fresh["updated_at"], card["updated_at"])          # does not jump to the top of "recently updated"
        # An editor opened before the rename still holds "Lab log"; saving it must not bring the old name back.
        self.assertEqual(self.code(self.a.save, {"title": "x", "categories": ["Lab log", "Shared"]}, card["id"], card["revision"]), "conflict")
        self.assertNotIn("Lab log", self.a.remembered_categories())

    def test_rename_collisions_and_case_only_rename(self):
        self.a.save({"title": "x", "categories": ["Lab log", "Shared"]})
        self.assertEqual(self.code(self.a.rename_category, self.cat("Shared")["id"], "LAB LOG"), "name_exists")
        self.a.rename_category(self.cat("Lab log")["id"], "Lab Log")
        self.assertEqual(self.a.remembered_categories(), ["Lab Log", "Shared"])
        for bad in ("", "  ", "x" * 81, None):
            self.assertEqual(self.code(self.a.rename_category, self.cat("Shared")["id"], bad), "invalid_categories")
        self.assertEqual(self.code(self.a.rename_category, "missing", "Any"), "not_found")

    def test_merge_categories_keeps_one_link_per_card_and_order(self):
        both = self.a.save({"title": "both", "categories": ["Notes", "Lab", "Lab log"]})
        one = self.a.save({"title": "one", "categories": ["Lab log"]})
        touched = self.a.merge_categories([self.cat("Lab log")["id"]], self.cat("Lab")["id"])
        self.assertEqual(touched, 2)
        self.assertEqual(self.a.get(both["id"])["categories"], ["Notes", "Lab"])
        self.assertEqual(self.a.get(one["id"])["categories"], ["Lab"])
        self.assertEqual(self.a.remembered_categories(), ["Notes", "Lab"])
        self.assertEqual(self.cat("Lab")["count"], 2)
        self.assertEqual(self.code(self.a.merge_categories, [self.cat("Lab")["id"]], self.cat("Lab")["id"]), "merge_choice")

    def test_delete_category_keeps_cards(self):
        card = self.a.save({"title": "x", "categories": ["Temp", "Keep"]})
        self.assertEqual(self.a.delete_category(self.cat("Temp")["id"]), 1)
        self.assertEqual(self.a.get(card["id"])["categories"], ["Keep"])
        self.assertEqual(self.a.remembered_categories(), ["Keep"])
        self.assertEqual(self.a.counts()["classified"], 1)

    def test_create_and_reorder_categories(self):
        for name in ("A", "B", "C"):
            self.a.create_category(name)
        self.assertEqual(self.code(self.a.create_category, "a"), "name_exists")
        self.a.move_category(self.cat("C")["id"], -1)
        self.a.move_category(self.cat("A")["id"], -1)                    # already first: no change
        self.assertEqual(self.a.remembered_categories(), ["A", "C", "B"])
        self.assertEqual(self.cat("B")["count"], 0)
        self.a.save({"title": "new", "categories": ["D"]})
        self.assertEqual(self.a.remembered_categories(), ["A", "C", "B", "D"])

    def test_visible_count_excludes_ignored_cards(self):
        self.a.save({"title": "x", "categories": ["Lab"]})
        hidden = self.a.save({"title": "y", "categories": ["Lab"]})
        self.a.set_organize_state(hidden["id"], "ignored", hidden["revision"])
        self.assertEqual((self.cat("Lab")["count"], self.cat("Lab")["visible"]), (2, 1))

    def test_rename_tag_and_move_it_to_another_group(self):
        card = self.a.save({"title": "x", "tags": [{"name": "電源", "group": "類型"}, {"name": "draft", "group": ""}]})
        self.a.rename_tag(self.tag("電源", "類型")["id"], "電源管理", "主題")
        self.assertEqual(self.a.get(card["id"])["tags"], [{"name": "電源管理", "group": "主題"}, {"name": "draft", "group": "自訂"}])
        self.a.save({"title": "y", "tags": [{"name": "Other", "group": "主題"}]})
        self.assertEqual(self.code(self.a.rename_tag, self.tag("Other", "主題")["id"], "電源管理", "主題"), "name_exists")
        self.a.rename_tag(self.tag("draft")["id"], "draft", "")            # empty group means the default group
        self.assertEqual(self.tag("draft")["group"], "自訂")

    def test_rename_group_merges_twins(self):
        a = self.a.save({"title": "a", "tags": [{"name": "電源", "group": "類型"}, {"name": "電源", "group": "主題"}]})
        b = self.a.save({"title": "b", "tags": [{"name": "量測", "group": "類型"}]})
        result = self.a.rename_tag_group("類型", "主題")
        self.assertEqual(result["merged"], 1)
        self.assertEqual(self.a.get(a["id"])["tags"], [{"name": "電源", "group": "主題"}])
        self.assertEqual(self.a.get(b["id"])["tags"], [{"name": "量測", "group": "主題"}])
        self.assertEqual({t["group"] for t in self.a.vocabulary()["tags"]}, {"主題"})
        self.assertEqual(self.code(self.a.rename_tag_group, "不存在", "X"), "not_found")

    def test_merge_and_delete_tags(self):
        one = self.a.save({"title": "one", "tags": [{"name": "temp", "group": ""}, {"name": "temperature", "group": ""}]})
        two = self.a.save({"title": "two", "tags": [{"name": "temp", "group": ""}]})
        self.a.merge_tags([self.tag("temp")["id"]], self.tag("temperature")["id"])
        self.assertEqual(self.a.get(one["id"])["tags"], [{"name": "temperature", "group": "自訂"}])
        self.assertEqual(self.a.get(two["id"])["tags"], [{"name": "temperature", "group": "自訂"}])
        self.assertEqual(self.a.delete_tag(self.tag("temperature")["id"]), 2)
        self.assertEqual(self.a.get(one["id"])["tags"], [])
        self.assertEqual(self.a.vocabulary()["tags"], [])

    def test_search_and_filters_follow_renames(self):
        card = self.a.save({"title": "x", "categories": ["Lab log"], "tags": [{"name": "volt", "group": "Unit"}]})
        self.a.rename_category(self.cat("Lab log")["id"], "Experiments")
        self.a.rename_tag(self.tag("volt", "Unit")["id"], "voltage", "Unit")
        self.assertEqual([c["id"] for c in self.a.list_cards("Experiments")], [card["id"]])
        self.assertEqual([c["id"] for c in self.a.list_cards("voltage")], [card["id"]])
        self.assertEqual(self.a.list_cards(filters={"categories": ["Lab log"]}), [])
        self.assertEqual(len(self.a.list_cards(filters={"tags": [{"name": "voltage", "group": "Unit"}]})), 1)


if __name__ == "__main__":
    unittest.main()
