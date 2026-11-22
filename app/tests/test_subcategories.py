import tempfile
import unittest
from pathlib import Path

from ea_stage_a.store import Archive, ArchiveError, category_name


class SubcategoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.a = Archive(Path(self.temp.name) / "data")

    def names(self):
        return [c["name"] for c in self.a.vocabulary()["categories"]]

    def cat(self, name):
        return next(c for c in self.a.vocabulary()["categories"] if c["name"] == name)

    def ids(self, **f):
        return {c["id"] for c in self.a.list_cards(filters=f)}

    def test_spelling_is_canonical(self):
        self.assertEqual(category_name(" Boost converter›測試 "), "Boost converter › 測試")
        self.assertEqual(category_name("Boost converter > 測試"), "Boost converter › 測試")
        self.assertEqual(category_name("I/O"), "I/O")
        self.assertEqual(category_name("a>b"), "a>b")                          # ">" without spaces is just a character
        with self.assertRaises(ArchiveError) as e:
            category_name("A › B › C")
        self.assertEqual(e.exception.code, "category_too_deep")
        with self.assertRaises(ArchiveError):
            category_name("A › ")

    def test_child_creates_parent_and_parent_filter_includes_children(self):
        test = self.a.save({"title": "t", "categories": ["Boost converter > 測試"]})
        report = self.a.save({"title": "r", "categories": ["Boost converter › 匯報"]})
        direct = self.a.save({"title": "d", "categories": ["Boost converter"]})
        battery = self.a.save({"title": "b", "categories": ["電池 › 測試"]})
        self.assertEqual(test["categories"], ["Boost converter › 測試"])
        self.assertIn("Boost converter", self.names())
        self.assertEqual(self.ids(categories=["Boost converter"]), {test["id"], report["id"], direct["id"]})
        self.assertEqual(self.ids(categories=["Boost converter › 測試"]), {test["id"]})
        self.assertEqual(self.ids(categories=["電池"]), {battery["id"]})
        boost = self.cat("Boost converter")
        self.assertEqual((boost["parent"], boost["visible"], boost["total"]), (None, 1, 3))
        self.assertEqual(self.cat("電池 › 測試")["parent"], "電池")

    def test_rename_parent_moves_children_and_limits(self):
        card = self.a.save({"title": "t", "categories": ["Boost › 測試"]})
        self.a.rename_category(self.cat("Boost")["id"], "Boost converter")
        self.assertEqual(self.a.get(card["id"])["categories"], ["Boost converter › 測試"])
        self.assertGreater(self.a.get(card["id"])["revision"], card["revision"])
        # a parent cannot go under another category, nor be deleted or merged away while it has children
        other = self.a.create_category("電池")
        for call in (lambda: self.a.rename_category(self.cat("Boost converter")["id"], "電池 › Boost"),
                     lambda: self.a.delete_category(self.cat("Boost converter")["id"]),
                     lambda: self.a.merge_categories([self.cat("Boost converter")["id"]], other)):
            with self.assertRaises(ArchiveError) as e:
                call()
            self.assertEqual(e.exception.code, "category_has_children")
        # a child can move to another parent or to the top level
        child = self.cat("Boost converter › 測試")["id"]
        self.a.rename_category(child, "電池 › 測試")
        self.assertEqual(self.a.get(card["id"])["categories"], ["電池 › 測試"])
        self.a.rename_category(child, "測試")
        self.assertEqual(self.a.get(card["id"])["categories"], ["測試"])
        self.a.delete_category(self.cat("Boost converter")["id"])              # no children left now

    def test_place_orders_siblings_only(self):
        for n in ("A", "B", "A › x", "A › y", "A › z"):
            self.a.create_category(n)
        self.a.place_category(self.cat("A › z")["id"], 0)
        kids = [n for n in self.names() if n.startswith("A › ")]
        self.assertEqual(kids, ["A › z", "A › x", "A › y"])
        self.a.place_category(self.cat("B")["id"], 0)
        tops = [n for n in self.names() if " › " not in n]
        self.assertEqual(tops, ["B", "A"])
        self.assertEqual([n for n in self.names() if n.startswith("A › ")], kids)


    def test_move_up_down_stays_among_siblings(self):
        for n in ("A", "A › x", "B", "A › y"):
            self.a.create_category(n)
        self.a.move_category(self.cat("A › y")["id"], -1)
        self.assertEqual([n for n in self.names() if n.startswith("A › ")], ["A › y", "A › x"])
        self.a.move_category(self.cat("A › y")["id"], -1)                       # already first: no change
        self.assertEqual([n for n in self.names() if n.startswith("A › ")], ["A › y", "A › x"])
        self.a.move_category(self.cat("B")["id"], -1)
        self.assertEqual([n for n in self.names() if " › " not in n], ["B", "A"])

if __name__ == "__main__":
    unittest.main()
