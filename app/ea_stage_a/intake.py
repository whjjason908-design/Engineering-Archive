"""Files and folders handed to the program by drag and drop.

Two ways in:
- Dropped on the desktop shortcut (or "Send to"): Windows passes full paths; `expand` lists them.
- Dropped into the window: the browser hides paths and only gives name, size, date and content.
  `locate` finds the same file on disk: first among files the archive already links (by content
  hash), then by name and size in the watched folders and the usual places (Desktop, Downloads,
  Documents, folders used recently), confirming with the content hash. Nothing is guessed: two
  different files that both fit are reported as ambiguous.
- A dropped file that cannot be found can be saved into Data\\Dropped and linked from there.
"""
import hashlib
import os
from pathlib import Path
import re
import time

MAX_FOLDER_FILES = 100          # the most attachments a card may have
MAX_DROP_FILES = 300            # the most files listed for one drop (one card each)
MAX_HASH_BYTES = 512 * 1024 * 1024
WALK_LIMIT = 60_000             # entries looked at per locate request
WALK_SECONDS = 6.0
WALK_DEPTH = 6
SKIP_FILES = re.compile(r"^(~\$|\.~lock|~WRL|thumbs\.db$|desktop\.ini$)|\.(tmp|crdownload|part)$", re.I)


def _usable(name):
    return not name.startswith(".") and not SKIP_FILES.search(name)


def folder_files(folder, limit=MAX_FOLDER_FILES):
    """Files under a folder (subfolders included, hidden and temporary files skipped), sorted.
    Returns (paths, how_many_more)."""
    found, more = [], 0
    for root, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and not d.startswith("$"))
        for f in sorted(files):
            if not _usable(f):
                continue
            if len(found) < limit:
                found.append(str(Path(root) / f))
            else:
                more += 1
    return found, more


def expand(paths):
    """Describe dropped paths: files as they are, folders with the files inside them."""
    items, missing = [], []
    for raw in paths:
        p = Path(str(raw).strip().strip('"'))
        if p.is_file():
            items.append({"kind": "file", "path": str(p.absolute()), "name": p.name})
        elif p.is_dir():
            files, more = folder_files(p, MAX_DROP_FILES)
            items.append({"kind": "folder", "path": str(p.absolute()), "name": p.name or str(p), "files": files, "more": more})
        else:
            missing.append(str(raw))
    return {"items": items, "missing": missing}


def common_folders():
    """Where dropped files usually come from, when the program has to look for them."""
    home = Path.home()
    out = [home / "Desktop", home / "Downloads", home / "Documents"]
    for var in ("OneDrive", "OneDriveCommercial", "OneDriveConsumer"):
        if os.environ.get(var):
            base = Path(os.environ[var])
            out += [base / "Desktop", base / "Documents"]
    return out


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _walk_index(folders, wanted):
    """name(lower) -> [paths] for the wanted names, within time and size limits."""
    index, seen, count, start = {}, set(), 0, time.monotonic()
    for top in folders:
        try:
            top = Path(top)
            key = os.path.normcase(str(top.resolve()))
        except OSError:
            continue
        if key in seen or not top.is_dir():
            continue
        seen.add(key)
        base_depth = len(top.parts)
        for root, dirs, files in os.walk(top):
            depth = len(Path(root).parts) - base_depth
            dirs[:] = [] if depth >= WALK_DEPTH else [d for d in dirs if not d.startswith(".") and not d.startswith("$")
                                                       and d.lower() not in ("node_modules", "appdata")]
            for f in files:
                count += 1
                if f.lower() in wanted:
                    index.setdefault(f.lower(), []).append(str(Path(root) / f))
            if count > WALK_LIMIT or time.monotonic() - start > WALK_SECONDS:
                return index, False
    return index, True


