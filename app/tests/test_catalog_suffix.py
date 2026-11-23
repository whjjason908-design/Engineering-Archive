"""file_suffix must answer exactly like PureWindowsPath(name).suffix.lower() (1.9.8 speed-up of the wall)."""
import random
import unittest
from pathlib import PureWindowsPath

from ea_stage_a.catalog import attachment_kind, file_suffix


class FileSuffixTests(unittest.TestCase):
    def test_same_as_pathlib(self):
        names = ['a.txt', 'A.PDF', 'archive.tar.gz', '.gitignore', '..', '...', '.', 'a.', 'a..', '.a.b', 'a b.docx',
                 'dir/x.xlsx', 'dir\\y.PPTX', 'C:file.md', 'C:\\d\\z.jpg', 'noext', 'x.y.', 'x. ', 'x .txt', 'x.txt ',
                 '..x', '...x', 'a/.b', 'a/b.', 'spa ce.  ', '虛構名稱.檔案.XLSX', 'a.b c', 'a\\', 'a/', '', 'f..txt',
                 '.hidden.txt', 'C:', 'C:\\', '\\\\server\\share\\fictional.pptx', 'D:x', 'x.\u3000', 'Ω.TXT']
        rnd = random.Random(7)
        for _ in range(4000):
            names.append(''.join(rnd.choice('ab. /\\:C名') for _ in range(rnd.randint(0, 9))))
        for n in names:
            with self.subTest(name=n):
                self.assertEqual(file_suffix(n), PureWindowsPath(n).suffix.lower())

    def test_kind_uses_name_then_path(self):
        self.assertEqual(attachment_kind({'name': 'fictional.XLSX'}), 'sheet')
        self.assertEqual(attachment_kind({'name': '', 'path': 'C:\\fictional\\deck.pptx'}), 'slides')
        self.assertEqual(attachment_kind({'name': 'fictional'}), 'file')


if __name__ == '__main__':
    unittest.main()
