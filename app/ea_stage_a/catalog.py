"""Filename-only format classification; never opens an attachment."""
from pathlib import PureWindowsPath

TYPES = {
    'slides': ('PPT', '簡報', 'Presentation', '#fff0e8', '#bb542a'),
    'sheet': ('XLS', '試算表', 'Spreadsheet', '#e7f4ec', '#24704d'),
    'document': ('DOC', '文件', 'Document', '#eaf0ff', '#4269b7'),
    'pdf': ('PDF', 'PDF 文件', 'PDF document', '#fceced', '#b34653'),
    'image': ('IMG', '圖片', 'Images', '#f0ebfb', '#7c5bb0'),
    'archive': ('ZIP', '壓縮檔', 'Archive', '#fff4df', '#8d691e'),
    'text': ('TXT', '文字', 'Text', '#e9f1f7', '#516b84'),
    'collection': ('FILES', '混合類型', 'Mixed types', '#edf0fa', '#53688d'),
    'note': ('NOTE', '純筆記', 'Note only', '#e6f4f2', '#347a72'),
    'folder': ('DIR', '資料夾', 'Folder', '#f3efe6', '#7a6a3f'),
    'file': ('FILE', '其他檔案', 'Other files', '#eceff3', '#657388'),
}
EXTENSIONS = {**dict.fromkeys(('.ppt', '.pptx', '.odp'), 'slides'),
              **dict.fromkeys(('.xls', '.xlsx', '.xlsm', '.xlsb', '.xlt', '.xltx', '.xltm', '.csv', '.tsv', '.ods'), 'sheet'),
              **dict.fromkeys(('.doc', '.docx', '.odt', '.epub'), 'document'),
              **dict.fromkeys(('.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.tif', '.tiff'), 'image'),
              **dict.fromkeys(('.zip', '.7z', '.rar', '.tar', '.gz'), 'archive'),
              **dict.fromkeys(('.txt', '.md', '.log'), 'text'), '.pdf': 'pdf'}


def file_suffix(name):
    """PureWindowsPath(name).suffix.lower() without building a path object (1.9.8: the wall describes every
    attachment of every card on each refresh; with tens of thousands of cards the path objects alone took
    seconds). tests/test_catalog checks it gives the same answer for awkward names."""
    if '\\' in name or '/' in name or ':' in name:
        return PureWindowsPath(name).suffix.lower()   # paths keep pathlib's own rules for drives, UNC and "."
    i = name.rfind('.')                              # a plain file name: pathlib's rule, a dot neither first nor last
    return name[i:].lower() if 0 < i < len(name) - 1 else ''


def attachment_kind(attachment):
    if str(attachment.get('sha256') or '').startswith('folder:'):
        return 'folder'                                  # a linked folder (folder cards, 1.9.8)
    return EXTENSIONS.get(file_suffix(attachment.get('name') or attachment.get('path', '')), 'file')


def card_kind(attachments):
    if not attachments:
        return 'note'
    kinds = {attachment_kind(a) for a in attachments}
    return kinds.pop() if len(kinds) == 1 else 'collection'


def card_kinds(attachments):
    """Mixed cards match each actual attachment type as well as 'collection'."""
    return {attachment_kind(a) for a in attachments} | {card_kind(attachments)}
