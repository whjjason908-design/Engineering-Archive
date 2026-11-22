import base64
from pathlib import Path
import tempfile
import unittest
import zipfile
from ea_stage_a import covers
from ea_stage_a.store import Archive

class CoverTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix='ea_cover_synthetic_');self.addCleanup(self.tmp.cleanup)
        self.base=Path(self.tmp.name);self.a=Archive(self.base/'data')
        self.card=self.a.save({'title':'Synthetic cover'})
        self.png=(Path(__file__).resolve().parents[1]/'samples/ui/synthetic_fixture.png').read_bytes()

    def test_manual_persists_and_reset_does_not_change_card(self):
        covers.save_manual(self.a,self.card['id'],self.png)
        a=Archive(self.a.directory)
        self.assertEqual(base64.b64decode(covers.manual_cover(a,self.card['id'])),self.png)
        self.assertEqual(a.get(self.card['id']),self.card)
        covers.clear_manual(a,self.card['id'])
        self.assertIsNone(covers.manual_cover(a,self.card['id']))

    def test_delete_removes_only_its_thumbnail(self):
        other=self.a.save({'title':'Other synthetic card'})
        for c in (self.card,other):covers.save_manual(self.a,c['id'],self.png)
        self.a.delete(self.card['id'],self.card['revision'])
        self.assertIsNone(covers.manual_cover(self.a,self.card['id']))
        self.assertIsNotNone(covers.manual_cover(self.a,other['id']))

    def test_only_embedded_document_preview_is_used(self):
        p=self.base/'synthetic.pptx'
        with zipfile.ZipFile(p,'w') as z:z.writestr('ppt/media/image1.png',self.png)
        with self.assertRaises(ValueError):covers.preview_bytes(p)
        with zipfile.ZipFile(p,'a') as z:z.writestr('docProps/thumbnail.png',self.png)
        before=p.read_bytes();mtime=p.stat().st_mtime_ns
        self.assertEqual(covers.preview_bytes(p),self.png)
        self.assertEqual(p.read_bytes(),before);self.assertEqual(p.stat().st_mtime_ns,mtime)

    def test_limits_missing_corrupt_and_unknown_card(self):
        with self.assertRaises(FileNotFoundError):covers.preview_bytes(self.base/'absent.png')
        p=self.base/'broken.pptx';p.write_bytes(b'fictional bad zip')
        with self.assertRaises(zipfile.BadZipFile):covers.preview_bytes(p)
        with self.assertRaises(ValueError):covers.save_manual(self.a,'absent',self.png)
        with self.assertRaises(ValueError):covers.save_manual(self.a,self.card['id'],b'x'*(1024*1024+1))
        with zipfile.ZipFile(p,'w',zipfile.ZIP_DEFLATED) as z:z.writestr('docProps/thumbnail.png',b'x'*(covers.LIMIT+1))
        with self.assertRaises(ValueError):covers.preview_bytes(p)


class CoverPrefTests(unittest.TestCase):
    def test_deck_cover_preference(self):
        import tempfile
        from ea_stage_a.store import Archive
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        a = Archive(Path(tmp.name) / "a")
        card = a.save({"title": "x"})
        self.assertIsNone(covers.cover_pref(a, card["id"]))
        covers.set_cover_pref(a, card["id"], "text")
        self.assertEqual(covers.cover_pref(a, card["id"]), "text")
        covers.set_cover_pref(a, card["id"], "auto")
        self.assertIsNone(covers.cover_pref(a, card["id"]))
        with self.assertRaises(ValueError):
            covers.set_cover_pref(a, "nope", "text")

