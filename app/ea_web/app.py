"""Start the local service and show it in an application-style window."""
import json
import os
from pathlib import Path
import subprocess
import sys
import urllib.request
import webbrowser

from ea_stage_a.store import Archive, ArchiveError, DB_NAME

from . import __version__, lab_window
from .config import config_path, remember_directory, remembered_directory
from .server import Session, serve


def find_app_browser():
    """Edge or Chrome can show a page as a chromeless app window. Edge ships with Windows."""
    if sys.platform != "win32":
        return None
    roots = [os.environ.get(k) for k in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA")]
    for relative in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
        for root in roots:
            if root and (Path(root) / relative).is_file():
                return str(Path(root) / relative)
    return None


ICON = Path(__file__).resolve().parent / "static" / "icons" / "app.ico"


_icon_watch = False        # one watcher per program run


def sharpen_window_icon(title=lab_window.TITLE, wait=20.0, every=3.0, *, binding=None):
    """Best effort, Windows only: give the app window our .ico at the sizes the screen really needs.

    Edge builds the window icon from the page's small favicon and the taskbar enlarges it, which
    looks soft. Setting the icons directly lets Windows pick the matching frame of app.ico.
    - Sizes follow the window's DPI (125 %, 150 % ...): Python is not DPI aware, so plain
      GetSystemMetrics would always answer the 100 % size and the taskbar would enlarge it again.
    - Edge sometimes puts its own icon back later (page reload, waking from sleep), so after the
      first 20 seconds the window is still checked every few seconds for as long as the program runs.
    Nothing depends on this; any failure leaves Edge's own icon in place. What happened is logged once."""
    global _icon_watch
    if sys.platform != "win32" or not ICON.is_file() or _icon_watch:
        return
    _icon_watch = True
    import ctypes
    import threading
    import time
    from ctypes import wintypes

    def run():
        try:
            from . import winshell
            try:
                ctypes.oledll.ole32.CoInitialize(None)
            except OSError:
                pass
            user32 = ctypes.windll.user32
            try:
                user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))   # per-monitor v2, this thread only
            except (AttributeError, OSError):
                pass
            user32.LoadImageW.restype = wintypes.HANDLE
            user32.SendMessageW.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
            user32.SendMessageW.restype = ctypes.c_ssize_t
            icons = {}

            def metric(index, dpi):
                try:
                    if dpi:
                        return user32.GetSystemMetricsForDpi(index, dpi)
                except AttributeError:
                    pass
                return user32.GetSystemMetrics(index)

            def icons_for(hwnd):
                try:
                    dpi = user32.GetDpiForWindow(hwnd)
                except AttributeError:
                    dpi = 0
                if dpi not in icons:
                    big_px, small_px = metric(11, dpi), metric(49, dpi)       # SM_CXICON, SM_CXSMICON
                    big = user32.LoadImageW(None, str(ICON), 1, big_px, big_px, 0x10)
                    small = user32.LoadImageW(None, str(ICON), 1, small_px, small_px, 0x10)
                    icons[dpi] = (big, small or big, big_px, small_px)
                return dpi, icons[dpi]

            found = []
            proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

            def each(hwnd, _):
                if user32.IsWindowVisible(hwnd):
                    buf = ctypes.create_unicode_buffer(256)
                    user32.GetWindowTextW(hwnd, buf, 256)
                    cls = ctypes.create_unicode_buffer(64)
                    user32.GetClassNameW(hwnd, cls, 64)
                    if buf.value == title and cls.value.startswith("Chrome_WidgetWin"):
                        found.append(hwnd)
                return True
            callback = proc(each)
            tagged, logged, start = set(), False, time.monotonic()
            while True:
                found.clear()
                user32.EnumWindows(callback, 0)
                for hwnd in found:
                    if not binding or not binding.current(hwnd):
                        continue
                    dpi, (big, small, big_px, small_px) = icons_for(hwnd)
                    if not big:
                        continue
                    if hwnd not in tagged:
                        # Same taskbar identity as the desktop shortcut: one button, pinned or not.
                        ok = winshell.tag_window(hwnd)
                        tagged.add(hwnd)
                        if not logged:
                            print(f"[icon] window found; dpi={dpi or 'unknown'} icon={big_px}/{small_px}px taskbar-id={'set' if ok else 'failed'}", file=sys.stderr, flush=True)
                            logged = True
                    if user32.SendMessageW(hwnd, 0x007F, 1, 0) != big:            # WM_GETICON: someone changed it
                        user32.SendMessageW(hwnd, 0x0080, 1, big)                 # WM_SETICON, ICON_BIG
                        user32.SendMessageW(hwnd, 0x0080, 0, small)               # ICON_SMALL
                time.sleep(0.5 if time.monotonic() - start < wait else every)
        except Exception as e:
            try:
                print(f"[icon] gave up: {e}", file=sys.stderr, flush=True)
            except Exception:
                pass
    threading.Thread(target=run, name="ea-window-icon", daemon=True).start()


