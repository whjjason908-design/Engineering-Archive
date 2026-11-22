"""Archive creation/opening and cover excerpts, as used by the web interface. Synthetic files only."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
import unittest
import zipfile

from ea_stage_a.archive_setup import create_archive, require_existing, save_view_mode, view_mode
from ea_stage_a.excerpts import read_excerpt
from ea_stage_a.store import Archive, ArchiveError, CODE_ROOT, DB_NAME, SCHEMA_VERSION

FIXTURES = Path(__file__).resolve().parents[1] / 'samples' / 'ui'


class ArchiveSetupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='ea_fictional_')
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.source = self.base / 'fictional note.txt'
        self.source.write_text('First synthetic note.', encoding='utf-8')
        self.archive = create_archive(self.base, '虛構工作牆')

    def test_create_in_populated_parent_and_open_existing_without_conversion(self):
        self.assertFalse((self.base / DB_NAME).exists())
        self.assertEqual(self.source.read_text(encoding='utf-8'), 'First synthetic note.')
        self.assertEqual(require_existing(self.archive.directory), self.archive.directory)
        before = self.archive.path.read_bytes()
        with self.assertRaises(ArchiveError) as clash:
            create_archive(self.base, self.archive.directory.name)
        self.assertEqual(clash.exception.code, 'archive_exists')
        self.assertEqual(self.archive.path.read_bytes(), before)
        for folder in (self.base, self.base / 'empty', self.base / 'missing'):
            if folder.name == 'empty':folder.mkdir()
            with self.assertRaises(ArchiveError):require_existing(folder)
            self.assertFalse((folder / DB_NAME).exists())
        self.assertFalse((self.base / 'missing').exists())

    def test_invalid_and_program_locations_rejected_before_creation(self):
        before = sorted(self.base.iterdir())
        for name in ('', '..', 'a/b', 'a\\b', 'NUL', 'CON.txt', 'COM1', 'x.', 'a:b'):
            with self.subTest(name=name), self.assertRaises(ArchiveError):create_archive(self.base, name)
        self.assertEqual(before, sorted(self.base.iterdir()))
        with self.assertRaises(ArchiveError) as caught:create_archive(CODE_ROOT, 'never-create-ui2-fixture')
        self.assertEqual(caught.exception.code, 'data_in_code')
        self.assertFalse((CODE_ROOT / 'never-create-ui2-fixture').exists())

    def test_view_preferences_keep_schema_rows_and_revision(self):
        card=self.archive.save({'title':'Fictional card','categories':['Design'], 'attachments':[{'path':str(self.source)}]})
        def schema():
            with closing(sqlite3.connect(self.archive.path)) as db:
                return db.execute('PRAGMA user_version').fetchone()[0], db.execute('SELECT sql FROM sqlite_master ORDER BY name').fetchall()
        before=schema();self.assertEqual(before[0],SCHEMA_VERSION);self.assertEqual(view_mode(self.archive),'compact')
        save_view_mode(self.archive,'comfortable')
        reopened=Archive(require_existing(self.archive.directory))
        self.assertEqual(view_mode(reopened),'comfortable');self.assertEqual(reopened.get(card['id']),card);self.assertEqual(schema(),before)
        with self.assertRaises(ArchiveError):save_view_mode(reopened,'unknown')
        self.assertEqual(view_mode(Archive(self.archive.directory)),'comfortable')

    def test_cover_excerpts_keep_original_worksheet_coordinates(self):
        sample=read_excerpt(FIXTURES/'synthetic_readings.xlsx')
        self.assertIn('A1:C3',sample['label']);self.assertEqual(sample['rows'][1],['Sample A','30','1200'])
        path=self.base/'fictional sparse.xlsx'
        with zipfile.ZipFile(FIXTURES/'synthetic_readings.xlsx') as base, zipfile.ZipFile(path,'w') as out:
            for key in ('xl/workbook.xml','xl/_rels/workbook.xml.rels'):out.writestr(key,base.read(key))
            out.writestr('xl/worksheets/sheet1.xml','<worksheet><sheetData><row r="2"><c r="C2" t="s"><v>0</v></c></row><row r="8"><c r="A8"><v>99</v></c></row></sheetData></worksheet>')
            out.writestr('xl/sharedStrings.xml','<sst><si><r><t>Syn</t></r><r><t>thetic</t></r></si></sst>')
        rows=read_excerpt(path)['rows'];self.assertEqual(rows,[['','',''],['','','Synthetic'],['','','']])

    def test_text_and_delimited_excerpts_limit_rows_columns_and_keep_quotes(self):
        path = self.base/'synthetic.csv'
        path.write_text('\ufeffheader,value,note,extra\nA,12,"hello, world",ignore\nB,30,ok,x\nC,31,outside,x',encoding='utf-8')
        result = read_excerpt(path)
        self.assertEqual(result['rows'],[['header','value','note'],['A','12','hello, world'],['B','30','ok']])
        path.write_text('only one column',encoding='utf-8')
        with self.assertRaises(ValueError):read_excerpt(path)
        self.source.write_text('虛構文字 '*300,encoding='utf-16');self.assertLessEqual(len(read_excerpt(self.source)['text']),440)


if __name__ == "__main__":
    unittest.main()
