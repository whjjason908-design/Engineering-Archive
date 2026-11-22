"""Real slide covers: the first slide of a .pptx, rendered by the PowerPoint installed on this PC.

Nothing here is required. Without Windows, PowerShell or PowerPoint the feature reports itself
as unavailable and covers fall back to the preview embedded in the file.

Safety:
- PowerPoint opens each file read-only and as an untitled copy, so the original is never saved.
- Password-protected decks are not zip files on disk; they are skipped before PowerPoint sees them,
  because PowerPoint would otherwise wait for a password nobody can type.
- A deck that takes too long is abandoned and marked as failed; it is not retried until it changes.
- If PowerPoint was already open, it is borrowed and left open; if we started it, we close it.

Rendered images are derived data in <archive>/covers-cache and can be deleted at any time.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import zipfile

CACHE_DIR = "covers-cache"
RENDER_TYPES = {".pptx", ".pptm", ".ppsx"}
FILE_TIMEOUT = 60       # seconds one deck may take before it is abandoned
BATCH = 12
WIDTH = 960

WORKER = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$jobs = Get-Content -LiteralPath $env:EA_JOBS -Raw -Encoding UTF8 | ConvertFrom-Json
$app = $null; $started = $false
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
  # PowerPoint runs as a single instance: New-Object hands back the running one if it is open.
  # (GetActiveObject can return an object PowerShell cannot call into, so it is not used.)
  $started = @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue).Count -eq 0
  $app = New-Object -ComObject PowerPoint.Application
  Say @{ ready = $true; borrowed = (-not $started) }
  foreach ($j in $jobs) {
    $p = $null; $pv = $null; $step = 'open'
    try {
      # ReadOnly, Untitled (a copy that is never saved over the original), no window.
      $p = $app.Presentations.Open($j.src, -1, -1, 0)
      if ($null -eq $p) {
        # Files from the internet, e-mail or chat open in Protected View, where Open gives nothing back.
        # Stay inside Protected View (read-only, sandboxed) and read the slide from there.
        $step = 'protected'
        $pv = $app.ProtectedViewWindows.Open($j.src)
        if ($null -ne $pv) { $p = $pv.Presentation }
        if ($null -eq $p) { throw 'opened in Protected View' }
      }
      $step = 'slides'
      if ($p.Slides.Count -lt 1) { throw 'no slides' }
      $w = [double]$p.PageSetup.SlideWidth; $h = [double]$p.PageSetup.SlideHeight
      $ow = [int]$env:EA_WIDTH; $oh = [int][Math]::Round($ow * $h / $w)
      $step = $(if ($null -ne $pv) { 'protected-export' } else { 'export' })
      $p.Slides.Item(1).Export($j.out, 'PNG', $ow, $oh)
      Say @{ id = $j.id; ok = $true }
    } catch {
      Say @{ id = $j.id; ok = $false; error = ($step + ': ' + [string]$_.Exception.Message) }
    } finally {
      if ($null -ne $pv) { try { $pv.Close() } catch {} }
      elseif ($null -ne $p) { try { $p.Close() } catch {} }
    }
  }
} catch {
  Say @{ fatal = ('start: ' + [string]$_.Exception.Message) }
} finally {
  if ($started -and $null -ne $app) { try { if ($app.Presentations.Count -eq 0) { $app.Quit() } } catch {} }
  if ($null -ne $app) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) }
}
"""


def powerpoint_available():
    """True when this looks like Windows with PowerPoint registered for automation."""
    if os.name != "nt":
        return False
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, r"PowerPoint.Application\CLSID"):
            pass
    except OSError:
        return False
    return shutil.which("powershell") is not None


