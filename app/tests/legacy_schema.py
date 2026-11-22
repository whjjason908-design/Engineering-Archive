"""Exact table definitions of earlier archive versions, for upgrade tests. Fictional content only.

Copied from the schema each released version created; do not "improve" them, they must stay old.
"""
import json
from pathlib import Path
import sqlite3

APPLICATION_ID = 0x45415741

V1 = """
CREATE TABLE cards (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL,
    notes TEXT NOT NULL, content_date TEXT, tags_json TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE attachments (
    id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    path TEXT NOT NULL, name TEXT NOT NULL, sha256 TEXT NOT NULL,
    size INTEGER NOT NULL, mtime_ns INTEGER NOT NULL,
    UNIQUE(card_id,path)
);
CREATE INDEX attachments_card ON attachments(card_id);
CREATE TABLE remembered_tags (
    group_key TEXT NOT NULL, name_key TEXT NOT NULL,
    group_name TEXT NOT NULL, name TEXT NOT NULL,
    PRIMARY KEY(group_key,name_key)
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""

V2_EXTRA = """
ALTER TABLE cards ADD COLUMN organize_state TEXT NOT NULL DEFAULT 'classified' CHECK(organize_state IN ('classified','unclassified','ignored'));
CREATE TABLE watch_folders (
    id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1,
    last_scan TEXT, error TEXT NOT NULL DEFAULT '');
CREATE TABLE discovered_items (
    path_key TEXT PRIMARY KEY, path TEXT NOT NULL, signature TEXT NOT NULL,
    stable_since REAL NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
    disposition TEXT NOT NULL DEFAULT 'pending', source_state TEXT NOT NULL DEFAULT 'pending',
    card_id TEXT REFERENCES cards(id) ON DELETE SET NULL);
CREATE INDEX discovered_card ON discovered_items(card_id);
"""

# Schema 3 exactly as 0.6.0 - 0.8.1 created it.
V3 = """
CREATE TABLE cards (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL,
    notes TEXT NOT NULL, content_date TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    organize_state TEXT NOT NULL DEFAULT 'classified' CHECK(organize_state IN ('classified','unclassified','ignored')));
CREATE TABLE attachments (
    id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    path TEXT NOT NULL, name TEXT NOT NULL, sha256 TEXT NOT NULL,
    size INTEGER NOT NULL, mtime_ns INTEGER NOT NULL, UNIQUE(card_id,path));
CREATE INDEX attachments_card ON attachments(card_id);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE watch_folders (
    id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1,
    last_scan TEXT, error TEXT NOT NULL DEFAULT '');
CREATE TABLE discovered_items (
    path_key TEXT PRIMARY KEY, path TEXT NOT NULL, signature TEXT NOT NULL,
    stable_since REAL NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
    disposition TEXT NOT NULL DEFAULT 'pending', source_state TEXT NOT NULL DEFAULT 'pending',
    card_id TEXT REFERENCES cards(id) ON DELETE SET NULL);
