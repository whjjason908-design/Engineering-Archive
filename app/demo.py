"""Create an isolated, entirely synthetic archive and run a small acceptance flow."""
import argparse
from datetime import datetime
import json
from pathlib import Path

from ea_stage_a.native import open_attachment
from ea_stage_a.store import Archive, ArchiveError, CODE_ROOT, fingerprint


def create_demo(output):
    output = Path(output).expanduser().absolute()
    if output.resolve().is_relative_to(CODE_ROOT):
        raise ArchiveError("data_in_code")
    # Never reuse or overwrite a user's folder.
    output.mkdir(parents=True, exist_ok=False)
    sources = output / "synthetic_sources"
    sources.mkdir()
    first = sources / "synthetic_startup.txt"
    first.write_text("ENTIRELY SYNTHETIC / 完全虛構\nACK observed during a fictional startup.\n", encoding="utf-8")
    second = sources / "synthetic_thermal.csv"
    second.write_text("fictional_case,ambient_C,reading_C\nA,25,31\nB,25,33\n", encoding="utf-8")
    before = {p.name: fingerprint(p)["sha256"] for p in (first, second)}
    archive = Archive(output / "archive")
    file_only = archive.save({"attachments": [{"path": str(first)}]})
    note_only = archive.save({"notes": "完全虛構：試用者可只寫備註，不放附件。Synthetic note-only card.",
                              "tags": [{"name": "同事甲", "group": "來源人物"}]})
    multiple = archive.save({"title": "虛構測試集合 / Synthetic test collection",
                             "summary": "Two synthetic source files: startup and thermal readings.",
                             "tags": [{"name": "測試資料", "group": "自訂"}],
                             "attachments": [{"path": str(first)}, {"path": str(second)}]})
    # Fresh connection proves on-disk persistence; external opener is a recording stub.
    reopened = Archive(output / "archive")
    assert len(reopened.list_cards()) == 3
    assert reopened.get(note_only["id"])["notes"] == note_only["notes"]
    requests = []
    for _ in range(3):
        open_attachment(reopened, file_only["id"], file_only["attachments"][0]["id"], opener=requests.append)
    assert requests == [first] * 3
    assert len(list(sources.iterdir())) == 2
    assert {p.name: fingerprint(p)["sha256"] for p in (first, second)} == before
    assert reopened.list_cards("不存在的虛構詞") == []
    report = {"synthetic_only": True, "cards": 3, "source_files": 2,
              "source_bytes_unchanged": True, "recorded_open_requests": 3,
              "real_os_open_tested": False, "database": str(reopened.path)}
    (output / "acceptance.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return reopened


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--output", help="A new, non-existing folder outside the program folder")
    args = p.parse_args()
    output = args.output or str(Path.home() / "EngineeringArchiveData" / ("StageA-Demo-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f")))
    try:
        archive = create_demo(output)
        print("Synthetic acceptance PASS. Data folder:", archive.directory)
        print("Real Windows file opening has NOT been tested by this script.")
    except (OSError, ValueError, ArchiveError) as e:
        p.exit(1, str(e) + "\n")
