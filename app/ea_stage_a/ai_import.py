"""Import card summaries written by an AI assistant (Copilot, ChatGPT, ...).

The assistant is asked to answer with JSON. Its answers are rarely perfect, so
parsing is lenient: code fences, a bare list, Chinese key names, a single
string where a list belongs, and dates like 2025/3/7 are all accepted. Every
correction is reported as a warning in the preview, and nothing is written
until the person confirms the preview.

Files are linked by path. An assistant usually only knows the file *names*, so
a name that is not a path is looked up, in order: relative to the base folder,
among files the archive already links, then anywhere under the base folder.
A name that matches more than one file is never guessed.
"""
import json
import os
import re
from datetime import date
from pathlib import Path

from .store import ArchiveError, norm

FORMAT = "engineering-archive-import"
MAX_CARDS = 500
MAX_FILES_PER_CARD = 50
MAX_WALK = 20000

KEYS = {
    "title": ("title", "標題", "名稱", "name"),
    "summary": ("summary", "摘要", "description", "說明"),
    # Recognize legacy answers for a warning only. No note value enters an import item.
    "notes": ("notes", "note", "備註", "筆記", "個人備註", "备注", "个人备注"),
    "content_date": ("content_date", "date", "日期", "內容日期"),
    "categories": ("categories", "category", "分類"),
    "tags": ("tags", "tag", "標籤"),
    "files": ("files", "file", "attachments", "paths", "檔案", "附件"),
    "card": ("card", "code", "card_code", "代號", "卡片代號", "卡片"),
}


def card_code(card_id):
    """The short code a prompt uses for an existing card, e.g. C-1a2b3c."""
    return "C-" + card_id[:6]


def find_by_code(cards, code):
    """The card a code points to, or None. Accepts C-1a2b3c, c1a2b3c, 1a2b3c (and longer prefixes)."""
    if not isinstance(code, str):
        return None
    hexpart = re.sub(r"^\s*c\s*-?\s*", "", code.strip().lower())
    if not re.fullmatch(r"[0-9a-f]{4,32}", hexpart):
        return None
    found = [c for c in cards if c["id"].startswith(hexpart)]
    return found[0] if len(found) == 1 else None
LIMITS = {"title": 300, "summary": 10000}


def _strip_wrapping(raw):
    s = raw.lstrip("﻿").strip()
    fence = re.search(r"```(?:json|JSON)?\s*\n(.*?)```", s, re.S)
    if fence:
        s = fence.group(1).strip()
    return s


# A single backslash starting a LaTeX command (\\frac, \\nu) or symbol (\\{ \\, \\%), not a JSON escape
# such as \\n followed by Chinese text.
_SINGLE_BACKSLASH = re.compile(r"(?<!\\)\\(?=[a-zA-Z]{2,}|[{}|,;:!%#&_^ ])")


def _fix_latex_escapes(s):
    """AI answers often write LaTeX with single backslashes inside JSON strings ("$\\frac{a}{b}$" as
    "$\frac{a}{b}$"). In JSON that is either an error (\\c) or, worse, silently something else
    (\\f is a form feed, \\t a tab, \\n a newline). Inside $...$ every single backslash is LaTeX,
    so it is doubled there; \\( \\) \\[ \\] delimiters are fixed wherever they appear."""
    s = re.sub(r"\$[^$\n]*\$", lambda m: _SINGLE_BACKSLASH.sub(r"\\\\", m.group(0)), s)
    return re.sub(r"(?<!\\)\\([()\[\]])", r"\\\\\1", s)