def show(url, *, lab=False, session=None):
    exe = find_app_browser()
    if exe:
        try:
            # The page says it should not be translated (translate="no"); the switch also stops the browser offering it.
            target = url
            if session is not None:
                from .lab_window import LabWindow
                try:
                    session.lab_window = LabWindow(exe)
                    target += session.lab_window.fragment
                except (OSError, AttributeError, ValueError):
                    session.lab_window = None
            subprocess.Popen([exe, "--app=" + target, "--window-size=1440,900", "--disable-features=Translate"], shell=False)
            if session and session.lab_window:
                sharpen_window_icon(binding=session.lab_window)
            return "app"
        except OSError:
            if session is not None:
                session.lab_window = None
    webbrowser.open(url)
    return "browser"


def open_session(directory=None, **options):
    """Open the requested or remembered archive. A failure still starts the UI, on its setup page."""
    try:
        chosen = Path(directory) if directory else remembered_directory()
        if directory is None and config_path().exists() and not (chosen / DB_NAME).is_file():
            raise ArchiveError("missing_archive", chosen)
        archive = Archive(chosen)
        if directory is None:
            remember_directory(archive.directory)
        return Session(archive, persist_location=directory is None, **options)
    except ArchiveError as e:
        return Session(None, startup_error={"code": e.code, "path": str(directory or e.detail or ""),
                                            "from_version": e.info.get("from_version")},
                       persist_location=directory is None, **options)


RUNNING = Path(__file__).resolve().parents[2] / "logs" / "running.json"


def running_instance(paths=None):
    """The address of this program already running (started the normal way), or None.
    With `paths`, they are handed to it (files dropped on the shortcut while it runs)."""
    try:
        info = json.loads(RUNNING.read_text(encoding="utf-8"))
        base, cookie = f"http://127.0.0.1:{int(info['port'])}", {"Cookie": "ea_t=" + str(info["token"])}
        with urllib.request.urlopen(urllib.request.Request(base + "/api/pulse", headers=cookie), timeout=2) as resp:
            if resp.status != 200:
                return None
        if paths:
            req = urllib.request.Request(base + "/api/intake/push", data=json.dumps({"paths": list(paths)}).encode("utf-8"),
                                         headers={**cookie, "Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=20):
                pass
        return f"{base}/?t={info['token']}"
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def bring_to_front(url):
    """Ask our launcher session to restore only its own verified app window."""
    if sys.platform != "win32":
        return False
    from http.client import HTTPConnection, HTTPException
    from urllib.parse import urlsplit, parse_qs
    from contextlib import closing
    try:
        address = urlsplit(url)
        if address.scheme != "http" or address.hostname != "127.0.0.1" or not address.port:
            return False
        token = parse_qs(address.query)["t"][0]
        with closing(HTTPConnection("127.0.0.1", address.port, timeout=2)) as connection:
            connection.request("POST", "/api/window/restore", b"",
                               {"Cookie": "ea_t=" + token, "X-EA-Launcher": "restore"})
            response = connection.getresponse()
            return response.status == 200 and json.loads(response.read(512)).get("restored") is True
    except (OSError, ValueError, TypeError, AttributeError, KeyError, HTTPException):
        return False


def main(directory=None, *, open_window=True, port=0, intake=None):
    # Started twice (a double double-click): bring up another window of the running program
    # instead of a second copy watching the same folders.
    single = directory is None and open_window and not port
    if single:
        url = running_instance(intake)
        if url:
            print("Engineering Archive is already running; switching to its window.", flush=True)
            if not bring_to_front(url):
                show(url)
            return 0
    session = open_session(directory)
    if intake and session.archive is not None:
        session.queue_intake(intake)
    server = serve(session, port=port, idle_exit=open_window)
    if single:
        try:
            RUNNING.parent.mkdir(exist_ok=True)
            RUNNING.write_text(json.dumps({"port": server.port, "token": server.token, "pid": os.getpid()}), encoding="utf-8")
        except OSError:
            single = False
    print("Engineering Archive " + __version__, flush=True)
    print("本機服務已啟動，只接受這台電腦的連線。關閉應用視窗後，這個視窗會自動結束。")
    print("Local service started; this computer only. This console closes after the app window is closed.")
    if session.archive:
        print("資料庫 / Archive:", session.archive.directory, flush=True)
    if open_window:
        show(server.url, session=session)
    else:
        print(server.url, flush=True)
    try:
        server.serve_forever(poll_interval=0.3)
    except KeyboardInterrupt:
        pass
    finally:
        server.stopping.set()
        session.close()
        server.server_close()
        if single:
            try:
                if json.loads(RUNNING.read_text(encoding="utf-8")).get("pid") == os.getpid():
                    RUNNING.unlink()
            except (OSError, ValueError):
                pass
    print("已結束。 Stopped.", flush=True)
    return 0
