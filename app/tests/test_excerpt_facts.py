"""What a card shows about a file it has no overview for: a log's quantities, a table's size, headings.
Fictional files only."""
from pathlib import Path
import tempfile
import unittest

from ea_stage_a.excerpts import read_excerpt


class ExcerptFactsTests(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())

    def write(self, name, text):
        p = self.dir / name
        p.write_text(text, encoding="utf-8")
        return p

    def test_a_measurement_log_is_summed_up_not_shown(self):
        lines = ["ENTIRELY FICTIONAL SAMPLE"] + [f"2026-10-21 14:{m:02d}:00  CH1 V=4.98 V  I=0.42 A  P=2.09 W" for m in range(40)]
        ex = read_excerpt(self.write("bench.log", "\n".join(lines) + "\n"))
        self.assertEqual((ex["kind"], ex["fields"], ex["channels"], ex["rows"], ex["span"]),
                         ("data", ["V", "I", "P"], ["CH1"], 40, ["14:00", "14:39"]))

    def test_text_keeps_its_lines(self):
        # 1.8.1: previews lay a file out as a page, so headings and list items must stay on their own lines
        ex = read_excerpt(self.write("notes.md", "# Fictional notes\n\n## Points\n-  first   point\n- second point\n\n1. check\n"))
        self.assertEqual(ex["lines"], ["# Fictional notes", "## Points", "- first point", "- second point", "1. check"])

    def test_plain_text_stays_text(self):
        ex = read_excerpt(self.write("note.txt", "Fictional note.\nNothing to measure here.\nJust words.\n"))
        self.assertEqual(ex["kind"], "text")

    def test_a_table_says_how_big_it_is(self):
        ex = read_excerpt(self.write("sweep.csv", "freq,gain,phase\n" + "".join(f"{i},0.{i},1\n" for i in range(25))))
        self.assertEqual(ex["size"], {"rows": 25, "cols": 3, "more": False})

    def test_markdown_headings_are_the_outline(self):
        ex = read_excerpt(self.write("notes.md", "# Fictional notes\ntext\n## Setup\nmore\n## Results\n"))
        self.assertEqual(ex["outline"], ["Fictional notes", "Setup", "Results"])


if __name__ == "__main__":
    unittest.main()
