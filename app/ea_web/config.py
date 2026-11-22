"""Where data lives: a Data folder beside the program, inside the folder the user unzipped.

    EngineeringArchive\\          the folder the user keeps
        Launch_Windows.cmd ...
        app\\                     program files; replaced on every update
        Data\\                    never shipped in a zip, so updates leave it alone
            Archive\\             the default archive
            Demo\\                the fictional demo, rebuilt on every demo run
            location.json        which archive to open next time

Data sits beside the program, never inside it, so replacing app\\ cannot touch it.
"""
import json
from pathlib import Path
import shutil

from ea_stage_a.store import ArchiveError, CODE_ROOT, DB_NAME

HOME_DIR = CODE_ROOT.parent
DATA_DIR = HOME_DIR / "Data"
DEMO_MARKER = ".engineering-archive-demo"


def config_path():
    return DATA_DIR / "location.json"


def default_directory():
    return DATA_DIR / "Archive"


def demo_directory():
    return DATA_DIR / "Demo"


def remembered_directory():
    """The archive used last. A path inside the program's home folder is stored relative,
    so moving or renaming the whole EngineeringArchive folder keeps working."""
    p = config_path()
    if p.exists():
        try:
            value = json.loads(p.read_text(encoding="utf-8"))["data_directory"]
            path = Path(value)
        except (OSError, ValueError, KeyError, TypeError):
            raise ArchiveError("invalid_directory", p)
        return path if path.is_absolute() else HOME_DIR / path
    return default_directory()


def remember_directory(path):
    path = Path(path).resolve()
    try:
        value = str(path.relative_to(HOME_DIR.resolve()))
    except ValueError:
        value = str(path)
    p = config_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    temp = p.with_name(p.name + ".tmp")
    temp.write_text(json.dumps({"data_directory": value}, ensure_ascii=False), encoding="utf-8")
    temp.replace(p)


def is_demo_archive(directory):
    """True for the archive inside the demo folder, which is rebuilt and never remembered."""
    try:
        return Path(directory).resolve().parent == demo_directory().resolve() and (demo_directory() / DEMO_MARKER).is_file()
    except OSError:
        return False


def find_archives(folder, limit=50):
    """The folder itself and its direct subfolders that hold an archive database."""
    folder = Path(folder)
    found = []
    try:
        if (folder / DB_NAME).is_file():
            found.append(folder)
        for child in sorted(folder.iterdir()):
            if len(found) >= limit:
                break
            if child.is_dir() and (child / DB_NAME).is_file():
                found.append(child)
            elif child.is_dir() and (child / DEMO_MARKER).is_file() and (child / "archive" / DB_NAME).is_file():
                found.append(child / "archive")
    except OSError:
        pass
    return found


def reset_demo():
    """Remove the previous demo so a new one can be built in the same place.
    Only a folder this program marked as its demo is ever removed."""
    target = demo_directory()
    if target.exists():
        if not (target / DEMO_MARKER).is_file():
            raise ArchiveError("not_demo", target)
        shutil.rmtree(target)
    return target
