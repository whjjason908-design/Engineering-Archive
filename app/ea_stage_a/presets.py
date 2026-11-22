"""Starter categories for an empty archive ("lazy preset").

Nothing here is applied automatically: the person ticks, renames or drops
entries first. Names that already exist are left alone, so applying twice is
harmless."""
from .store import ArchiveError, norm

CATEGORIES = [
    ("工作文件", "Work documents", "報告、簡報、會議紀錄", "Reports, slides, meeting notes"),
    ("表格與數據", "Sheets & data", "清單、統計、記帳的表格", "Lists, figures, spreadsheets"),
    ("合約與單據", "Contracts & receipts", "合約、發票、收據、保單", "Contracts, invoices, receipts, policies"),
    ("照片與設計", "Photos & designs", "照片、截圖、設計稿", "Photos, screenshots, designs"),
    ("參考資料", "Reference", "說明書、規格、別人分享的資料", "Manuals, specs, things others shared"),
    ("學習筆記", "Learning notes", "看書、上課、查資料時的筆記", "Notes from reading, courses, research"),
    ("生活事務", "Household", "帳單、旅行、證件、健康檢查", "Bills, travel, documents, check-ups"),
    ("個人備忘", "Personal memos", "想法、待確認的事、零散筆記", "Ideas, open questions, loose notes"),
]


def listing(archive):
    have = {norm(c["name"]) for c in archive.vocabulary()["categories"]}
    return {"categories": [{"name": zh, "name_en": en, "hint": hz, "hint_en": he, "exists": norm(zh) in have}
                           for zh, en, hz, he in CATEGORIES]}


def apply(archive, names):
    if not isinstance(names, list) or len(names) > 30:
        raise ArchiveError("invalid_categories")
    created, skipped, seen = [], [], set()
    have = {norm(c["name"]) for c in archive.vocabulary()["categories"]}
    for name in names:
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 80:
            raise ArchiveError("invalid_categories")
        name = name.strip()
        if norm(name) in seen:
            continue
        seen.add(norm(name))
        if norm(name) in have:
            skipped.append(name)
            continue
        archive.create_category(name)
        created.append(name)
    return {"created": created, "skipped": skipped}
