"""Drag and drop: shortcut drops (real paths) and window drops (found again on disk). Fictional files."""
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
import unittest
import urllib.request
from unittest.mock import patch

from ea_stage_a import intake
from ea_stage_a.store import Archive
from ea_web.server import Session, serve


def sha(data):
    return hashlib.sha256(data).hexdigest()


class IntakeTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_intake_")
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.proj = self.dir / "Projects" / "Buck_v2"
        (self.proj / "raw").mkdir(parents=True)
        (self.proj / "plan.txt").write_bytes(b"synthetic plan")
        (self.proj / "raw" / "run1.csv").write_bytes(b"a,b\n1,2\n")
        (self.proj / "~$plan.docx").write_bytes(b"lock")
        (self.proj / ".hidden").write_bytes(b"x")

    def test_expand_files_folders_and_missing(self):
        r = intake.expand([str(self.proj), str(self.proj / "plan.txt"), str(self.dir / "nope.txt")])
        folder, file = r["items"]
        self.assertEqual((folder["kind"], folder["name"], folder["more"]), ("folder", "Buck_v2", 0))
        self.assertEqual([Path(f).name for f in folder["files"]], ["plan.txt", "run1.csv"])
        self.assertEqual(file["kind"], "file")
        self.assertEqual(r["missing"], [str(self.dir / "nope.txt")])
        with patch.object(intake, "MAX_FOLDER_FILES", 1):
            files, more = intake.folder_files(self.proj, limit=1)
        self.assertEqual((len(files), more), (1, 1))

    def entry(self, path, rel=None, with_hash=True):
        data = Path(path).read_bytes()
        st = os.stat(path)
        return {"name": Path(path).name, "size": len(data), "mtime": st.st_mtime_ns / 1e6,
                "sha256": sha(data) if with_hash else None, "rel": rel or Path(path).name}

    def test_locate_by_hash_name_and_folder(self):
        plan, run = self.proj / "plan.txt", self.proj / "raw" / "run1.csv"
        linked = [{"path": str(run), "name": "run1.csv", "size": 8, "sha256": sha(run.read_bytes())}]
        entries = [self.entry(plan, "Buck_v2/plan.txt"), self.entry(run, "Buck_v2/raw/run1.csv")]
        results, complete = intake.locate(entries, linked, [self.dir / "Projects"])
        self.assertTrue(complete)
        self.assertEqual([(r["how"], Path(r["path"]).name) for r in results], [("found", "plan.txt"), ("linked", "run1.csv")])
        self.assertEqual(intake.folder_of(entries, results), {"Buck_v2": str(self.proj)})

    def test_same_name_different_content_is_not_matched(self):
        elsewhere = self.dir / "elsewhere"
        elsewhere.mkdir()
        (elsewhere / "plan.txt").write_bytes(b"synthetic PLAN")          # same size, other content
        dropped = {"name": "plan.txt", "size": 14, "mtime": 0, "sha256": sha(b"another plan!!"), "rel": "plan.txt"}
        results, _ = intake.locate([dropped], [], [self.dir])
        self.assertEqual(results[0]["how"], "missing")

    def test_identical_copies_are_reported_as_ambiguous(self):
        copy = self.dir / "copy"
        copy.mkdir()
        shutil.copy2(self.proj / "plan.txt", copy / "plan.txt")
        results, _ = intake.locate([self.entry(self.proj / "plan.txt")], [], [self.dir])
        self.assertEqual(results[0]["how"], "ambiguous")
        self.assertEqual(len(results[0]["choices"]), 2)

    def test_large_files_match_on_name_size_and_time(self):
        e = self.entry(self.proj / "plan.txt", with_hash=False)
        results, _ = intake.locate([e], [], [self.dir])
        self.assertEqual(results[0]["how"], "found")
        e["mtime"] -= 60_000
        results, _ = intake.locate([e], [], [self.dir])
        self.assertEqual(results[0]["how"], "missing")

    def test_save_dropped_never_overwrites(self):
        dest = self.dir / "Dropped"
        a = intake.save_dropped(io.BytesIO(b"one"), 3, "note.txt", dest)
        b = intake.save_dropped(io.BytesIO(b"two"), 3, "../note.txt", dest)
        self.assertEqual((a.name, b.name), ("note.txt", "note (2).txt"))
        self.assertEqual(a.read_bytes(), b"one")
        with self.assertRaises(OSError):
            intake.save_dropped(io.BytesIO(b"sh"), 10, "short.txt", dest)
        self.assertEqual(sorted(p.name for p in dest.iterdir()), ["note (2).txt", "note.txt"])


class IntakeApiTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="ea-intake-web-"))
        self.addCleanup(shutil.rmtree, self.root, True)
        self.src = self.root / "src"
        (self.src / "Run_A").mkdir(parents=True)
        (self.src / "Run_A" / "scope.txt").write_bytes(b"synthetic scope")
        (self.src / "Run_A" / "data.csv").write_bytes(b"x,y\n")
        (self.src / "single.txt").write_bytes(b"synthetic single")
        self.archive = Archive(self.root / "Data" / "Archive")
        self.session = Session(self.archive, persist_location=False, auto_scan=False, renderer=None,
                               picker=lambda kind, title, initial=None: [str(self.src / "single.txt")])
        self.server = serve(self.session, auto_exit=False)
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        self.addCleanup(self.session.close)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def call(self, path, body=None, raw=None, kind="application/json"):
        r = urllib.request.Request(f"http://127.0.0.1:{self.server.port}{path}", headers={"Cookie": "ea_t=" + self.server.token})
        if body is not None or raw is not None:
            r.data = raw if raw is not None else json.dumps(body).encode("utf-8")
            r.add_header("Content-Type", kind)
        try:
            with urllib.request.urlopen(r, timeout=20) as resp:
                return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def test_shortcut_drop_is_queued_for_the_window(self):
        status, r = self.call("/api/intake/push", {"paths": [str(self.src / "Run_A"), str(self.src / "single.txt")]})
        self.assertEqual((status, r["queued"]), (200, 2))
        self.assertEqual(self.call("/api/pulse")[1]["intake"], 1)
        status, r = self.call("/api/intake/take", {})
        self.assertEqual([i["kind"] for i in r["items"]], ["folder", "file"])
        self.assertEqual(self.call("/api/pulse")[1]["intake"], 0)
        status, r = self.call("/api/intake/cards", {"items": [{"path": i["path"]} for i in r["items"]]})
        self.assertEqual((r["made"], r["failed"]), (2, []))
        titles = sorted(c["title"] for c in self.archive.list_cards(state="unclassified"))
        self.assertEqual(titles, ["Run_A", "single.txt"])
        run = next(c for c in self.archive.list_cards(state="unclassified") if c["title"] == "Run_A")
        self.assertEqual(len(run["attachments"]), 2)

    def test_window_drop_is_found_through_recent_folders(self):
        self.session.picker("file", "x")                                  # remembers src as a recent folder
        data = (self.src / "single.txt").read_bytes()
        status, r = self.call("/api/drop/locate", {"files": [{"name": "single.txt", "size": len(data), "mtime": 0,
                                                              "sha256": sha(data), "rel": "single.txt"}]})
        self.assertEqual(status, 200, r)
        self.assertEqual(r["results"][0]["how"], "found")
        self.assertEqual(Path(r["drop_folder"]), self.root / "Data" / "Dropped")

    def test_upload_saves_beside_the_archive_and_links(self):
        status, r = self.call("/api/drop/upload?name=" + urllib.request.quote("量測.txt"), raw=b"fictional", kind="application/octet-stream")
        self.assertEqual(status, 200, r)
        saved = Path(r["path"])
        self.assertEqual((saved.parent, saved.read_bytes()), (self.root / "Data" / "Dropped", b"fictional"))
        status, r = self.call("/api/drop/upload?name=x.txt", raw=b"x", kind="application/json")
        self.assertEqual(status, 400)
        status, r = self.call("/api/intake/cards", {"items": [{"path": str(saved)}], "state": "classified"})
        self.assertEqual(r["made"], 1)


if __name__ == "__main__":
    unittest.main()
