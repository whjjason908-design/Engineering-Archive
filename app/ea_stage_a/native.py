"""Explicit user-triggered opening. Never use shell=True or create a copy."""
import os
from pathlib import Path
import subprocess
import sys

from .store import ArchiveError, is_folder_attachment

EXECUTABLE_SUFFIXES = {".exe", ".com", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse",
                       ".wsf", ".wsh", ".scr", ".msi", ".msp", ".hta", ".lnk", ".url",
                       ".desktop", ".sh", ".py", ".pyw", ".jar", ".reg", ".pif", ".cpl", ".msc",
                       ".appref-ms", ".appx", ".msix", ".scf", ".website", ".psm1", ".wsc",
                       ".msixbundle", ".appxbundle", ".application", ".gadget", ".inf", ".sct"}


def platform_open(path):
    """Return means OS accepted the request, not that an external editor loaded."""
    p = str(Path(path).absolute())
    try:
        if sys.platform == "win32":
            os.startfile(p)
        elif sys.platform == "darwin":
            subprocess.Popen(["open", p], shell=False)
        else:
            subprocess.Popen(["xdg-open", p], shell=False)
    except OSError as e:
        raise ArchiveError("open_failed", str(e)) from e


def platform_run(path):
    """Start a program the user linked (a game launcher, a tool, a shortcut) where it lives, with its own folder
    as the working directory, as a double-click in Explorer would: many games look for their data next to the exe.
    Never through a shell; only after the user confirmed it in the UI."""
    p = Path(path).absolute()
    try:
        if sys.platform == "win32":
            try:
                os.startfile(str(p), "open", None, str(p.parent))     # Python 3.10+: cwd = the program's folder
            except TypeError:
                os.startfile(str(p))
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(p)], shell=False, cwd=str(p.parent))
        else:
            platform_open(p)
    except OSError as e:
        raise ArchiveError("open_failed", str(e)) from e


def platform_reveal(path):
    """Open the folder holding a file with that file selected (so it can be right-clicked at once).
    Windows: explorer /select. Paths cannot contain quotes on Windows, so quoting the path is safe;
    the command line goes straight to CreateProcess, without a shell."""
    p = str(Path(path).absolute())
    try:
        if sys.platform == "win32":
            subprocess.Popen(f'explorer.exe /select,"{p}"', shell=False)
        elif sys.platform == "darwin":
            subprocess.Popen(["open", "-R", p], shell=False)
        else:
            platform_open(Path(p).parent)
    except OSError as e:
        raise ArchiveError("open_failed", str(e)) from e


def open_attachment(archive, card_id, attachment_id, *, folder=False,
                    confirmed_hash=None, opener=platform_open, revealer=None, run=False, runner=platform_run):
    a = archive.attachment(card_id, attachment_id)
    if folder:
        path = Path(a["path"]).parent
        if not path.is_dir():
            raise ArchiveError("missing", path)
        if revealer is not None and Path(a["path"]).exists():
            revealer(Path(a["path"]))           # the folder, with the file (or linked folder) selected
            return str(a["path"])
    else:
        if not is_folder_attachment(a) and Path(a["path"]).suffix.lower() in EXECUTABLE_SUFFIXES:
            # 1.9.3: a linked program runs, but only once the user said so for this click (the UI asks first).
            # Programs update themselves (a game patch), so no "source changed" question for them.
            if not run:
                raise ArchiveError("executable_confirm", a["path"])
            check = archive.check_attachment(card_id, attachment_id)
            if check["state"] not in ("ok", "changed"):
                raise ArchiveError(check["state"], a["path"])
            path = Path(a["path"])
            runner(path)
            return str(path)
        check = archive.check_attachment(card_id, attachment_id)
        if check["state"] not in ("ok", "changed"):
            raise ArchiveError(check["state"], a["path"])
        if check["state"] == "changed" and check["current"]["sha256"] != confirmed_hash:
            raise ArchiveError("source_changed", a["path"], sha256=check["current"]["sha256"])
        path = Path(a["path"])
    opener(path)
    return str(path)


def recycle(path):
    """Move a folder to the Windows Recycle Bin (it can be restored from there). Returns True when it went to
    the Recycle Bin, False elsewhere (the caller then keeps it somewhere itself). Uses the shell's own file
    operation through ctypes: nothing to install."""
    if sys.platform != "win32":
        return False
    import ctypes
    from ctypes import wintypes

    class SHFILEOPSTRUCTW(ctypes.Structure):
        _fields_ = [("hwnd", wintypes.HWND), ("wFunc", wintypes.UINT), ("pFrom", wintypes.LPCWSTR),
                    ("pTo", wintypes.LPCWSTR), ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", wintypes.BOOL),
                    ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", wintypes.LPCWSTR)]
    FO_DELETE, FOF_SILENT, FOF_NOCONFIRMATION, FOF_ALLOWUNDO, FOF_NOERRORUI, FOF_WANTNUKEWARNING = 3, 0x4, 0x10, 0x40, 0x400, 0x4000
    op = SHFILEOPSTRUCTW()
    op.wFunc = FO_DELETE
    op.pFrom = str(Path(path).absolute()) + "\0"      # the list ends with a second NUL, added by ctypes
    # WANTNUKEWARNING: if the drive has no Recycle Bin, Windows asks before deleting for good instead of doing it
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI | FOF_WANTNUKEWARNING
    result = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
    if result != 0 or op.fAnyOperationsAborted or Path(path).exists():
        raise ArchiveError("delete_failed", f"Recycle Bin: code {result}")
    return True
