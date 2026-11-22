"""Saved copies and versions (schema 4). Fictional files only."""
import hashlib
import os
from pathlib import Path
import sqlite3
import stat
import tempfile
import time
import unittest
from contextlib import closing

from ea_stage_a.inbox import Inbox
from ea_stage_a.store import Archive, ArchiveError
from ea_stage_a.vault import Vault
from ea_stage_a import vault as vault_mod
from ea_stage_a import fullbackup
from ea_web.server import Session
from tests.legacy_schema import build_v3


def bump(path, text):
    """Rewrite a file and make sure its modification time moves, even on coarse clocks."""
    st = os.stat(path)
    Path(path).write_text(text, encoding="utf-8")
    os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns + 2_000_000_000))


class VaultTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="ea_vault_")
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.archive = Archive(self.dir / "archive")
        self.vault = Vault(self.archive)
        self.src = self.dir / "src"
        self.src.mkdir()
        self.file = self.src / "plan.txt"
        self.file.write_text("version one", encoding="utf-8")
        self.card = self.archive.save({"title": "Plan", "attachments": [{"path": str(self.file)}]})

    def versions(self):
        return self.archive.versions_for([str(self.file)])[str(self.file)]

    def test_nothing_is_copied_until_keep_is_on(self):
        self.assertEqual(self.vault.keep_pass()["checked"], 0)
        self.assertFalse(self.vault.dir.exists())
        self.assertFalse(self.archive.get(self.card["id"])["keep_copies"])

    def test_versions_follow_changes_and_content_is_stored_once(self):
        self.archive.set_keep(self.card["id"], True)
        r = self.vault.keep_pass()
        self.assertEqual((r["stored"], r["versions"]), (1, 1))
        self.assertEqual(self.vault.keep_pass()["versions"], 0)           # unchanged: nothing new
        bump(self.file, "version two")
        self.assertEqual(self.vault.keep_pass()["versions"], 1)
        v = self.versions()
        self.assertEqual(len(v), 2)
        self.assertEqual(self.vault.blob(v[0]["sha256"]).read_text(encoding="utf-8"), "version two")
        self.assertEqual(self.vault.blob(v[1]["sha256"]).read_text(encoding="utf-8"), "version one")
        # A second card linking an identical file adds a version record but no new copy.
        twin = self.src / "copy.txt"
        twin.write_text("version two", encoding="utf-8")
        other = self.archive.save({"title": "Twin", "attachments": [{"path": str(twin)}]})
        self.archive.set_keep(other["id"], True)
        r = self.vault.keep_pass()
        self.assertEqual((r["stored"], r["versions"]), (0, 1))
        self.assertEqual(self.vault.status()["files"], 2)
        self.assertEqual(self.file.read_text(encoding="utf-8"), "version two")   # original untouched

    def test_versions_survive_editing_merging_and_keep_off(self):
        self.archive.set_keep(self.card["id"], True)
        self.vault.keep_pass()
        card = self.archive.get(self.card["id"])
        card = self.archive.save({"title": "Plan v2", "attachments": [{"id": card["attachments"][0]["id"]}]}, card["id"], card["revision"])
        self.archive.set_keep(card["id"], False)
        self.assertEqual(len(self.versions()), 1)
        bump(self.file, "changed while off")
        self.assertEqual(self.vault.keep_pass()["checked"], 0)
        self.assertEqual(len(self.versions()), 1)

    def test_original_gone_copy_still_opens_read_only_and_exports(self):
        self.archive.set_keep(self.card["id"], True)
        self.vault.keep_pass()
        sha = self.versions()[0]["sha256"]
        self.file.unlink()
        copy = self.vault.temp_copy(sha, "plan.txt")
        self.assertEqual(copy.read_text(encoding="utf-8"), "version one")
        self.assertFalse(os.stat(copy).st_mode & stat.S_IWRITE)
        out = self.dir / "out"
        out.mkdir()
        (out / "plan.txt").write_text("someone else's file", encoding="utf-8")
        exported = self.vault.export(sha, "plan.txt", out)
        self.assertEqual(exported.name, "plan (2).txt")
        self.assertEqual((out / "plan.txt").read_text(encoding="utf-8"), "someone else's file")
        for bad in ("../../etc", "0" * 64):
            with self.assertRaises(ArchiveError):
                self.vault.temp_copy(bad, "x.txt")

    def test_large_and_changing_files_are_left_alone(self):
        self.archive.set_keep(self.card["id"], True)
        old = vault_mod.MAX_KEEP_BYTES
        vault_mod.MAX_KEEP_BYTES = 3
        try:
            self.assertEqual(self.vault.keep_pass()["too_large"], 1)
        finally:
            vault_mod.MAX_KEEP_BYTES = old
        self.assertEqual(self.versions(), [])
        self.assertEqual(list(self.vault.dir.glob(".incoming-*")), [])

    def test_clean_removes_only_unreachable_copies(self):
        self.archive.set_keep(self.card["id"], True)
        self.vault.keep_pass()
        keep_sha = self.versions()[0]["sha256"]
        gone = self.src / "gone.txt"
        gone.write_text("short lived", encoding="utf-8")
        tmp = self.archive.save({"title": "Tmp", "attachments": [{"path": str(gone)}]})
        self.archive.set_keep(tmp["id"], True)
        self.vault.keep_pass()
        self.assertEqual(self.vault.status()["files"], 2)
        tmp = self.archive.get(tmp["id"])
        self.archive.delete(tmp["id"], tmp["revision"])
        self.assertEqual(self.vault.clean(), (0, 0))
        restored = self.archive.trash_restore(tmp["id"])
        version = self.vault.saved_version(restored["attachments"][0])
        self.assertEqual(self.vault.blob(version["sha256"]).read_bytes(), b"short lived")
        self.archive.delete(restored["id"], restored["revision"])
        self.archive.trash_forget(restored["id"])
        removed, freed = self.vault.clean()
        self.assertEqual((removed, freed), (1, len("short lived")))
        self.assertTrue(self.vault.has(keep_sha))

    def test_full_backup_carries_the_copies(self):
        self.archive.set_keep(self.card["id"], True)
        self.vault.keep_pass()
        r = fullbackup.create(self.archive, self.dir, "test")
        self.assertEqual(r["vault_files"], 1)
        folder, _ = fullbackup.restore(r["path"], self.dir / "Data")
        restored = Archive(folder)
        sha = restored.versions_for([str(self.file)])[str(self.file)][0]["sha256"]
        self.assertTrue(Vault(restored).has(sha))


