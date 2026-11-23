"""Folder cards (1.9.8): a card can link a folder; a watched folder can make one folder card per first-level
subfolder. Only fictional folders and files."""
import os
import shutil
import tempfile
import unittest
from pathlib import Path

from ea_stage_a import inbox as inbox_module
from ea_stage_a.content import ContentIndex
from ea_stage_a.inbox import Inbox
from ea_stage_a.store import Archive, folder_fingerprint, is_folder_attachment, link_fingerprint


class FolderCardTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='ea_foldercards_fictional_')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / 'projects_fictional'
        for name, files in (('alpha_fictional', ['spec_fictional.pdf', 'notes/plan_fictional.txt']),
                            ('beta_fictional', ['board_fictional.xlsx'])):
            for f in files:
                p = self.root / name / f
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text('ENTIRELY FICTIONAL SAMPLE', encoding='utf-8')
        (self.root / 'loose_fictional.txt').write_text('ENTIRELY FICTIONAL SAMPLE', encoding='utf-8')
        self.archive = Archive(self.base / 'data')
        self.tick = 1000.0
        self.inbox = Inbox(self.archive, clock=lambda: self.tick)

    def watch(self, group):
        self.inbox.add_root(self.root)
        root = self.inbox.roots()[0]
        self.inbox.set_defaults(root['id'], [], False, group)
        return root

    def settle(self):
        first = self.inbox.scan()
        self.tick += 3
        second = self.inbox.scan()
        return first, second

    def test_fingerprint_is_names_only(self):
        fp = folder_fingerprint(self.root / 'alpha_fictional')
        self.assertTrue(fp['sha256'].startswith('folder:'))
        self.assertEqual(fp['size'], 2)                          # two files (the subfolder is not counted)
        self.assertEqual(link_fingerprint(self.root / 'alpha_fictional')['sha256'], fp['sha256'])
        (self.root / 'alpha_fictional' / 'new_fictional.txt').write_text('x', encoding='utf-8')
        self.assertNotEqual(folder_fingerprint(self.root / 'alpha_fictional')['sha256'], fp['sha256'])

    def test_each_subfolder_becomes_one_folder_card_and_loose_files_are_ignored(self):
        self.watch('folders')
        _, second = self.settle()
        self.assertEqual(second['added'], 2)
        cards = sorted(self.archive.list_cards(), key=lambda c: c['title'])
        self.assertEqual([c['title'] for c in cards], ['alpha_fictional', 'beta_fictional'])
        for c in cards:
            self.assertEqual(len(c['attachments']), 1)
            self.assertTrue(is_folder_attachment(c['attachments'][0]))
        self.tick += 70
        again = self.inbox.scan()
        self.assertEqual((again['added'], again['updated']), (0, 0))

    def test_new_file_inside_updates_the_card_and_names_are_searchable(self):
        self.watch('folders')
        self.settle()
        (self.root / 'beta_fictional' / 'wiring_fictional.dwg').write_text('x', encoding='utf-8')
        self.tick += 70; self.inbox.scan(); self.tick += 3
        self.assertEqual(self.inbox.scan()['updated'], 1)
        index = ContentIndex(self.archive.directory)
        todo, _ = index.plan(self.archive.all_attachments())
        self.assertEqual(len(todo), 2)
        for a, stamp in todo:
            self.assertEqual(index.index(a, stamp), 'ok')
        self.assertEqual(index.plan(self.archive.all_attachments())[0], [])      # nothing left to read
        hits = index.search(['wiring_fictional'])['wiring_fictional']
        beta = next(c for c in self.archive.list_cards() if c['title'] == 'beta_fictional')
        self.assertEqual(list(hits), [beta['attachments'][0]['id']])
        found = self.archive.list_cards('plan_fictional', content=lambda terms: index.search(terms))
        self.assertEqual([c['title'] for c in found], ['alpha_fictional'])

    def test_deleted_subfolder_card_is_tidied_away_after_the_wait(self):
        self.watch('folders')
        self.settle()
        shutil.rmtree(self.root / 'beta_fictional')
        self.tick += 70; self.inbox.scan()
        self.tick += inbox_module.DELETE_GRACE_SECONDS + 1
        self.assertEqual(self.inbox.scan()['removed'], 1)
        self.assertEqual([c['title'] for c in self.archive.list_cards()], ['alpha_fictional'])

    def test_switching_modes_does_not_trash_the_other_kind(self):
        root = self.watch('file')
        self.settle()
        file_cards = {c['id'] for c in self.archive.list_cards()}
        self.assertEqual(len(file_cards), 4)                      # three files in subfolders + the loose one
        self.inbox.set_defaults(root['id'], [], False, 'folders')
        self.settle()
        self.tick += inbox_module.DELETE_GRACE_SECONDS + 1
        self.assertEqual(self.inbox.scan()['removed'], 0)
        self.tick += inbox_module.DELETE_GRACE_SECONDS + 1
        self.assertEqual(self.inbox.scan()['removed'], 0)
        ids = {c['id'] for c in self.archive.list_cards()}
        self.assertTrue(file_cards <= ids)
        self.assertEqual(len(ids), 6)                             # the file cards stay, two folder cards join

    def test_folder_link_on_a_card_opens_and_checks_as_a_folder(self):
        card = self.archive.save({"title": "Fictional link", "attachments": [{"path": str(self.root / 'alpha_fictional')}]})
        att = card['attachments'][0]
        self.assertTrue(is_folder_attachment(att))
        (self.root / 'alpha_fictional' / 'later_fictional.txt').write_text('x', encoding='utf-8')
        check = self.archive.check_attachment(card['id'], att['id'])
        self.assertEqual(check['state'], 'ok')                    # contents change: never a "changed" question
        self.assertEqual(self.archive.get(card['id'])['attachments'][0]['size'], 3)
        shutil.rmtree(self.root / 'alpha_fictional')
        self.assertEqual(self.archive.check_attachment(card['id'], att['id'])['state'], 'missing')
        self.assertEqual(self.archive.duplicates(), [])
        self.assertEqual(self.archive.kept_attachments(), [])


if __name__ == '__main__':
    unittest.main()
