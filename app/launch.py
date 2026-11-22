"""Launch Engineering Archive in a local app window.

Started with python.exe (Launch_Windows.cmd) it talks in its console. Started with pythonw.exe
(the desktop shortcut) there is no console: messages go to logs/engineering-archive.log next to
the program, and a failure to start is shown in a message box instead of a vanishing window.
"""
import argparse
from pathlib import Path
import sys

HOME = Path(__file__).resolve().parent.parent
LOG = HOME / "logs" / "engineering-archive.log"


def quiet_mode():
    """Without a console, send output to a small log (the previous run is kept as .old)."""
    try:
        LOG.parent.mkdir(exist_ok=True)
        if LOG.exists():
            LOG.replace(LOG.with_suffix(".old.log"))
        stream = open(LOG, "w", encoding="utf-8", buffering=1)
    except OSError:
        import os
        stream = open(os.devnull, "w", encoding="utf-8")
    sys.stdout = sys.stderr = stream


def tell(message):
    """Show a problem where the person can see it."""
    print(message, flush=True)
    if sys.platform == "win32" and getattr(sys, "_ea_quiet", False):
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(None, message + "\n\n" + str(LOG), "Engineering Archive", 0x10)
        except Exception:
            pass


def apply_staged_update():
    """An update was unpacked but the program was closed instead of restarted: apply it now.
    The helper waits for this process to end, replaces app\\ and starts the program again."""
    staging = HOME / "update"
    if not ((staging / "ready.json").is_file() and (staging / "apply_update.py").is_file() and (staging / "new" / "app").is_dir()):
        return False
    import os
    import subprocess
    flags = 0x00000008 if sys.platform == "win32" else 0
    try:
        subprocess.Popen([sys.executable, str(staging / "apply_update.py"), "--home", str(HOME), "--pid", str(os.getpid()), "--relaunch"],
                         cwd=str(staging), close_fds=True, creationflags=flags)
    except OSError:
        return False
    print("正在套用更新，完成後會自動重新開啟。 Applying the update; the program will start again.", flush=True)
    return True


def main():
    if sys.stdout is None or sys.stderr is None:      # pythonw.exe
        sys._ea_quiet = True
        quiet_mode()
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", help="Archive folder to open (outside the program folder)")
    parser.add_argument("--no-window", action="store_true", help="Print the local address instead of opening a window")
    parser.add_argument("--port", type=int, default=0, help="Fixed local port (default: any free port)")
    parser.add_argument("paths", nargs="*", help="Files or folders dropped on the shortcut (or sent with Send to)")
    args = parser.parse_args()
    if apply_staged_update():
        return 0
    if sys.version_info < (3, 11):
        tell("需要 Python 3.11 以上。 Python 3.11+ is required.")
        return 1
    try:
        from ea_web.app import main as web_main
        return web_main(args.data, open_window=not args.no_window, port=args.port, intake=args.paths)
    except Exception as e:
        import traceback
        traceback.print_exc()
        tell(f"Engineering Archive 無法啟動 / could not start:\n{e}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