def parse(raw):
    """Return (entries, warnings). Raises ArchiveError('import_unreadable')."""
    if not isinstance(raw, str) or not raw.strip():
        raise ArchiveError("import_unreadable", "empty")
    s = _fix_latex_escapes(_strip_wrapping(raw))
    warnings = []

    def load(text):
        try:
            return json.loads(text)
        except ValueError as e:
            if "escape" not in str(e):
                raise
            # A backslash JSON does not allow at all (\\a, \\c, \\%) can only be meant literally.
            return json.loads(re.sub(r'(?<!\\)\\(?![\\"/bfnrtu])', r"\\\\", text))
    try:
        data = load(s)
    except ValueError:
        # Text around the JSON ("Here is your summary: {...} Hope it helps").
        starts = [i for i in (s.find("{"), s.find("[")) if i >= 0]
        end = max(s.rfind("}"), s.rfind("]"))
        if not starts or end <= min(starts):
            raise ArchiveError("import_unreadable", "no JSON found")
        try:
            data = load(s[min(starts):end + 1])
            warnings.append("extra_text")
        except ValueError as e:
            raise ArchiveError("import_unreadable", str(e)) from e
    if isinstance(data, dict):
        cards = next((data[k] for k in ("cards", "卡片", "items") if k in data), None)
        if cards is None:
            cards = [data] if any(k in data for names in KEYS.values() for k in names) else None
    else:
        cards = data
    if not isinstance(cards, list):
        raise ArchiveError("import_unreadable", "no card list")
    if len(cards) > MAX_CARDS:
        raise ArchiveError("import_too_many", MAX_CARDS)
    return cards, warnings


def _field(entry, key):
    for name in KEYS[key]:
        if name in entry:
            return entry[name]
    return None


def _as_list(value):
    if value is None or value == "":
        return []
    if isinstance(value, (str, dict)):
        return [value]
    return value if isinstance(value, list) else [value]


def _clean_date(value, warnings):
    if value in (None, ""):
        return None
    m = re.fullmatch(r"\s*(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?\s*", str(value))
    try:
        if not m:
            raise ValueError()
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3))).isoformat()
    except ValueError:
        warnings.append("date_dropped")
        return None


def _clean_tags(value, warnings):
    out, seen = [], set()
    for item in _as_list(value):
        if isinstance(item, dict):
            name, group = str(item.get("name", "")), str(item.get("group", "") or "")
        elif isinstance(item, str):
            parts = re.split(r"[:：]", item, maxsplit=1)
            group, name = (parts[0], parts[1]) if len(parts) == 2 else ("", item)
        else:
            warnings.append("tag_dropped")
            continue
        name, group = name.strip().lstrip("#").strip()[:80], group.strip()[:40] or "自訂"
        if not name:
            continue
        if (norm(group), norm(name)) not in seen:
            seen.add((norm(group), norm(name)))
            out.append({"name": name, "group": group})
    if len(out) > 100:
        warnings.append("tags_trimmed")
        out = out[:100]
    return out


def _clean_categories(value, warnings):
    out, seen = [], set()
    for item in _as_list(value):
        if not isinstance(item, str) or not item.strip():
            warnings.append("category_dropped")
            continue
        name = item.strip()[:80]
        if norm(name) not in seen:
            seen.add(norm(name))
            out.append(name)
    if len(out) > 30:
        warnings.append("categories_trimmed")
        out = out[:30]
    return out