def powershell_renderer(jobs, timeout=FILE_TIMEOUT, startup=30):
    """jobs: [{"id", "src", "out"}]. Yields (id, ok, error) as PowerPoint finishes each one.

    One PowerShell process (and at most one PowerPoint start) serves the whole batch. A deck that
    produces no answer within `timeout` seconds stops the batch; it is reported as failed and the
    rest are left for the next batch."""
    with tempfile.TemporaryDirectory(prefix="ea-render-") as tmp:
        jobs_file = Path(tmp) / "jobs.json"
        jobs_file.write_text(json.dumps(jobs, ensure_ascii=False), encoding="utf-8")
        env = {**os.environ, "EA_JOBS": str(jobs_file), "EA_WIDTH": str(WIDTH)}
        script = base64.b64encode(WORKER.encode("utf-16-le")).decode("ascii")
        proc = subprocess.Popen(
            ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", script],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        lines = queue.Queue()

        def pump():
            for raw in proc.stdout:
                lines.put(raw)
            lines.put(None)
        threading.Thread(target=pump, daemon=True).start()
        pending = [j["id"] for j in jobs]
        first = True                           # starting PowerPoint can take a while
        try:
            while pending:
                try:
                    raw = lines.get(timeout=timeout + startup if first else timeout)
                    first = False
                except queue.Empty:
                    yield pending[0], False, "timeout"
                    return
                if raw is None:
                    for jid in pending:
                        yield jid, False, "stopped"
                    return
                try:
                    msg = json.loads(raw.decode("utf-8-sig", "replace"))
                except ValueError:
                    continue
                if "fatal" in msg:                  # PowerPoint could not be reached at all
                    for jid in pending:
                        yield jid, False, msg["fatal"]
                    return
                if "id" in msg and msg["id"] in pending:
                    pending.remove(msg["id"])
                    yield msg["id"], bool(msg.get("ok")), msg.get("error")
        finally:
            if proc.poll() is None:
                proc.kill()
            proc.wait(5)


class RenderCache:
    """PNG covers keyed by file path, size and modification time; failures are remembered too."""

    def __init__(self, archive_dir):
        self.dir = Path(archive_dir) / CACHE_DIR

    @staticmethod
    def key(path, size, mtime_ns):
        raw = f"{os.path.normcase(os.path.abspath(path))}|{size}|{mtime_ns}".encode("utf-8")
        return hashlib.sha1(raw).hexdigest()

    def key_for(self, path):
        st = os.stat(path)
        return self.key(path, st.st_size, st.st_mtime_ns)

    def image(self, key):
        p = self.dir / (key + ".png")
        return p if p.is_file() else None

    def failed(self, key):
        p = self.dir / (key + ".fail")
        if not p.is_file():
            return None
        f = self._read_fail(p)
        if not f["path"] and not f["reason"].startswith("encrypted"):
            # Written before 1.3.2, whose PowerPoint helper had a bug: try once more.
            try:
                p.unlink()
            except OSError:
                pass
            return None
        return f["reason"]

    @staticmethod
    def _read_fail(p):
        text = p.read_text(encoding="utf-8", errors="replace")
        try:
            data = json.loads(text)
            if isinstance(data, dict):
                return {"path": str(data.get("path") or ""), "reason": str(data.get("reason") or "")}
        except ValueError:
            pass
        return {"path": "", "reason": text}                 # written by an older version

    def failures(self, limit=50):
        """Which decks could not be rendered, and why."""
        if not self.dir.is_dir():
            return []
        out = [self._read_fail(p) for p in sorted(self.dir.glob("*.fail"), key=lambda q: q.stat().st_mtime, reverse=True)[:limit]]
        return out

    def forget_failures(self):
        """Try the failed decks again (the images already made are kept)."""
        n = 0
        if self.dir.is_dir():
            for p in self.dir.glob("*.fail"):
                try:
                    p.unlink(); n += 1
                except OSError:
                    pass
        return n

    def status(self):
        if not self.dir.is_dir():
            return {"done": 0, "failed": 0, "bytes": 0}
        done = failed = size = 0
        for p in self.dir.iterdir():
            if p.suffix == ".png":
                done += 1
                size += p.stat().st_size
            elif p.suffix == ".fail":
                failed += 1
        return {"done": done, "failed": failed, "bytes": size}

    def clear(self):
        if self.dir.is_dir():
            shutil.rmtree(self.dir, ignore_errors=True)

    def plan(self, attachments):
        """Attachments that can be rendered and have neither an image nor a failure for their current version."""
        todo, seen = [], set()
        for a in attachments:
            if Path(a["path"]).suffix.lower() not in RENDER_TYPES:
                continue
            try:
                key = self.key_for(a["path"])
            except OSError:
                continue                    # missing or offline: nothing to render now
            if key in seen or self.image(key) or self.failed(key) is not None:
                continue
            seen.add(key)
            todo.append({"id": a["id"], "path": a["path"], "key": key})
        return todo

    def render(self, items, renderer, stop=None):
        """Render up to BATCH items. Returns (done, failed)."""
        self.dir.mkdir(parents=True, exist_ok=True)
        jobs, by_id, paths = [], {}, {}
        for item in items[:BATCH]:
            if not zipfile.is_zipfile(item["path"]):
                # Encrypted decks are stored as OLE files; PowerPoint would ask for a password.
                self._fail(item["key"], "encrypted: not a plain .pptx (password protected or damaged)", item["path"])
                continue
            out = self.dir / (item["key"] + ".tmp.png")
            jobs.append({"id": item["key"], "src": str(Path(item["path"]).absolute()), "out": str(out)})
            by_id[item["key"]] = out
            paths[item["key"]] = item["path"]
        done = failed = 0
        if not jobs:
            return done, len(items[:BATCH])
        failed = len(items[:BATCH]) - len(jobs)
        for key, ok, error in renderer(jobs):
            out = by_id[key]
            if ok and out.is_file() and out.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n":
                os.replace(out, self.dir / (key + ".png"))
                done += 1
            else:
                self._fail(key, error or "no image", paths.get(key))
                failed += 1
            if stop is not None and stop.is_set():
                break
        for p in by_id.values():
            try:
                p.unlink()
            except OSError:
                pass
        return done, failed

    def _fail(self, key, reason, path=None):
        (self.dir / (key + ".fail")).write_text(json.dumps({"path": str(path or ""), "reason": str(reason)[:500]}, ensure_ascii=False), encoding="utf-8")
