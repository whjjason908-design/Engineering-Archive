"""Windows taskbar identity: make the desktop shortcut and the app window one taskbar button.

Windows groups taskbar buttons by AppUserModelID. Edge gives its app windows an ID of its own,
so a pinned shortcut and the running window would show as two buttons. We give both the same ID:
- the shortcut (Create_Shortcut.cmd calls `winshell.py shortcut <file.lnk>`), and
- the app window, as soon as it appears (app.py), together with the "relaunch" details Windows
  uses when the window itself is pinned, so that pin also starts the program the right way.

Everything here is best effort and Windows-only; on failure the two buttons simply stay separate.
Plain ctypes, no extra packages.
"""
import ctypes
import sys
from pathlib import Path

APP_ID = "EngineeringArchive.Desktop"
ICON = Path(__file__).resolve().parent / "static" / "icons" / "app.ico"
LAUNCH = Path(__file__).resolve().parent.parent / "launch.py"

if sys.platform == "win32":
    from ctypes import wintypes

    class GUID(ctypes.Structure):
        _fields_ = [("Data1", ctypes.c_ulong), ("Data2", ctypes.c_ushort), ("Data3", ctypes.c_ushort),
                    ("Data4", ctypes.c_ubyte * 8)]

        @classmethod
        def parse(cls, text):
            g = cls()
            ctypes.oledll.ole32.CLSIDFromString(text, ctypes.byref(g))
            return g

    class PROPERTYKEY(ctypes.Structure):
        _fields_ = [("fmtid", GUID), ("pid", ctypes.c_ulong)]

    class PROPVARIANT(ctypes.Structure):
        # vt + three reserved words, then an 8- or 16-byte union; only the string pointer is used.
        _fields_ = [("vt", ctypes.c_ushort), ("r1", ctypes.c_ushort), ("r2", ctypes.c_ushort),
                    ("r3", ctypes.c_ushort), ("pwszVal", ctypes.c_wchar_p), ("pad", ctypes.c_void_p)]

    VT_LPWSTR = 31
    APPUSERMODEL = "{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}"
    PID_RELAUNCH_COMMAND, PID_RELAUNCH_ICON, PID_RELAUNCH_NAME, PID_ID = 2, 3, 4, 5
    IID_IPropertyStore = "{886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99}"
    GPS_READWRITE = 2

    def _key(pid):
        return PROPERTYKEY(GUID.parse(APPUSERMODEL), pid)

    def _method(store, index, *argtypes):
        vtable = ctypes.cast(store, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
        return ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p, *argtypes)(vtable[index])

    def _write(store, values, commit):
        """IPropertyStore: 2 Release, 6 SetValue, 7 Commit."""
        set_value = _method(store, 6, ctypes.POINTER(PROPERTYKEY), ctypes.POINTER(PROPVARIANT))
        try:
            for pid, text in values:
                pv = PROPVARIANT()
                pv.vt, pv.pwszVal = VT_LPWSTR, text
                set_value(store, ctypes.byref(_key(pid)), ctypes.byref(pv))
            if commit:
                _method(store, 7)(store)
        finally:
            ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(
                ctypes.cast(store, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0][2])(store)


def relaunch_command():
    """How Windows should start the program again from a pinned window: pythonw, no console."""
    exe = Path(sys.executable)
    quiet = exe.with_name("pythonw.exe")
    return f'"{quiet if quiet.is_file() else exe}" "{LAUNCH}"'


def tag_window(hwnd):
    """Give a top-level window our taskbar identity. Returns True on success."""
    if sys.platform != "win32":
        return False
    try:
        store = ctypes.c_void_p()
        ctypes.oledll.shell32.SHGetPropertyStoreForWindow(
            wintypes.HWND(hwnd), ctypes.byref(GUID.parse(IID_IPropertyStore)), ctypes.byref(store))
        # Windows requires the relaunch command and name together, and the ID with them.
        _write(store, [(PID_ID, APP_ID), (PID_RELAUNCH_COMMAND, relaunch_command()),
                       (PID_RELAUNCH_NAME, "Engineering Archive 2.0"), (PID_RELAUNCH_ICON, f"{ICON},0")], commit=False)
        return True
    except OSError:
        return False


def desktop_shortcut():
    """The desktop folder as Windows knows it (it may be redirected, e.g. to OneDrive)."""
    buf = ctypes.create_unicode_buffer(260)
    ctypes.windll.shell32.SHGetFolderPathW(None, 0x10, None, 0, buf)   # CSIDL_DESKTOPDIRECTORY
    return Path(buf.value) / "Engineering Archive 2.0.lnk"


def tag_shortcut(path):
    """Write our taskbar identity into a .lnk file. Returns True on success."""
    if sys.platform != "win32":
        return False
    ole32 = ctypes.oledll.ole32
    try:
        ole32.CoInitialize(None)
    except OSError:
        pass
    try:
        store = ctypes.c_void_p()
        ctypes.oledll.shell32.SHGetPropertyStoreFromParsingName(
            str(Path(path).absolute()), None, GPS_READWRITE, ctypes.byref(GUID.parse(IID_IPropertyStore)), ctypes.byref(store))
        _write(store, [(PID_ID, APP_ID)], commit=True)
        return True
    except OSError:
        return False


if __name__ == "__main__":
    # Used by Create_Shortcut.cmd:  python winshell.py shortcut desktop   (or a .lnk path)
    if len(sys.argv) == 3 and sys.argv[1] == "shortcut":
        target = desktop_shortcut() if sys.argv[2] == "desktop" and sys.platform == "win32" else Path(sys.argv[2])
        ok = target.is_file() and tag_shortcut(target)
        print("taskbar identity: " + ("set" if ok else "could not be set (the shortcut still works)"))
        raise SystemExit(0)
    raise SystemExit("usage: winshell.py shortcut <file.lnk>")
