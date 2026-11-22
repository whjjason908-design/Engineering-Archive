"""Synthetic integration tests for B2.1 classifications and retrieval."""
import copy
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from ea_stage_a.store import Archive, ArchiveError, fingerprint, normalize_categories


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='ea_catalog_synthetic_')
        self.addCleanup(self.temp.cleanup)
        self.base=Path(self.temp.name)
        self.archive=Archive(self.base/'data')
        self.files=[]
        for name in ('synthetic.pptx','synthetic.xlsx','synthetic.txt'):
            p=self.base/name;p.write_bytes(b'ENTIRELY SYNTHETIC filename-filter fixture')
            self.files.append(p)

    def save(self, **kwargs):
        return self.archive.save({'title':'Synthetic card',**kwargs})

    def ids(self, **filters):
        return {c['id'] for c in self.archive.list_cards(filters=filters)}

    def test_category_only_optional_and_normalized_memory(self):
        c=self.archive.save({'categories':[' Teaching ','ＴＥＡＣＨＩＮＧ','同事分享']})
        self.assertEqual(c['title'],'Teaching')
        self.assertEqual(c['categories'],['Teaching','同事分享'])
        self.assertEqual(Archive(self.base/'data').get(c['id']),c)
        self.archive.delete(c['id'],c['revision'])
        self.assertEqual(self.archive.remembered_categories(),['Teaching','同事分享'])
        self.assertIsNone(self.archive.setting('categories:'+c['id']))

    def test_limits_rejected_without_partial_write_or_memory(self):
        for categories in ('abc',[None],[''],['a'*81],list(map(str,range(31)))):
            with self.subTest(categories=categories),self.assertRaises(ArchiveError):
                self.save(categories=categories)
        self.assertEqual(self.archive.list_cards(),[])
        self.assertEqual(self.archive.remembered_categories(),[])
        self.assertEqual(normalize_categories(['A','a','Ｂ','b']),['A','Ｂ'])

    def test_categories_independent_of_organization_and_preserved_when_omitted(self):
        c=self.save(categories=['Notes'],organize_state='unclassified')
        updated=self.archive.save({'title':'Changed'},c['id'],c['revision'])
        self.assertEqual(updated['organize_state'],'unclassified')
        self.assertEqual(updated['categories'],['Notes'])
        updated=self.archive.set_organize_state(c['id'],'classified',updated['revision'])
        self.assertEqual(updated['categories'],['Notes'])
        cleared=self.archive.save({'title':'Changed','categories':[]},c['id'],updated['revision'])
        self.assertEqual(cleared['categories'],[])
        self.assertEqual(self.archive.remembered_categories(),['Notes'])

    def test_stale_edit_does_not_rewrite_categories_or_remember_new_ones(self):
        c=self.save(categories=['Original'])
        current=self.archive.save({'title':'New','categories':['Current']},c['id'],c['revision'])
        with self.assertRaises(ArchiveError) as e:
            self.archive.save({'title':'Stale','categories':['Wrong']},c['id'],c['revision'])
        self.assertEqual(e.exception.code,'conflict')
        self.assertEqual(self.archive.get(c['id']),current)
        self.assertNotIn('Wrong',self.archive.remembered_categories())

    def test_category_failure_rolls_back_card_links_tags_and_vocabulary(self):
        c=self.save(categories=['Original'],attachments=[{'path':str(self.files[0])}])
        with self.archive._db() as con:
            con.execute("CREATE TRIGGER force_category_failure BEFORE INSERT ON categories WHEN NEW.name_key='reject' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.archive.save({'title':'Changed','categories':['Accept','Reject'],
                'tags':[{'name':'rollback'}],'attachments':[{'path':str(self.files[1])}]},c['id'],c['revision'])
        self.assertEqual(self.archive.get(c['id']),c)
        self.assertEqual(self.archive.remembered_categories(),['Original'])
        self.assertEqual(self.archive.remembered_tags(),[])

    def test_merge_preserves_union_categories_and_purges_old_keys(self):
        a=self.save(categories=['Lab','Shared'],organize_state='unclassified')
        b=self.save(categories=['lab','Tutorial'],organize_state='unclassified')
        c=self.archive.merge_unclassified([(a['id'],a['revision']),(b['id'],b['revision'])])
        self.assertEqual(c['categories'],['Lab','Shared','Tutorial'])
        self.assertEqual(c['organize_state'],'unclassified')
        for x in (a,b):self.assertIsNone(self.archive.setting('categories:'+x['id']))
        self.assertEqual(Archive(self.base/'data').get(c['id']),c)

    def test_search_category_and_exact_facet_or_across_facet_and(self):
        a=self.save(title='Synthetic Alpha',categories=['Lab'],tags=[{'name':'ACK','group':'Protocol'}])
        b=self.save(title='Synthetic Beta',categories=['Teaching'],tags=[{'name':'ACK','group':'Protocol'}])
        self.save(categories=['Feedback'],tags=[{'name':'ACK','group':'Person'}])
        self.save(categories=['Laboratory'])
        self.assertEqual(self.ids(categories=['lab','Teaching'],tags=[{'name':'ACK','group':'Protocol'}]),{a['id'],b['id']})
        self.assertEqual(self.ids(categories=['lab']),{a['id']})
        self.assertEqual(self.archive.list_cards('Teaching')[0]['matches'][0]['field'],'category')
        self.assertEqual({c['id'] for c in self.archive.list_cards('Alpha',filters={'categories':['Lab']})},{a['id']})
        self.assertEqual(self.archive.list_cards('wrongword',filters={'categories':['Lab']}),[])

    def test_no_category_is_one_more_choice_in_the_category_filter(self):
        lab=self.save(categories=['Lab']);tagged=self.save(tags=[{'name':'波形','group':''}]);other=self.save(categories=['Other'])
        self.assertEqual(self.ids(uncategorized=True),{tagged['id']})
        self.assertEqual(self.ids(uncategorized=True,categories=['Lab']),{lab['id'],tagged['id']})
        self.assertEqual(self.ids(uncategorized=True,tags=[{'name':'波形','group':''}]),{tagged['id']})
        self.assertEqual(self.ids(uncategorized=False),{lab['id'],tagged['id'],other['id']})
        with self.assertRaises(ArchiveError):self.archive.list_cards(filters={'uncategorized':'yes'})

    def test_date_bounds_inclusive_undated_excluded_and_content_date_not_created(self):
        a=self.save(content_date='2025-03-01');b=self.save(content_date='2025-03-31')
        self.save(content_date='2025-04-01');self.save()
        self.assertEqual(self.ids(date_from='2025-03-01',date_to='2025-03-31'),{a['id'],b['id']})
        self.assertEqual(self.ids(date_to='2025-03-01'),{a['id']})
        for f in ({'date_from':'2025-02-30'},{'date_to':'2025-3-1'}, {'date_from':'2025-04-01','date_to':'2025-03-01'}, {'kinds':['bad']}, {'sort':'bad'}):
            with self.subTest(f=f),self.assertRaises(ArchiveError):self.archive.list_cards(filters=f)

    def test_document_type_matches_any_attachment_without_reading_source(self):
        a=self.save(attachments=[{'path':str(self.files[0])}])
        b=self.save(attachments=[{'path':str(self.files[0])},{'path':str(self.files[1])}])
        c=self.save()
        self.files[0].unlink()  # Link-based format filtering still works offline.
        with patch('ea_stage_a.store.fingerprint',side_effect=AssertionError('Must not read source')):
            self.assertEqual(self.ids(kinds=['slides']),{a['id'],b['id']})
            self.assertEqual(self.ids(kinds=['sheet']),{b['id']})
            self.assertEqual(self.ids(kinds=['collection']),{b['id']})
            self.assertEqual(self.ids(kinds=['note']),{c['id']})
            self.assertEqual(self.ids(kinds=['slides','note']),{a['id'],b['id'],c['id']})

    def test_tag_options_distinguish_groups(self):
        self.save(tags=[{'name':'A','group':'Person'},{'name':'A','group':'Project'}])
        self.assertEqual(self.archive.filter_options()['tags'],[{'name':'A','group':'Person'},{'name':'A','group':'Project'}])
        self.assertEqual(self.archive.remembered_tags(),self.archive.filter_options()['tags'])

    def test_ordering_by_shown_date_and_state_filter_combines(self):
        # 1.8.1: a card without a content date is dated by its newest file, else by the day it was made
        a=self.save(title='Z',content_date='2025-01-01',categories=['Lab'])
        b=self.save(title='A',content_date='2025-01-02',categories=['Lab'])
        c=self.save(title='B',categories=['Lab'],organize_state='unclassified')
        self.save(title='Ignored',categories=['Lab'],organize_state='ignored')
        got=self.archive.get(c['id'])
        self.assertEqual(got['date_source'],'created'); self.assertRegex(got['date'],r'^\d{4}-\d{2}-\d{2}$')
        self.assertEqual(self.archive.get(a['id'])['date_source'],'content')
        for sort,expected in [('content_newest',[c,b,a]),('content_oldest',[a,b,c]),('title',[b,c,a])]:
            self.assertEqual([x['id'] for x in self.archive.list_cards(filters={'sort':sort})],[x['id'] for x in expected])
        self.assertEqual([x['id'] for x in self.archive.list_cards(state='unclassified',filters={'categories':['Lab']})],[c['id']])

    def test_recently_opened_newest_first_without_repeats_or_deleted(self):
        cards=[self.save(title=f'C{i}') for i in range(7)]
        for c in cards[:6]: self.archive.note_opened(c['id'])
        got=self.archive.note_opened(cards[2]['id'])
        self.assertEqual([x['title'] for x in got],['C2','C5','C4','C3','C1'])
        self.archive.delete(cards[5]['id'],self.archive.get(cards[5]['id'])['revision'])
        self.assertEqual([x['title'] for x in self.archive.recent_cards()],['C2','C4','C3','C1','C0'])
        with self.assertRaises(ArchiveError): self.archive.note_opened('missing')
        self.assertEqual(self.archive.clear_recent(),[]); self.assertEqual(self.archive.recent_cards(),[])

    def test_shown_date_falls_back_to_the_newest_file(self):
        from ea_stage_a.store import shown_date
        day = lambda y, m, d: int(__import__('datetime').datetime(y, m, d, 12).timestamp() * 1e9)
        card = {'content_date': '', 'created_at': '2026-01-05T03:00:00+00:00',
                'attachments': [{'mtime_ns': day(2025, 3, 1)}, {'mtime_ns': day(2025, 4, 2)}]}
        self.assertEqual(shown_date(card), ('2025-04-02', 'file'))
        self.assertEqual(shown_date({**card, 'content_date': '2024-12-31'}), ('2024-12-31', 'content'))
        self.assertEqual(shown_date({**card, 'attachments': []})[1], 'created')

    def test_classify_filter_edit_delete_never_modifies_original(self):
        before=[fingerprint(p) for p in self.files]
        c=self.save(categories=['New'],attachments=[{'path':str(p)} for p in self.files])
        self.archive.list_cards('New',filters={'kinds':['sheet']})
        c=self.archive.save({**c,'content_date':'2025-01-01','categories':['Revised']},c['id'],c['revision'])
        self.archive.delete(c['id'],c['revision'])
        self.assertEqual([fingerprint(p) for p in self.files],before)
        self.assertEqual(sorted(p.name for p in self.base.iterdir()),['data']+sorted(p.name for p in self.files))
