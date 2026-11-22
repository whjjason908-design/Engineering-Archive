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
    'file': ('FILE', '其他檔案', 'Other files', '#eceff3', '#657388'),
}
EXTENSIONS = {**dict.fromkeys(('.ppt', '.pptx', '.odp'), 'slides'),
              **dict.fromkeys(('.xls', '.xlsx', '.csv', '.tsv', '.ods'), 'sheet'),
              **dict.fromkeys(('.doc', '.docx', '.odt', '.epub'), 'document'),
              **dict.fromkeys(('.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.tif', '.tiff'), 'image'),
              **dict.fromkeys(('.zip', '.7z', '.rar', '.tar', '.gz'), 'archive'),
              **dict.fromkeys(('.txt', '.md', '.log'), 'text'), '.pdf': 'pdf'}


def attachment_kind(attachment):
    return EXTENSIONS.get(PureWindowsPath(attachment.get('name') or attachment.get('path', '')).suffix.lower(), 'file')


def card_kind(attachments):
    if not attachments:
        return 'note'
    kinds = {attachment_kind(a) for a in attachments}
    return kinds.pop() if len(kinds) == 1 else 'collection'


def card_kinds(attachments):
    """Mixed cards match each actual attachment type as well as 'collection'."""
    return {attachment_kind(a) for a in attachments} | {card_kind(attachments)}
