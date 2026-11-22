"""File-name rules: "a file whose name contains one of these words (and none of those) gets these
categories and tags". Plain text matching, no AI: the user writes the words, the program only checks
whether they appear, so the result is predictable.

Rules live in the settings row "namerules" as JSON. Categories and tags are stored by id, like a
watched folder's defaults, so renaming one keeps the rule working.

    {"id", "keywords": [...], "exclude": [...], "folders": bool, "roots": [folder paths] (empty = all),
     "category_ids": [...], "tag_ids": [...], "classify": bool, "enabled": bool}

New files collected by a watched folder get every matching rule (Inbox scan). Cards already in the inbox
can be given a rule afterwards (apply); nothing is ever removed.
"""
import json
import os
import re
import unicodedata
from uuid import uuid4

from .store import ArchiveError, norm, normalize_categories, normalize_tags, now

KEY = "namerules"
MAX_RULES = 200
MAX_WORDS = 20
MAX_WORD = 60


def fold(value):
    """Compare text the way people read it: full-width and half-width, upper and lower case are the same."""
    return unicodedata.normalize("NFKC", str(value)).casefold()


def _words(items):
    if not isinstance(items, list) or len(items) > MAX_WORDS:
        raise ArchiveError("invalid_request")
    out, seen = [], set()
    for w in items:
        if not isinstance(w, str):
            raise ArchiveError("invalid_request")
        w = w.strip()[:MAX_WORD]
        if w and fold(w) not in seen:
            seen.add(fold(w))
            out.append(w)
    return out


def _key(path):
    return os.path.normcase(os.path.abspath(path))


def subject(path, roots):
    """The text a rule looks at for one file: its name, the folders between the (deepest) watched folder
    holding it and the file, and the file's own path key for the scope check."""
    name, key = os.path.basename(path), _key(path)
    best = None
    for root in roots:
        base = _key(root["path"]).rstrip(os.sep) + os.sep
        if key.startswith(base) and (best is None or len(base) > len(best)):
            best = base
    if best:
        return name, os.path.dirname(key)[len(best):].replace(os.sep, "/"), key       # rules compare case-folded
    return name, os.path.basename(os.path.dirname(os.path.abspath(path))), key


def matches(rule, name, folder, key):
    """Does this rule apply to a file? Keywords and exclusions look at the name, and at the folders too
    when the rule says so. A rule limited to some folders applies to files anywhere inside them."""
    if rule["roots"] and not any(key == r or key.startswith(r.rstrip(os.sep) + os.sep) for r in rule["roots"]):
        return False
    hay = fold(name) + ("\n" + fold(folder) if rule["folders"] and folder else "")
    if not any(fold(w) in hay for w in rule["keywords"]):
        return False
    return not any(fold(w) in hay for w in rule["exclude"])