CREATE INDEX discovered_card ON discovered_items(card_id);
CREATE TABLE categories (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
    position INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE card_categories (
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, PRIMARY KEY(card_id, category_id));
CREATE INDEX card_categories_category ON card_categories(category_id);
CREATE TABLE tags (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, group_name TEXT NOT NULL,
    name_key TEXT NOT NULL, group_key TEXT NOT NULL, created_at TEXT NOT NULL,
    UNIQUE(group_key, name_key));
CREATE TABLE card_tags (
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, PRIMARY KEY(card_id, tag_id));
CREATE INDEX card_tags_tag ON card_tags(tag_id);
"""

STAMP = "2026-11-01T00:00:00+00:00"


def build_v3(directory):
    """An archive exactly as schema 3 left it, with fictional cards."""
    directory = Path(directory)
    directory.mkdir(parents=True)
    con = sqlite3.connect(directory / "workwall.sqlite3")
    con.executescript(f"PRAGMA application_id={APPLICATION_ID}; PRAGMA user_version=3;" + V3)
    con.execute("INSERT INTO cards VALUES ('c1','Synthetic sweep','overview','notes',?,?,?,4,'classified')", ("2026-10-01", STAMP, STAMP))
    con.execute("INSERT INTO cards VALUES ('c2','Synthetic inbox','','',NULL,?,?,1,'unclassified')", (STAMP, STAMP))
    con.execute("INSERT INTO attachments VALUES ('a1','c1','C:/fictional/sweep.csv','sweep.csv','00',10,1)")
    con.execute("INSERT INTO categories VALUES ('k1','Lab log','lab log',0,?)", (STAMP,))
    con.execute("INSERT INTO card_categories VALUES ('c1','k1',0)")
    con.execute("INSERT INTO tags VALUES ('t1','Thermal','Topic','thermal','topic',?)", (STAMP,))
    con.execute("INSERT INTO card_tags VALUES ('c1','t1',0)")
    con.execute("INSERT INTO watch_folders VALUES ('w1','C:/fictional/in',1,NULL,'')")
    con.execute("INSERT INTO settings VALUES ('language','en')")
    con.commit()
    con.close()
    return directory


def build(directory, version):
    """Create an archive exactly as version 1 or 2 left it, with fictional cards in every shape."""
    directory = Path(directory)
    directory.mkdir(parents=True)
    con = sqlite3.connect(directory / "workwall.sqlite3")
    con.executescript(f"PRAGMA application_id={APPLICATION_ID}; PRAGMA user_version={version};" + V1 + (V2_EXTRA if version >= 2 else ""))
    cards = [
        ("c1", "Synthetic sweep", "overview", "notes one", "2026-10-01",
         [{"name": "Thermal", "group": "Topic", "remember": True}, {"name": "draft", "group": "自訂", "remember": False}], ["Lab log", "Shared"]),
        ("c2", "Synthetic note", "", "notes two", None, [{"name": "thermal", "group": "topic", "remember": True}], ["lab LOG"]),
        ("c3", "Synthetic bare", "", "only text", None, [], []),
    ]
    for cid, title, summary, notes, day, tags, categories in cards:
        cols = "id,title,summary,notes,content_date,tags_json,created_at,updated_at,revision"
        con.execute(f"INSERT INTO cards({cols}) VALUES (?,?,?,?,?,?,?,?,3)",
                    (cid, title, summary, notes, day, json.dumps(tags, ensure_ascii=False), STAMP, STAMP))
        if version >= 2 and categories:
            con.execute("INSERT INTO settings VALUES (?,?)", ("categories:" + cid, json.dumps(categories, ensure_ascii=False)))
    con.execute("INSERT INTO attachments VALUES ('a1','c1','C:/fictional/sweep.csv','sweep.csv','00',10,1)")
    con.execute("INSERT INTO remembered_tags VALUES ('topic','thermal','Topic','Thermal')")
    con.execute("INSERT INTO remembered_tags VALUES ('person','colleague a','Person','Colleague A')")   # used by no card
    con.execute("INSERT INTO settings VALUES ('language','en')")
    con.execute("INSERT INTO settings VALUES ('cover:c1','iVBORw0KGgo=')")
    if version >= 2:
        for name in ("Lab log", "Shared", "Unused bucket"):
            con.execute("INSERT INTO settings VALUES (?,?)", ("category-name:" + name.casefold(), name))
        con.execute("UPDATE cards SET organize_state='unclassified' WHERE id='c2'")
        con.execute("INSERT INTO watch_folders VALUES ('w1','c:/fictional',1,NULL,'')")
        con.execute("INSERT INTO discovered_items VALUES ('c:/fictional/sweep.csv','C:/fictional/sweep.csv','sig',0,?,?,'tracked','ok','c1')", (STAMP, STAMP))
    con.commit()
    con.close()
    return directory
