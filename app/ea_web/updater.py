"""Updating the program from a new release zip, inside the program (Settings → Update from zip).

Nothing is downloaded: the person picks the zip they were given. The program checks it, unpacks the
new `app` folder and the files beside it into `update\new`, and leaves a small helper script there.
The helper waits until the running program has exited (it cannot replace its own files while running),
renames `app` to `app-previous`, moves the new one in, copies the .cmd files and README, and starts the
program again. If anything fails it puts the old `app` back. `Data` and `logs` are never touched, and the
previous version stays in `app-previous` until the next update, so going back is one folder rename.

Only an installed copy (a folder with app\\ beside Data\\) can update itself this way.
"""
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import zipfile

from ea_stage_a.store import ArchiveError
from . import __version__

APP = Path(__file__).resolve().parents[1]           # .../EngineeringArchive/app
HOME = APP.parent
STAGING = HOME / "update"
MAX_FILES, MAX_BYTES = 5000, 200 * 1024 * 1024
ROOT_FILES = re.compile(r"[\w .-]+\.(cmd|md|txt)", re.I)


def installed():
    return APP.name == "app" and (APP / "launch.py").is_file() and (APP / "ea_web" / "__init__.py").is_file()


def _version_tuple(v):
    # A release candidate comes before the corresponding stable build.
    base, _, rc = v.lower().partition("rc")
    numbers = [int(x) for x in re.findall(r"\d+", base)[:4]]
    return (*numbers, *([0] * (4 - len(numbers))), 0 if rc else 1,
            int(re.search(r"\d+", rc)[0]) if re.search(r"\d+", rc) else 0)


def check(zip_path):
    """Open and check a release zip. Returns what it contains; raises ArchiveError("update_invalid") otherwise."""
    try:
        z = zipfile.ZipFile(zip_path)
    except (OSError, zipfile.BadZipFile) as e:
        raise ArchiveError("update_invalid", str(e)) from e
    with z:
        names = [i for i in z.infolist() if not i.is_dir()]
        if not names or len(names) > MAX_FILES or sum(i.file_size for i in names) > MAX_BYTES:
            raise ArchiveError("update_invalid", "size")
        tops = set()
        for i in names:
            p = PurePosixPath(i.filename)
            if p.is_absolute() or ".." in p.parts or ":" in i.filename or "\\" in i.filename:
                raise ArchiveError("update_invalid", "unsafe name " + i.filename[:80])
            tops.add(p.parts[0])
        if len(tops) != 1:
            raise ArchiveError("update_invalid", "expected one top folder")
        top = tops.pop()
        try:
            init = z.read(f"{top}/app/ea_web/__init__.py").decode("utf-8")
            z.getinfo(f"{top}/app/launch.py")
        except KeyError as e:
            raise ArchiveError("update_invalid", "not an Engineering Archive release") from e
        m = re.search(r'__version__\s*=\s*"([^"]+)"', init)
        if not m:
            raise ArchiveError("update_invalid", "no version")
        version = m.group(1)
        if any(PurePosixPath(i.filename).parts[1:2] == ("Data",) for i in names):
            raise ArchiveError("update_invalid", "contains a Data folder")
    return {"version": version, "current": __version__, "newer": _version_tuple(version) > _version_tuple(__version__),
            "same": _version_tuple(version) == _version_tuple(__version__), "top": top}


def stage(zip_path):
    """Unpack the checked zip into update\\new and write the helper. Returns check()'s result."""
    if not installed():
        raise ArchiveError("update_not_installed")
    info = check(zip_path)
    new = STAGING / "new"
    shutil.rmtree(new, ignore_errors=True)
    new.mkdir(parents=True)
    with zipfile.ZipFile(zip_path) as z:
        for i in z.infolist():
            if i.is_dir():
                continue
            rel = PurePosixPath(i.filename).parts[1:]
            if not rel or (len(rel) == 1 and not ROOT_FILES.fullmatch(rel[0])):
                continue                                 # only app\ and the start files beside it
            if len(rel) > 1 and rel[0] != "app":
                continue
            out = new.joinpath(*rel)
            out.parent.mkdir(parents=True, exist_ok=True)
            with z.open(i) as src, open(out, "wb") as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
    (STAGING / "apply_update.py").write_text(HELPER, encoding="utf-8")
    (STAGING / "ready.json").write_text(json.dumps({"version": info["version"], "from": __version__}), encoding="utf-8")
    return info


