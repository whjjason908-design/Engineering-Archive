"""Saved copies of linked files ("keep a copy"), stored by content inside the archive folder.

vault/<first two hex digits>/<sha256> holds each distinct content once, so the same file linked
from several cards, or an unchanged file seen again, costs nothing extra. Originals are only read.
A copy is written to a temporary name, checked against its hash, then renamed into place.
"""
import hashlib
import os
from pathlib import Path
import shutil
import stat
import tempfile

from .store import ArchiveError

VAULT = "vault"
MAX_KEEP_BYTES = 1024 * 1024 * 1024        # larger files keep their link only
COPY_DIR = "EngineeringArchive-copies"


class Vault:
    def __init__(self, archive):
        self.archive = archive
        self.dir = Path(archive.directory) / VAULT

    def blob(self, sha256):
        if not (len(sha256) == 64 and all(c in "0123456789abcdef" for c in sha256)):
            raise ArchiveError("not_found")
        return self.dir / sha256[:2] / sha256

    def has(self, sha256):
        return os.path.isfile(self.blob(sha256))

    def available_versions(self, attachment, versions=None):
        if versions is None:
            versions = self.archive.versions_for([attachment["path"]]).get(attachment["path"], [])
        return [v for v in versions if self.has(v["sha256"])]

    def saved_version(self, attachment, *, sha256=None, versions=None):
        """Prefer the attachment's recorded content; keep older saved versions accessible."""
        choices = self.available_versions(attachment, versions)
        wanted = sha256 or attachment["sha256"]
        return next((v for v in choices if v["sha256"] == wanted),
                    choices[0] if choices and sha256 is None else None)

    def read_source(self, attachment):
        """Return the original or the saved bytes, and the hash when reading a saved copy."""
        original = Path(attachment["path"])
        try:
            if original.is_file():
                return original, None
        except OSError:
            pass
        version = self.saved_version(attachment)
        return (self.blob(version["sha256"]), version["sha256"]) if version else (original, None)

    def store(self, path):
        """Copy one file in (once per content). Returns (sha256, size, mtime_ns, new_blob)."""
        before = os.stat(path)
        if before.st_size > MAX_KEEP_BYTES:
            raise ArchiveError("too_large_to_keep", path)
        self.dir.mkdir(exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".incoming-", dir=self.dir)
        h = hashlib.sha256()
        try:
            with os.fdopen(fd, "wb") as out, open(path, "rb") as src:
                for chunk in iter(lambda: src.read(1024 * 1024), b""):
                    h.update(chunk)
                    out.write(chunk)
            after = os.stat(path)
            if (after.st_size, after.st_mtime_ns) != (before.st_size, before.st_mtime_ns):
                raise ArchiveError("file_unstable", path)       # still being written; try again later
            sha = h.hexdigest()
            target = self.blob(sha)
            if target.is_file():
                os.unlink(tmp)
                return sha, after.st_size, after.st_mtime_ns, False
            target.parent.mkdir(exist_ok=True)
            os.replace(tmp, target)
            return sha, after.st_size, after.st_mtime_ns, True
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise

    def keep_pass(self, stop=None, on_progress=None):
        """Save a copy of every file on a "keep" card whose content is new. Returns a summary."""
        result = {"checked": 0, "stored": 0, "versions": 0, "too_large": 0, "unavailable": 0, "busy": 0}
        seen = set()
        for att in self.archive.kept_attachments():
            if stop is not None and stop.is_set():
                break
            key = os.path.normcase(os.path.abspath(att["path"]))
            if key in seen:
                continue
            seen.add(key)
            result["checked"] += 1
            with self.archive.vault_lock:
                try:
                    st = os.stat(att["path"])
                except OSError:
                    result["unavailable"] += 1
                    continue
                latest = self.archive.latest_version(att["path"])
                if latest and latest["size"] == st.st_size and latest["mtime_ns"] == st.st_mtime_ns and self.has(latest["sha256"]):
                    continue
                try:
                    sha, size, mtime_ns, new_blob = self.store(att["path"])
                except ArchiveError as e:
                    result["too_large" if e.code == "too_large_to_keep" else "busy"] += 1
                    continue
                except OSError:
                    result["unavailable"] += 1
                    continue
                result["stored"] += new_blob
                result["versions"] += self.archive.record_version(att["path"], sha, size, mtime_ns)
            if on_progress:
                on_progress(result)
        return result

    def status(self):
        count = size = 0
        if self.dir.is_dir():
            for p in self.dir.glob("??/*"):
                if p.is_file():
                    count += 1
                    size += p.stat().st_size
        return {"files": count, "bytes": size, "folder": str(self.dir)}

    def clean(self):
        """Remove copies unreachable from both active cards and the trash."""
        removed = freed = 0
        with self.archive.vault_lock:
            used = self.archive.forget_unlinked_versions()
            if self.dir.is_dir():
                for p in self.dir.glob("??/*"):
                    if p.is_file() and p.name not in used and not p.name.startswith("."):
                        freed += p.stat().st_size
                        p.unlink()
                        removed += 1
                for p in self.dir.glob(".incoming-*"):
                    p.unlink(missing_ok=True)
        return removed, freed

    def _named_copy(self, sha256, name, folder):
        src = self.blob(sha256)
        if not src.is_file() or not self.archive.version_known(sha256):
            raise ArchiveError("not_found")
        name = Path(name).name or sha256[:12]
        target = Path(folder) / name
        stem, suffix, n = target.stem, target.suffix, 1
        while target.exists():
            n += 1
            target = Path(folder) / f"{stem} ({n}){suffix}"
        shutil.copyfile(src, target)
        return target

    def temp_copy(self, sha256, name):
        """A read-only copy in the temp folder, to open without any risk to the saved copy."""
        with self.archive.vault_lock:
            blob = self.blob(sha256)
            if not blob.is_file() or not self.archive.version_known(sha256):
                raise ArchiveError("not_found")
            folder = Path(tempfile.gettempdir()) / COPY_DIR / sha256[:12]
            folder.mkdir(parents=True, exist_ok=True)
            existing = folder / (Path(name).name or sha256[:12])
            if existing.is_file() and existing.stat().st_size == blob.stat().st_size:
                return existing
            target = self._named_copy(sha256, name, folder)
            os.chmod(target, stat.S_IREAD)
            return target

    def export(self, sha256, name, folder):
        """Copy a saved version out to a folder the person chose, never over an existing file."""
        if not Path(folder).is_dir():
            raise ArchiveError("folder_unavailable", folder)
        return self._named_copy(sha256, name, folder)
