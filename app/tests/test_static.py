"""Checks on the interface source that a browser test could miss."""
from pathlib import Path
import re
import unittest

STATIC = Path(__file__).resolve().parents[1] / "ea_web" / "static"


def scripts():
    """The interface scripts in the order index.html loads them."""
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    return [STATIC / src.lstrip("/") for src in re.findall(r'<script src="([^"]+)"></script>', html)]


def source():
    return "\n".join(p.read_text(encoding="utf-8") for p in scripts())


class InterfaceSourceTests(unittest.TestCase):
    def test_every_script_is_loaded_and_each_is_strict(self):
        loaded = {p.name for p in scripts()}
        self.assertEqual(loaded, {p.name for p in (STATIC / "js").glob("*.js")}, "index.html must load every file in static/js")
        self.assertEqual([p.name for p in scripts()], sorted(loaded), "scripts load in file-name order")
        for p in scripts():
            self.assertIn("'use strict';", p.read_text(encoding="utf-8")[:600], p.name)
        self.assertEqual(scripts()[-1].name, "13-boot.js")

    def test_boolean_properties_are_not_empty_strings(self):
        # h() turns hidden/checked/disabled into booleans, so '' would mean false: an overlay meant to
        # start hidden would cover the window (1.1.0 shipped with this).
        self.assertEqual(re.findall(r"\b(hidden|checked|disabled):\s*''", source()), [])

    def test_children_are_set_through_fill(self):
        # el.replaceChildren(..., cond ? node : null) prints "null"; fill() drops the placeholders.
        uses = re.findall(r"\.replaceChildren\(", source())
        self.assertEqual(len(uses), 1, "use fill(el, ...) instead of el.replaceChildren(...)")

    def test_scripts_parse_together_when_node_is_available(self):
        # The scripts share one scope: declaring the same name in two files, or twice in one, blanks the window.
        import shutil, subprocess
        node = shutil.which("node")
        if not node:
            self.skipTest("Node.js not installed (only used by this check)")
        code = "const fs=require('fs');new Function(process.argv.slice(1).map((p)=>fs.readFileSync(p,'utf8').replace(\"'use strict';\",'')).join('\\n'))"
        done = subprocess.run([node, "-e", code, *map(str, scripts())], capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr[-500:])

    def test_detail_action_wiring_when_node_is_available(self):
        import shutil, subprocess
        node = shutil.which("node")
        if not node:
            self.skipTest("Node.js not installed (only used by this check)")
        test = Path(__file__).with_name("detail_actions.cjs")
        done = subprocess.run([node, str(test)], capture_output=True, text=True, timeout=15)
        self.assertEqual(done.returncode, 0, done.stderr)


if __name__ == "__main__":
    unittest.main()
