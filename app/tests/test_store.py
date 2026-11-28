"""Only synthetic, temporary data. No user fixtures or network."""
import copy
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from ea_stage_a import native
from ea_stage_a.store import Archive, ArchiveError, APPLICATION_ID, DB_NAME, fingerprint

ROOT = Path(__file__).resolve().parents[1]


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="ea_synthetic_")
        self.addCleanup(self.temp.cleanup)
        # Keep strong references: GC and Linux unlink semantics must not hide leaks.
        self.connections = []
        real_connect = sqlite3.connect

        def tracked_connect(*args, **kwargs):
            connection = real_connect(*args, **kwargs)
            self.connections.append(connection)
            return connection

        tracker = patch("sqlite3.connect", side_effect=tracked_connect)
        tracker.start()
        self.addCleanup(tracker.stop)
        self.addCleanup(self.assert_connections_closed)
        self.base = Path(self.temp.name)
        self.source = self.base / "虛構 資料 & notes.txt"
        self.source.write_text("Synthetic source. ACK startup.\n", encoding="utf-8")
        self.archive = Archive(self.base / "data")

    def assert_connections_closed(self):
        leaked = 0
        for connection in self.connections:
            try:
                connection.execute("SELECT 1").close()
            except sqlite3.ProgrammingError:
                continue  # A closed connection rejects all operations.
            else:
                leaked += 1
            finally:
                connection.close()
        self.assertEqual(leaked, 0, f"{leaked} SQLite connection(s) not explicitly closed")

    def card(self, **kwargs):
        data = {"attachments": [{"path": str(self.source)}]}
        data.update(kwargs)
        return self.archive.save(data)

    def code(self, code, fn):
        with self.assertRaises(ArchiveError) as cm:
            fn()
        self.assertEqual(cm.exception.code, code)
        return cm.exception

    def test_file_only_defaults_name_no_metadata_required(self):
        card = self.card()
        self.assertEqual(card["title"], self.source.name)
        self.assertEqual(card["summary"], "")
        self.assertEqual(card["notes"], "")
        self.assertEqual(card["tags"], [])
        self.assertIsNone(card["content_date"])

    def test_optional_text_and_tag_only_cards(self):
        for field in ("title", "summary", "notes"):
            with self.subTest(field=field):
                card = self.archive.save({field: "完全虛構的單欄筆記"})
                self.assertEqual(card["attachments"], [])
        card = self.archive.save({"tags": [{"name": "同事甲"}]})
        self.assertEqual(card["title"], "同事甲")

    def test_blank_and_date_only_rejected(self):
        for data in ({}, {"notes": " \n\t"}, {"content_date": "2026-01-01"}):
            self.code("empty_card", lambda: self.archive.save(data))
        self.assertEqual(self.archive.list_cards(), [])

    def test_multi_attachment_and_selection_dedup(self):
        second = self.base / "synthetic.csv"
        second.write_text("sample,value\nA,7\n", encoding="utf-8")
        card = self.card(attachments=[{"path": str(self.source)}, {"path": str(second)}, {"path": str(self.source)}])
        self.assertEqual(len(card["attachments"]), 2)

    def test_persistence_after_new_archive_instance(self):
        original = self.card(notes="remember me", tags=[{"name": "同事甲", "group": "來源人物"}])
        self.archive.set_setting("language", "en")
        reopened = Archive(self.base / "data")
        self.assertEqual(reopened.get(original["id"]), original)
        self.assertEqual(reopened.setting("language"), "en")
        self.assertEqual(reopened.remembered_tags()[0]["name"], "同事甲")

    def test_separate_process_restart(self):
        program = """
from ea_stage_a.store import Archive
import json,sys
a=Archive(sys.argv[1])
if sys.argv[2]=='create':
 c=a.save({'notes':'Synthetic process restart','tags':[{'name':'persistent'}]})
 print(c['id'])
else:
 print(json.dumps(a.get(sys.argv[2]),ensure_ascii=False))
"""
        directory = str(self.base / "process-db")
        created = subprocess.run([sys.executable, "-c", program, directory, "create"], cwd=ROOT,
                                 capture_output=True, text=True, check=True).stdout.strip()
        loaded = subprocess.run([sys.executable, "-c", program, directory, created], cwd=ROOT,
                                capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(loaded.stdout)["notes"], "Synthetic process restart")

    def test_edit_does_not_change_other_card(self):
        one = self.card(notes="first")
        two = self.card(notes="second")
        edited = self.archive.save({"title": "renamed", "attachments": [{"id": one["attachments"][0]["id"]}]}, one["id"], one["revision"])
        self.assertEqual(edited["revision"], 2)
        self.assertEqual(self.archive.get(two["id"]), two)

    def test_missing_attachment_does_not_block_metadata_edit(self):
        card = self.card()
        self.source.rename(self.base / "moved.txt")
        changed = self.archive.save({"notes": "metadata edit", "attachments": [{"id": card["attachments"][0]["id"]}]}, card["id"], card["revision"])
        self.assertEqual(changed["notes"], "metadata edit")
        self.assertEqual(self.archive.check_attachment(card["id"], card["attachments"][0]["id"])["state"], "missing")

    def test_open_three_times_edit_delete_no_copies_or_source_changes(self):
        before = fingerprint(self.source)
        card = self.card()
        files_before = {str(p.relative_to(self.base)) for p in self.base.rglob("*") if p.is_file()}
        calls = []
        for _ in range(3):
            native.open_attachment(self.archive, card["id"], card["attachments"][0]["id"], opener=calls.append)
        self.assertEqual(calls, [self.source] * 3)
        edited = self.archive.save({"tags": [{"name": "synthetic"}], "attachments": [{"id": card["attachments"][0]["id"]}]}, card["id"], card["revision"])
        self.archive.delete(card["id"], edited["revision"])
        self.assertEqual(before, fingerprint(self.source))
        files_after = {str(p.relative_to(self.base)) for p in self.base.rglob("*") if p.is_file()}
        self.assertEqual(files_before, files_after)
        self.assertEqual(self.archive.list_cards(), [])

    def test_delete_one_card_preserves_shared_source_and_other_card(self):
        one, two = self.card(), self.card()
        self.archive.delete(one["id"], one["revision"])
        self.assertEqual(self.archive.get(two["id"]), two)
        self.assertTrue(self.source.exists())

    def test_tags_survive_card_delete_and_duplicates_collapse(self):
        c = self.card(tags=[{"name": " Colleague A ", "group": " Person "}, {"name": "colleague a", "group": "person"}, {"name": "temporary"}])
        self.assertEqual(len(c["tags"]), 2)
        self.archive.delete(c["id"], c["revision"])
        # Every tag that was used stays in the vocabulary until removed in tag management.
        self.assertEqual(self.archive.remembered_tags(), [{"name": "Colleague A", "group": "Person"}, {"name": "temporary", "group": "自訂"}])

    def test_source_missing_blocks_open_and_can_relocate(self):
        c = self.card()
        aid = c["attachments"][0]["id"]
        moved = self.base / "new location.txt"
        self.source.rename(moved)
        calls = []
        self.code("missing", lambda: native.open_attachment(self.archive, c["id"], aid, opener=calls.append))
        self.assertEqual(calls, [])
        self.archive.relocate(c["id"], aid, moved, c["revision"])
        native.open_attachment(self.archive, c["id"], aid, opener=calls.append)
        self.assertEqual(calls, [moved])

    def test_changed_source_requires_confirmation_without_rewriting_notes(self):
        c = self.card(notes="Original note")
        aid = c["attachments"][0]["id"]
        self.source.write_text("Changed synthetic source", encoding="utf-8")
        self.assertEqual(self.archive.check_attachment(c["id"], aid)["state"], "changed")
        calls = []
        error = self.code("source_changed", lambda: native.open_attachment(self.archive, c["id"], aid, opener=calls.append))
        self.assertEqual(calls, [])
        native.open_attachment(self.archive, c["id"], aid, confirmed_hash=error.info["sha256"], opener=calls.append)
        self.assertEqual(len(calls), 1)
        self.assertEqual(self.archive.get(c["id"])["notes"], "Original note")
        self.assertEqual(self.archive.check_attachment(c["id"], aid)["state"], "changed")

    def test_relocate_different_same_name_requires_current_hash_confirmation(self):
        c = self.card()
        aid = c["attachments"][0]["id"]
        other = self.base / "other"
        other.mkdir()
        candidate = other / self.source.name
        candidate.write_text("Different", encoding="utf-8")
        error = self.code("different_content", lambda: self.archive.relocate(c["id"], aid, candidate, c["revision"]))
        self.assertEqual(self.archive.get(c["id"]), c)
        candidate.write_text("Changed again", encoding="utf-8")
        self.code("different_content", lambda: self.archive.relocate(c["id"], aid, candidate, c["revision"], error.info["sha256"]))
        self.archive.relocate(c["id"], aid, candidate, c["revision"], fingerprint(candidate)["sha256"])
        self.assertTrue(self.source.exists())
        self.assertEqual(self.archive.check_attachment(c["id"], aid)["state"], "ok")

    def test_relocate_conflict_and_existing_link(self):
        second = self.base / "second.txt"
        second.write_bytes(self.source.read_bytes())
        c = self.card(attachments=[{"path": str(self.source)}, {"path": str(second)}])
        aid = c["attachments"][0]["id"]
        self.code("already_linked", lambda: self.archive.relocate(c["id"], aid, second, c["revision"]))
        self.code("conflict", lambda: self.archive.relocate(c["id"], aid, self.source, 0))

    def test_stale_save_and_delete_never_overwrite(self):
        c = self.card()
        updated = self.archive.save({"notes": "new"}, c["id"], c["revision"])
        self.code("conflict", lambda: self.archive.save({"notes": "stale"}, c["id"], c["revision"]))
        self.code("conflict", lambda: self.archive.delete(c["id"], c["revision"]))
        self.assertEqual(self.archive.get(c["id"]), updated)

    def test_transaction_failure_rolls_back_card_attachments_and_tags(self):
        c = self.card(notes="before")
        with closing(sqlite3.connect(self.archive.path)) as db, db:
            db.execute("CREATE TRIGGER fail_attach BEFORE INSERT ON attachments BEGIN SELECT RAISE(ABORT,'synthetic failure'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.archive.save({"notes": "after", "tags": [{"name": "not committed"}], "attachments": [{"id": c["attachments"][0]["id"]}]}, c["id"], c["revision"])
        self.assertEqual(self.archive.get(c["id"]), c)
        self.assertEqual(self.archive.remembered_tags(), [])

    def test_reject_foreign_attachment_id(self):
        c1, c2 = self.card(), self.card()
        self.code("invalid_attachments", lambda: self.archive.save({"attachments": [{"id": c1["attachments"][0]["id"]}]}, c2["id"], c2["revision"]))

    def test_search_metadata_notes_tags_and_filename_but_not_source_text(self):
        c = self.card(title="Thermal review", summary="Fixture comparison", notes="中文接線筆記", tags=[{"name": "Colleague A", "group": "Person"}])
        for q in ("thermal", "fixture", "接線", "colleague", "notes.txt"):
            self.assertEqual(self.archive.list_cards(q)[0]["id"], c["id"])
        self.assertEqual(self.archive.list_cards("ACK"), [])  # Document extraction is Stage B.
        self.assertEqual(self.archive.list_cards("不存在的搜尋詞"), [])

    def test_short_word_and_number_false_positive_regression(self):
        a = self.archive.save({"notes": "Feedback divider 61046 R61 0.616172"})
        b = self.archive.save({"notes": "ACK result 61"})
        for q in ("ACK", "61"):
            self.assertEqual([c["id"] for c in self.archive.list_cards(q)], [b["id"]])
        self.assertEqual(self.archive.list_cards("feedback")[0]["id"], a["id"])
        self.assertEqual(len(self.archive.list_cards(" ")), 2)
        self.assertEqual(self.archive.list_cards("***"), [])

    def test_multi_terms_and_explicit_prefix(self):
        a = self.archive.save({"title": "DEMO1234", "notes": "startup voltage drop"})
        self.archive.save({"title": "DEMO9876", "notes": "ripple only"})
        self.assertEqual([c["id"] for c in self.archive.list_cards("demo* drop")], [a["id"]])

    def test_same_name_different_files_stay_distinct(self):
        other = self.base / "other"
        other.mkdir()
        p = other / self.source.name
        p.write_text("Another synthetic source", encoding="utf-8")
        c = self.card(attachments=[{"path": str(self.source)}, {"path": str(p)}])
        self.assertEqual(len(c["attachments"]), 2)
        self.assertNotEqual(c["attachments"][0]["sha256"], c["attachments"][1]["sha256"])

    def test_invalid_dates_and_blank_valid_date(self):
        for d in ("2026-02-30", "2026-2-01", "wrong"):
            self.code("invalid_date", lambda: self.archive.save({"title": "A", "content_date": d}))
        self.assertEqual(self.archive.save({"title": "A", "content_date": "2024-02-29"})["content_date"], "2024-02-29")

    def test_source_and_data_folder_separation(self):
        self.code("internal_attachment", lambda: self.card(attachments=[{"path": str(self.archive.path)}]))
        self.code("data_in_code", lambda: Archive(ROOT / "not-created"))
        self.assertFalse((ROOT / "not-created").exists())

    def test_wrong_database_and_newer_schema_unchanged(self):
        other = self.base / "wrong"
        other.mkdir()
        p = other / DB_NAME
        with closing(sqlite3.connect(p)) as db, db:
            db.execute("CREATE TABLE unrelated(x)")
        before = p.read_bytes()
        self.code("wrong_database", lambda: Archive(other))
        self.assertEqual(p.read_bytes(), before)
        with closing(sqlite3.connect(self.archive.path)) as db, db:
            db.execute("PRAGMA user_version=999")
        before = self.archive.path.read_bytes()
        self.code("schema_version", lambda: Archive(self.archive.directory))
        self.assertEqual(self.archive.path.read_bytes(), before)

    def test_nonempty_folder_not_converted(self):
        folder = self.base / "old_archive"
        folder.mkdir()
        (folder / "old.db").write_bytes(b"Synthetic old archive")
        self.code("not_empty", lambda: Archive(folder))
        self.assertFalse((folder / DB_NAME).exists())

    def test_removed_database_is_not_silently_recreated(self):
        self.archive.path.rename(self.base / "moved-database.sqlite3")
        with self.assertRaises(sqlite3.OperationalError):
            self.archive.list_cards()
        self.assertFalse(self.archive.path.exists())

    def test_corrupted_database_rejected_without_mutation(self):
        p = self.base / "corrupt"
        p.mkdir()
        db = p / DB_NAME
        db.write_bytes(b"Synthetic damaged database")
        self.code("damaged_database", lambda: Archive(p))
        self.assertEqual(db.read_bytes(), b"Synthetic damaged database")

    def test_open_folder_uses_parent_even_if_file_missing(self):
        c = self.card()
        self.source.unlink()  # Test-owned synthetic file only.
        calls = []
        native.open_attachment(self.archive, c["id"], c["attachments"][0]["id"], folder=True, opener=calls.append)
        self.assertEqual(calls, [self.base])

    def test_executable_runs_only_after_confirmation(self):
        f = self.base / "synthetic.cmd"
        f.write_text("REM synthetic, never executed", encoding="utf-8")
        c = self.card(attachments=[{"path": str(f)}])
        att = c["attachments"][0]["id"]
        calls, runs = [], []
        self.code("executable_confirm", lambda: native.open_attachment(self.archive, c["id"], att, opener=calls.append, runner=runs.append))
        self.assertEqual((calls, runs), ([], []))
        f.write_text("REM updated by a patch", encoding="utf-8")      # programs update themselves: no source_changed
        native.open_attachment(self.archive, c["id"], att, opener=calls.append, run=True, runner=runs.append)
        self.assertEqual((calls, runs), ([], [f]))

    def test_windows_run_uses_program_folder_as_working_dir(self):
        f = self.base / "synthetic.exe"
        with patch.object(native.sys, "platform", "win32"), patch.object(native.os, "startfile", create=True) as start, patch.object(native.subprocess, "Popen") as proc:
            native.platform_run(f)
            start.assert_called_once_with(str(f.absolute()), "open", None, str(f.absolute().parent))
            proc.assert_not_called()

    def test_windows_open_adapter_uses_exact_path_without_shell(self):
        with patch.object(native.sys, "platform", "win32"), patch.object(native.os, "startfile", create=True) as start, patch.object(native.subprocess, "Popen") as proc:
            native.platform_open(self.source)
            start.assert_called_once_with(str(self.source))
            proc.assert_not_called()

    def test_native_failure_reported(self):
        with patch.object(native.sys, "platform", "win32"), patch.object(native.os, "startfile", create=True, side_effect=OSError("synthetic failure")):
            self.code("open_failed", lambda: native.platform_open(self.source))

    def test_permission_and_unstable_read_not_silently_successful(self):
        c = self.card()
        aid = c["attachments"][0]["id"]
        with patch("ea_stage_a.store.fingerprint", side_effect=ArchiveError("unreadable")):
            self.assertEqual(self.archive.check_attachment(c["id"], aid)["state"], "unreadable")
        # 1.9.8: a folder is linked as a folder card; something that is neither file nor folder is still refused
        folder = self.card(attachments=[{"path": str(self.base)}])["attachments"][0]
        self.assertTrue(folder["sha256"].startswith("folder:"))
        if os.path.exists("/dev/null"):
            self.code("not_file", lambda: self.card(attachments=[{"path": "/dev/null"}]))


if __name__ == "__main__":
    unittest.main()


class JournalModeTests(unittest.TestCase):
    """WAL on a local disk, the classic journal on a network share; backups are single files (1.9.9)."""

    def setUp(self):
        import tempfile
        self.temp = tempfile.TemporaryDirectory(prefix="ea-journal-")
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)

    def mode(self, path):
        import sqlite3
        from contextlib import closing
        with closing(sqlite3.connect(path)) as con:
            return con.execute("PRAGMA journal_mode").fetchone()[0]

    def test_local_archive_uses_wal_and_backups_do_not(self):
        from ea_stage_a import backups
        from ea_stage_a.content import ContentIndex, INDEX_NAME
        a = Archive(self.base / "data")
        self.assertEqual(self.mode(a.path), "wal")
        ContentIndex(a.directory)
        self.assertEqual(self.mode(a.directory / INDEX_NAME), "wal")
        self.assertEqual(self.mode(backups.snapshot(a.path, self.base / "copy.sqlite3")), "delete")
        Archive(self.base / "data")                                        # reopening keeps it
        self.assertEqual(self.mode(a.path), "wal")

    def test_network_share_falls_back_to_classic_journal(self):
        from unittest.mock import patch
        from ea_stage_a import store
        from ea_stage_a.content import ContentIndex, INDEX_NAME
        a = Archive(self.base / "data")
        self.assertEqual(self.mode(a.path), "wal")
        with patch.object(store, "on_network_drive", lambda p: True):
            b = Archive(self.base / "data")                                # moved onto a share: back to DELETE
            self.assertEqual((b.journal, self.mode(b.path)), ("DELETE", "delete"))
            ContentIndex(b.directory)
            self.assertEqual(self.mode(b.directory / INDEX_NAME), "delete")

    def test_network_paths(self):
        from ea_stage_a.store import on_network_drive
        for p in ("\\\\server\\share\\x", "//server/share", "\\\\?\\UNC\\server\\share"):
            self.assertTrue(on_network_drive(p), p)
        self.assertFalse(on_network_drive("\\\\?\\C:\\Data"))


class CardListingTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="ea-listing-")
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.archive = Archive(self.base / "data")
        self.src = self.base / "src"
        self.src.mkdir()

    def files(self, n, prefix="f"):
        out = []
        for i in range(n):
            p = self.src / f"{prefix}{i:03d}.txt"
            p.write_text(f"fictional {prefix} {i}", encoding="utf-8")
            out.append({"path": str(p)})
        return out

    def test_card_added_between_the_listing_queries_is_not_half_read(self):
        """A scan saving a card while the wall reads its four queries (1.9.9: one read transaction)."""
        self.archive.save({"title": "first", "attachments": self.files(1, "a")})
        added = []
        real = Archive._read_cards

        def racing(con, card_id=None):
            class Con:
                def __init__(self, con):
                    self.con, self.first = con, True
                def execute(self, sql, args=()):
                    rows = self.con.execute(sql, args).fetchall()
                    if self.first and sql.lstrip().startswith("SELECT * FROM cards") and not added:
                        added.append("saving")                     # save() reads cards too: race only once
                        self.archive_save()
                    self.first = False
                    return rows
            c = Con(con)
            c.archive_save = lambda: self.archive.save({"title": "added by a scan", "attachments": self.files(1, "b")})
            return real(c, card_id)
        with patch.object(Archive, "_read_cards", staticmethod(racing)):
            cards = self.archive.list_cards(state=None)
        self.assertTrue(added)
        self.assertEqual([c["title"] for c in cards], ["first"])          # the snapshot from before the save
        self.assertEqual(len(self.archive.list_cards(state=None)), 2)

    def test_one_file_limit_for_saving_and_merging(self):
        from ea_stage_a.store import MAX_CARD_FILES
        self.assertEqual(MAX_CARD_FILES, 300)
        a = self.archive.save({"title": "a", "attachments": self.files(160, "a"), "organize_state": "unclassified"})
        b = self.archive.save({"title": "b", "attachments": self.files(60, "b"), "organize_state": "unclassified"})
        self.archive.merge_cards(a["id"], [(a["id"], a["revision"]), (b["id"], b["revision"])])
        card = self.archive.get(a["id"])
        self.assertEqual(len(card["attachments"]), 220)
        renamed = self.archive.save({"title": "renamed", "attachments": [{"id": x["id"]} for x in card["attachments"]]},
                                    card["id"], card["revision"])
        self.assertEqual((renamed["title"], len(renamed["attachments"])), ("renamed", 220))
        with self.assertRaises(ArchiveError) as e:
            self.archive.save({"title": "too many", "attachments": self.files(301, "c")})
        self.assertEqual(e.exception.code, "invalid_attachments")
