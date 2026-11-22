"""Bounded preview reads. Manual thumbnails live in SQLite, never beside sources."""
import base64
import io
import struct
import zipfile
from pathlib import Path

LIMIT = 8 * 1024 * 1024


def preview_bytes(path, *, extension=None):
    path = Path(path)
    if (extension or path.suffix.lower()) in ('.pptx', '.pptm', '.ppsx'):
        if path.stat().st_size > 128 * 1024 * 1024:
            raise ValueError('PPTX preview skipped above 128 MB')
        with zipfile.ZipFile(path) as z:
            # Only the document preview, never an arbitrary embedded image.
            names = [n for n in z.namelist() if n.lower() in ('docprops/thumbnail.png', 'docprops/thumbnail.jpeg', 'docprops/thumbnail.jpg')]
            if not names:
                raise ValueError('No embedded document preview')
            info = z.getinfo(names[0])
            if info.file_size > LIMIT:
                raise ValueError('Preview too large')
            return z.read(info)
    with path.open('rb') as f:
        data = f.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError('Image exceeds 8 MB')
    return data


def tk_thumbnail(master, data, max_size=(480,240)):
    import tkinter as tk
    try:
        from PIL import Image, ImageOps
    except ImportError:
        Image = None
    if Image is not None:
        with Image.open(io.BytesIO(data)) as im:
            if im.width * im.height > 16_000_000:
                raise ValueError('Image exceeds 16 megapixels')
            im = ImageOps.exif_transpose(im)
            im.thumbnail(max_size)
            output = io.BytesIO()
            im.convert('RGBA').save(output, format='PNG')
        return tk.PhotoImage(master=master, data=base64.b64encode(output.getvalue()))
    if data.startswith(b'\x89PNG\r\n\x1a\n') and len(data) >= 24:
        width, height = struct.unpack('>II', data[16:24])
    elif data[:6] in (b'GIF87a', b'GIF89a') and len(data) >= 10:
        width, height = struct.unpack('<HH', data[6:10])
    else:
        raise ValueError('Use PNG/GIF, or install Pillow for JPEG and other formats')
    if not width or not height or width * height > 16_000_000:
        raise ValueError('Image exceeds 16 megapixels')
    image = tk.PhotoImage(master=master, data=base64.b64encode(data))
    import math
    factor = max(1, math.ceil(width / max_size[0]), math.ceil(height / max_size[1]))
    return image.subsample(factor)


def manual_cover(archive, card_id):
    return archive.setting('cover:' + card_id)


def save_manual(archive, card_id, png):
    if len(png) > 1024 * 1024:
        raise ValueError('Thumbnail too large')
    with archive._db() as db:
        if not db.execute('SELECT 1 FROM cards WHERE id=?', (card_id,)).fetchone():
            raise ValueError('Card no longer exists')
        db.execute('INSERT OR REPLACE INTO settings(key,value) VALUES (?,?)',
                   ('cover:' + card_id, base64.b64encode(png).decode('ascii')))


COVER_PREFS = ('text', 'preview')


def cover_pref(archive, card_id):
    """How a card with a deck shows its cover: 'text' (first slide's text), 'preview' (the picture,
    even a small one) or None (automatic)."""
    with archive._db() as db:
        row = db.execute('SELECT value FROM settings WHERE key=?', ('coverpref:' + card_id,)).fetchone()
    return row[0] if row and row[0] in COVER_PREFS else None


def set_cover_pref(archive, card_id, pref):
    with archive._db() as db:
        if not db.execute('SELECT 1 FROM cards WHERE id=?', (card_id,)).fetchone():
            raise ValueError('Card no longer exists')
        if pref in COVER_PREFS:
            db.execute('INSERT OR REPLACE INTO settings(key,value) VALUES (?,?)', ('coverpref:' + card_id, pref))
        else:
            db.execute('DELETE FROM settings WHERE key=?', ('coverpref:' + card_id,))


def clear_manual(archive, card_id):
    with archive._db() as db:
        db.execute('DELETE FROM settings WHERE key=?', ('cover:' + card_id,))
