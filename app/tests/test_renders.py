"""Slide covers rendered by PowerPoint. PowerPoint itself is replaced by fakes here; the real thing is
checked by hand on Windows (README acceptance steps)."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from ea_stage_a import renders
from ea_stage_a.renders import RenderCache
from ea_stage_a.store import Archive
from ea_web.server import Session
from tests.ooxml import pptx

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


def fake_renderer(calls, fail=(), timeout_on=()):
    def run(jobs):
        calls.append([j["id"] for j in jobs])
        for j in jobs:
            name = Path(j["src"]).name
            if name in timeout_on:
                yield j["id"], False, "timeout"
                return
            if name in fail:
                yield j["id"], False, "PowerPoint could not open the file"
                continue
            Path(j["out"]).write_bytes(PNG)
            yield j["id"], True, None
    return run


class CacheTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_render_")
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.cache = RenderCache(self.dir / "archive")
        self.deck = self.dir / "deck.pptx"
        pptx(self.deck, [(["Synthetic slide"], None)])

    def att(self, path, i="a"):
        return {"id": i, "name": Path(path).name, "path": str(path)}

    def test_plan_render_and_remember(self):
        (self.dir / "notes.txt").write_text("x", encoding="utf-8")
        atts = [self.att(self.deck), self.att(self.dir / "notes.txt", "b"), self.att(self.dir / "gone.pptx", "c")]
        todo = self.cache.plan(atts)
        self.assertEqual([t["id"] for t in todo], ["a"])
        calls = []
        self.assertEqual(self.cache.render(todo, fake_renderer(calls)), (1, 0))
        self.assertTrue(self.cache.image(todo[0]["key"]))
        self.assertEqual(self.cache.plan(atts), [])
        self.assertEqual(self.cache.status()["done"], 1)
        # A changed deck is a new version and gets a new cover.
        pptx(self.deck, [(["Synthetic slide, edited"], None), (["two"], None)])
        self.assertEqual(len(self.cache.plan(atts)), 1)

    def test_failures_are_remembered_and_encrypted_decks_skipped(self):
        locked = self.dir / "locked.pptx"
        locked.write_bytes(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64)    # how encrypted OOXML looks on disk
        bad = self.dir / "bad.pptx"
        pptx(bad, [(["x"], None)])
        calls = []
        todo = self.cache.plan([self.att(locked, "l"), self.att(bad, "b")])
        self.assertEqual(self.cache.render(todo, fake_renderer(calls, fail={"bad.pptx"})), (0, 2))
        self.assertEqual(len(calls[0]), 1)                 # the locked deck never reached PowerPoint
        self.assertIn("password", self.cache.failed(todo[0]["key"]))
        self.assertEqual(self.cache.plan([self.att(locked, "l"), self.att(bad, "b")]), [])
        self.cache.clear()
        self.assertEqual(len(self.cache.plan([self.att(locked, "l"), self.att(bad, "b")])), 2)

    def test_failure_reasons_are_listed_and_can_be_retried(self):
        self.cache.dir.mkdir(parents=True, exist_ok=True)
        self.cache._fail("k1", "protected: opened in Protected View", "C:/x/why.pptx")
        (self.cache.dir / "k2.fail").write_text("old style reason", encoding="utf-8")
        reasons = {f["reason"]: f["path"] for f in self.cache.failures()}
        self.assertEqual(reasons, {"protected: opened in Protected View": "C:/x/why.pptx", "old style reason": ""})
        self.assertEqual(self.cache.failed("k1"), "protected: opened in Protected View")
        self.assertIsNone(self.cache.failed("k2"))                            # old-style: retried once
        self.assertEqual(self.cache.forget_failures(), 1)
        self.assertEqual(self.cache.failures(), [])

    def test_output_that_is_not_a_png_counts_as_failure(self):
        def liar(jobs):
            for j in jobs:
                Path(j["out"]).write_bytes(b"GIF89a")
                yield j["id"], True, None
        todo = self.cache.plan([self.att(self.deck)])
        self.assertEqual(self.cache.render(todo, liar), (0, 1))
        self.assertEqual(list(self.cache.dir.glob("*.tmp.png")), [])


class WorkerProtocolTests(unittest.TestCase):
    """The PowerShell process is swapped for a small Python one speaking the same line protocol."""

    def run_worker(self, script, jobs, timeout):
        real = subprocess.Popen

        def fake_popen(args, **kw):
            kw.pop("creationflags", None)
            return real([sys.executable, "-c", script], **kw)
        with patch.object(renders.subprocess, "Popen", fake_popen):
            return list(renders.powershell_renderer(jobs, timeout=timeout, startup=0.5))

    def test_answers_are_matched_by_id(self):
        script = ("import json,os\nprint(json.dumps({'ready':True}),flush=True)\n"
                  "jobs=json.load(open(os.environ['EA_JOBS'],encoding='utf-8'))\n"
                  "for j in reversed(jobs): print(json.dumps({'id':j['id'],'ok':j['id']!='b','error':None if j['id']!='b' else '開不了'}),flush=True)\n")
        out = self.run_worker(script, [{"id": "a", "src": "x", "out": "y"}, {"id": "b", "src": "x", "out": "y"}], 5)
        self.assertEqual(sorted(out), [("a", True, None), ("b", False, "開不了")])

    def test_a_stuck_deck_times_out_and_the_process_is_stopped(self):
        script = "import json,time\nprint(json.dumps({'ready':True}),flush=True)\ntime.sleep(60)\n"
        started = time.monotonic()
        out = self.run_worker(script, [{"id": "a", "src": "x", "out": "y"}, {"id": "b", "src": "x", "out": "y"}], 0.5)
        self.assertEqual(out, [("a", False, "timeout")])
        self.assertLess(time.monotonic() - started, 15)

    def test_worker_that_dies_reports_the_rest(self):
        out = self.run_worker("raise SystemExit(3)", [{"id": "a", "src": "x", "out": "y"}], 5)
        self.assertEqual(out, [("a", False, "stopped")])


class SessionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_render_web_")
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.archive = Archive(self.dir / "archive")
        self.calls = []
        self.deck = self.dir / "review.pptx"
        pptx(self.deck, [(["Synthetic review"], None)])
        (self.dir / "data.csv").write_text("a,b\n", encoding="utf-8")
        self.card = self.archive.save({"title": "Review", "attachments": [{"path": str(self.dir / "data.csv")}, {"path": str(self.deck)}]})

    def session(self, renderer):
        s = Session(self.archive, persist_location=False, auto_scan=False, renderer=renderer)
        self.addCleanup(s.close)
        return s

    def test_off_until_turned_on_then_cover_is_the_slide(self):
        s = self.session(fake_renderer(self.calls))
        self.assertEqual(s.render_once(), 0)
        self.assertEqual(self.calls, [])
        status = s.render_settings({"enabled": True})
        self.assertTrue(status["enabled"] and status["available"])
        self.assertEqual(s.render_once(), 1)
        view = s.card_view(self.archive.get(self.card["id"]), set())
        self.assertEqual(view["cover"]["mode"], "pptx")          # a deck in a mixed card gives the cover
        self.assertEqual(view["cover"]["g"], 1)
        att = next(a for a in self.card["attachments"] if a["name"] == "review.pptx")
        kind, data, mime, tag = s.cover({"card": self.card["id"], "att": att["id"]})
        self.assertEqual((data, mime), (PNG, "image/png"))
        self.assertTrue(tag.startswith("r-"))
        self.assertEqual(s.render_status()["done"], 1)

    def test_timeout_pauses_until_retried(self):
        s = self.session(fake_renderer(self.calls, timeout_on={"review.pptx"}))
        s.render_settings({"enabled": True})
        self.assertEqual(s.render_once(), 0)
        self.assertEqual(s.render_status()["stalled"], "timeout")
        self.assertEqual(s.render_once(), 0)
        self.assertEqual(len(self.calls), 1)
        s.render_settings({"enabled": True})
        self.assertIsNone(s.render_status()["stalled"])

    def test_without_powerpoint(self):
        s = self.session(None)
        s.render_settings({"enabled": True})
        self.assertFalse(s.render_status()["available"])
        self.assertEqual(s.render_once(), 0)

    def test_detection_is_false_off_windows(self):
        if renders.os.name != "nt":
            self.assertFalse(renders.powerpoint_available())


if __name__ == "__main__":
    unittest.main()
