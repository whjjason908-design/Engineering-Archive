"""HTTP-level tests for the local web interface. Synthetic files only; no window is opened."""
import base64
import time
import json
from pathlib import Path
import shutil
import sqlite3
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from ea_stage_a.store import Archive, ArchiveError
from ea_stage_a.store import Archive
from ea_web.server import Session, serve, sqlite_busy

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class WebApiTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="ea-web-"))
        self.sources = self.root / "sources"
        self.sources.mkdir()
        (self.sources / "note.txt").write_text("ENTIRELY SYNTHETIC line", encoding="utf-8")
        (self.sources / "picture.png").write_bytes(PNG)
        (self.sources / "table.csv").write_text("case,value\nA,1\n", encoding="utf-8")
        self.opened, self.picks = [], []
        self.session = Session(Archive(self.root / "archive"), persist_location=False, auto_scan=False,
                               opener=self.opened.append, picker=lambda kind, title, initial=None: self.picks.pop(0))
        self.server = serve(self.session, auto_exit=False)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.port}"
        self.cookie = "ea_t=" + self.server.token

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.session.close()
        shutil.rmtree(self.root, ignore_errors=True)

    def call(self, path, body=None, *, cookie=True, headers=None, raw=False):
        request = urllib.request.Request(self.base + path, headers=headers or {})
        if cookie:
            request.add_header("Cookie", self.cookie)
        if body is not None:
            request.data = json.dumps(body).encode("utf-8")
            request.add_header("Content-Type", "application/json")
        try:
            with urllib.request.build_opener(NoRedirect).open(request, timeout=10) as response:
                data = response.read()
                return response.status, (data if raw else json.loads(data or b"{}")), response.headers
        except urllib.error.HTTPError as e:
            data = e.read()
            try:
                return e.code, json.loads(data or b"{}"), e.headers
            except ValueError:
                return e.code, data, e.headers

    def new_card(self, **data):
        status, body, _ = self.call("/api/card/save", {"data": data})
        self.assertEqual(status, 200, body)
        return body["card"]

    def test_locked_database_is_busy_not_damaged(self):
        """A lock held by another connection (a scan writing) must not show the damaged-database warning."""
        def locked_error():
            path = str(self.root / "lock.sqlite3")
            holder = sqlite3.connect(path, isolation_level=None)
            holder.execute("CREATE TABLE IF NOT EXISTS t(x)")
            holder.execute("BEGIN EXCLUSIVE")
            other = sqlite3.connect(path, timeout=0)
            try:
                other.execute("SELECT * FROM t")
            except sqlite3.Error as e:
                return e
            finally:
                other.close(); holder.execute("ROLLBACK"); holder.close()
            self.fail("no lock error")
        busy = locked_error()
        self.assertTrue(sqlite_busy(busy))
        self.assertFalse(sqlite_busy(sqlite3.DatabaseError("file is not a database")))

        def raises(error):
            def call(*_):
                raise error
            return call
        self.session.overview = raises(busy)
        status, body, _ = self.call("/api/overview")
        self.assertEqual((status, body["error"]["code"]), (503, "database_busy"))
        self.session.overview = raises(sqlite3.DatabaseError("database disk image is malformed"))
        status, body, _ = self.call("/api/overview")
        self.assertEqual((status, body["error"]["code"]), (500, "damaged_database"))

    def test_import_preview_belongs_to_its_archive(self):
        preview = self.session.import_preview({"source": "text", "text": '[{"title": "Fictional bench note"}]'})
        other = Archive(self.root / "other")
        self.session._activate(other)
        with self.assertRaises(ArchiveError) as e:
            self.session.import_apply({"id": preview["id"], "choices": {"0": {"action": "new"}}})
        self.assertEqual(e.exception.code, "import_expired")
        self.assertEqual(other.list_cards(state=None), [])

    def test_wall_can_list_organized_cards_only(self):
        done = self.new_card(title="Fictional organized note")
        inbox = self.new_card(title="Fictional inbox note")
        self.call("/api/card/state", {"id": inbox["id"], "revision": inbox["revision"], "state": "unclassified"})
        titles = lambda state: sorted(c["title"] for c in self.call("/api/cards?state=" + state)[1]["cards"])
        self.assertEqual(titles("all"), sorted([done["title"], inbox["title"]]))
        self.assertEqual(titles("classified"), [done["title"]])
        self.assertFalse(self.call("/api/overview")[1]["wall_only"])          # default: the wall shows both
        self.assertEqual(self.call("/api/settings", {"wall_only": True})[0], 200)
        self.assertTrue(self.call("/api/overview")[1]["wall_only"])
        status, body, _ = self.call("/api/views/save", {"name": "Organized", "state": "classified", "query": "", "filters": {}})
        self.assertEqual(status, 200, body)
        self.assertEqual(body["views"][-1]["state"], "classified")
        self.call("/api/settings", {"wall_only": False})
        self.assertFalse(self.call("/api/overview")[1]["wall_only"])

    def test_batch_removes_categories_and_tags(self):
        cards = [self.new_card(title=f"Fictional {i}", categories=["Keep", "Drop", "Drop › Sub"],
                               tags=[{"name": "x", "group": "G"}, {"name": "x", "group": ""}, {"name": "y", "group": ""}]) for i in range(2)]
        items = [{"id": c["id"], "revision": c["revision"]} for c in cards]
        status, body, _ = self.call("/api/cards/batch", {"items": items, "remove_categories": ["drop"], "remove_tags": [{"name": "X", "group": "g"}]})
        self.assertEqual((status, body["done"]), (200, 2), body)
        for c in cards:
            now = self.call(f"/api/card?id={c['id']}")[1]["card"]
            self.assertEqual(now["categories"], ["Keep", "Drop › Sub"])          # exact names only; subcategories stay
            self.assertEqual([(x["group"], x["name"]) for x in now["tags"]], [("自訂", "x"), ("自訂", "y")])   # an empty group is 自訂
        self.assertIn("Drop", self.call("/api/overview")[1]["options"]["categories"])   # the category itself is not deleted

    def test_requires_secret_and_local_host(self):
        self.assertEqual(self.call("/api/overview", cookie=False)[0], 403)
        self.assertEqual(self.call("/", cookie=False)[0], 403)
        self.assertEqual(self.call("/api/overview", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call("/api/card/save", {"data": {"title": "x"}}, headers={"Origin": "http://evil.example"})[0], 403)
        self.assertEqual(self.call("/?t=wrong", cookie=False)[0], 403)
        status, _, headers = self.call("/?t=" + self.server.token, cookie=False, raw=True)
        self.assertEqual(status, 302)
        self.assertIn("ea_t=" + self.server.token, headers["Set-Cookie"])
        self.assertIn("HttpOnly", headers["Set-Cookie"])

    def test_static_files_and_no_traversal(self):
        for path in ("/", "/js/01-core.js", "/js/13-boot.js", "/js/12-motion.js", "/app.css", "/theme.css"):
            status, data, headers = self.call(path, raw=True)
            self.assertEqual(status, 200, path)
            self.assertTrue(data)
            self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
        self.assertEqual(self.call("/../launch.py")[0], 404)
        self.assertEqual(self.call("/static/js/01-core.js")[0], 404)
        self.assertEqual(self.call("/js/../server.py")[0], 404)

    def test_card_lifecycle_and_conflict(self):
        card = self.new_card(title="Synthetic note", summary="overview", tags=[{"name": "alpha", "group": ""}],
                             categories=["Lab log"], attachments=[{"path": str(self.sources / "note.txt")}])
        self.assertEqual(card["cover"]["mode"], "excerpt")
        self.assertEqual(card["attachments"][0]["ext"], "TXT")
        status, body, _ = self.call("/api/overview")
        self.assertEqual(body["counts"]["classified"], 1)
        self.assertEqual(body["categories"], [{"name": "Lab log", "count": 1, "total": 1, "parent": None}])
        status, body, _ = self.call("/api/cards?q=alpha&state=all&filters=%7B%7D")
        self.assertEqual([c["id"] for c in body["cards"]], [card["id"]])
        self.assertEqual(body["cards"][0]["matches"][0]["field"], "tag")
        edit = {"id": card["id"], "revision": card["revision"], "data": {"title": "Renamed", "attachments": [{"id": card["attachments"][0]["id"]}]}}
        status, body, _ = self.call("/api/card/save", edit)
        self.assertEqual((status, body["card"]["title"], body["card"]["categories"]), (200, "Renamed", ["Lab log"]))
        status, body, _ = self.call("/api/card/save", edit)          # stale revision
        self.assertEqual((status, body["error"]["code"]), (400, "conflict"))
        self.assertTrue(body["error"]["zh"] and body["error"]["en"])
        self.assertEqual(self.call("/api/card/delete", {"id": card["id"], "revision": card["revision"] + 1})[0], 200)
        self.assertTrue((self.sources / "note.txt").exists())
        self.assertEqual(self.call("/api/card?id=" + card["id"])[1]["error"]["code"], "card_missing")

    def test_empty_card_and_bad_requests(self):
        self.assertEqual(self.call("/api/card/save", {"data": {}})[1]["error"]["code"], "empty_card")
        self.assertEqual(self.call("/api/card/save", {"data": "x"})[1]["error"]["code"], "invalid_request")
        self.assertEqual(self.call("/api/cards?state=bogus")[1]["error"]["code"], "invalid_filter")
        self.assertEqual(self.call("/api/cards?filters=%5B%5D")[1]["error"]["code"], "invalid_filter")
        self.assertEqual(self.call("/api/nothing", {})[0], 404)

    def test_linked_program_runs_after_confirmation(self):
        path = self.sources / "launcher_fictional.exe"
        path.write_bytes(b"synthetic, never executed")
        card = self.new_card(attachments=[{"path": str(path)}])
        att = card["attachments"][0]["id"]
        status, body, _ = self.call("/api/attachment/open", {"card": card["id"], "att": att})
        self.assertEqual((status, body["error"]["code"], self.opened), (400, "executable_confirm", []))
        status, body, _ = self.call("/api/attachment/open", {"card": card["id"], "att": att, "run": True})
        self.assertEqual((status, [Path(p) for p in self.opened]), (200, [path]))
        self.assertEqual(body["recent"][0]["id"], card["id"])

    def test_open_uses_opener_and_never_changes_source(self):
        path = self.sources / "note.txt"
        before = (path.read_bytes(), path.stat().st_mtime_ns)
        card = self.new_card(attachments=[{"path": str(path)}])
        att = card["attachments"][0]["id"]
        self.assertEqual(self.call("/api/attachment/open", {"card": card["id"], "att": att})[0], 200)
        self.assertEqual(self.call("/api/attachment/open", {"card": card["id"], "att": att, "folder": True})[0], 200)
        self.assertEqual([Path(p) for p in self.opened], [path, self.sources])
        self.assertEqual(self.call("/api/attachment/check", {"card": card["id"], "att": att})[1]["state"], "ok")
        self.assertEqual(before, (path.read_bytes(), path.stat().st_mtime_ns))
        path.write_text("changed afterwards", encoding="utf-8")
        status, body, _ = self.call("/api/attachment/open", {"card": card["id"], "att": att})
        self.assertEqual(body["error"]["code"], "source_changed")
        confirmed = body["error"]["info"]["sha256"]
        self.assertEqual(self.call("/api/attachment/open", {"card": card["id"], "att": att, "confirmed_hash": confirmed})[0], 200)
        # "use the new version": opening no longer asks
        status, body, _ = self.call("/api/attachment/accept", {"card": card["id"], "att": att})
        self.assertEqual(status, 200)
        self.assertEqual(self.call("/api/attachment/open", {"card": card["id"], "att": att})[0], 200)
        self.assertEqual(self.call("/api/attachment/check", {"card": card["id"], "att": att})[1]["state"], "ok")
        # "show folder" selects the file when the system can
        from ea_stage_a.native import open_attachment
        shown = []
        open_attachment(self.session.archive, card["id"], att, folder=True, opener=self.opened.append, revealer=shown.append)
        self.assertEqual(shown, [path])

    def test_recently_opened_counts_opened_files_not_looked_at_cards(self):
        """1.8.6: only opening a card's file puts it in "Recently opened"; showing the folder or the card does not."""
        first = self.new_card(attachments=[{"path": str(self.sources / "note.txt")}])
        second = self.new_card(attachments=[{"path": str(self.sources / "table.csv")}])
        self.assertEqual(self.call("/api/card?id=" + first["id"])[0], 200)
        self.assertEqual(self.call("/api/overview")[1]["recent"], [])
        body = self.call("/api/attachment/open", {"card": first["id"], "att": first["attachments"][0]["id"], "folder": True})[1]
        self.assertNotIn("recent", body)
        self.assertEqual(self.call("/api/overview")[1]["recent"], [])
        body = self.call("/api/attachment/open", {"card": first["id"], "att": first["attachments"][0]["id"]})[1]
        self.assertEqual([r["id"] for r in body["recent"]], [first["id"]])
        body = self.call("/api/attachment/open", {"card": second["id"], "att": second["attachments"][0]["id"]})[1]
        self.assertEqual([r["id"] for r in body["recent"]], [second["id"], first["id"]])
        self.assertEqual([r["id"] for r in self.call("/api/overview")[1]["recent"]], [second["id"], first["id"]])

    def test_contrast_and_phantom_palettes_became_blackred(self):
        """1.8.7: 高對比 and 怪盜紅 merged into 黑紅; archives that saved either name get 黑紅."""
        for old in ("contrast", "phantom"):
            with self.session.archive._db() as con:
                con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", ("ui:palette", old))
            self.assertEqual(self.call("/api/overview")[1]["palette"], "blackred")
            self.assertEqual(self.call("/api/settings", {"palette": old})[0], 200)
            self.assertEqual(self.session.archive.setting("ui:palette"), "blackred")
        css = (Path(__file__).resolve().parents[1] / "ea_web" / "static" / "theme.css").read_text(encoding="utf-8")
        self.assertIn('data-palette="blackred"', css)
        self.assertNotIn('data-palette="contrast"', css)
        self.assertNotIn('data-palette="phantom"', css)

    def test_recently_opened_can_be_folded_and_stays_folded(self):
        self.assertIs(self.call("/api/overview")[1]["recent_open"], True)
        self.assertEqual(self.call("/api/settings", {"recent_open": False})[0], 200)
        self.assertIs(self.call("/api/overview")[1]["recent_open"], False)
        self.assertEqual(self.call("/api/settings", {"recent_open": True})[0], 200)
        self.assertIs(self.call("/api/overview")[1]["recent_open"], True)

    def test_covers_images_excerpts_and_manual(self):
        image = self.new_card(attachments=[{"path": str(self.sources / "picture.png")}])
        self.assertEqual(image["cover"]["mode"], "image")
        url = f"/api/cover?card={image['id']}&att={image['cover']['att']}"
        status, data, headers = self.call(url, raw=True)
        self.assertEqual((status, data, headers["Content-Type"]), (200, PNG, "image/png"))
        self.assertEqual(self.call(url, headers={"If-None-Match": headers["ETag"]}, raw=True)[0], 304)
        table = self.new_card(attachments=[{"path": str(self.sources / "table.csv")}])
        status, body, _ = self.call(f"/api/excerpt?card={table['id']}&att={table['cover']['att']}")
        self.assertEqual(body["excerpt"]["rows"][0], ["case", "value"])
        self.assertEqual(self.call(f"/api/cover?card={table['id']}&att={table['cover']['att']}")[0], 404)
        self.assertEqual(self.call("/api/cover/set", {"card": table["id"], "png": "not-base64!"})[1]["error"]["code"], "invalid_cover")
        self.assertEqual(self.call("/api/cover/set", {"card": table["id"], "png": base64.b64encode(PNG).decode()})[0], 200)
        self.assertEqual(self.call("/api/card?id=" + table["id"])[1]["card"]["cover"]["mode"], "manual")
        self.assertEqual(self.call(f"/api/cover?card={table['id']}", raw=True)[1], PNG)
        self.assertEqual(self.call("/api/cover/clear", {"card": table["id"]})[0], 200)
        self.assertEqual(self.new_card(notes="text only")["cover"]["mode"], "note")

    def test_pick_and_relocate(self):
        self.picks.append([str(self.sources / "note.txt")])
        self.assertEqual(self.call("/api/pick", {"kind": "files"})[1]["paths"], [str(self.sources / "note.txt")])
        card = self.new_card(attachments=[{"path": str(self.sources / "note.txt")}])
        moved = self.sources / "moved.txt"
        shutil.copy2(self.sources / "note.txt", moved)
        self.picks.append([])
        self.assertTrue(self.call("/api/attachment/relocate", {"card": card["id"], "att": card["attachments"][0]["id"], "revision": card["revision"]})[1]["cancelled"])
        self.picks.append([str(moved)])
        status, body, _ = self.call("/api/attachment/relocate", {"card": card["id"], "att": card["attachments"][0]["id"], "revision": card["revision"]})
        self.assertEqual(Path(body["card"]["attachments"][0]["path"]), moved)

    def test_batch_state_and_additions(self):
        a = self.new_card(title="one")
        b = self.new_card(title="two", categories=["Kept"])
        items = [{"id": a["id"], "revision": a["revision"]}, {"id": b["id"], "revision": b["revision"]}]
        status, body, _ = self.call("/api/cards/batch", {"items": items, "add_categories": ["Shared"], "add_tags": [{"name": "t", "group": ""}], "state": "unclassified"})
        self.assertEqual((body["done"], body["failed"]), (2, []))
        second = self.call("/api/card?id=" + b["id"])[1]["card"]
        self.assertEqual((second["categories"], second["organize_state"], second["tags"][0]["name"]), (["Kept", "Shared"], "unclassified", "t"))
        status, body, _ = self.call("/api/cards/batch", {"items": items, "state": "classified"})   # stale revisions
        self.assertEqual((body["done"], [f["code"] for f in body["failed"]]), (0, ["conflict", "conflict"]))

    def test_dragging_a_category_to_a_new_place(self):
        self.new_card(title="x", categories=["A", "B", "C"])
        order = lambda: [c["name"] for c in self.session.need().vocabulary()["categories"]]
        start = order()
        status, body, _ = self.call("/api/category/place", {"name": start[2], "index": 0})
        self.assertEqual(status, 200, body)
        self.assertEqual(order(), [start[2], start[0], start[1]])
        self.call("/api/category/place", {"name": start[2], "index": 99})          # past the end → last
        self.assertEqual(order(), start)
        self.assertEqual(self.call("/api/category/place", {"name": "nope", "index": 0})[0], 404)
        self.assertEqual(self.call("/api/category/place", {"name": "A", "index": -1})[0], 400)
        self.assertEqual(self.call("/api/category/place", {"name": "A", "index": "1"})[0], 400)

    def test_pictures_and_pdfs_are_shown_in_the_window_only(self):
        (self.sources / "manual.pdf").write_bytes(b"%PDF-1.4 fictional")
        _, saved, _ = self.call("/api/card/save", {"data": {"title": "看圖", "attachments": [
            {"path": str(self.sources / n)} for n in ("picture.png", "manual.pdf", "note.txt")]}})
        card = saved["card"]
        ids = {a["name"]: a["id"] for a in card["attachments"]}
        status, data, headers = self.call(f"/api/view?card={card['id']}&att={ids['manual.pdf']}", raw=True)
        self.assertEqual((status, data, headers["Content-Type"]), (200, b"%PDF-1.4 fictional", "application/pdf"))
        self.assertIn("frame-ancestors 'self'", headers["Content-Security-Policy"])
        status, data, headers = self.call(f"/api/view?card={card['id']}&att={ids['picture.png']}", raw=True)
        self.assertEqual((status, headers["Content-Type"]), (200, "image/png"))
        self.assertEqual(self.call(f"/api/view?card={card['id']}&att={ids['note.txt']}")[0], 404)
        self.assertIn("frame-ancestors 'none'", self.call("/", raw=True)[2]["Content-Security-Policy"])
        self.assertEqual(self.call(f"/api/view?card={card['id']}&att={ids['manual.pdf']}", cookie=False)[0], 403)

    def test_markdown_text_and_pictures_beside_it(self):
        logs = self.sources / "ai-logs"
        (logs / "assets").mkdir(parents=True)
        (logs / "assets" / "shot.png").write_bytes(PNG)
        (logs / "2026-01-01-fictional.md").write_bytes("\ufeff---\ntitle: 虛構測試\r\n---\n# ENTIRELY FICTIONAL\r\n```bash\necho hi\n```\n".encode("utf-8"))
        _, saved, _ = self.call("/api/card/save", {"data": {"title": "log", "attachments": [
            {"path": str(logs / "2026-01-01-fictional.md")}, {"path": str(self.sources / "note.txt")}]}})
        card = saved["card"]
        ids = {a["name"]: a["id"] for a in card["attachments"]}
        md = f"card={card['id']}&att={ids['2026-01-01-fictional.md']}"
        status, body, _ = self.call("/api/markdown?" + md)
        self.assertEqual(status, 200, body)
        self.assertTrue(body["text"].startswith("---\ntitle: 虛構測試\n---\n# ENTIRELY FICTIONAL\n```bash"))   # BOM and CRLF gone
        self.assertEqual((body["truncated"], body["copy"]), (False, False))
        self.assertEqual(self.call(f"/api/markdown?card={card['id']}&att={ids['note.txt']}")[0], 404)
        status, data, headers = self.call("/api/markdown/image?" + md + "&ref=assets/shot.png", raw=True)
        self.assertEqual((status, data, headers["Content-Type"]), (200, PNG, "image/png"))
        self.assertEqual(self.call("/api/markdown/image?" + md + "&ref=assets%5Cshot.png", raw=True)[0], 200)   # Windows separator
        for ref in ("../picture.png", "assets/../../picture.png", str(self.sources / "picture.png"), "/etc/passwd", "assets/missing.png",
                    "../note.txt", "C:/x.png", ""):
            self.assertIn(self.call("/api/markdown/image?" + md + "&ref=" + urllib.parse.quote(ref), raw=True)[0], (400, 403, 404), ref)
        self.assertEqual(self.call("/api/markdown/image?" + md + "&ref=assets/shot.png", cookie=False)[0], 403)

    def test_batch_add_and_classify_then_delete_keeps_sources(self):
        source = self.sources / "note.txt"
        cards = [self.new_card(title=f"inbox {i}", attachments=[{"path": str(source)}] if i == 0 else []) for i in range(3)]
        items = []
        for c in cards:
            state = self.call("/api/card/state", {"id": c["id"], "revision": c["revision"], "state": "unclassified"})[1]["card"]
            items.append({"id": state["id"], "revision": state["revision"]})
        status, body, _ = self.call("/api/cards/batch", {"items": items[:2], "add_categories": ["Reference"], "state": "classified"})
        self.assertEqual((body["done"], body["failed"]), (2, []))
        self.assertEqual({k: v for k, v in self.call("/api/overview")[1]["counts"].items() if k != "trash"}, {"unclassified": 1, "classified": 2, "ignored": 0})
        fresh = [self.call("/api/card?id=" + i["id"])[1]["card"] for i in items]
        self.assertEqual([c["categories"] for c in fresh[:2]], [["Reference"], ["Reference"]])
        status, body, _ = self.call("/api/cards/batch", {"items": [{"id": c["id"], "revision": c["revision"]} for c in fresh], "delete": True})
        self.assertEqual(body["done"], 3)
        self.assertEqual(self.call("/api/cards")[1]["cards"], [])
        self.assertEqual(source.read_text(encoding="utf-8"), "ENTIRELY SYNTHETIC line")
        self.assertEqual(self.call("/api/cards/batch", {"items": []})[1]["error"]["code"], "invalid_request")

    def test_create_and_open_archive_through_the_interface(self):
        parent = self.root / "parent"
        parent.mkdir()
        (parent / "unrelated.txt").write_text("keep me", encoding="utf-8")
        self.picks.append([str(parent)])
        status, body, _ = self.call("/api/archive/create", {"name": "Second archive"})
        self.assertEqual(status, 200, body)
        self.assertEqual(Path(body["archive"]["path"]), (parent / "Second archive").resolve())
        self.assertEqual((parent / "unrelated.txt").read_text(encoding="utf-8"), "keep me")
        self.assertEqual(self.call("/api/archive/create", {"name": "Second archive", "parent": str(parent)})[1]["error"]["code"], "archive_exists")
        status, body, _ = self.call("/api/archive/open", {"path": str(self.root / "archive")})
        self.assertEqual(Path(body["archive"]["path"]), (self.root / "archive").resolve())
        status, body, _ = self.call("/api/archive/open", {"path": str(parent)})       # parent holding one archive opens it
        self.assertEqual(Path(body["archive"]["path"]), (parent / "Second archive").resolve())
        self.assertEqual(self.call("/api/archive/open", {"path": str(self.sources)})[1]["error"]["code"], "archive_not_found")
        self.picks.append([])
        self.assertTrue(self.call("/api/archive/open", {})[1]["cancelled"])

    def test_rename_and_delete_archives_in_the_data_folder(self):
        from unittest.mock import patch
        import ea_web.server as srv
        from ea_stage_a.archive_setup import create_archive
        data = self.root / "Data"; data.mkdir()
        spare = create_archive(data, "Spare").directory
        restored = data / "Restored-20261121-100209-100218"; shutil.copytree(spare, restored)
        with patch.object(srv, "DATA_DIR", data), patch.object(srv, "recycle", lambda p: False):
            items = {Path(i["path"]).name: i for i in self.call("/api/archives")[1]["items"]}
            self.assertEqual(items[restored.name]["restored"], {"kind": "daily", "at": "2026-11-21 10:02"})
            body = self.call("/api/archive/rename", {"path": str(spare), "name": "  Bench   2025 "})[1]
            self.assertEqual({Path(i["path"]).name: i["name"] for i in body["items"]}["Spare"], "Bench 2025")
            self.assertTrue((data / "Spare").is_dir())                              # the folder keeps its name
            # the open archive (outside Data here) can be renamed but never deleted
            current = next(i for i in body["items"] if i["current"])
            self.assertEqual(self.call("/api/archive/delete", {"path": current["path"], "confirm": "刪除"})[1]["error"]["code"], "archive_in_use")
            self.assertEqual(self.call("/api/archive/delete", {"path": str(spare), "confirm": "Spare"})[1]["error"]["code"], "confirm_mismatch")
            self.assertTrue(spare.is_dir())
            body = self.call("/api/archive/delete", {"path": str(spare), "confirm": "刪除"})[1]
            self.assertNotIn("Spare", [Path(i["path"]).name for i in body["items"]])
            self.assertTrue((data / ".deleted" / "Spare" / "workwall.sqlite3").is_file())   # kept, not destroyed
            self.assertEqual(self.call("/api/archive/delete", {"path": str(self.root / "nowhere"), "confirm": "刪除"})[1]["error"]["code"], "not_found")

    def test_search_inside_files_hits_status_and_rebuild(self):
        table = self.sources / "table.csv"
        table.write_text("case,value\nPROBE-7,1200\n", encoding="utf-8")
        card = self.new_card(title="readings", attachments=[{"path": str(table)}, {"path": str(self.sources / "picture.png")}])
        self.new_card(title="unrelated note", notes="nothing here")
        self.assertEqual(self.call("/api/cards?q=probe-7")[1]["cards"], [])           # not read yet
        self.assertEqual(self.session.index_once(), 2)
        found = self.call("/api/cards?q=probe-7")[1]["cards"]
        self.assertEqual([c["id"] for c in found], [card["id"]])
        self.assertEqual(found[0]["matches"][-1]["loc"], {"type": "row", "row": 2, "cell": "A2"})
        hits = self.call(f"/api/hits?id={card['id']}&q=1200")[1]["files"]
        self.assertEqual([(f["name"], [h["loc"]["cell"] for h in f["hits"]]) for f in hits], [("table.csv", ["B2"])])
        self.assertEqual(self.call(f"/api/hits?id={card['id']}&q=")[1]["files"], [])
        status = self.call("/api/index")[1]
        self.assertEqual((status["counts"], status["supported"]), ({"ok": 1, "unsupported": 1}, 1))
        self.assertIn(".pptx", status["types"])
        self.assertEqual(self.call("/api/index/rebuild", {})[1]["counts"], {})
        self.assertEqual(self.session.index_once(), 2)
        self.assertEqual(table.read_text(encoding="utf-8"), "case,value\nPROBE-7,1200\n")
        self.assertIn("indexing", self.call("/api/pulse")[1])

    def test_settings_backup_and_pulse(self):
        self.assertEqual(self.call("/api/settings", {"language": "en", "theme": "dark", "view": "list"})[0], 200)
        overview = self.call("/api/overview")[1]
        self.assertEqual((overview["language"], overview["theme"], overview["view"]), ("en", "dark", "list"))
        self.assertEqual(self.call("/api/settings", {"theme": "pink"})[1]["error"]["code"], "invalid_setting")
        self.assertEqual(self.call("/api/overview")[1]["palette"], "orange")    # a new archive starts plain (1.8.8)
        self.assertEqual(self.call("/api/overview")[1]["style"], "standard")
        self.assertEqual(self.call("/api/settings", {"palette": "yellow"})[0], 200)
        self.assertEqual(self.call("/api/overview")[1]["palette"], "yellow")
        self.assertEqual(self.call("/api/settings", {"palette": "pink"})[1]["error"]["code"], "invalid_setting")
        self.assertEqual(self.call("/api/settings", {"style": "slash"})[0], 200)
        self.assertEqual(self.call("/api/overview")[1]["style"], "slash")
        self.assertEqual(self.call("/api/settings", {"style": "phantom"})[0], 200)
        self.assertEqual(self.call("/api/overview")[1]["style"], "phantom")
        self.assertEqual(self.call("/api/settings", {"style": "neon"})[1]["error"]["code"], "invalid_setting")
        # 1.9.0: 蔚藍深潛 (P3 Reload) style and palette
        self.assertEqual(self.call("/api/settings", {"style": "reload", "palette": "reload"})[0], 200)
        overview = self.call("/api/overview")[1]
        self.assertEqual((overview["style"], overview["palette"]), ("reload", "reload"))
        # 1.9.1: 深夜電視 (P4 Revival)
        self.assertEqual(self.call("/api/settings", {"style": "revival", "palette": "revival"})[0], 200)
        overview = self.call("/api/overview")[1]
        self.assertEqual((overview["style"], overview["palette"]), ("revival", "revival"))
        # 1.9.2: 翠蝕幽影 (P6 concept)
        self.assertEqual(self.call("/api/settings", {"style": "viridian", "palette": "viridian"})[0], 200)
        overview = self.call("/api/overview")[1]
        self.assertEqual((overview["style"], overview["palette"]), ("viridian", "viridian"))
        # 星浮貓娘 (Gemini Cyber Neko)
        self.assertEqual(self.call("/api/settings", {"style": "neko", "palette": "neko"})[0], 200)
        overview = self.call("/api/overview")[1]
        self.assertEqual((overview["style"], overview["palette"]), ("neko", "neko"))
        # 夜城協議 (Cyberpunk 2077)
        self.assertEqual(self.call("/api/settings", {"style": "cyberpunk", "palette": "cyberpunk"})[0], 200)
        overview = self.call("/api/overview")[1]
        self.assertEqual((overview["style"], overview["palette"]), ("cyberpunk", "cyberpunk"))
        self.new_card(title="kept in backup")
        status, body, _ = self.call("/api/backup", {})
        self.assertEqual(status, 200)
        copy = Archive(Path(body["path"]).parent.parent)      # original still opens
        self.assertEqual(copy.counts()["classified"], 1)
        self.assertGreater(Path(body["path"]).stat().st_size, 0)
        pulse = self.call("/api/pulse")[1]
        self.assertTrue(pulse["archive"] and pulse["data_rev"] > 1)

    def test_no_archive_reports_setup_state(self):
        session = Session(None, startup_error={"code": "missing_archive", "path": "x"}, auto_scan=False)
        self.assertEqual(session.overview()["archive"], None)
        with self.assertRaises(Exception) as caught:
            session.cards({})
        self.assertEqual(caught.exception.code, "no_archive")


if __name__ == "__main__":
    unittest.main()


class WindowLifecycleTests(unittest.TestCase):
    """The program ends when its window closes; a reload does not end it."""

    def start(self, grace):
        root = Path(tempfile.mkdtemp(prefix="ea-life-"))
        self.addCleanup(shutil.rmtree, root, True)
        session = Session(Archive(root / "archive"), persist_location=False, auto_scan=False)
        server = serve(session, close_grace=grace)
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        return server, thread

    def open_stream(self, server):
        import socket
        sock = socket.create_connection(("127.0.0.1", server.port), timeout=5)
        sock.sendall(f"GET /api/events HTTP/1.1\r\nHost: 127.0.0.1:{server.port}\r\nCookie: ea_t={server.token}\r\n\r\n".encode())
        head = b""
        while b"rev" not in head:
            head += sock.recv(1024)
        self.assertIn(b"200", head.split(b"\r\n")[0])
        return sock

    def test_closing_the_window_stops_the_program(self):
        server, thread = self.start(grace=0.6)
        sock = self.open_stream(server)
        time.sleep(1.5)
        self.assertTrue(thread.is_alive(), "must keep running while the window is open")
        sock.close()
        thread.join(timeout=6)
        self.assertFalse(thread.is_alive(), "must stop after the window closes")

    def test_reload_within_grace_keeps_running(self):
        server, thread = self.start(grace=2.0)
        first = self.open_stream(server)
        first.close()
        time.sleep(0.4)
        second = self.open_stream(server)
        time.sleep(2.6)
        self.assertTrue(thread.is_alive())
        second.close()
        thread.join(timeout=6)
        self.assertFalse(thread.is_alive())

    def test_stream_requires_secret(self):
        server, _ = self.start(grace=0.5)
        request = urllib.request.Request(f"http://127.0.0.1:{server.port}/api/events")
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(request, timeout=5)
        self.assertEqual(caught.exception.code, 403)
        server.stop()


class DemoTests(unittest.TestCase):
    def test_extended_demo_builds_from_bundled_fictional_files(self):
        from demo_ui import create_ui_demo
        root = Path(tempfile.mkdtemp(prefix="ea-demo-"))
        self.addCleanup(shutil.rmtree, root, True)
        archive = create_ui_demo(root / "demo", extended=True)
        self.assertEqual(archive.counts(), {"classified": 20, "unclassified": 5, "ignored": 0})
        cards = archive.list_cards()
        self.assertTrue(all(Path(a["path"]).is_file() for c in cards for a in c["attachments"]))
        self.assertEqual([c["title"] for c in archive.list_cards("ACK")], ["序列通訊學習筆記｜虛構"])


class WatchAndBackupTests(unittest.TestCase):
    """Watched folders and backups through the interface. Scans use a fake clock; no waiting."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="ea-watch-"))
        self.addCleanup(shutil.rmtree, self.root, True)
        self.folder = self.root / "Watched Source"
        (self.folder / "Sub").mkdir(parents=True)
        (self.folder / "a_fictional.txt").write_text("one", encoding="utf-8")
        (self.folder / "Sub" / "b_fictional.csv").write_text("x,y\n1,2\n", encoding="utf-8")
        self.session = Session(Archive(self.root / "archive"), persist_location=False, auto_scan=False,
                               opener=lambda p: None, picker=lambda kind, title, initial=None: [])
        self.tick = [1000.0]
        self.session.inbox.clock = lambda: self.tick[0]

    def scan(self):
        self.session.scan_once(); self.tick[0] += 3; return self.session.scan_once()

    def test_relocate_13_watches(self):
        s = self.session
        old = self.root / "ExampleProject"
        for number in range(36, 49):
            folder = old / f"W{number}"
            folder.mkdir(parents=True)
            (folder / "report.txt").write_text(f"fictional {number}")
            s.watch_add({"path": str(folder)})
        self.scan()
        ids = {c["id"] for c in s.archive.list_cards()}
        self.assertEqual(len(ids), 13)
        new = self.root / "Moved"
        old.rename(new)
        self.scan()
        rows = s.watch()["roots"]
        self.assertTrue(all(not r["available"] for r in rows))
        self.assertEqual(len({r["parent"] for r in rows}), 1)
        result = s.watch_relocate({"sources": {r["id"]: r["path"] for r in rows}, "path": str(new)})
        self.assertEqual(result["relinked"], 13)
        self.assertTrue(all(r["available"] for r in result["roots"]))
        self.scan()
        self.assertEqual(ids, {c["id"] for c in s.archive.list_cards()})

    def test_deleted_watched_files_come_back_by_folder_all_or_on_request(self):
        s = self.session
        s.watch_add({"path": str(self.folder)}); self.scan()
        items = [{"id": c["id"], "revision": c["revision"]} for c in s.archive.list_cards()]
        self.assertEqual(s.cards_batch({"items": items, "delete": True})["done"], 2)
        self.scan()
        self.assertEqual(s.archive.counts()["unclassified"], 0)                   # skipped from now on
        self.assertEqual(len(s.watch()["suppressed"]), 2)
        self.assertEqual(s.watch_preview({"path": str(self.folder)})["preview"]["suppressed"], 2)
        self.assertEqual(s.watch_preview({"path": str(self.folder / "Sub")})["preview"]["suppressed"], 1)
        self.assertEqual(s.watch_restore({"folder": str(self.folder / "Sub")})["restored"], 1)
        self.scan()
        self.assertEqual(s.archive.counts()["unclassified"], 1)
        self.assertEqual(s.watch_restore({"all": True})["restored"], 1)
        self.scan()
        self.assertEqual(s.archive.counts()["unclassified"], 2)
        # deleting with forget=false lets the files come straight back
        items = [{"id": c["id"], "revision": c["revision"]} for c in s.archive.list_cards()]
        s.cards_batch({"items": items, "delete": True, "forget": False})
        self.assertEqual(s.watch()["suppressed"], [])
        self.scan()
        self.assertEqual(s.archive.counts()["unclassified"], 2)
        with self.assertRaises(ArchiveError):
            s.watch_restore({})

    def test_add_scan_remove_and_readd_without_duplicates(self):
        preview = self.session.watch_preview({"path": str(self.folder)})["preview"]
        self.assertEqual(preview["count"], 2)
        view = self.session.watch_add({"path": preview["path"]})
        root = view["roots"][0]
        self.assertTrue(root["available"])
        self.assertEqual(Path(root["display"]), self.folder.resolve())
        self.scan()
        self.assertEqual(self.session.archive.counts()["unclassified"], 2)
        view = self.session.watch_remove({"id": root["id"]})
        self.assertEqual(view["roots"], [])
        self.assertEqual(self.session.archive.counts()["unclassified"], 2)     # cards stay
        self.assertTrue((self.folder / "a_fictional.txt").exists())
        self.session.watch_add({"path": str(self.folder)})
        self.scan()
        self.assertEqual(self.session.archive.counts()["unclassified"], 2)     # no duplicates
        with self.assertRaises(Exception) as caught:
            self.session.watch_remove({"id": "nope"})
        self.assertEqual(caught.exception.code, "not_found")

    def test_missing_folder_is_reported_in_plain_words(self):
        self.session.watch_add({"path": str(self.folder)})
        self.folder.rename(self.root / "moved away")
        self.scan()
        root = self.session.watch()["roots"][0]
        self.assertFalse(root["available"])
        self.assertEqual([p["code"] for p in root["problems"]], ["folder_unavailable"])
        self.assertIn("磁碟", root["problems"][0]["zh"])

    def test_backups_are_listed_newest_first(self):
        self.assertEqual(self.session.backups(None)["items"], [])
        first = self.session.backup(None)
        names = [first["path"]]
        import time as _time
        _time.sleep(1.1)
        names.append(self.session.backup(None)["path"])
        listed = self.session.backups(None)
        self.assertEqual(listed["count"], 2)
        self.assertEqual([i["name"] for i in listed["items"]], [Path(n).name for n in reversed(names)])
        self.assertIn("+", listed["items"][0]["at"][-6:])            # carries the local time zone

    def test_startup_error_has_readable_text(self):
        session = Session(None, startup_error={"code": "missing_archive", "path": "X"}, auto_scan=False)
        error = session.overview()["startup_error"]
        self.assertEqual((error["code"], error["path"]), ("missing_archive", "X"))
        self.assertTrue(error["zh"] and error["en"])
