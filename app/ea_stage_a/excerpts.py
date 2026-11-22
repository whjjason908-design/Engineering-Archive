"""Bounded read-only excerpts for covers. Nothing here feeds the search index."""
import codecs
import csv
import io
from pathlib import Path
import posixpath
import re
import zipfile
from xml.etree import ElementTree as ET

MAX_XML = 1_500_000
MAX_TEXT = 16_384
ROWS, COLUMNS = 3, 3


def xml_part(package, name):
    info = package.getinfo(name)
    if info.file_size > MAX_XML:
        raise ValueError('Preview part exceeds size limit')
    raw = package.read(info)
    if b'<!DOCTYPE' in raw.upper().replace(b'\0', b''):
        raise ValueError('Unsupported XML declaration')
    return ET.fromstring(raw)


def clip(value, limit=100):
    return ' '.join((value or '').split())[:limit]


def text_lines(lines, count=16, width=160):
    """The first lines of a text as they are laid out (one entry per non-empty line, spaces inside a line
    tidied), so a preview keeps headings, list items and paragraphs apart instead of one run-on line."""
    out = []
    for line in lines:
        if len(out) >= count:
            break
        if line.strip():
            out.append(clip(line, width))
    return out


def spreadsheet(path):
    if path.stat().st_size > 64 * 1024 * 1024:
        raise ValueError('Workbook exceeds preview limit')
    with zipfile.ZipFile(path) as package:
        workbook = xml_part(package, 'xl/workbook.xml')
        sheet = next((s for s in workbook.findall('./{*}sheets/{*}sheet')
                      if s.get('state', 'visible') == 'visible'), None)
        if sheet is None:
            raise ValueError('No visible worksheet')
        rid = sheet.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
        rels = xml_part(package, 'xl/_rels/workbook.xml.rels')
        target = next((r.get('Target', '') for r in rels if r.get('Id') == rid and
                       r.get('TargetMode', 'Internal') == 'Internal' and r.get('Type', '').endswith('/worksheet')), '')
        member = posixpath.normpath(posixpath.join('xl', target)).lstrip('/')
        if not member.startswith('xl/worksheets/'):
            raise ValueError('No local worksheet part')
        table = xml_part(package, member)
        dimension = table.find('./{*}dimension')
        size = None
        if dimension is not None and (m := re.fullmatch(r'[A-Z]+(\d+):([A-Z]+)(\d+)', dimension.get('ref', ''))):
            letters = m[2]
            cols = 0
            for ch in letters:
                cols = cols * 26 + ord(ch) - 64
            size = {'rows': max(0, int(m[3]) - int(m[1])), 'cols': cols, 'more': False}
        values = [[''] * COLUMNS for _ in range(ROWS)]
        shared = None
        for cell in table.iterfind('./{*}sheetData/{*}row/{*}c'):
            address = re.fullmatch(r'([A-C])([1-3])', cell.get('r', ''))
            if not address:
                continue
            raw = cell.findtext('{*}v', '')
            if cell.get('t') == 'inlineStr':
                raw = ''.join(t.text or '' for t in cell.iterfind('./{*}is//{*}t'))
            elif cell.get('t') == 's':
                if shared is None:
                    shared = xml_part(package, 'xl/sharedStrings.xml').findall('{*}si')
                index = int(raw)
                if index < 0 or index >= len(shared):
                    raise ValueError('Invalid shared string')
                raw = ''.join(t.text or '' for t in shared[index].iterfind('.//{*}t'))
            values[int(address[2]) - 1][ord(address[1]) - ord('A')] = clip(raw)
    if not any(any(row) for row in values):
        raise ValueError('No values in A1:C3')
    return {'kind': 'table', 'label': clip(sheet.get('name')) + '  ·  A1:C3', 'rows': values, 'size': size}


_HEADING_STYLE = re.compile(r'(?i)^(heading|title|標題|标题|見出し)\s*\d?$|^\d$')


