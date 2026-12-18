"""Local Windows file transfers. Called with verified original files only.

Both actions share an IDataObject with Unicode CF_HDROP, Shell IDList Array and a
preferred effect of COPY. No text fallback, file upload, FFI dependency,
external program or on-disk staging. OLE runs in the calling request thread.
"""
from contextlib import contextmanager
import ctypes as c
import struct
import sys
import time
from uuid import UUID

from ea_stage_a.store import ArchiveError

CF_HDROP = 15
COPY = 1
TYMED_HGLOBAL = 1
DVASPECT_CONTENT = 1
GMEM_MOVEABLE = 2
DRAGDROP_S_CANCEL = 0x40101
P = c.c_void_p
U32 = c.c_uint32


class Format(c.Structure):
    _fields_ = [('cfFormat', c.c_uint16), ('ptd', P), ('dwAspect', U32),
                ('lindex', c.c_int32), ('tymed', U32)]

    def __init__(self, key):
        super().__init__(key, None, DVASPECT_CONTENT, -1, TYMED_HGLOBAL)


class Medium(c.Structure):
    # STGMEDIUM's union contains a handle or a pointer, here always HGLOBAL.
    _fields_ = [('tymed', U32), ('hGlobal', P), ('pUnkForRelease', P)]


def hdrop(paths):
    # DROPFILES followed by one zero-terminated string per file and one
    # extra zero. The last BOOL selects wchar_t even on non-Chinese Windows.
    if not paths or any(not name or '\0' in name for name in paths):
        raise ValueError('Expected full paths')
    return struct.pack('<IiiII', 20, 0, 0, 0, 1) + ('\0'.join(paths) + '\0\0').encode('utf-16-le')


def _check(hr):
    if hr < 0:
        raise OSError('Windows file transfer failed (0x%08X)' % (hr & 0xffffffff))
    return hr


def _method(obj, index, returns, *args):
    vtbl = c.cast(obj, c.POINTER(c.POINTER(P))).contents
    return c.WINFUNCTYPE(returns, P, *args)(vtbl[index])


def _bind(lib, name, result, *args):
    fn = getattr(lib, name)
    fn.restype, fn.argtypes = result, args
    return fn


