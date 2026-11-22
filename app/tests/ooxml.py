"""Minimal hand-built .xlsx and .pptx files for tests, so no Office library is needed. Fictional text only."""
import zipfile

CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'


def _rels(items):
    body = ''.join(f'<Relationship Id="{i}" Type="x" Target="{t}"/>' for i, t in items)
    return f'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{body}</Relationships>'


def xlsx(path, sheets, shared=()):
    """sheets: [(name, [(ref, kind, value), ...])]; kind is 's' (shared index), 'inlineStr', 'n', 'b' or 'str'."""
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('[Content_Types].xml', CT)
        z.writestr('xl/workbook.xml', f'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="{R}"><sheets>'
                   + ''.join(f'<sheet name="{n}" sheetId="{i+1}" r:id="rId{i+1}"/>' for i, (n, _) in enumerate(sheets)) + '</sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels', _rels([(f'rId{i+1}', f'worksheets/sheet{i+1}.xml') for i in range(len(sheets))]
                                                       + [('rIdS', 'sharedStrings.xml')]))
        z.writestr('xl/sharedStrings.xml', '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                   + ''.join(f'<si><t>{s}</t></si>' for s in shared) + '</sst>')
        for i, (_, cells) in enumerate(sheets):
            rows = {}
            for ref, kind, value in cells:
                rows.setdefault(int(''.join(c for c in ref if c.isdigit())), []).append((ref, kind, value))
            xml = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
            for r, cs in sorted(rows.items()):
                xml += f'<row r="{r}">'
                for ref, kind, value in cs:
                    if kind == 'inlineStr':
                        xml += f'<c r="{ref}" t="inlineStr"><is><t>{value}</t></is></c>'
                    else:
                        t = '' if kind == 'n' else f' t="{kind}"'
                        xml += f'<c r="{ref}"{t}><v>{value}</v></c>'
                xml += '</row>'
            z.writestr(f'xl/worksheets/sheet{i+1}.xml', xml + '</sheetData></worksheet>')


def pptx(path, slides, order=None):
    """slides: [(paragraphs, notes or None)] stored as slide1.xml, slide2.xml...; order: presentation order of file numbers."""
    order = order or list(range(1, len(slides) + 1))
    A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('[Content_Types].xml', CT)
        z.writestr('ppt/presentation.xml', f'<p:presentation {A} xmlns:r="{R}"><p:sldIdLst>'
                   + ''.join(f'<p:sldId id="{255+k}" r:id="rId{n}"/>' for k, n in enumerate(order, 1)) + '</p:sldIdLst></p:presentation>')
        z.writestr('ppt/_rels/presentation.xml.rels', _rels([(f'rId{n}', f'slides/slide{n}.xml') for n in range(1, len(slides) + 1)]))
        for n, (paragraphs, notes) in enumerate(slides, 1):
            body = ''.join(f'<a:p><a:r><a:t>{p}</a:t></a:r></a:p>' for p in paragraphs)
            z.writestr(f'ppt/slides/slide{n}.xml', f'<p:sld {A}><p:cSld><p:spTree><p:sp><p:txBody>{body}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>')
            if notes is not None:
                z.writestr(f'ppt/slides/_rels/slide{n}.xml.rels', _rels([('rIdN', f'../notesSlides/notesSlide{n}.xml')]))
                z.writestr(f'ppt/notesSlides/notesSlide{n}.xml', f'<p:notes {A}><p:cSld><p:spTree>'
                           f'<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>{n}</a:t></a:r></a:p></p:txBody></p:sp>'
                           f'<p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>{notes}</a:t></a:r></a:p></p:txBody></p:sp>'
                           '</p:spTree></p:cSld></p:notes>')


def docx(path, blocks):
    """blocks: a str is a paragraph; a list of rows (each a list of cell strings) is a table."""
    W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    body = ''
    for b in blocks:
        if isinstance(b, str):
            body += f'<w:p><w:r><w:t>{b}</w:t></w:r></w:p>'
        else:
            body += '<w:tbl>' + ''.join('<w:tr>' + ''.join(f'<w:tc><w:p><w:r><w:t>{c}</w:t></w:r></w:p></w:tc>' for c in row) + '</w:tr>' for row in b) + '</w:tbl>'
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('[Content_Types].xml', CT)
        z.writestr('word/document.xml', f'<w:document {W}><w:body>{body}</w:body></w:document>')