class UpgradeTests(unittest.TestCase):
    def test_v3_upgrade_adds_copies_and_keeps_everything(self):
        with tempfile.TemporaryDirectory(prefix="ea_v3_") as tmp:
            directory = build_v3(Path(tmp) / "v3")
            with self.assertRaises(ArchiveError) as e:
                Archive(directory)
            self.assertEqual(e.exception.code, "upgrade_required")
            a = Archive(directory, allow_upgrade=True)
            c1 = a.get("c1")
            self.assertEqual((c1["title"], c1["categories"], c1["tags"][0]["name"], c1["revision"], c1["keep_copies"]),
                             ("Synthetic sweep", ["Lab log"], "Thermal", 4, 0))
            self.assertEqual(a.get("c2")["organize_state"], "unclassified")
            self.assertEqual(len(Inbox(a).roots()), 1)
            self.assertTrue(a.upgrade_backup.is_file())
            with closing(sqlite3.connect(directory / "workwall.sqlite3")) as db:
                self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 4)
            a.set_keep("c1", True)


class KeepApiTests(unittest.TestCase):
    def test_session_flow_and_folder_default(self):
        with tempfile.TemporaryDirectory(prefix="ea_keep_web_") as tmp:
            tmp = Path(tmp)
            archive = Archive(tmp / "archive")
            f = tmp / "spec.txt"
            f.write_text("rev A", encoding="utf-8")
            card = archive.save({"title": "Spec", "attachments": [{"path": str(f)}]})
            opened = []
            s = Session(archive, persist_location=False, auto_scan=False, renderer=None, opener=opened.append,
                        picker=lambda kind, title, initial=None: [str(tmp)])
            try:
                view = s.card_keep({"id": card["id"], "keep": True})["card"]
                self.assertTrue(view["keep"])
                s.keep_once()
                view = s.card({"id": card["id"]})["card"]
                att = view["attachments"][0]
                self.assertEqual((len(att["versions"]), att["present"]), (1, True))
                sha = att["versions"][0]["sha256"]
                s.version_open({"sha": sha, "name": "spec.txt"})
                self.assertEqual(Path(opened[0]).read_text(encoding="utf-8"), "rev A")
                with self.assertRaises(ArchiveError):
                    s.version_open({"sha": sha, "name": "run.bat"})
                saved = s.version_save({"sha": sha, "name": "spec.txt"})
                self.assertEqual(Path(saved["path"]).parent, tmp)
                status = s.vault_status()
                self.assertEqual((status["files"], status["kept_files"]), (1, 1))
                f.unlink()
                self.assertFalse(s.card({"id": card["id"]})["card"]["attachments"][0]["present"])
                # New files from a folder set to keep copies get the flag.
                watched = tmp / "watched"
                watched.mkdir()
                inbox = s.inbox
                inbox.add_root(watched)
                root = inbox.roots()[0]
                s.watch_defaults({"id": root["id"], "categories": [], "keep": True})
                self.assertTrue(inbox.defaults(root["id"])["keep"])
                (watched / "new.txt").write_text("fresh", encoding="utf-8")
                tick = [10.0]
                inbox.clock = lambda: tick[0]
                inbox.scan(); tick[0] += 3; inbox.scan()
                new = [c for c in archive.list_cards(state="unclassified") if c["title"] == "new.txt"][0]
                self.assertTrue(archive.get(new["id"])["keep_copies"])
            finally:
                s.close()


if __name__ == "__main__":
    unittest.main()