def docx_headings(path, limit=6):
    """The first headings of a Word file (paragraph styles Heading 1–9, or an outline level)."""
    with zipfile.ZipFile(path) as package:
        root = xml_part(package, 'word/document.xml') if package.getinfo('word/document.xml').file_size <= MAX_XML * 8 else None
    if root is None:
        return []
    out = []
    for p in root.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p'):
        ppr = p.find('{*}pPr')
        style = ppr.find('{*}pStyle') if ppr is not None else None
        level = ppr.find('{*}outlineLvl') if ppr is not None else None
        name = style.get('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}val', '') if style is not None else ''
        if level is None and not _HEADING_STYLE.match(name.replace(' ', '')):
            continue
        text = clip(''.join(t.text or '' for t in p.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t')), 40)
        if text:
            out.append(text)
            if len(out) >= limit:
                break
    return out


def document(path, ext):
    """The opening text of a deck, Word file or PDF, for a cover when no picture is available."""
    from . import content
    reader = {'.pptx': content.extract_pptx, '.pptm': content.extract_pptx, '.ppsx': content.extract_pptx,
              '.docx': content.extract_docx, '.pdf': content.extract_pdf}[ext]
    segments = reader(str(path))
    try:
        if ext == '.docx':
            parts = []
            for seg in segments:
                if seg['loc'].get('type') == 'paras':
                    parts.append(seg['text'])
                if sum(len(p) for p in parts) > 600:
                    break
            lines = [l.strip() for l in '\n'.join(parts).splitlines() if l.strip()]
            label = 'DOCX'
            try:
                outline = docx_headings(path)
            except (KeyError, ValueError, zipfile.BadZipFile, ET.ParseError):
                outline = []
        else:
            first, outline, slides = None, [], 0
            for seg in segments:
                kind = seg['loc'].get('type')
                if kind == 'toc' and ext == '.pdf':           # the PDF's bookmarks: top level only
                    outline += [l.strip() for l in seg['text'].splitlines() if l.strip() and not l.startswith('\u3000')]
                if kind in ('slide', 'page'):
                    if first is None:
                        first = seg
                    if ext != '.pdf':
                        slides += 1
                        title = next((l.strip() for l in seg['text'].splitlines() if l.strip()), '')
                        if title and len(outline) < 8:
                            outline.append(clip(title, 40))
                        if slides >= 200:
                            break
                    else:
                        break
            if first is None:
                raise ValueError('No text')
            seg = first
            lines = [l.strip() for l in seg['text'].splitlines() if l.strip()]
            label = ('PDF · P' if ext == '.pdf' else 'PPTX · ') + str(seg['loc']['n']).zfill(2)
            outline = [clip(o, 40) for o in outline[:8]]
            # a deck's first slide is its title slide: its title is not a section
            if ext != '.pdf' and outline:
                outline = outline[1:]
    finally:
        close = getattr(segments, 'close', None)
        if close:
            close()
    if not lines:
        raise ValueError('No text')
    extra = {'outline': outline[:6]} if outline else {}
    if ext not in ('.pdf', '.docx') and slides:
        extra['count'] = {'slides': slides}
    return {'kind': 'doc', 'label': label, 'title': clip(lines[0], 120), 'text': clip('\n'.join(lines[1:]), 400),
            'lines': text_lines(lines[1:]), **extra}


MAX_COUNT_BYTES = 64 * 1024 * 1024        # count the lines of files up to this size; bigger ones say "more than"
_FIELD = re.compile(r'(?<![A-Za-z0-9_])([A-Za-z][A-Za-z0-9_]{0,15})\s*[=:]\s*[-+]?\d')
_STAMP = re.compile(r'\d{4}-\d{2}-\d{2}[ T](\d{2}:\d{2})(?::\d{2})?')
_CHANNEL = re.compile(r'(?<![A-Za-z0-9])(CH\d{1,2})(?![A-Za-z0-9])', re.I)


def count_lines(path):
    """Lines in a text file (data rows of a table), and whether the file was too big to count all."""
    size = path.stat().st_size
    if size > MAX_COUNT_BYTES:
        return None, True
    n, last = 0, b'\n'
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            n += chunk.count(b'\n')
            last = chunk[-1:]
    return n + (last != b'\n'), False


def tail_text(path, size=4096):
    with path.open('rb') as f:
        f.seek(max(0, path.stat().st_size - size))
        return f.read().decode('utf-8', errors='replace')


def data_log(path, content):
    """A measurement log (lines like "14:00  CH1 V=4.98 I=0.42"): what it records, not the numbers."""
    lines = content.splitlines()
    data = [l for l in lines if len(_FIELD.findall(l)) >= 1]
    if len(data) < 3 or len(data) < len([l for l in lines if l.strip()]) * 0.6:
        return None
    fields = list(dict.fromkeys(f for l in data[:200] for f in _FIELD.findall(l)))[:8]
    channels = list(dict.fromkeys(c.upper() for l in data[:200] for c in _CHANNEL.findall(l)))[:6]
    total, more = count_lines(path)
    rows = None if total is None else max(len(data), total - (len(lines) - len(data)))
    first = next((m[1] for l in data if (m := _STAMP.search(l))), None)
    last = next((m[1] for l in reversed(tail_text(path).splitlines()) if (m := _STAMP.search(l))), None)
    return {'kind': 'data', 'label': path.suffix[1:].upper(), 'fields': fields, 'channels': channels,
            'rows': rows, 'more': more, 'span': [first, last] if first and last and first != last else None}


def read_excerpt(path, *, extension=None):
    path = Path(path)
    ext = extension or path.suffix.lower()
    if ext == '.xlsx':
        return spreadsheet(path)
    if ext in ('.pptx', '.pptm', '.ppsx', '.docx', '.pdf'):
        return document(path, ext)
    if ext not in ('.csv', '.tsv', '.txt', '.md', '.log', '.tex'):
        raise ValueError('No excerpt for this type')
    with path.open('rb') as stream:
        data = stream.read(MAX_TEXT)
    encoding = 'utf-16' if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)) else 'utf-8-sig'
    try:
        content = codecs.getincrementaldecoder(encoding)().decode(data, final=False)
    except UnicodeDecodeError:
        content = data.decode('cp950', errors='replace')      # Big5, as saved by Excel on Taiwanese Windows
    if '\x00' in content or not content.strip():
        raise ValueError('Not readable text')
    if ext in ('.csv', '.tsv'):
        reader = csv.reader(io.StringIO(content), delimiter='\t' if ext == '.tsv' else ',')
        rows = [[clip(v) for v in row[:COLUMNS]] for _, row in zip(range(ROWS), reader)]
        if max((len(r) for r in rows), default=0) < 2:
            raise ValueError('No tabular preview')
        header = next(csv.reader(io.StringIO(content), delimiter='\t' if ext == '.tsv' else ','), [])
        total, more = count_lines(path)
        return {'kind': 'table', 'label': ext[1:].upper(), 'rows': rows,
                'size': {'rows': None if total is None else max(0, total - 1), 'cols': len(header), 'more': more}}
    if ext in ('.log', '.txt'):
        found = data_log(path, content)
        if found:
            return found
    heads = [clip(l.lstrip('#').strip(), 40) for l in content.splitlines() if re.match(r'#{1,3}\s+\S', l)] if ext == '.md' else []
    return {'kind': 'text', 'label': ext[1:].upper(), 'text': clip(content, 440), 'lines': text_lines(content.splitlines()),
            **({'outline': heads[:6]} if heads else {})}