class _Finder:
    """Resolve the file names an assistant wrote to real files."""

    def __init__(self, archive, base):
        self.archive, self.base = archive, Path(base) if base else None
        self.linked = {}  # normcase(path) -> attachment row with card info
        self.by_name = {}
        for card in archive._all_cards():
            for a in card["attachments"]:
                row = {**a, "card": card}
                self.linked[os.path.normcase(a["path"])] = row
                self.by_name.setdefault(norm(a["name"]), []).append(row)
        self._walked = None

    def _walk(self):
        if self._walked is None:
            self._walked, count = {}, 0
            if self.base and self.base.is_dir():
                for root, dirs, files in os.walk(self.base):
                    dirs[:] = [d for d in dirs if not d.startswith(".")]
                    for f in files:
                        count += 1
                        self._walked.setdefault(norm(f), []).append(os.path.join(root, f))
                        if count >= MAX_WALK:
                            return self._walked
        return self._walked

    def resolve(self, given):
        """Return dict(path, how, linked) or dict(problem=...)."""
        given = given.strip().strip('"').strip()
        if not given:
            return {"problem": "file_empty"}
        p = Path(given).expanduser()
        candidates = [p] if p.is_absolute() else ([self.base / p] if self.base else [])
        for c in candidates:
            if c.is_file():
                full = str(c.absolute())
                return {"path": full, "how": "path", "linked": self.linked.get(os.path.normcase(full))}
        if p.is_absolute() and os.path.normcase(str(p)) in self.linked:
            # The link exists but the original moved; keep the archive's own record.
            row = self.linked[os.path.normcase(str(p))]
            return {"path": row["path"], "how": "path", "linked": row, "missing": True}
        name = norm(p.name)
        known = self.by_name.get(name, [])
        if len(known) == 1:
            return {"path": known[0]["path"], "how": "name_linked", "linked": known[0]}
        if len(known) > 1:
            return {"problem": "file_ambiguous", "choices": [k["path"] for k in known[:5]]}
        found = self._walk().get(name, [])
        if len(found) == 1:
            full = str(Path(found[0]).absolute())
            return {"path": full, "how": "name_folder", "linked": self.linked.get(os.path.normcase(full))}
        if len(found) > 1:
            return {"problem": "file_ambiguous", "choices": found[:5]}
        return {"problem": "file_missing"}


def plan(archive, raw, base=None):
    """Preview an import: what each entry would do, without writing anything."""
    entries, top_warnings = parse(raw)
    vocab = archive.vocabulary()
    known_categories = {norm(c["name"]) for c in vocab["categories"]}
    known_tags = {(norm(t["group"]), norm(t["name"])) for t in vocab["tags"]}
    finder = _Finder(archive, base)
    every = archive.list_cards(state=None) + archive.list_cards(state="ignored")
    items = []
    for index, entry in enumerate(entries):
        item = {"index": index, "warnings": [], "files": [], "action": "new", "target": None, "error": None}
        items.append(item)
        if not isinstance(entry, dict):
            item.update(action="invalid", error="entry_not_object", title="")
            continue
        w = item["warnings"]
        if any(alias in entry for alias in KEYS["notes"]):
            w.append("notes_ignored")
        for key in ("title", "summary"):
            value = _field(entry, key)
            value = "" if value is None else (value if isinstance(value, str) else
                                              "\n".join(map(str, value)) if isinstance(value, list) else str(value))
            if len(value) > LIMITS[key]:
                w.append(key + "_trimmed")
                value = value[:LIMITS[key]]
            item[key] = value.strip()
        item["content_date"] = _clean_date(_field(entry, "content_date"), w)
        item["categories"] = _clean_categories(_field(entry, "categories"), w)
        item["tags"] = _clean_tags(_field(entry, "tags"), w)
        item["new_categories"] = [c for c in item["categories"] if norm(c) not in known_categories]
        item["new_tags"] = [t for t in item["tags"] if (norm(t["group"]), norm(t["name"])) not in known_tags]
        given = [f for f in _as_list(_field(entry, "files")) if isinstance(f, str)]
        if len(given) > MAX_FILES_PER_CARD:
            w.append("files_trimmed")
            given = given[:MAX_FILES_PER_CARD]
        targets, seen = {}, set()
        for g in given:
            r = finder.resolve(g)
            row = {"given": g, **{k: r.get(k) for k in ("path", "how", "problem", "choices")}}
            if r.get("missing"):
                row["problem"] = "file_moved"
            if r.get("path"):
                key = os.path.normcase(r["path"])
                if key in seen:
                    continue
                seen.add(key)
            if r.get("linked"):
                card = r["linked"]["card"]
                row["card_id"] = card["id"]
                targets[card["id"]] = card
            item["files"].append(row)
        code = _field(entry, "card")
        coded = find_by_code(every, code) if code else None
        if code and not coded:
            w.append("card_code_unknown")
        if not (item["title"] or item["summary"] or item["files"] or item["tags"] or item["categories"]
                or (coded and item["content_date"])):
            item.update(action="invalid", error="entry_empty")
            continue
        linked_cards = dict(targets)
        if coded:
            # The code from the prompt says exactly which card this is; files only add to it.
            targets = {coded["id"]: coded}
        elif len(targets) > 1 and all(c["organize_state"] == "unclassified" for c in targets.values()):
            # The AI put files from several inbox cards into one: keep the first card and fold the others into it.
            first = next(iter(targets.values()))
            targets = {first["id"]: first}
        item["absorb"] = []
        if len(targets) == 1:
            keep = next(iter(targets.values()))
            mine = {os.path.normcase(f["path"]) for f in item["files"] if f.get("path")} | {os.path.normcase(a["path"]) for a in keep["attachments"]}
            # Inbox cards whose every file now sits in this card would be left behind as duplicates: they are folded in.
            pseudo = {"id": keep["id"], "attachments": [{"path": x} for x in mine]}
            item["absorb"] = [{"id": c["id"], "title": c["title"]} for c in leftovers(archive, pseudo, list(linked_cards.values()))]
        if len(targets) == 1:
            card = next(iter(targets.values()))
            item["action"] = "update"
            item["target"] = {"id": card["id"], "title": card["title"], "state": card["organize_state"],
                              "revision": card["revision"], "code": card_code(card["id"]),
                              "files": [a["name"] for a in card["attachments"]][:20], "by": "code" if coded else "files"}
        elif len(targets) > 1:
            item["action"] = "skip"
            item["error"] = "files_in_several_cards"
            item["choices"] = [{"id": c["id"], "title": c["title"]} for c in targets.values()]
        if any(f.get("problem") for f in item["files"]):
            w.append("some_files_unresolved")
    summary = {
        "total": len(items),
        "new": sum(i["action"] == "new" for i in items),
        "update": sum(i["action"] == "update" for i in items),
        "problems": sum(bool(i["error"]) or any(f.get("problem") for f in i["files"]) for i in items),
        "new_categories": sorted({c for i in items for c in i.get("new_categories", [])}, key=norm),
        "new_tags": sorted({(t["group"], t["name"]) for i in items for t in i.get("new_tags", [])}),
    }
    summary["new_tags"] = [{"group": g, "name": n} for g, n in summary["new_tags"]]
    # Inbox cards an entry can be pointed at by hand when the AI left out the code.
    inbox = [{"id": c["id"], "code": card_code(c["id"]), "title": c["title"], "revision": c["revision"],
              "files": [a["name"] for a in c["attachments"]][:5]}
             for c in archive.list_cards(state="unclassified")[:300]]
    return {"items": items, "summary": summary, "warnings": top_warnings,
            "base": str(base) if base else None, "inbox": inbox}


