"""Build the distributable folder and zip:  python tools/build_package.py VERSION OUTPUT_DIR

    EngineeringArchive/
        Launch_Windows.cmd, Try_Synthetic_Demo.cmd, Test_Windows.cmd, README.md,
        LICENSE.txt, THIRD_PARTY_LICENSES.txt and the user guides (使用說明.txt, 使用说明.txt, User_Guide.txt)
        app/      everything else (program, tests, samples, docs)
    (Data/ is created on first run and is never part of the zip.)
"""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import zipfile

SKIP_DIRS = {"__pycache__", ".git", "Data", "logs"}
LAUNCH_FILES = ("Create_Shortcut.cmd", "Launch_Windows.cmd", "Test_Windows.cmd",
                "Try_Synthetic_Demo.cmd", "README.md")
# Copied beside them when present (the repository keeps the license as LICENSE; the package names it LICENSE.txt).
DOC_FILES = (("LICENSE", "LICENSE.txt"), ("LICENSE.txt", "LICENSE.txt"), ("THIRD_PARTY_LICENSES.txt", "THIRD_PARTY_LICENSES.txt"),
             ("使用說明.txt", "使用說明.txt"), ("使用说明.txt", "使用说明.txt"), ("User_Guide.txt", "User_Guide.txt"))


def build(version, out_dir):
    src = Path(__file__).resolve().parents[1]
    out_dir = Path(out_dir).resolve()
    top = out_dir / "EngineeringArchive"
    if out_dir.is_relative_to(src) or top in (src, src.parent):
        raise ValueError("Choose an output directory outside the source tree")
    root_files = src / "tools" / "root"
    if not root_files.is_dir():
        root_files = src.parent               # the unpacked release layout
    if top.exists():
        shutil.rmtree(top)
    app = top / "app"
    shutil.copytree(src, app, ignore=lambda d, names: [n for n in names if n in SKIP_DIRS])
    if (app / "tools" / "root").is_dir():
        shutil.rmtree(app / "tools" / "root")
    for name in LAUNCH_FILES:
        shutil.copy2(root_files / name, top / name)
    for name, target in DOC_FILES:
        if (root_files / name).is_file():
            shutil.copy2(root_files / name, top / target)
    (app / "README.md").unlink(missing_ok=True)
    files = {p.relative_to(app).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
             for p in sorted(app.rglob("*")) if p.is_file() and p.name != "PACKAGE_MANIFEST.json"}
    (app / "PACKAGE_MANIFEST.json").write_text(json.dumps({"version": version, "files": files}, indent=2), encoding="utf-8")
    archive = out_dir / f"Engineering_Archive_v{version}.zip"
    archive.unlink(missing_ok=True)
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(top.rglob("*")):
            if p.is_file():
                z.write(p, p.relative_to(out_dir).as_posix())
    return archive, len(files)


if __name__ == "__main__":
    print(*build(sys.argv[1], sys.argv[2]))