def pending():
    try:
        return json.loads((STAGING / "ready.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def cancel():
    shutil.rmtree(STAGING / "new", ignore_errors=True)
    for name in ("ready.json", "apply_update.py"):
        (STAGING / name).unlink(missing_ok=True)


def start_helper(pid=None, relaunch=True):
    """Start the helper, detached, to apply the staged update once process `pid` (this one) has exited."""
    if not pending():
        raise ArchiveError("update_not_ready")
    args = [sys.executable, str(STAGING / "apply_update.py"), "--home", str(HOME), "--pid", str(pid or os.getpid())]
    if relaunch:
        args.append("--relaunch")
    kwargs = {"cwd": str(STAGING), "close_fds": True, "stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    if sys.platform == "win32":
        kwargs["creationflags"] = 0x00000008 | 0x00000200          # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    subprocess.Popen(args, **kwargs)


# The helper runs from update\ with only the standard library, so it does not use the files it replaces.
HELPER = r'''"""Applies a staged Engineering Archive update (written by ea_web/updater.py)."""
import argparse, json, os, shutil, subprocess, sys, time
from pathlib import Path

def alive(pid):
    if sys.platform == "win32":
        import ctypes
        k = ctypes.windll.kernel32
        h = k.OpenProcess(0x00100000, False, pid)          # SYNCHRONIZE
        if not h:
            return False
        try:
            return k.WaitForSingleObject(h, 0) == 0x102     # WAIT_TIMEOUT: still running
        finally:
            k.CloseHandle(h)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False

def log(home, text):
    try:
        (home / "logs").mkdir(exist_ok=True)
        with open(home / "logs" / "update.log", "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + text + "\n")
    except OSError:
        pass

def retry(fn, tries=40):
    for i in range(tries):                     # antivirus or a closing window can hold a file for a moment
        try:
            return fn()
        except OSError:
            if i == tries - 1:
                raise
            time.sleep(0.5)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--home", required=True)
    ap.add_argument("--pid", type=int, required=True)
    ap.add_argument("--relaunch", action="store_true")
    a = ap.parse_args()
    home = Path(a.home)
    staging, app, previous = home / "update", home / "app", home / "app-previous"
    new = staging / "new"
    for _ in range(240):
        if not alive(a.pid):
            break
        time.sleep(0.5)
    else:
        log(home, "the program did not exit; update not applied")
        return 1
    time.sleep(0.5)
    info = json.loads((staging / "ready.json").read_text(encoding="utf-8"))
    if not (new / "app" / "launch.py").is_file():
        log(home, "staged files missing; update not applied")
        return 1
    try:
        if previous.exists():
            retry(lambda: shutil.rmtree(previous))
        retry(lambda: os.replace(app, previous))
        try:
            retry(lambda: os.replace(new / "app", app))
        except OSError:
            if not app.exists():
                os.replace(previous, app)       # put the old version back
            raise
        for f in new.iterdir():
            if f.is_file():
                shutil.copy2(f, home / f.name)
        log(home, "updated %s -> %s" % (info.get("from"), info.get("version")))
    except OSError as e:
        log(home, "update failed, old version kept: %r" % (e,))
        return 1
    finally:
        shutil.rmtree(new, ignore_errors=True)
        (staging / "ready.json").unlink(missing_ok=True)
    if a.relaunch:
        exe = Path(sys.executable)
        quiet = exe.with_name("pythonw.exe")
        run = str(quiet) if sys.platform == "win32" and quiet.is_file() else str(exe)
        flags = 0x00000008 if sys.platform == "win32" else 0
        subprocess.Popen([run, str(app / "launch.py")], cwd=str(home), close_fds=True, creationflags=flags)
    return 0

if __name__ == "__main__":
    sys.exit(main())
'''