class NameRules:
    def __init__(self, archive):
        self.archive = archive

    # ---- storage --------------------------------------------------------------
    def raw(self, con):
        row = con.execute("SELECT value FROM settings WHERE key=?", (KEY,)).fetchone()
        try:
            value = json.loads(row[0]) if row else []
        except ValueError:
            value = []
        folder_of = {r[0]: _key(r[1]) for r in con.execute("SELECT id, path FROM watch_folders")}

        def scope(items):
            # Rules made before 1.5.2 named watched folders by id; a removed folder's id means nothing now.
            out = []
            for x in items if isinstance(items, list) else []:
                if not isinstance(x, str):
                    continue
                path = folder_of.get(x) if re.fullmatch(r"[0-9a-f]{32}", x) else x
                if path and path not in out:
                    out.append(path)
            return out
        alive = {r[0] for r in con.execute("SELECT id FROM categories")}
        alive_tags = {r[0] for r in con.execute("SELECT id FROM tags")}
        keep = lambda ids, pool: [i for i in (ids if isinstance(ids, list) else []) if isinstance(i, str) and i in pool]
        out = []
        for r in value if isinstance(value, list) else []:
            if not isinstance(r, dict) or not isinstance(r.get("id"), str):
                continue
            words = [w for w in r.get("keywords", []) if isinstance(w, str) and w]
            if not words:
                continue
            out.append({"id": r["id"], "keywords": words, "exclude": [w for w in r.get("exclude", []) if isinstance(w, str) and w],
                        "folders": bool(r.get("folders")), "roots": scope(r.get("roots")),
                        "category_ids": keep(r.get("category_ids"), alive), "tag_ids": keep(r.get("tag_ids"), alive_tags),
                        "classify": bool(r.get("classify")), "enabled": r.get("enabled", True) is not False})
        return out

    def _write(self, con, rules):
        con.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (KEY, json.dumps(rules, ensure_ascii=False)))

    def active(self, con):
        return [r for r in self.raw(con) if r["enabled"]]

    def readable(self):
        """Rules with names instead of ids, as the interface shows them."""
        with self.archive._db() as con:
            rules = self.raw(con)
            cats = {r[0]: r[1] for r in con.execute("SELECT id,name FROM categories")}
            tags = {r[0]: {"name": r[1], "group": r[2]} for r in con.execute("SELECT id,name,group_name FROM tags")}
        return [{**{k: v for k, v in r.items() if k not in ("category_ids", "tag_ids")},
                 "categories": [cats[i] for i in r["category_ids"] if i in cats],
                 "tags": [tags[i] for i in r["tag_ids"] if i in tags]} for r in rules]

    @staticmethod
    def clean(body):
        """Check a rule sent by the interface (names, not ids). Returns the parts, without touching the database."""
        if not isinstance(body, dict):
            raise ArchiveError("invalid_request")
        keywords = _words(body.get("keywords", []))
        if not keywords:
            raise ArchiveError("rule_needs_keyword")
        exclude = _words(body.get("exclude", []))
        roots = body.get("roots", [])
        if not isinstance(roots, list) or len(roots) > 200 or any(not isinstance(x, str) for x in roots):
            raise ArchiveError("invalid_request")
        cats = normalize_categories(body.get("categories", []))
        tags = normalize_tags(body.get("tags", []))
        roots = sorted({_key(x) for x in roots if x.strip()})
        if body.get("scope") == "some" and not roots:
            raise ArchiveError("rule_needs_folder")
        return {"keywords": keywords, "exclude": exclude, "folders": bool(body.get("folders")), "roots": roots,
                "categories": cats, "tags": tags, "classify": bool(body.get("classify")), "enabled": body.get("enabled", True) is not False}

    def save(self, body, rule_id=None):
        rule = self.clean(body)
        if not (rule["categories"] or rule["tags"] or rule["classify"]):
            raise ArchiveError("rule_needs_result")
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            rules = self.raw(con)
            stamp = now()
            stored = {"id": rule_id or uuid4().hex, "keywords": rule["keywords"], "exclude": rule["exclude"], "folders": rule["folders"],
                      "roots": rule["roots"], "classify": rule["classify"], "enabled": rule["enabled"],
                      "category_ids": [self.archive._category_id(con, n, stamp) for n in rule["categories"]],
                      "tag_ids": [self.archive._tag_id(con, t["name"], t["group"], stamp) for t in rule["tags"]]}
            if rule_id:
                at = next((i for i, r in enumerate(rules) if r["id"] == rule_id), None)
                if at is None:
                    raise ArchiveError("not_found")
                rules[at] = stored
            else:
                if len(rules) >= MAX_RULES:
                    raise ArchiveError("too_many_rules")
                rules.append(stored)
            self._write(con, rules)
        return stored["id"]

    def delete(self, rule_id):
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            rules = self.raw(con)
            left = [r for r in rules if r["id"] != rule_id]
            if len(left) == len(rules):
                raise ArchiveError("not_found")
            self._write(con, left)

    def set_enabled(self, rule_id, enabled):
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            rules = self.raw(con)
            rule = next((r for r in rules if r["id"] == rule_id), None)
            if rule is None:
                raise ArchiveError("not_found")
            rule["enabled"] = bool(enabled)
            self._write(con, rules)

    def move(self, rule_id, step):
        with self.archive._db() as con:
            con.execute("BEGIN IMMEDIATE")
            rules = self.raw(con)
            i = next((k for k, r in enumerate(rules) if r["id"] == rule_id), None)
            if i is None:
                raise ArchiveError("not_found")
            j = max(0, min(len(rules) - 1, i + (1 if step > 0 else -1)))
            rules[i], rules[j] = rules[j], rules[i]
            self._write(con, rules)

    # ---- use -----------------------------------------------------------------
    @staticmethod
    def for_file(rules, path, roots):
        """Category ids, tag ids and whether to classify, from every rule that matches this file."""
        name, folder, key = subject(path, roots)
        cats, tags, classify = [], [], False
        for r in rules:
            if matches(r, name, folder, key):
                cats += [c for c in r["category_ids"] if c not in cats]
                tags += [t for t in r["tag_ids"] if t not in tags]
                classify = classify or r["classify"]
        return cats, tags, classify

    def _roots(self, con):
        return [dict(r) for r in con.execute("SELECT id,path FROM watch_folders")]

    def _card_hits(self, rule, cards, roots):
        """Cards with at least one file the rule matches, with the names that matched."""
        out = []
        for card in cards:
            names = []
            for a in card["attachments"]:
                name, folder, key = subject(a["path"], roots)
                if matches(rule, name, folder, key):
                    names.append(a["name"])
            if names:
                out.append((card, names))
        return out

    def preview(self, body, rule_id=None):
        """Which cards a rule (not saved yet) would match: inbox cards it can be applied to, how many
        organized cards also match (they can be included), and how much it overlaps other rules."""
        rule = self.clean(body)
        with self.archive._db() as con:
            roots = self._roots(con)
            others = [r for r in self.raw(con) if r["id"] != rule_id]
        cards = self.archive.list_cards(state=None)
        hits = self._card_hits(rule, cards, roots)
        inbox = [(c, n) for c, n in hits if c["organize_state"] == "unclassified"]
        hit_ids = {c["id"] for c, _ in hits}
        overlaps = []
        for other in others:
            both = [c for c, _ in self._card_hits(other, [c for c, _ in hits], roots)]
            if both:
                overlaps.append({"id": other["id"], "keywords": other["keywords"], "exclude": other["exclude"], "count": len(both),
                                 "titles": [c["title"] for c in both[:5]]})
        return {"inbox": len(inbox), "organized": len(hits) - len(inbox) - sum(1 for c, _ in hits if c["organize_state"] == "ignored"),
                "total": len(hit_ids),
                "sample": [{"id": c["id"], "title": c["title"], "names": n[:3], "state": c["organize_state"]} for c, n in hits[:40]],
                "overlaps": overlaps}

    def apply(self, rule_id, inbox=True, organized=False):
        """Give the cards a saved rule matches its categories and tags (only adds). Inbox cards by default;
        with organized=True also cards already organized, which only gain categories and tags and stay
        organized. Returns how many changed."""
        with self.archive._db() as con:
            rule = next((r for r in self.raw(con) if r["id"] == rule_id), None)
            roots = self._roots(con)
        if rule is None:
            raise ArchiveError("not_found")
        readable = next(r for r in self.readable() if r["id"] == rule_id)
        changed = 0
        cards = (self.archive.list_cards(state="unclassified") if inbox else []) + \
            (self.archive.list_cards(state="classified") if organized else [])
        for card, _ in self._card_hits(rule, cards, roots):
            to_inbox = card["organize_state"] == "unclassified"
            have_c = {norm(x) for x in card["categories"]}
            have_t = {(norm(x["group"]), norm(x["name"])) for x in card["tags"]}
            new_c = [c for c in readable["categories"] if norm(c) not in have_c]
            new_t = [t for t in readable["tags"] if (norm(t["group"]), norm(t["name"])) not in have_t]
            if not (new_c or new_t or (rule["classify"] and to_inbox)):
                continue
            data = {"title": card["title"], "summary": card["summary"], "notes": card["notes"],
                    "content_date": card["content_date"] or "", "tags": (card["tags"] + new_t)[:100],
                    "categories": list(dict.fromkeys(card["categories"] + new_c))[:30],
                    "attachments": [{"id": a["id"]} for a in card["attachments"]]}
            if rule["classify"] and to_inbox:
                data["organize_state"] = "classified"
            try:
                self.archive.save(data, card["id"], card["revision"])
                changed += 1
            except ArchiveError:
                continue
        return changed