def leftovers(archive, card, cards=None):
    """Inbox cards made only for files that this card now holds, and never written in: duplicates to fold in.
    A card with a summary or notes is never touched."""
    have = {os.path.normcase(a["path"]) for a in card["attachments"]}
    for other in cards if cards is not None else archive.list_cards(state="unclassified"):
        if (other["id"] != card["id"] and other["organize_state"] == "unclassified" and other["attachments"]
                and not other["summary"].strip() and not other["notes"].strip()
                and all(os.path.normcase(a["path"]) in have for a in other["attachments"])):
            yield other


def absorb_duplicates(archive, card):
    for other in list(leftovers(archive, card)):
        try:
            archive.delete(other["id"], other["revision"])
        except ArchiveError:
            continue
        yield other["id"]


def edited(item, fields):
    """The entry as the user changed it in the preview. The same checks as for the assistant's JSON apply."""
    item, w = dict(item), []
    item.pop("notes", None)
    for key in ("title", "summary"):
        if key in fields:
            value = fields[key] if isinstance(fields[key], str) else ""
            item[key] = value[:LIMITS[key]].strip()
    if "content_date" in fields:
        item["content_date"] = _clean_date(fields["content_date"], w)
    if "categories" in fields:
        item["categories"] = _clean_categories(fields["categories"], w)
    if "tags" in fields:
        item["tags"] = _clean_tags(fields["tags"], w)
    return item


