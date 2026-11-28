"""Whole-archive backup and restore, and duplicate detection. Fictional files only."""
from datetime import datetime
import json
import io
from pathlib import Path
import hashlib
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from ea_stage_a import fullbackup
from ea_stage_a.store import Archive, ArchiveError, DB_NAME
from ea_web.server import Session
from tests.ooxml import xlsx


class FullBackupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_full_")
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.archive = Archive(self.dir / "archive")
        src = self.dir / "src"
        src.mkdir()
        (src / "a.txt").write_text("synthetic note", encoding="utf-8")
        self.card = self.archive.save({"title": "Bench 測試", "summary": "Ripple 12 mV", "categories": ["實驗紀錄"],
                                       "tags": [{"name": "TPS-X1", "group": "型號"}], "attachments": [{"path": str(src / "a.txt")}]})
        self.out = self.dir / "out"
        self.out.mkdir()

    def add_vault_blob(self, data=b"saved copy"):
        sha = hashlib.sha256(data).hexdigest()
        p = self.archive.directory / "vault" / sha[:2] / sha
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        return sha

    def test_round_trip_into_a_new_folder(self):
        sha = self.add_vault_blob()
        (self.archive.directory / "content-index.sqlite3").write_bytes(b"derived")
        r = fullbackup.create(self.archive, self.out, "test", now=datetime(2026, 11, 15, 9, 0, 0))
        self.assertTrue(r["path"].endswith("EngineeringArchive-backup-20261115-090000.zip"))
        self.assertEqual((r["cards"], r["vault_files"], r["inside_archive"]), (1, 1, False))
        with zipfile.ZipFile(r["path"]) as z:
            self.assertEqual(sorted(z.namelist()), sorted(["manifest.json", DB_NAME, f"vault/{sha[:2]}/{sha}"]))
        folder, manifest = fullbackup.restore(r["path"], self.dir / "Data", now=datetime(2026, 11, 16, 8, 0, 0))
        self.assertEqual(folder.name, "Restored-20261116-080000")
        restored = Archive(folder)
        card = restored.get(self.card["id"])
        self.assertEqual((card["title"], card["categories"], card["tags"][0]["name"]), ("Bench 測試", ["實驗紀錄"], "TPS-X1"))
        self.assertEqual((folder / "vault" / sha[:2] / sha).read_bytes(), b"saved copy")
        self.assertFalse((folder / "content-index.sqlite3").exists())
        # Restoring again never reuses a folder.
        again, _ = fullbackup.restore(r["path"], self.dir / "Data", now=datetime(2026, 11, 16, 8, 0, 0))
        self.assertEqual(again.name, "Restored-20261116-080000-2")
        self.assertEqual([p.name for p in (self.dir / "Data").iterdir() if p.name.endswith(".part")], [])

    def test_backup_inside_the_archive_is_flagged(self):
        r = fullbackup.create(self.archive, self.archive.directory, "test")
        self.assertTrue(r["inside_archive"])

    def test_restore_preserves_location_and_can_open_the_saved_workbook(self):
        source = self.dir / "src" / "run.xlsx"
        xlsx(source, [("Run", [("C2", "inlineStr", "JuniperProbe 30 mA")])])
        data = source.read_bytes()
        card = self.archive.save({"attachments": [{"path": str(source)}]})
        self.archive.set_keep(card["id"], True)
        session = Session(self.archive, persist_location=False, auto_scan=False, renderer=None)
        self.addCleanup(session.close)
        self.assertEqual(session.keep_once()["versions"], 1)
        info = fullbackup.create(self.archive, self.out, "test")
        moved = source.rename(self.dir / "moved.xlsx")
        folder, _ = fullbackup.restore(info["path"], self.dir / "new-library")
        opened = []
        restored = Session(Archive(folder), persist_location=False, auto_scan=False, renderer=None, opener=opened.append)
        self.addCleanup(restored.close)
        restored.index_once()
        hit, = restored.cards({"q": "JuniperProbe 30mA"})["cards"]
        self.assertEqual(hit["id"], card["id"])
        args = {"card": card["id"], "att": card["attachments"][0]["id"]}
        found = restored.find_in_file({**args, "q": "30mA"})
        loc = found["hits"][0]["loc"]
        self.assertEqual((loc["sheet"], loc["cell"]), ("Run", "C2"))
        self.assertEqual(restored.hits({"id": card["id"], "q": "30mA"})["files"][0]["hits"][0]["copy_sha"], found["copy_sha"])
        with patch("ea_stage_a.vault.tempfile.gettempdir", return_value=str(self.dir)):
            result = restored.attachment_open({**args, "copy_sha": found["copy_sha"]})
            self.assertEqual(result["copy_sha"], found["copy_sha"])
            self.assertEqual((opened[0].name, opened[0].read_bytes()), ("run.xlsx", data))
            self.assertEqual(restored.attachment_open(args)["path"], result["path"])
        self.assertEqual(moved.read_bytes(), data)

    def test_dropped_links_in_the_backup_share_identical_bytes(self):
        session = Session(self.archive, persist_location=False, auto_scan=False, renderer=None)
        self.addCleanup(session.close)
        payload = b"Fictional DogwoodLog"
        paths = [session.drop_upload(io.BytesIO(payload), len(payload), name)["path"] for name in ("a.txt", "b.txt")]
        copies = self.archive.save({"attachments": [{"path": path} for path in paths]})
        info = fullbackup.create(self.archive, self.out, "test")
        self.assertEqual((info["dropped_files"], info["vault_files"]), (2, 1))
        self.assertEqual(session.vault.status()["files"], 0)
        Path(paths[0]).parent.rename(self.dir / "moved-drops")
        folder, _ = fullbackup.restore(info["path"], self.dir / "new-library")
        restored = Session(Archive(folder), persist_location=False, auto_scan=False, renderer=None)
        self.addCleanup(restored.close)
        restored.index_once()
        hit, = restored.cards({"q": "DogwoodLog"})["cards"]
        self.assertEqual(hit["id"], copies["id"])
        detail = restored.card({"id": copies["id"]})["card"]
        self.assertTrue(all(v["saved_copy"] and not v["present"] for v in detail["attachments"]))
        self.assertEqual(len({a["saved_copy"]["sha256"] for a in detail["attachments"]}), 1)
        self.assertIsNone(restored.card({"id": self.card["id"]})["card"]["attachments"][0]["saved_copy"])

    def register(self, sha, path="C:/fictional/report.xlsx"):
        import sqlite3
        from contextlib import closing
        with closing(sqlite3.connect(self.archive.path)) as con, con:
            con.execute("INSERT INTO file_versions VALUES (?,?,?,?,?,?)", (path.lower(), path, sha, 1, 1, "2026-01-01T00:00:00+00:00"))

    def test_saved_copy_gone_from_the_vault_is_reported_not_passed(self):
        kept = self.add_vault_blob(b"kept copy")
        self.register(kept, "C:/fictional/kept.xlsx")
        self.register("ab" * 32, "C:/fictional/lost.xlsx")                 # listed, file no longer there
        r = fullbackup.create(self.archive, self.out, "test")
        self.assertEqual((r["vault_files"], r["vault_missing"], r["vault_missing_files"]), (1, 1, ["C:/fictional/lost.xlsx"]))
        self.assertEqual(fullbackup.check(r["path"])["vault_missing"], 1)
        folder, _ = fullbackup.restore(r["path"], self.dir / "Data")      # said up front: still restorable
        self.assertTrue((folder / "vault" / kept[:2] / kept).is_file())

    def test_zip_missing_a_promised_copy_fails_the_check(self):
        sha = self.add_vault_blob()
        self.register(sha)
        good = Path(fullbackup.create(self.archive, self.out, "test")["path"])
        cut = self.dir / "cut.zip"
        with zipfile.ZipFile(good) as src, zipfile.ZipFile(cut, "w") as z:
            for n in src.namelist():
                if not n.startswith("vault/"):
                    z.writestr(n, src.read(n))
        with self.assertRaises(ArchiveError) as e:
            fullbackup.check(cut)
        self.assertEqual(e.exception.code, "backup_invalid")
        # An older backup without the list: the database's own list still catches it on restore.
        old = self.dir / "old.zip"
        with zipfile.ZipFile(cut) as src, zipfile.ZipFile(old, "w") as z:
            m = json.loads(src.read("manifest.json"))
            for k in ("vault_sha256", "vault_missing", "vault_missing_files"):
                m.pop(k)
            m["vault_files"] = 0
            z.writestr("manifest.json", json.dumps(m)); z.writestr(DB_NAME, src.read(DB_NAME))
        with self.assertRaises(ArchiveError):
            fullbackup.restore(old, self.dir / "Data")
        self.assertEqual([p for p in (self.dir / "Data").iterdir()] if (self.dir / "Data").exists() else [], [])

    def test_damaged_or_foreign_zips_are_refused_and_leave_nothing(self):
        r = fullbackup.create(self.archive, self.out, "test")
        good = Path(r["path"])
        cases = {}
        cases["not_zip"] = self.dir / "x.zip"; cases["not_zip"].write_bytes(b"hello")
        cases["foreign"] = self.dir / "f.zip"
        with zipfile.ZipFile(cases["foreign"], "w") as z:
            z.writestr("manifest.json", json.dumps({"format": "other"})); z.writestr(DB_NAME, b"x")
        cases["traversal"] = self.dir / "t.zip"
        with zipfile.ZipFile(good) as src, zipfile.ZipFile(cases["traversal"], "w") as z:
            for n in src.namelist():
                z.writestr(n, src.read(n))
            z.writestr("../evil.txt", b"x")
        cases["swapped_db"] = self.dir / "s.zip"
        with zipfile.ZipFile(good) as src, zipfile.ZipFile(cases["swapped_db"], "w") as z:
            z.writestr("manifest.json", src.read("manifest.json")); z.writestr(DB_NAME, b"tampered")
        cases["newer"] = self.dir / "n.zip"
        with zipfile.ZipFile(good) as src, zipfile.ZipFile(cases["newer"], "w") as z:
            m = json.loads(src.read("manifest.json")); m["schema"] = 99
            z.writestr("manifest.json", json.dumps(m)); z.writestr(DB_NAME, src.read(DB_NAME))
        data = self.dir / "Data"
        for name, path in cases.items():
            with self.assertRaises(ArchiveError, msg=name) as e:
                fullbackup.restore(path, data)
            self.assertIn(e.exception.code, ("backup_invalid", "backup_newer"), name)
        self.assertFalse((self.dir / "evil.txt").exists())
        self.assertEqual(list(data.iterdir()) if data.exists() else [], [])

    def test_damaged_saved_copy_is_detected(self):
        sha = self.add_vault_blob()
        r = fullbackup.create(self.archive, self.out, "test")
        bad = self.dir / "bad.zip"
        with zipfile.ZipFile(r["path"]) as src, zipfile.ZipFile(bad, "w") as z:
            for n in src.namelist():
                z.writestr(n, b"changed" if n.startswith("vault/") else src.read(n))
        with self.assertRaises(ArchiveError):
            fullbackup.restore(bad, self.dir / "Data")
        self.assertEqual(list((self.dir / "Data").iterdir()), [])

    def test_missing_destination(self):
        with self.assertRaises(ArchiveError) as e:
            fullbackup.create(self.archive, self.dir / "nope", "test")
        self.assertEqual(e.exception.code, "folder_unavailable")


