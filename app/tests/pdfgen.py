"""Tiny hand-built PDFs for tests (no PDF library needed to make them).

pages: list of pages; each page is a list of lines. A line is either an ASCII
string (Helvetica) or ("cjk", text) drawn with a font whose ToUnicode map
covers the characters used, the way real CJK PDFs carry their text. An empty
page list entry gives a page with no text at all, like a scanned image."""


def make_pdf(path, pages, *, broken=False):
    cjk_chars = sorted({ch for page in pages for line in page if isinstance(line, tuple) for ch in line[1]})
    cid = {ch: i + 1 for i, ch in enumerate(cjk_chars)}
    objects = []

    def add(body):
        objects.append(body)
        return len(objects)

    catalog = add(None)
    pages_obj = add(None)
    helv = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    font_refs = f"/F1 {helv} 0 R".encode()
    if cjk_chars:
        cmap = ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap",
                "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
                "/CMapName /Adobe-Identity-UCS def /CMapType 2 def",
                "1 begincodespacerange <0000> <FFFF> endcodespacerange",
                f"{len(cjk_chars)} beginbfchar"]
        cmap += [f"<{cid[ch]:04X}> <{ord(ch):04X}>" for ch in cjk_chars]
        cmap += ["endbfchar endcmap CMapName currentdict /CMap defineresource pop end end"]
        data = "\n".join(cmap).encode()
        tounicode = add(b"<< /Length %d >>\nstream\n" % len(data) + data + b"\nendstream")
        descriptor = add(b"<< /Type /FontDescriptor /FontName /FakeCJK /Flags 4 /FontBBox [0 0 1000 1000] "
                         b"/ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>")
        descendant = add(b"<< /Type /Font /Subtype /CIDFontType2 /BaseFont /FakeCJK "
                         b"/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> "
                         b"/FontDescriptor %d 0 R /DW 1000 >>" % descriptor)
        cjk = add(b"<< /Type /Font /Subtype /Type0 /BaseFont /FakeCJK /Encoding /Identity-H "
                  b"/DescendantFonts [%d 0 R] /ToUnicode %d 0 R >>" % (descendant, tounicode))
        font_refs += f" /F2 {cjk} 0 R".encode()
    kids = []
    for page in pages:
        ops = []
        y = 750
        for line in page:
            if isinstance(line, tuple):
                hexed = "".join(f"{cid[ch]:04X}" for ch in line[1])
                ops.append(f"BT /F2 12 Tf 72 {y} Td <{hexed}> Tj ET")
            else:
                safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
                ops.append(f"BT /F1 12 Tf 72 {y} Td ({safe}) Tj ET")
            y -= 18
        if not page:
            ops.append("0.5 g 72 500 200 150 re f")  # a grey box, no text
        stream = "\n".join(ops).encode("latin-1")
        content = add(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
        kids.append(add(b"<< /Type /Page /Parent %d 0 R /MediaBox [0 0 612 792] "
                        b"/Resources << /Font << %s >> >> /Contents %d 0 R >>" % (pages_obj, font_refs, content)))
    objects[catalog - 1] = b"<< /Type /Catalog /Pages %d 0 R >>" % pages_obj
    objects[pages_obj - 1] = (b"<< /Type /Pages /Kids [" + b" ".join(b"%d 0 R" % k for k in kids)
                              + b"] /Count %d >>" % len(kids))
    out = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<< /Size %d /Root %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, catalog, xref)
    if broken:
        out = out[:40] + b"garbage" * 20
    with open(path, "wb") as f:
        f.write(bytes(out))
    return path