def apply(archive, preview, choices, *, review=False):
    """choices: {index: {"action": "new"|"update"|"skip", "revision": int?, "fields": {...}?}}.
    "fields" holds what the user changed in the preview (title, summary, content_date, categories, tags).

    Each card is saved separately so one failure does not lose the others; the
    result lists what happened to every chosen entry."""
    state = "unclassified" if review else "classified"
    results = []
    for item in preview["items"]:
        choice = choices.get(item["index"]) or choices.get(str(item["index"]))
        if not choice or choice.get("action") in (None, "skip"):
            continue
        action = choice["action"]
        try:
            if item["action"] == "invalid":
                raise ArchiveError(item["error"] or "invalid_request")
            if isinstance(choice.get("fields"), dict):
                item = edited(item, choice["fields"])
            if item["action"] == "invalid":
                raise ArchiveError(item["error"] or "invalid_request")
            if action == "update" and isinstance(choice.get("card"), str):
                # Pointed at a card by hand in the preview. The revision sent with it is the one the preview
                # listed (1.9.9): the card changed since then (its summary edited, say) -> conflict, not overwritten.
                chosen = archive.get(choice["card"])
                item = {**item, "target": {"id": chosen["id"], "revision": chosen["revision"]}}
            if action not in ("new", "update") or (action == "update" and not item["target"]):
                raise ArchiveError("invalid_request")
            paths = [f["path"] for f in item["files"] if f.get("path") and f.get("problem") != "file_moved"]
            if action == "update":
                target = item["target"]
                if choice.get("revision") is not None and choice["revision"] != target["revision"]:
                    raise ArchiveError("conflict")
                old = archive.get(target["id"])
                present = {os.path.normcase(a["path"]) for a in old["attachments"]}
                tags = old["tags"] + [t for t in item["tags"] if (norm(t["group"]), norm(t["name"]))
                                      not in {(norm(o["group"]), norm(o["name"])) for o in old["tags"]}]
                cats = old["categories"] + [c for c in item["categories"]
                                            if norm(c) not in {norm(o) for o in old["categories"]}]
                data = {
                    "title": item["title"] or old["title"],
                    "summary": item["summary"] or old["summary"],
                    "content_date": item["content_date"] or old["content_date"] or "",
                    "tags": tags[:100], "categories": cats[:30],
                    "attachments": [{"id": a["id"]} for a in old["attachments"]]
                                   + [{"path": p} for p in paths if os.path.normcase(p) not in present],
                    # An ignored card stays ignored; review mode never demotes a classified card.
                    "organize_state": old["organize_state"] if old["organize_state"] == "ignored" or
                                      (review and old["organize_state"] == "classified") else state,
                }
                card = archive.save(data, target["id"], target["revision"], preserve_notes=True)
            else:
                data = {k: item[k] for k in ("title", "summary", "tags", "categories")}
                data["content_date"] = item["content_date"] or ""
                data["attachments"] = [{"path": p} for p in paths]
                data["organize_state"] = state
                card = archive.save(data)
            # Inbox cards whose files all went into this card are now duplicates: remove them. The files stay
            # linked (to this card), and the watched folder keeps following them through this card.
            absorbed = sum(1 for _ in absorb_duplicates(archive, card))
            results.append({"index": item["index"], "ok": True, "action": action, "id": card["id"],
                            "title": card["title"], "absorbed": absorbed})
        except ArchiveError as e:
            results.append({"index": item["index"], "ok": False, "action": action, "error": e.code,
                            "detail": e.detail})
    return results