class DuplicateTests(unittest.TestCase):
    def test_same_content_in_two_cards(self):
        with tempfile.TemporaryDirectory(prefix="ea_dup_") as tmp:
            tmp = Path(tmp)
            archive = Archive(tmp / "archive")
            for name in ("one", "two"):
                (tmp / name).mkdir()
                (tmp / name / "report.txt").write_text("identical synthetic text", encoding="utf-8")
            (tmp / "other.txt").write_text("different", encoding="utf-8")
            a = archive.save({"title": "A", "attachments": [{"path": str(tmp / "one" / "report.txt")}]})
            b = archive.save({"title": "B", "attachments": [{"path": str(tmp / "two" / "report.txt")}, {"path": str(tmp / "other.txt")}]})
            groups = archive.duplicates()
            self.assertEqual(len(groups), 1)
            self.assertEqual({i["card"] for i in groups[0]["items"]}, {a["id"], b["id"]})
            s = Session(archive, persist_location=False, auto_scan=False, renderer=None)
            try:
                d = s.duplicates()
                self.assertEqual((d["count"], d["extra_bytes"]), (1, len("identical synthetic text")))
                view = s.card({"id": a["id"]})["card"]
                self.assertEqual([e["title"] for e in view["attachments"][0]["elsewhere"]], ["B"])
                view = s.card({"id": b["id"]})["card"]
                self.assertEqual([len(x["elsewhere"]) for x in view["attachments"]], [1, 0])
                status = s.fullbackup_create({"dest": str(tmp)})
                self.assertEqual(status["status"]["last"]["cards"], 2)
                checked = s.restore_check({"path": status["path"]})
                self.assertEqual(checked["manifest"]["cards"], 2)
            finally:
                s.close()


if __name__ == "__main__":
    unittest.main()
