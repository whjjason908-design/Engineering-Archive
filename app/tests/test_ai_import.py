"""AI summary JSON import. Fictional files and summaries only."""
import json
from pathlib import Path
import shutil
import tempfile
import threading
import unittest
import urllib.request

from ea_stage_a import ai_import
from ea_stage_a.inbox import Inbox
from ea_stage_a.store import Archive, ArchiveError
from ea_web.server import Session, serve


def doc(*cards, **extra):
    return json.dumps({"format": ai_import.FORMAT, "version": 1, "cards": list(cards), **extra}, ensure_ascii=False)


class ParseTests(unittest.TestCase):
    def test_accepts_fences_bare_lists_and_surrounding_text(self):
        cards, w = ai_import.parse("```json\n[{\"title\": \"A\"}]\n```")
        self.assertEqual(cards, [{"title": "A"}])
        cards, w = ai_import.parse("好的，以下是結果：\n{\"cards\": [{\"title\": \"B\"}]}\n希望有幫助")
        self.assertEqual(cards, [{"title": "B"}])
        self.assertIn("extra_text", w)
        cards, _ = ai_import.parse("﻿{\"title\": \"single\"}")
        self.assertEqual(cards, [{"title": "single"}])

    def test_latex_with_single_backslashes(self):
        """AI answers often forget to double backslashes in JSON; formulas must still arrive intact."""
        raw = (r'{"cards":[{"title":"x","summary":"增益 $G=\frac{V_o}{V_i}$ 與 $\theta$、$\nu$\n第二行"},'
               r'{"title":"y","summary":"已正確 $\\frac{1}{2}$；價格 $5\n公式 $\alpha$；\(a+b\)"}]}')
        cards, _ = ai_import.parse(raw)
        self.assertEqual(cards[0]["summary"], "增益 $G=\\frac{V_o}{V_i}$ 與 $\\theta$、$\\nu$\n第二行")
        self.assertEqual(cards[1]["summary"], "已正確 $\\frac{1}{2}$；價格 $5\n公式 $\\alpha$；\\(a+b\\)")
        self.assertIn("LaTeX", ai_import.PROMPT)

    def test_rejects_non_json(self):
        for bad in ("", "no json here", "{broken", "42"):
            with self.assertRaises(ArchiveError):
                ai_import.parse(bad)

    def test_limit(self):
        with self.assertRaises(ArchiveError) as e:
            ai_import.parse(json.dumps([{"title": str(i)} for i in range(ai_import.MAX_CARDS + 1)]))
        self.assertEqual(e.exception.code, "import_too_many")


class PlanApplyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_import_")
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.archive = Archive(self.base / "archive")
        self.files = self.base / "files"
        (self.files / "sub").mkdir(parents=True)
        for name in ("bench.csv", "review.txt", "sub/deep.txt", "twin.txt", "sub/twin.txt"):
            (self.files / name).write_text("synthetic " + name, encoding="utf-8")
        self.archive.create_category("量測數據")
        self.archive.save({"title": "x", "tags": [{"name": "TPS-X1", "group": "型號"}]})

    def plan(self, *cards, base=None):
        return ai_import.plan(self.archive, doc(*cards), base or self.files)

    def test_new_card_with_lenient_fields(self):
        p = self.plan({"標題": "Bench run", "摘要": "Ripple 12 mV", "日期": "2025/3/7",
                       "分類": "量測數據", "標籤": ["型號:TPS-X1", "#新標籤", {"name": "Lab", "group": "地點"}],
                       "檔案": "bench.csv"})
        item = p["items"][0]
        self.assertEqual(item["action"], "new")
        self.assertEqual(item["content_date"], "2025-03-07")
        self.assertEqual(item["categories"], ["量測數據"])
        self.assertEqual(item["new_categories"], [])
        self.assertEqual([t["name"] for t in item["new_tags"]], ["新標籤", "Lab"])
        self.assertEqual(item["files"][0]["how"], "path")
        results = ai_import.apply(self.archive, p, {0: {"action": "new"}})
        self.assertTrue(results[0]["ok"], results)
        card = self.archive.get(results[0]["id"])
        self.assertEqual(card["organize_state"], "classified")
        self.assertEqual(card["summary"], "Ripple 12 mV")
        self.assertEqual(card["attachments"][0]["name"], "bench.csv")
        self.assertEqual({t["group"] for t in card["tags"]}, {"型號", "自訂", "地點"})

    def test_entries_edited_in_the_preview(self):
        p = self.plan({"title": "AI title", "summary": "AI summary", "tags": ["#舊"], "files": "bench.csv"})
        fields = {"title": "  我的標題 ", "summary": "改過的摘要", "notes": "x" * 200000, "content_date": "2026/9/4",
                  "categories": ["量測數據", "", 5], "tags": [{"name": "#電感", "group": ""}, "型號:TPS-X1"]}
        results = ai_import.apply(self.archive, p, {0: {"action": "new", "fields": fields}})
        self.assertTrue(results[0]["ok"], results)
        card = self.archive.get(results[0]["id"])
        self.assertEqual((card["title"], card["summary"], card["content_date"]), ("我的標題", "改過的摘要", "2026-09-04"))
        self.assertEqual(len(card["notes"]), ai_import.LIMITS["notes"])
        self.assertEqual(card["categories"], ["量測數據"])
        self.assertEqual(sorted(t["name"] for t in card["tags"]), ["TPS-X1", "電感"])
        # fields the user did not send keep the AI's text
        p = self.plan({"title": "Second", "summary": "kept", "files": "review.txt"})
        card = self.archive.get(ai_import.apply(self.archive, p, {0: {"action": "new", "fields": {"title": "Renamed"}}})[0]["id"])
        self.assertEqual((card["title"], card["summary"]), ("Renamed", "kept"))

    def test_bad_date_is_dropped_with_warning(self):
        item = self.plan({"title": "t", "content_date": "上週"})["items"][0]
        self.assertIsNone(item["content_date"])
        self.assertIn("date_dropped", item["warnings"])

    def test_name_lookup_under_base_and_ambiguity(self):
        p = self.plan({"title": "deep", "files": ["deep.txt"]}, {"title": "twin", "files": ["twin.txt"]},
                      {"title": "nope", "files": ["absent.pdf"]})
        deep, twin, nope = p["items"]
        self.assertEqual(deep["files"][0]["how"], "name_folder")
        self.assertTrue(deep["files"][0]["path"].endswith("deep.txt"))
        # twin.txt exists at base directly, so the relative path wins over the deeper one.
        self.assertEqual(twin["files"][0]["how"], "path")
        self.assertEqual(nope["files"][0]["problem"], "file_missing")
        self.assertIn("some_files_unresolved", nope["warnings"])
        p = self.plan({"title": "twin2", "files": ["twin.txt"]}, base=self.files / "sub")
        self.assertEqual(p["items"][0]["files"][0]["how"], "path")
        p = ai_import.plan(self.archive, doc({"title": "t", "files": ["twin.txt"]}), None)
        self.assertEqual(p["items"][0]["files"][0]["problem"], "file_missing")

    def test_updates_inbox_card_found_by_file_name(self):
        inbox_dir = self.base / "watched"
        inbox_dir.mkdir()
        (inbox_dir / "scope.txt").write_text("synthetic scope capture", encoding="utf-8")
        tick = [100.0]
        inbox = Inbox(self.archive, clock=lambda: tick[0])
        inbox.add_root(inbox_dir)
        inbox.scan(); tick[0] += 3; inbox.scan()
        pending = self.archive.list_cards(state="unclassified")
        self.assertEqual(len(pending), 1)
        # The assistant only knew the file name; the base folder is unrelated.
        p = self.plan({"title": "Scope capture", "summary": "Overshoot 4 %", "files": ["scope.txt"],
                       "categories": ["量測數據"]})
        item = p["items"][0]
        self.assertEqual(item["action"], "update")
        self.assertEqual(item["files"][0]["how"], "name_linked")
        self.assertEqual(item["target"]["id"], pending[0]["id"])
        results = ai_import.apply(self.archive, p, {"0": {"action": "update", "revision": item["target"]["revision"]}})
        self.assertTrue(results[0]["ok"], results)
        card = self.archive.get(pending[0]["id"])
        self.assertEqual((card["title"], card["summary"], card["organize_state"]),
                         ("Scope capture", "Overshoot 4 %", "classified"))
        self.assertEqual(len(card["attachments"]), 1)
        self.assertEqual(card["categories"], ["量測數據"])
        # Rescanning does not create a second card for the same file.
        tick[0] += 3; inbox.scan()
        self.assertEqual(len(self.archive.list_cards(state=None)), 2)

    def test_card_codes_in_prompt_and_answer(self):
        a = self.archive.save({"attachments": [{"path": str(self.files / "bench.csv")}], "organize_state": "unclassified"})
        b = self.archive.save({"attachments": [{"path": str(self.files / "review.txt")}], "organize_state": "unclassified"})
        text = ai_import.prompt_text(self.archive, [a["id"], b["id"], "f" * 32])
        self.assertIn(ai_import.card_code(a["id"]) + "｜bench.csv｜files", text)
        self.assertIn(ai_import.card_code(b["id"]) + "｜review.txt｜files", text)
        # The AI used the code and wrote no file names (or the wrong ones): the code wins.
        p = self.plan({"card": ai_import.card_code(a["id"]), "title": "Bench run", "files": []},
                      {"代號": ai_import.card_code(b["id"]).lower(), "title": "Review", "files": ["bench.csv"]},
                      {"card": "C-zzzzzz", "title": "Unknown code"})
        one, two, three = p["items"]
        self.assertEqual((one["action"], one["target"]["id"], one["target"]["by"], one["target"]["files"]), ("update", a["id"], "code", ["bench.csv"]))
        self.assertEqual((two["action"], two["target"]["id"]), ("update", b["id"]))
        self.assertEqual(three["action"], "new")
        self.assertIn("card_code_unknown", three["warnings"])
        self.assertEqual({c["id"] for c in p["inbox"]}, {a["id"], b["id"]})
        # an entry can be pointed at an inbox card by hand in the preview
        results = ai_import.apply(self.archive, p, {"0": {"action": "update", "revision": one["target"]["revision"]},
                                                    "2": {"action": "update", "card": b["id"]}})
        self.assertTrue(all(r["ok"] for r in results), results)
        self.assertEqual(self.archive.get(a["id"])["title"], "Bench run")
        self.assertEqual(self.archive.get(b["id"])["title"], "Unknown code")

    def test_one_card_prompt_and_fill(self):
        card = self.archive.save({"attachments": [{"path": str(self.files / "bench.csv")}], "organize_state": "unclassified"})
        text = ai_import.single_prompt(self.archive, card["id"], ["bench.csv"])
        self.assertIn("只回一筆", text); self.assertIn(ai_import.card_code(card["id"]), text); self.assertIn("bench.csv", text)
        answer = doc({"title": "Other", "files": ["review.txt"]},
                     {"card": ai_import.card_code(card["id"]), "title": "Bench run", "summary": "虛構摘要", "date": "2025/3/7",
                      "categories": ["量測數據"], "tags": ["型號:TPS-X1"]})
        got = ai_import.first_entry(self.archive, answer, card["id"])
        self.assertEqual((got["title"], got["content_date"], got["categories"], got["count"]), ("Bench run", "2025-03-07", ["量測數據"], 2))
        self.assertEqual(got["tags"], [{"name": "TPS-X1", "group": "型號"}])
        self.assertEqual(ai_import.first_entry(self.archive, doc({"title": "New"}))["title"], "New")
        self.assertEqual(self.archive.get(card["id"])["title"], "bench.csv")        # nothing saved
        with self.assertRaises(ArchiveError):
            ai_import.first_entry(self.archive, doc({}))

    def test_grouping_files_of_two_inbox_cards_leaves_no_duplicate(self):
        watched = self.base / "w36"
        watched.mkdir()
        for n in ("2026.9.4.pptx", "2026.9.4.docx", "notes.txt"):
            (watched / n).write_text("fictional " + n, encoding="utf-8")
        tick = [100.0]
        inbox = Inbox(self.archive, clock=lambda: tick[0])
        inbox.add_root(watched)
        inbox.scan(); tick[0] += 3; inbox.scan()
        cards = {c["attachments"][0]["name"]: c for c in self.archive.list_cards(state="unclassified")}
        written = cards["notes.txt"]
        self.archive.save({"title": "mine", "summary": "I wrote this", "attachments": [{"id": written["attachments"][0]["id"]}],
                           "organize_state": "unclassified"}, written["id"], written["revision"])
        p = self.plan({"title": "Buck 與 Boost", "files": ["2026.9.4.pptx", "2026.9.4.docx", "notes.txt"]}, base=watched)
        item = p["items"][0]
        self.assertNotIn(written["id"], [x["id"] for x in item["absorb"]])  # a card someone wrote in is never folded away
        p = self.plan({"title": "Buck 與 Boost", "files": ["2026.9.4.pptx", "2026.9.4.docx"]}, base=watched)
        item = p["items"][0]
        self.assertEqual(item["action"], "update")
        self.assertEqual(len(item["absorb"]), 1)
        r = ai_import.apply(self.archive, p, {"0": {"action": "update", "revision": item["target"]["revision"]}})
        self.assertEqual((r[0]["ok"], r[0]["absorbed"]), (True, 1))
        left = self.archive.list_cards(state=None)
        merged = [c for c in left if len(c["attachments"]) == 2]
        self.assertEqual(len(merged), 1)
        self.assertEqual(sum(1 for c in left for a in c["attachments"] if a["name"] == "2026.9.4.docx"), 1)
        tick[0] += 3; inbox.scan(); tick[0] += 3; inbox.scan()               # the folder does not bring it back
        self.assertEqual(sum(1 for c in self.archive.list_cards(state=None) for a in c["attachments"] if a["name"] == "2026.9.4.docx"), 1)

    def test_saving_a_card_folds_in_untouched_inbox_duplicates(self):
        a = self.archive.save({"attachments": [{"path": str(self.files / "bench.csv")}], "organize_state": "unclassified"})
        b = self.archive.save({"attachments": [{"path": str(self.files / "review.txt")}], "organize_state": "unclassified"})
        both = self.archive.save({"title": "both", "attachments": [{"id": a["attachments"][0]["id"]}, {"path": str(self.files / "review.txt")}]},
                                 a["id"], a["revision"])
        self.assertEqual(list(ai_import.absorb_duplicates(self.archive, both)), [b["id"]])

    def test_update_merges_and_keeps_existing_text(self):
        f = str(self.files / "review.txt")
        card = self.archive.save({"title": "Review", "summary": "old", "notes": "mine",
                                  "categories": ["量測數據"], "attachments": [{"path": f}]})
        p = self.plan({"summary": "", "notes": "AI note", "tags": ["項目:電源"], "categories": ["設計審查"],
                       "files": ["review.txt", "bench.csv"]})
        item = p["items"][0]
        self.assertEqual(item["action"], "update")
        ai_import.apply(self.archive, p, {0: {"action": "update"}})
        after = self.archive.get(card["id"])
        self.assertEqual(after["title"], "Review")
        self.assertEqual(after["summary"], "old")
        self.assertEqual(after["notes"], "mine\n\nAI note")
        self.assertEqual(after["categories"], ["量測數據", "設計審查"])
        self.assertEqual(sorted(a["name"] for a in after["attachments"]), ["bench.csv", "review.txt"])

    def test_review_mode_keeps_classified_cards_classified(self):
        f = str(self.files / "review.txt")
        card = self.archive.save({"title": "Done", "attachments": [{"path": f}]})
        p = self.plan({"title": "AI", "files": [f]}, {"title": "fresh"})
        ai_import.apply(self.archive, p, {0: {"action": "update"}, 1: {"action": "new"}}, review=True)
        self.assertEqual(self.archive.get(card["id"])["organize_state"], "classified")
        fresh = [c for c in self.archive.list_cards(state="unclassified") if c["title"] == "fresh"]
        self.assertEqual(len(fresh), 1)

    def test_hand_picked_card_edited_after_the_preview_is_a_conflict(self):
        card = self.archive.save({"title": "Inbox card", "summary": "mine", "organize_state": "unclassified"})
        p = self.plan({"title": "AI", "summary": "from the assistant"})
        listed = next(c for c in p["inbox"] if c["id"] == card["id"])
        self.assertEqual(listed["revision"], card["revision"])
        edited = self.archive.save({"title": "Inbox card", "summary": "edited after the preview"}, card["id"], card["revision"])
        results = ai_import.apply(self.archive, p, {0: {"action": "update", "card": card["id"], "revision": listed["revision"]}})
        self.assertEqual((results[0]["ok"], results[0]["error"]), (False, "conflict"))
        self.assertEqual(self.archive.get(card["id"])["summary"], "edited after the preview")
        results = ai_import.apply(self.archive, p, {0: {"action": "update", "card": card["id"], "revision": edited["revision"]}})
        self.assertTrue(results[0]["ok"], results)

    def test_stale_revision_is_a_conflict_and_others_still_import(self):
        f = str(self.files / "review.txt")
        card = self.archive.save({"title": "Done", "attachments": [{"path": f}]})
        p = self.plan({"title": "AI", "files": [f]}, {"title": "other"})
        self.archive.save({"title": "edited meanwhile", "attachments": [{"id": card["attachments"][0]["id"]}]},
                          card["id"], card["revision"])
        results = ai_import.apply(self.archive, p, {0: {"action": "update"}, 1: {"action": "new"}})
        self.assertEqual([r["ok"] for r in results], [False, True])
        self.assertEqual(results[0]["error"], "conflict")
        self.assertEqual(self.archive.get(card["id"])["title"], "edited meanwhile")

    def test_files_in_two_cards_are_skipped_and_invalid_entries_reported(self):
        a = self.archive.save({"title": "A", "attachments": [{"path": str(self.files / "bench.csv")}]})
        b = self.archive.save({"title": "B", "attachments": [{"path": str(self.files / "review.txt")}]})
        p = self.plan({"title": "both", "files": ["bench.csv", "review.txt"]}, "not a card", {})
        both, bad, empty = p["items"]
        self.assertEqual(both["action"], "skip")
        self.assertEqual(both["error"], "files_in_several_cards")
        self.assertEqual({c["id"] for c in both["choices"]}, {a["id"], b["id"]})
        self.assertEqual((bad["action"], bad["error"]), ("invalid", "entry_not_object"))
        self.assertEqual((empty["action"], empty["error"]), ("invalid", "entry_empty"))
        self.assertEqual(p["summary"]["problems"], 3)
        results = ai_import.apply(self.archive, p, {1: {"action": "new"}})
        self.assertFalse(results[0]["ok"])

    def test_skipped_and_unchosen_entries_write_nothing(self):
        before = len(self.archive.list_cards())
        p = self.plan({"title": "one"}, {"title": "two"})
        self.assertEqual(ai_import.apply(self.archive, p, {0: {"action": "skip"}}), [])
        self.assertEqual(len(self.archive.list_cards()), before)

    def test_prompt_lists_existing_vocabulary(self):
        text = ai_import.prompt_text(self.archive)
        self.assertIn("量測數據", text)
        self.assertIn("TPS-X1", text)
        self.assertIn('"format": "engineering-archive-import"', text)
        json.loads(text[text.index("{"):text.index("規則")].strip())  # the example itself is valid JSON
        empty = Archive(self.base / "empty")
        self.assertIn("還沒有分類", ai_import.prompt_text(empty))


class ImportApiTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="ea-import-web-"))
        self.addCleanup(shutil.rmtree, self.root, True)
        (self.root / "src").mkdir()
        (self.root / "src" / "bench.csv").write_text("a,b\n1,2\n", encoding="utf-8")
        self.json_path = self.root / "src" / "copilot.json"
        self.json_path.write_text(doc({"title": "Bench", "files": ["bench.csv"]}), encoding="utf-8")
        self.picks = []
        self.session = Session(Archive(self.root / "archive"), persist_location=False, auto_scan=False,
                               picker=lambda kind, title, initial=None: self.picks.pop(0))
        self.server = serve(self.session, auto_exit=False)
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        self.addCleanup(self.session.close)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def call(self, path, body=None):
        r = urllib.request.Request(f"http://127.0.0.1:{self.server.port}{path}",
                                   headers={"Cookie": "ea_t=" + self.server.token})
        if body is not None:
            r.data = json.dumps(body).encode("utf-8")
            r.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(r, timeout=10) as resp:
                return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def test_file_preview_then_apply(self):
        self.picks.append([str(self.json_path)])
        status, p = self.call("/api/import/preview", {"source": "file"})
        self.assertEqual(status, 200, p)
        self.assertEqual(p["items"][0]["files"][0]["how"], "path")
        self.assertEqual(p["base"], str(self.json_path.parent))
        status, r = self.call("/api/import/apply", {"id": p["id"], "choices": {"0": {"action": "new"}}})
        self.assertEqual(status, 200, r)
        self.assertTrue(r["results"][0]["ok"])
        # A preview is used once.
        status, r = self.call("/api/import/apply", {"id": p["id"], "choices": {"0": {"action": "new"}}})
        self.assertEqual(r["error"]["code"] if isinstance(r.get("error"), dict) else r.get("code"), "import_expired")

    def test_pasted_text_then_pick_base_folder(self):
        status, p = self.call("/api/import/preview", {"source": "text", "text": doc({"title": "B", "files": ["bench.csv"]})})
        self.assertEqual(status, 200, p)
        self.assertEqual(p["items"][0]["files"][0]["problem"], "file_missing")
        self.picks.append([str(self.root / "src")])
        status, p2 = self.call("/api/import/preview", {"id": p["id"], "base": "pick"})
        self.assertEqual(p2["id"], p["id"])
        self.assertEqual(p2["items"][0]["files"][0]["how"], "path")
        self.picks.append([])
        status, p3 = self.call("/api/import/preview", {"source": "file"})
        self.assertTrue(p3.get("cancelled"))

    def test_presets_endpoint(self):
        status, r = self.call("/api/presets")
        self.assertEqual(status, 200)
        self.assertEqual(len(r["categories"]), 8)
        status, r = self.call("/api/presets/apply", {"categories": ["工作文件", "自訂分類"]})
        self.assertEqual(status, 200, r)
        self.assertEqual(r["created"], ["工作文件", "自訂分類"])
        self.assertTrue(r["categories"][0]["exists"])
        status, r = self.call("/api/presets/apply", {"categories": "x"})
        self.assertEqual(status, 400)

    def test_watch_defaults_endpoint_with_grouping(self):
        folder = self.root / "watched"
        folder.mkdir()
        status, w = self.call("/api/watch/add", {"path": str(folder)})
        self.assertEqual(status, 200, w)
        rid = w["roots"][0]["id"]
        status, w = self.call("/api/watch/defaults", {"id": rid, "categories": ["量測數據"], "classify": False, "group": "top"})
        self.assertEqual(status, 200, w)
        self.assertEqual(w["roots"][0]["defaults"], {"categories": ["量測數據"], "tags": [], "classify": False, "group": "top", "keep": False, "exclude_dirs": [], "exclude_exts": [], "folder_rules": []})
        status, w = self.call("/api/watch/defaults", {"id": rid, "categories": [], "group": "nope"})
        self.assertEqual(status, 400)

    def test_app_icons_are_served(self):
        for path, kind, magic in (("/favicon.ico", "image/x-icon", b"\x00\x00\x01\x00"),
                                  ("/icons/app-256.png", "image/png", b"\x89PNG"),
                                  ("/icons/app.svg", "image/svg+xml", b"<svg")):
            r = urllib.request.Request(f"http://127.0.0.1:{self.server.port}{path}", headers={"Cookie": "ea_t=" + self.server.token})
            with urllib.request.urlopen(r, timeout=10) as resp:
                self.assertEqual(resp.headers["Content-Type"], kind)
                self.assertTrue(resp.read().startswith(magic), path)

    def test_bad_text_and_prompt(self):
        status, r = self.call("/api/import/preview", {"source": "text", "text": "hello"})
        self.assertEqual(status, 400)
        status, r = self.call("/api/import/prompt")
        self.assertEqual(status, 200)
        self.assertIn("engineering-archive-import", r["text"])


if __name__ == "__main__":
    unittest.main()