PROMPT = """請幫我整理下面這些檔案，為每一份（或每一組相關的）檔案寫一張「資料卡」。
只回覆一段 JSON，不要加任何說明文字。格式如下：

{{
  "format": "engineering-archive-import",
  "version": 1,
  "cards": [
    {{
      "title": "簡短標題，30 字以內",
      "summary": "3～5 句摘要：這份資料是什麼、重點內容、重要的數字和結論",
      "content_date": "資料本身的日期，格式 YYYY-MM-DD；不確定就留空字串",
      "categories": ["從下面的現有分類中挑 1～2 個"],
      "tags": ["群組:標籤", "例如 地點:京都", "例如 年份:2026"],
      "files": ["檔名.xlsx", "同一張卡的其他檔名.pptx"],
      "card": "卡片代號，例如 C-1a2b3c（我有列出卡片時必填）"
    }}
  ]
}}

規則：
- 僅使用以上欄位，個人備註由我本人撰寫，請勿提供或改動。
- 如果最後有「要整理的卡片」清單：每張卡片寫一筆，card 填清單上的代號（一字不差），files 填那一列的檔名。
- files 請寫完整的檔名（含副檔名），和我給你的檔名一模一樣。
- 同一主題的多個檔案可以放在同一張卡裡。
- 沒把握的欄位寫空字串 ""，不要猜。
- 數字、型號、單位請照原文抄寫。
- 公式請用 LaTeX：行內用 $...$ 包住，例如 $a^2 + b^2 = c^2$；JSON 字串裡的反斜線要寫成兩個。
{vocab}"""


def card_list(archive, card_ids):
    """Lines like  C-1a2b3c｜9.24.pptx、9.24_data.xlsx｜W39  for the cards a prompt is about."""
    lines = []
    for cid in card_ids[:100]:
        try:
            card = archive.get(cid)
        except ArchiveError:
            continue
        names = [a["name"] for a in card["attachments"]]
        folder = os.path.basename(os.path.dirname(card["attachments"][0]["path"])) if card["attachments"] else ""
        shown = "、".join(names[:8]) + (f" 等 {len(names)} 份" if len(names) > 8 else "") if names else "（沒有檔案）" + card["title"]
        lines.append("｜".join(x for x in (card_code(card["id"]), shown, folder) if x))
    return lines


def prompt_text(archive, card_ids=None):
    vocab = archive.vocabulary()
    cats = [c["name"] for c in vocab["categories"]]
    groups = {}
    for t in vocab["tags"]:
        groups.setdefault(t["group"], []).append(t["name"])
    lines = []
    if cats:
        lines.append("- 現有分類（盡量從這裡選）：" + "、".join(cats))
    else:
        lines.append("- 目前還沒有分類，請自己用簡短的中文分類名稱。")
    if groups:
        sample = "；".join(g + "：" + "、".join(names[:12]) for g, names in list(groups.items())[:8])
        lines.append("- 現有標籤（同一件事請用同樣的寫法）：" + sample)
    text = PROMPT.format(vocab="\n".join(lines))
    listed = card_list(archive, card_ids or [])
    if listed:
        text += ("\n\n要整理的卡片（代號｜檔名｜所在資料夾）。我會附上這些檔案；每張卡片請回一筆，card 填代號：\n"
                 + "\n".join(listed))
    return text


def single_prompt(archive, card_id=None, names=()):
    """A prompt for the one card being edited: its code (if saved) and its file names."""
    text = prompt_text(archive)
    code = card_code(card_id) if card_id else None
    shown = "、".join(names[:30]) + (f" 等 {len(names)} 份" if len(names) > 30 else "") if names else "（沒有檔案，請依我提供的內容）"
    text += ("\n\n這次只整理一張卡片，請只回一筆。檔案：" + shown)
    if code:
        text += f"\ncard 請填 {code}。"
    return text


def first_entry(archive, raw, card_id=None):
    """The fields of the AI's answer for the card being edited: the entry with this card's code, or else the first one."""
    preview = plan(archive, raw, None)
    items = [i for i in preview["items"] if i["action"] != "invalid"]
    if not items:
        raise ArchiveError("import_empty")
    mine = next((i for i in items if card_id and i.get("target") and i["target"]["id"] == card_id), items[0])
    return {k: mine[k] for k in ("title", "summary", "content_date", "categories", "tags", "warnings")} | {
        "count": len(items)}

