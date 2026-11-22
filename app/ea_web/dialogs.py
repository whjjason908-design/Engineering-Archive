"""Native file and folder pickers.

A browser never reveals the real path of a chosen file, and this archive links
originals by path. So the picker runs on the Python side, in a short-lived
child process that shows the operating system's own dialog.

Two ways to show it, tried in order:
1. tkinter (comes with most Python installs, but is an optional part of the
   Windows installer and is sometimes left out);
2. on Windows, Windows PowerShell with System.Windows.Forms, which is part of
   Windows itself.
The child writes its answer to a temporary file rather than to stdout, so it
works the same whether the program was started with python.exe or pythonw.exe.
Why a way failed is written to the log; the first way that works is reused.
"""
import base64
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from ea_stage_a.store import ArchiveError

TIMEOUT = 900   # a dialog left open this long is given up

_TK_SCRIPT = r"""
import sys
import tkinter as tk
from tkinter import filedialog
kind, title, initial, out_file = sys.argv[1], sys.argv[2], sys.argv[3] or None, sys.argv[4]
root = tk.Tk()
root.withdraw()
try:
    root.attributes('-topmost', True)
except tk.TclError:
    pass
root.update()
if kind == 'folder':
    value = filedialog.askdirectory(parent=root, title=title, mustexist=True, initialdir=initial)
    out = [value] if value else []
elif kind == 'file':
    value = filedialog.askopenfilename(parent=root, title=title, initialdir=initial)
    out = [value] if value else []
else:
    out = list(filedialog.askopenfilenames(parent=root, title=title, initialdir=initial))
root.destroy()
with open(out_file, 'w', encoding='utf-8') as f:
    f.write('\n'.join(out))
"""

# Parameters arrive in environment variables, so no quoting of paths or titles is needed.
_PS_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$kind = $env:EA_PICK_KIND; $title = $env:EA_PICK_TITLE; $start = $env:EA_PICK_START
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.Opacity = 0
$owner.StartPosition = 'CenterScreen'; $owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Show(); $owner.Activate()
$paths = @()
if ($kind -eq 'folder') {
  $d = New-Object System.Windows.Forms.FolderBrowserDialog
  $d.Description = $title; $d.ShowNewFolderButton = $false
  if ($start) { $d.SelectedPath = $start }
  if ($d.ShowDialog($owner) -eq 'OK') { $paths = @($d.SelectedPath) }
} else {
  $d = New-Object System.Windows.Forms.OpenFileDialog
  $d.Title = $title; $d.Multiselect = ($kind -eq 'files'); $d.CheckFileExists = $true
  if ($start) { $d.InitialDirectory = $start }
  if ($d.ShowDialog($owner) -eq 'OK') { $paths = @($d.FileNames) }
}
$owner.Close()
[System.IO.File]::WriteAllLines($env:EA_PICK_OUT, [string[]]$paths, (New-Object System.Text.UTF8Encoding $false))
"""

_lock = threading.Lock()
_working = None          # name of the way that worked last
_failures = {}           # way -> why it failed (for the log and the message)


def _log(text):
    try:
        print("[picker] " + text, file=sys.stderr, flush=True)
    except Exception:
        pass


def _python_for_tk():
    """python.exe rather than pythonw.exe when both exist: errors then reach stderr."""
    exe = Path(sys.executable)
    if exe.name.lower() == "pythonw.exe" and (exe.parent / "python.exe").is_file():
        return str(exe.parent / "python.exe")
    return sys.executable


def _run(way, kind, title, start):
    fd, out_file = tempfile.mkstemp(prefix="ea-pick-", suffix=".txt")
    os.close(fd)
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        if way == "tk":
            cmd = [_python_for_tk(), "-c", _TK_SCRIPT, kind, title, start, out_file]
            env = None
        else:
            encoded = base64.b64encode(_PS_SCRIPT.encode("utf-16-le")).decode("ascii")
            cmd = ["powershell", "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded]
            env = dict(os.environ, EA_PICK_KIND=kind, EA_PICK_TITLE=title, EA_PICK_START=start, EA_PICK_OUT=out_file)
        Path(out_file).write_text("\x00", encoding="utf-8")       # marker: still there means the child never answered
        done = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                              timeout=TIMEOUT, shell=False, env=env, creationflags=flags)
        text = Path(out_file).read_text(encoding="utf-8-sig", errors="replace")
        if done.returncode != 0 or text == "\x00":
            raise RuntimeError(f"exit {done.returncode}: " + done.stderr.decode("utf-8", "replace").strip()[-400:])
        return [line.strip() for line in text.splitlines() if line.strip()]
    finally:
        try:
            os.unlink(out_file)
        except OSError:
            pass


def ways():
    order = ["tk"]
    if os.name == "nt" and shutil.which("powershell"):
        order.append("powershell")
    if _working in order:
        order.remove(_working)
        order.insert(0, _working)
    return order


def pick(kind, title, initial=None):
    """Return a list of absolute paths; empty when the user cancels."""
    global _working
    if kind not in ("files", "file", "folder"):
        raise ArchiveError("invalid_request")
    if not _lock.acquire(blocking=False):
        raise ArchiveError("picker_busy")
    try:
        start = str(initial) if initial and os.path.isdir(str(initial)) else ""
        title = str(title)[:200]
        for way in ways():
            try:
                paths = _run(way, kind, title, start)
            except subprocess.TimeoutExpired:
                return []                                  # left open for a quarter of an hour: treat as cancelled
            except (OSError, subprocess.SubprocessError, RuntimeError) as e:
                _failures[way] = str(e)[:400]
                _log(f"{way} could not open the dialog: {e}")
                continue
            if _working != way:
                _log(f"using {way}")
            _working = way
            return [os.path.normpath(p) for p in paths]
        raise ArchiveError("picker_unavailable", "; ".join(f"{w}: {r}" for w, r in _failures.items()))
    finally:
        _lock.release()
