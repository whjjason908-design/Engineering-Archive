"""A short report for asking for help: versions, this PC's Python and SQLite, the archive's settings,
counts, and recent errors. No file contents. With `masked` (the default) every file, folder,
category, tag and rule word is replaced by a short code, so the report can be shared from work;
the same name always gets the same code, so patterns stay visible."""
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import sqlite3
import sys
import traceback

from . import __version__, dialogs
from .messages import describe

LOG_DIR = Path(__file__).resolve().parents[2] / "logs"
_WIN_PATH = re.compile(r"(?:[A-Za-z]:\\|\\\\)[^\s'\"<>|*?]+")
_POSIX_PATH = re.compile(r"(?<![\w.])/(?:[^\s/'\"]+/)+[^\s'\"]*")


class Masker:
    def __init__(self, on):
        self.on = on

    def code(self, value):
        return "n" + hashlib.sha256(str(value).casefold().encode("utf-8")).hexdigest()[:5]

    def name(self, value):
        """A category, tag, rule word or file name. File names keep their extension."""
        if not self.on or not value:
            return value
        stem, ext = os.path.splitext(str(value))
        return self.code(stem) + (ext.lower() if 0 < len(ext) <= 6 else "")

    def path(self, value):
        if not self.on or not value:
            return value
        value = str(value)
        sep = "\\" if "\\" in value else "/"
        drive = value[:2] if re.match(r"[A-Za-z]:", value) else ""          # Windows paths, whatever this PC is
        rest = value[len(drive):]
        lead = sep * (len(rest) - len(rest.lstrip("\\/")))
        parts = [p for p in re.split(r"[\\/]", rest) if p]
        return drive + lead + sep.join(self.name(p) for p in parts)

    def text(self, value):
        """Free text such as an error message or log line: paths inside it are masked."""
        if not self.on or not value:
            return value
        value = _WIN_PATH.sub(lambda m: self.path(m.group(0)), str(value))
        return _POSIX_PATH.sub(lambda m: self.path(m.group(0)), value)


def _try(fn, fallback=None):
    try:
        return fn()
    except Exception as e:                                  # a report must never fail because one part did
        return fallback if fallback is not None else {"error": f"{type(e).__name__}: {e}"[:300]}


def environment():
    def fts5():
        con = sqlite3.connect(":memory:")
        try:
            con.execute("CREATE VIRTUAL TABLE t USING fts5(x)")
            return True
        except sqlite3.Error:
            return False
        finally:
            con.close()

    def module(name):
        try:
            __import__(name)
            return True
        except Exception:
            return False
    from ea_stage_a.content import pdf_reader
    return {"program": __version__, "python": sys.version.split()[0], "python_build": platform.python_implementation(),
            "pythonw": Path(sys.executable).name, "os": platform.platform(), "machine": platform.machine(),
            "sqlite": sqlite3.sqlite_version, "fts5": _try(fts5, False), "tkinter": module("tkinter"),
            "pdf_reader": bool(_try(pdf_reader, False)), "picker_method": dialogs._working,
            "language": os.environ.get("LANG") or "", "cwd_is_program": Path.cwd() == Path(__file__).resolve().parents[1]}


def recent_log(masker, lines=150):
    """The end of the program's log: only problems (and the lines around them) when names are masked."""
    out = []
    for name in ("engineering-archive.old.log", "engineering-archive.log"):
        p = LOG_DIR / name
        if not p.is_file():
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        out.append(f"--- {name} ({len(text)} lines)")
        out += [masker.text(x)[:400] for x in text[-lines:]]
    return out


def report(session, masked=True):
    """The report as a dict (for the screen) and as text (for the file)."""
    m = Masker(masked)
    data = {"made_at": datetime.now().astimezone().isoformat(timespec="seconds"), "masked": masked, "environment": environment()}
    a = session.archive
    if a is None:
        data["archive"] = None
        data["startup_error"] = _try(lambda: {k: m.text(v) for k, v in (session.startup_error or {}).items()})
    else:
        data["archive"] = {"folder": m.path(str(a.directory)), "counts": _try(a.counts), "trash": _try(a.trash_count),
                           "attachments": _try(lambda: len(a.all_attachments())),
                           "categories": _try(lambda: len(a.vocabulary()["categories"])), "tags": _try(lambda: len(a.vocabulary()["tags"])),
                           "journal": getattr(a, "journal", ""),
                           "view": _try(lambda: a.setting("ui:view", "")), "language": _try(lambda: a.setting("language", ""))}

        def watch():
            out = []
            for r in session.watch()["roots"]:
                d = r.get("defaults") or {}
                out.append({"path": m.path(r.get("display") or r.get("path")), "enabled": r.get("enabled"), "available": r.get("available"),
                            "content": r.get("content"), "group": d.get("group"), "classify": d.get("classify"),
                            "categories": [m.name(c) for c in d.get("categories", [])], "tags": [m.name(t.get("name")) for t in d.get("tags", [])],
                            "exclude_dirs": [m.path(x) if x != "*" else "*" for x in d.get("exclude_dirs", [])], "exclude_exts": d.get("exclude_exts", []),
                            "folder_rules": len(d.get("folder_rules", [])), "problems": [m.text(p) for p in r.get("problems", [])][:10],
                            "error": m.text(r.get("error") or "")})
            return out
        data["watch"] = _try(watch, [])
        data["scan"] = _try(lambda: {k: (m.text(v) if isinstance(v, str) else v) for k, v in session.scan_view().items() if k != "roots_detail"})

        def rules():
            from ea_stage_a.name_rules import NameRules
            return [{"keywords": [m.name(w) for w in r["keywords"]], "exclude": [m.name(w) for w in r["exclude"]], "folders": r["folders"],
                     "scope": [m.path(x) for x in r["roots"]] or "all", "categories": [m.name(c) for c in r["categories"]],
                     "tags": [m.name(t["name"]) for t in r["tags"]], "classify": r["classify"], "enabled": r["enabled"]}
                    for r in NameRules(a).readable()]
        data["name_rules"] = _try(rules, [])

        def index():
            st = session.index_status()
            return {"counts": st.get("counts"), "bytes": st.get("bytes"), "supported": st.get("supported"), "indexing": st.get("indexing"),
                    "largest": [{"file": m.path(x["path"]), "chars": x["chars"], "detail": x["detail"], "mode": x["mode"]} for x in st.get("largest", [])],
                    "problems": [{"file": m.path(x["path"]), "status": x["status"], "detail": m.text(x["detail"])} for x in st.get("problems", [])[:20]]}
        data["text_index"] = _try(index)

        def covers():
            st = session.render_status()
            return {"available": st.get("available"), "enabled": st.get("enabled"), "stalled": m.text(str(st.get("stalled") or "")),
                    "failures": [{"file": m.path(f.get("path", "")), "reason": m.text(f.get("reason", ""))} for f in st.get("failures", [])[:10]]}
        data["covers"] = _try(covers)

        def backups_view():
            st = session.backups(None)
            return {"count": st["count"], "newest": st["items"][0]["at"] if st["items"] else None, "error": m.text(st.get("error") or "")}
        data["backups"] = _try(backups_view)
    data["log"] = _try(lambda: recent_log(m), [])
    text = ["Engineering Archive diagnostics", "Names masked: " + ("yes" if masked else "no"), ""]
    for key, value in data.items():
        if key == "log":
            continue
        text.append(f"## {key}")
        text.append(json.dumps(value, ensure_ascii=False, indent=2, default=str))
        text.append("")
    text.append("## log")
    text += data["log"] or ["(no log)"]
    return data, "\n".join(text) + "\n"