def locate(entries, linked, folders):
    """entries: [{"name", "size", "mtime" (ms), "sha256" or None, "rel"}]; linked: attachments
    already in the archive (path, name, size, sha256). Returns one result per entry:
    {"path": str|None, "how": "linked"|"found"|"ambiguous"|"missing", "choices": [...]}"""
    by_sha = {}
    for a in linked:
        by_sha.setdefault(a["sha256"], []).append(a["path"])
    results, pending = [], []
    for e in entries:
        hit = next((p for p in by_sha.get(e.get("sha256") or "", []) if os.path.isfile(p)), None)
        if hit:
            results.append({"path": hit, "how": "linked"})
        else:
            results.append(None)
            pending.append(e)
    complete = True
    if pending:
        index, complete = _walk_index(folders, {str(e["name"]).lower() for e in pending})
        # Linked files with the same name and size are candidates too (moved and re-dropped, say).
        for a in linked:
            if a["name"].lower() in {str(e["name"]).lower() for e in pending}:
                index.setdefault(a["name"].lower(), []).append(a["path"])
    hashes = {}
    for i, e in enumerate(entries):
        if results[i] is not None:
            continue
        cands = []
        for p in dict.fromkeys(index.get(str(e["name"]).lower(), [])):
            try:
                st = os.stat(p)
            except OSError:
                continue
            if st.st_size == e.get("size"):
                cands.append((p, st))
        matches = []
        for p, st in cands:
            if e.get("sha256") and st.st_size <= MAX_HASH_BYTES:
                key = (os.path.normcase(p), st.st_size, st.st_mtime_ns)
                if key not in hashes:
                    try:
                        hashes[key] = sha256_of(p)
                    except OSError:
                        continue
                if hashes[key] == e["sha256"]:
                    matches.append(p)
            elif not e.get("sha256") and e.get("mtime") is not None and abs(st.st_mtime_ns / 1e6 - e["mtime"]) <= 2000:
                matches.append(p)                       # too big to hash in the browser: name, size and time
        same = list(dict.fromkeys(os.path.normcase(os.path.abspath(m)) for m in matches))
        if len(same) == 1:
            results[i] = {"path": matches[0], "how": "found"}
        elif len(same) > 1:
            # Identical copies in several places: any of them is the same content, but let the person pick.
            results[i] = {"path": None, "how": "ambiguous", "choices": matches[:5]}
        else:
            results[i] = {"path": None, "how": "missing"}
    return results, complete


def folder_of(entries, results):
    """For a dropped folder: its location on disk, worked out from where its files were found."""
    roots = {}
    for e, r in zip(entries, results):
        rel = str(e.get("rel") or "")
        if not r.get("path") or "/" not in rel:
            continue
        parts = rel.split("/")
        p = Path(r["path"])
        if p.name.lower() != parts[-1].lower() or len(p.parts) < len(parts):
            continue
        base = Path(*p.parts[:len(p.parts) - len(parts) + 1])     # the dropped folder itself
        roots.setdefault(parts[0], {}).setdefault(str(base), 0)
        roots[parts[0]][str(base)] += 1
    out = {}
    for name, counts in roots.items():
        best = max(counts.items(), key=lambda kv: kv[1])[0]
        if Path(best).is_dir() and Path(best).name.lower() == name.lower():
            out[name] = best
    return out


SAFE_NAME = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def save_dropped(stream, length, name, folder, chunk=1024 * 1024):
    """Write an uploaded file into `folder` under its own name (never over an existing file)."""
    name = SAFE_NAME.sub("_", Path(str(name)).name).strip(" .") or "dropped-file"
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    target, n = folder / name, 1
    while target.exists():
        n += 1
        target = folder / f"{Path(name).stem} ({n}){Path(name).suffix}"
    part = target.with_name(target.name + ".part")
    left = length
    try:
        with open(part, "xb") as out:
            while left > 0:
                data = stream.read(min(chunk, left))
                if not data:
                    raise OSError("upload ended early")
                out.write(data)
                left -= len(data)
        os.replace(part, target)
    except BaseException:
        part.unlink(missing_ok=True)
        raise
    return target