class WinFiles:
    """All allocations and COM objects belong to one short-lived operation."""

    def __init__(self):
        kernel = c.WinDLL('kernel32')
        user = c.WinDLL('user32')
        ole = c.WinDLL('ole32')
        shell = c.WinDLL('shell32')
        self.alloc = _bind(kernel, 'GlobalAlloc', P, U32, c.c_size_t)
        self.lock = _bind(kernel, 'GlobalLock', P, P)
        self.unlock = _bind(kernel, 'GlobalUnlock', c.c_int, P)
        self.free = _bind(kernel, 'GlobalFree', P, P)
        self.mouse = _bind(user, 'GetAsyncKeyState', c.c_short, c.c_int)
        self.swap = _bind(user, 'GetSystemMetrics', c.c_int, c.c_int)
        register = _bind(user, 'RegisterClipboardFormatW', U32, c.c_wchar_p)
        self.preferred = register('Preferred DropEffect')
        self.shell_ids = register('Shell IDList Array')
        self.parse = _bind(shell, 'SHParseDisplayName', c.c_long, c.c_wchar_p, P, c.POINTER(P), U32, P)
        self.pidl_size = _bind(shell, 'ILGetSize', U32, P)
        self.free_pidl = _bind(ole, 'CoTaskMemFree', None, P)
        if not self.preferred:
            raise OSError('Preferred DropEffect unavailable')
        self.init = _bind(ole, 'OleInitialize', c.c_long, P)
        self.done = _bind(ole, 'OleUninitialize', None)
        self.set_clipboard = _bind(ole, 'OleSetClipboard', c.c_long, P)
        self.flush = _bind(ole, 'OleFlushClipboard', c.c_long)
        self.current = _bind(ole, 'OleIsCurrentClipboard', c.c_long, P)
        self.create = _bind(shell, 'SHCreateDataObject', c.c_long, P, U32, P, P, P, c.POINTER(P))
        self.do_drag = _bind(shell, 'SHDoDragDrop', c.c_long, P, P, P, U32, c.POINTER(U32))

    def _set(self, obj, key, data):
        mem = self.alloc(GMEM_MOVEABLE, len(data))
        if not mem:
            raise OSError('GlobalAlloc failed')
        try:
            ptr = self.lock(mem)
            if not ptr:
                raise OSError('GlobalLock failed')
            try:
                c.memmove(ptr, data, len(data))
            finally:
                self.unlock(mem)
            fmt, medium = Format(key), Medium(TYMED_HGLOBAL, mem, None)
            set_data = _method(obj, 7, c.c_long, c.POINTER(Format), c.POINTER(Medium), c.c_int)
            _check(set_data(obj, c.byref(fmt), c.byref(medium), True))
            mem = None  # IDataObject::SetData(..., TRUE) now owns it.
        finally:
            if mem:
                self.free(mem)

    def _cida(self, paths):
        # CIDA uses byte offsets from its start. The empty parent means
        # Desktop, so every child is an absolute PIDL. This works for files
        # from unrelated parents, even when their leaf names are identical.
        # Do not pass multi-component children as SHCreateDataObject apidl.
        parts = [b'\0\0']
        for path in paths:
            pidl = P()
            try:
                _check(self.parse(path, None, c.byref(pidl), 0, None))
                size = self.pidl_size(pidl) if pidl.value else 0
                if not 2 < size <= 1024 * 1024:
                    raise OSError('Invalid Shell item identifier')
                parts.append(c.string_at(pidl, size))
            finally:
                if pidl.value:
                    self.free_pidl(pidl)
        offset = 4 * (len(parts) + 1)
        header = [len(paths)]
        for data in parts:
            header.append(offset)
            offset += len(data)
        return struct.pack('<' + 'I' * len(header), *header) + b''.join(parts)

    @contextmanager
    def file_object(self, paths):
        iid = (c.c_byte * 16).from_buffer_copy(UUID('0000010e-0000-0000-c000-000000000046').bytes_le)
        obj = P()
        _check(self.init(None))
        try:
            _check(self.create(None, 0, None, None, c.byref(iid), c.byref(obj)))
            self._set(obj, CF_HDROP, hdrop(paths))
            if self.shell_ids:
                try:
                    ids = self._cida(paths)
                except OSError:
                    # Preserve HDROP for valid paths the Shell cannot parse.
                    # Never advertise a partial selection.
                    pass
                else:
                    self._set(obj, self.shell_ids, ids)
            self._set(obj, self.preferred, struct.pack('<I', COPY))
            yield obj
        finally:
            if obj.value:
                _method(obj, 2, U32)(obj)
            self.done()

    def copy(self, obj):
        for delay in (0, .02, .04, .08):
            if delay:
                time.sleep(delay)
            hr = self.set_clipboard(obj)
            if hr == 0:
                break
        _check(hr)
        # Eagerly render all global formats so pasting also works after
        # the worker exits. Never empty the existing clipboard on failure.
        if self.current(obj) != 0:
            raise OSError('Clipboard owner changed')
        _check(self.flush())
        return True

    def drag(self, obj):
        # In case the user let go during validation, never initiate a new
        # drag under the current pointer. Respect swapped primary buttons.
        if not self.mouse(2 if self.swap(23) else 1) & 0x8000:
            return False
        effect = U32()
        hr = _check(self.do_drag(None, obj, None, COPY, c.byref(effect)))
        return hr != DRAGDROP_S_CANCEL and bool(effect.value & COPY)


def transfer(action, paths):
    if sys.platform != 'win32':
        raise ArchiveError('transfer_unavailable')
    try:
        start = time.monotonic()
        worker = WinFiles()
        with worker.file_object(paths) as obj:
            if action == 'drag' and time.monotonic() - start > 1.5:
                raise ArchiveError('transfer_slow')
            return worker.drag(obj) if action == 'drag' else worker.copy(obj)
    except (OSError, ValueError, AttributeError) as e:
        raise ArchiveError('transfer_failed') from e
