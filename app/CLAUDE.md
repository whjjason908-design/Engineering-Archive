# CLAUDE.md — notes for AI assistants working on Engineering Archive

Read this before changing anything. It records how the program is built, the rules it must keep,
and the mistakes already made once. Human-facing documents: `tools/root/README.md` (user guide,
Traditional Chinese), `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ARCHITECTURE.md`.

## What it is
A local, offline "engineering knowledge wall" for Windows. Cards link to files on disk (never
copies unless the user turns on "keep copies"), with full-text search inside Office files, PDFs and
zips. A Python standard-library HTTP server on 127.0.0.1 serves a vanilla-JS page, shown in a
Microsoft Edge `--app` window. The owner is an electrical engineer in Taiwan; the UI is Traditional
Chinese first, English second (every string goes through `L('中文', 'English')`).

## Hard rules (do not break these)
1. **Installing Python 3.11+ must be enough.** No `pip install`, no compiled extensions, no network.
   Third-party code is allowed only as pure Python/JS copied into the program with its license:
   `vendor/pypdf` (BSD-3), `ea_web/static/katex` (MIT). Anything optional must switch itself off
   when missing ("有就用，沒有就自動關閉"). pywebview and similar were considered and rejected.
2. **Original files are read-only.** Never write, move, rename or delete a linked file. Linked programs
   (`EXECUTABLE_SUFFIXES`) run only from their original location, only after the user confirms in the UI
   (`run` flag → `platform_run`, working dir = the program's folder; 1.9.3), never from a saved copy. Saved versions live in `<archive>/vault`. Files explicitly stored
   after dropping live in `Dropped/` beside the archive and are included in full backups.
3. **Fictional data only.** Tests, demos and screenshots use invented content (`*_fictional*`,
   "ENTIRELY FICTIONAL SAMPLE"). Never ask the owner for real company files.
4. **Nothing leaves the PC.** The server binds 127.0.0.1, checks Host/Origin, and needs the per-run
   token cookie `ea_t`. CSP is strict (`style-src 'self'`, no inline script): build DOM nodes, set
   styles through CSSOM, never `innerHTML` with data and never `setAttribute('style', …)`.
5. **Data safety.** Schema changes need an explicit upgrade with a snapshot in `backups/` and one
   transaction (`Archive._upgrade`, schema now 4). Freeze the old schema in `tests/legacy_schema.py`
   and test the upgrade field by field. Restores always go into a new folder.
6. **Every change ships as a zip** the owner unzips by hand (no access to their folders).

## Layout (repository root = `app\` in the shipped zip)
| Path | What |
|---|---|
| `launch.py` | Entry point. Under `pythonw.exe` (no console) output goes to `..\logs\`; failures show a message box. Accepts dropped paths. |
| `ea_web/app.py` | Opens the archive, starts the server, opens the Edge window, single instance (`logs\running.json`), window icon + taskbar identity |
| `ea_web/server.py` | `Session` (one open archive, background scan / index / slide-cover / keep-copy threads) and the HTTP handler. `GET_ROUTES` / `POST_ROUTES` map URLs to `Session` methods |
| `ea_web/static/` | `index.html`, `theme.css` (all colours, fonts, sizes as tokens), `app.css` (layout), `js/NN-*.js` (behaviour, see below), `icons/`, `katex/` |
| `ea_web/messages.py` | Bilingual text for every `ArchiveError` code (a test checks none is missing) |
| `ea_web/winshell.py` | Windows AppUserModelID for the shortcut and window (one taskbar button) |
| `ea_stage_a/store.py` | `Archive`: SQLite schema, cards, categories, tags, tag sets, versions |
| `ea_stage_a/inbox.py` | Watched folders, scanning, per-folder defaults and grouping, following moved files |
| `ea_stage_a/content.py` | Text extraction (incl. EPUB, PDF bookmarks) and the derived full-text index (`content-index-2.sqlite3`, compact: integer source ids, cells packed once, folded copy only when different) |
| `ea_stage_a/` others | `name_rules` (tags from file names), `ai_import`, `presets`, `renders` (PowerPoint covers), `vault`, `fullbackup`, `intake` (drag and drop), `excerpts`, `covers` |
| `tools/root/` | Files that sit beside `app\` in the zip: `.cmd` launchers (CRLF!) and the user README |
| `tools/build_package.py` | `python3 tools/build_package.py <version> <outdir>` builds the zip |

## Data conventions worth knowing
- **Subcategories** are ordinary categories named `Parent › Child` (`store.CATEGORY_SEP`, one level only;
  `category_name()` canonicalises input, `category_under()` makes a parent filter match its children).
  No schema change; renaming a parent renames its children; parents with children cannot be deleted/merged.
- **Watched-folder rules** (exclusions, default categories and tags, subfolder rules, grouping, keep copies) live in
  the settings row `watchdefaults:<root id>` as JSON, by category/tag id; `Inbox.readable()` turns them into names,
  `Inbox.exclusion()` builds the skip test used by walk and scan, `Inbox.rules_for()` picks what a new file gets.
- `exclude_dirs` may hold `"*"` (`inbox.ALL_SUBFOLDERS`): only files lying directly in the watched folder,
  including subfolders created later. The UI shows it as the "only this folder's own files" box.
- **File-name rules** (`ea_stage_a/name_rules.py`, settings row `namerules`, by category/tag id): keywords (any),
  exclusions, optional folder names, scope = folder path keys (not watch ids; old ids are mapped on read). `Inbox` applies `NameRules.for_file` to every new card and to files
  joining a folder card; `apply()` adds a rule to existing inbox cards. Plain text (`fold` = NFKC + casefold), never AI.
- `discovered_items.disposition`: `pending` → `tracked` (has a card); `ignored` (card deleted: "no longer collected");
  `old` (left out when the folder was added; collected if it changes). Restoring sets `pending`.
- **AI import codes**: `C-` + first 6 hex of a card id (`ai_import.card_code`); `find_by_code` resolves them.
  The preview can be edited per entry; `apply` takes `choice["fields"]` and runs it through `ai_import.edited()`.
- **Merge / split**: `Archive.merge_cards(main, items)` and `split_card(id, revision, parts)` move attachment rows
  (same ids) and re-point `discovered_items`, so kept copies, the text index and watch tracking follow the files.
- **Deleted watched files**: waits `DELETE_GRACE_SECONDS` (`_missing_since`, persisted in settings `watchmissing`
  so a restart does not reset it) so moves are recognized first; then `Inbox.forget_deleted()` (end of each root's
  scan, only when the root was read without errors): an untouched card (unclassified or classified, no summary/notes,
  no kept copies) whose files are all gone goes to the trash with reason `files_deleted`; an untouched inbox card
  with some files left only loses those. Organized by hand or by a rule makes no difference (the user chose
  this in 1.7.1: the trash can give them back); only a summary, notes or kept copies keep a card on the wall.
  1.7.0's `curated:` setting is no longer written; leftovers are removed with their card.
- **Edited files**: a tracked watched file whose content changed is adopted by `Inbox._accept` (attachment
  sha/size/mtime updated, result `updated`); manual links use `Archive.accept_version` (`/api/attachment/accept`).
  "Show folder" calls `native.platform_reveal` (explorer /select) when the Session uses the real opener.
- **Name rules on existing cards**: `NameRules.apply(id, inbox=True, organized=False)`; organized cards only gain
  categories/tags (the rule's "classify" never changes their state).

## Front-end conventions
- Use `fill(el, ...kids)`, never `el.replaceChildren(...)` directly: optional parts are written as
  `cond ? node : null`, and the DOM would print those as the text "null" (it happened twice).
- `h(tag, props, ...kids)` builds elements; text goes in as text nodes. **`hidden`, `checked` and
  `disabled` are turned into booleans, so pass `true`, never `''`** (1.1.0 shipped an overlay that
  covered the window because of `hidden: ''`; `tests/test_static.py` now guards this).
- State lives in `S`. Routes: `wall`, `editor`, `watch`, `settings`, `vocab`, `import`, `setup`.
- `guard(fn)` shows errors as toasts; `api(path, body)` does JSON calls with the cookie.
- Never rebuild the wall under an open dialog or a selection (`pulse()` marks it stale instead).
- `renderResults()` reuses card elements by key (id, revision, cover, matches, position); keep that, or
  every refresh during scanning re-decodes all cover pictures. The server sets TCP_NODELAY: keep it
  (without it every small answer waits 40–200 ms for a delayed ACK).
- Index size rules (content.py `limited`): table cells that are only numbers are kept for the first `DATA_ROWS` rows
  per sheet; at most `MAX_DATA_CHARS` of cells per file. Per watched folder `watchcontent:<id>` = full/head/none
  (`Inbox.content_mode`); the server passes it as attachment `mode` to `plan`/`index`. An attachment's
  `tableindex:` setting retains long-range numbers in selected sheets/columns, up to the index size limit.
  `find_in_file` searches a file directly, subject to parser and result limits.
- **Scale (1.9.8)**: a watched folder may hold `inbox.MAX_FILES` = 100 000 files. Anything done per file in a scan
  must be O(1): look attachments up by `name COLLATE NOCASE` (index `attachments_name`) or `sha256` (index
  `attachments_sha`, both made by `Archive._lookup_indexes`, not part of the schema version), and discovered files
  by a `path_key` range (`>= prefix AND < prefix-with-next-char`), never by reading a whole table per file.
  Unchanged files are skipped in `scan()` from one read of `discovered_items` and their `last_seen` written in one
  transaction; since 1.9.9 only rows whose `last_seen` is older than `LAST_SEEN_REFRESH` (a day) — nothing reads it for decisions.
  `list_cards` must not loop over all content hits per card. `tests/test_large_folders.py`.
- **Folder cards (1.9.8)**: an attachment whose `path` is a folder. `sha256 = "folder:" + sha256(names inside)`
  (`store.folder_fingerprint`), `size` = number of files. Use `is_folder_sha` / `is_folder_attachment` anywhere that
  reads, copies, hashes or compares file content (vault copies, versions, duplicates, previews, find-in-file) and
  skip those rows. Watch mode `group="folders"` (`inbox.walk_folders` / `_accept_folder`) makes one card per
  first-level subfolder; the deleted check skips entries of the other kind so switching modes is safe. The content
  index stores the names (`content.extract_folder`, loc type `names`). `tests/test_folder_cards.py`.
- `ContentIndex.search` caches results per term until the index changes (`_changed()` on every write). Any new
  code that writes `segments` must call `_changed()`.
- **Safety nets**: `ea_stage_a/backups.py` (daily `workwall-auto-YYYYMMDD.sqlite3`, pruned; `restore_copy` makes a new
  archive) runs from the scan loop via `Session.daily_backup` (off in tests/demo: `auto_backup`). Deleting, merging
  away or emptying a card snapshots it to `settings` key `trash:<id>` (`Archive._trash`), kept `TRASH_DAYS`; any new
  code path that removes a card the user may want back should call `_trash` too.
- **Languages**: `zh-TW` (source text), `zh-CN` (converted from the Traditional text by `toHans` in `01-core.js`; add a
  pair to its table when a converted word reads wrong) and `en`. Write every `L(zh, en)` in Traditional Chinese.
- **Standalone package**: `runtime/` (Python embeddable) and `EngineeringArchive.exe` exist only in the release zip
  (git-ignored). The `.cmd` launchers try `runtime\python.exe`, then `py -3`, then `python`, each run once.
- **Wall scope (1.9.9)**: the wall is `S.stateFilter` `'all'` (organized + inbox) or `'classified'` (organized only),
  chosen by the 全部／已整理 switch and remembered per archive (`ui:wall`, overview `wall_only`). Use `isWall()` /
  `wallState()` from `02-shell.js` wherever code means "the wall", never `stateFilter === 'all'` alone.
- **Card listing (1.9.9)**: `Archive._load_cards` runs its four queries in one read transaction (`_read_cards` does the work);
  keep any new per-card query inside it. One file limit per card: `store.MAX_CARD_FILES` (300) and `MAX_CARD_FILES` in
  `01-core.js`; save, merge, drop, folder add and AI import all use it.
- **AI import previews** are keyed to the archive they were made in (`Session.imports[id]["archive"]`, cleared by `_activate`);
  a hand-picked target card carries the revision the preview listed.
- **Full backup manifest** lists `vault_sha256` (every copy in the zip) and `vault_missing` / `vault_missing_files` (copies the
  database lists that the vault no longer has). `check()` requires every listed copy; `restore()` also compares the database's
  `file_versions` with the zip.
- **Journal mode (1.9.9)**: `workwall.sqlite3` and the content index use WAL (`synchronous=NORMAL`), or DELETE when
  `store.on_network_drive` says the archive folder is on a share (`store.journal_mode`, `Archive.journal`). Any new copy of
  the database must use `Connection.backup()` (never a file copy: recent commits may sit in `-wal`) and then set
  `journal_mode=DELETE` on the copy so a backup stays one file. `Handler._run` answers SQLITE_BUSY/LOCKED as `database_busy`.
- **Diagnostics** (`ea_web/diagnostics.py`): masked by default; never include file contents.
- **Updater** (`ea_web/updater.py`): only for an installed copy (`app/` beside `Data/`); stages into `update/new`,
  a stdlib helper swaps `app` → `app-previous` after the process exits (`Session.exit_request`). `launch.py` applies a
  staged update on start. Windows behaviour (file locks) is only simulated in tests.
- **Saved views**: `settings` key `savedviews` (names, not ids). **Viewer**: `/api/view` serves picture/PDF bytes
  with `frame-ancestors 'self'` (all other responses stay `'none'`).
- **Interface scripts** live in `ea_web/static/js/` as plain classic scripts, loaded in file-name order by
  `index.html` into one shared scope (no modules, no build step): 01-core (state, `h`, `fill`, `api`, dialogs),
  02-shell (loading, routing, rail, Recently deleted), 03-wall, 04-batch, 05-detail (+editor, split, find in file),
  06-pickers, 07-watch, 08-vocab (+file-name rules), 09-settings (+backups, diagnostics), 10-import, 11-drop,
  12-motion (斜鋒 style motion: card leave/arrive via captureCards/playCards, detailIn/detailOut, pageSlide,
  popIn/popOut, captureChips/playChips, barIn/barOut, dropToast; all no-ops unless `motionOn()`), 13-boot (global events incl. arrow keys between cards, and start-up;
  must stay last). A new file needs a matching `<script>` tag (a test checks).
- **Styles**: `data-style` on <html> is `standard` or `slash` (setting `ui:style`). The Slash look is one block at
  the end of app.css scoped to `:root[data-style="slash"]`; `--motion` (2.25, ~0 for Standard or reduced motion)
  scales every duration in CSS and JS. Only user-initiated list changes animate: callers pass `loadCards(true)`.
  Exit copies (`ghostOf(node, rect, host)`) are placed inside a positioned host that keeps the page's classes
  (cards go in a `.m-ghost-layer` beside #grid in the scroll box, carrying the grid's old class), never loose in <body>, or they lose their styles;
  card queries on the grid use `:scope > .card` so those copies are not counted. Measure layout with
  offsetLeft/offsetWidth, not getBoundingClientRect, wherever an element may be mid-animation (fitTopics).
  The wall draws `S.shown` cards (CARD_PAGE = 150 at a time, more via the `.more-cards` line and watchMore);
  logic that needs every card uses `S.cards`, never the DOM. "Recently opened": store.note_opened/recent_cards
  (setting `recentcards`); since 1.8.6 recorded by the server when a card's file is opened (`Session._opened` in
  /api/attachment/open, not for "show folder"), never on a card click; the answer carries `recent` → `applyRecent`.
  /api/recent/open stays for compatibility. Rail group `.rail-recent` (02-shell `recentGroup`) folds; its state is
  setting `ui:recent` (overview `recent_open`, POST /api/settings `recent_open`): the port changes every run, so
  browser storage would not keep it.
  1.9.1: revival (深夜電視 / P4 Revival) added (its block follows reload's). 1.9.4: its transition is
  `p4Aperture` (the picture opens from the centre line; old cards get the same slit cut out via `.m-p4-holed`).
  1.9.4 rules for every transition: copies of the old view lie on `backdropLayer()` (never a flat colour) and
  are animated with `animateCopies`; a list change calls `markSwap()` so rows above the cards change height
  at once (no sliding cards); old views are dimmed with `fadeOld()` (no brightness drop in light themes); never re-assign an
  animation's `startTime` after it started (Chrome restarts clip-path animations: one unclipped frame); ghosts
  from `ghostOf()` correct their own position after insertion (chip ghosts live on .wall, never inside #active);
  clip-path transition animations use fill 'both'; scroll areas use `scrollbar-gutter: stable`; `railSelect()` runs after each rail render (P5 stamp, P4 tune-in, P3 sink). Rules for the
  Persona styles: every colour comes from the palette (a style's own palette may keep its original tones via
  `:not([data-palette=…])` overrides); never give the revealing grid a background or min-height — the layer
  of old cards gets a growing hole instead (`.m-p3-holed`, `.m-p4-holed`, animated @property values); never
  combine a border with clip-path — use border-radius + `corner-shape: bevel` (see the 1.9.1 block at the end
  of app.css). 1.9.2: phantom now uses the other AI's redesign (paper cut-outs, `p5SlashPortal` blade) with
  the 1.9.2 phantom block at the end of app.css on top (cut-outs for tags/categories/filter chips/EMPTY,
  bigger header, title stamp after the blade). viridian (翠蝕幽影, P6 concept, `p6EclipsePortal`) has an
  identity layer: monolith / seal / red thread — the thread colour (--p6-thread) is part of the style.
  Styles (data-style): standard, slash, phantom (怪盜皇家, 1.8.7), reload (蔚藍深潛 / P3 Reload, 1.9.0: the
  last block of app.css, `isReload()` and `p3RipplePortal()` in 12-motion.js, palette "reload"). Phantom page
  entrance = `phantomEnter` (title stamp + panels dealt in; a MutationObserver carries it over when a page draws
  again with its data). Background layers are sized to the window (100vw) so opening the detail does not move
  them. Earlier note — phantom (1.8.7, the `:root[data-style="phantom"] { & … }` block at
  the end of app.css; motion is on for slash and phantom, `isPhantom()` in 12-motion.js). Keep text upright and
  never clip-path anything that has a border or shadow (it cuts them). No full-screen colour wipes on page changes.
  Palettes: orange (default), blackred, yellow, cobalt, teal; old names contrast/phantom map to blackred
  (server OLD_PALETTES). Defaults for a new archive: light / orange / standard.
  Phantom (1.8.8): works with every appearance (forcing dark was tried in 1.8.8 and undone in 1.8.9); its second
  colour --p5-gold is a tint of --accent, never a fixed colour; `font-synthesis: none` (Impact has no bold or
  italic, faked ones blur). The title stripe (.title-row::after) is animated with the title in playTitle.
  Detail opening (Slash, wide windows): `.detail-arriving` lies fixed over the wall while it slides in, then
  `glideCards` adds `has-detail`; renderDetail leaves `has-detail` off while that class is on. The selection bar
  `#batch` is carried over when renderWall rebuilds the header, so barOut can fold it.
  Archive names: setting `archive:name` inside each archive's database (server.set_archive_name); folders on
  disk are never renamed. /api/archive/delete only for non-open, non-demo archives in Data, after typing 刪除;
  native.recycle sends the folder to the Windows Recycle Bin (elsewhere it is moved to Data/.deleted).
  Cards carry `date`/`date_source` (store.shown_date: content date, else newest file date, else creation day).
  Code that runs at load time may only use what earlier files declared; everything else is called later.
- Card tags are all rendered; `fitTopics()` measures them after layout and hides what does not fit behind "+n"
  (reads first, then writes; rows remember the width they were fitted at). Do not go back to counting characters.
- The pickers keep the typed query after a pick (`keepTyping`/`refocus`); `typedText()` ignores text that was
  only used to search when saving. Use it wherever pending picker text is committed.
- The page carries `translate="no"` and Edge starts with `--disable-features=Translate`: the translate bar used to
  reappear every time the window was restored.
- Visual style: compact work wall, restrained amber accent, rounded cards and readable headings.
  Check light and dark themes and narrow windows (≤ 900 px rail collapses to icons).

## Testing
- `python3 run_tests.py` runs everything (≈ 240 tests, stdlib `unittest`). On Windows the owner runs
  `Test_Windows.cmd`. Keep new tests free of real paths and of `zipfile` append mode for non-ASCII
  names (older Python re-encodes them).
- UI changes: drive the page with Playwright + Chrome (`launch.py --data <dir> --no-window`) and look
  at screenshots in light/dark, wide/narrow; check the console for errors. Build a demo archive with
  `python3 -c "from demo_ui import create_ui_demo; create_ui_demo('/tmp/ea_demo', extended=True)"`.
- Cannot be tested off Windows; say so to the owner instead of claiming it works: PowerPoint covers
  (`renders.py`), window icon / taskbar identity (`app.py`, `winshell.py`), the PowerShell file
  picker fallback (`dialogs.py`), `pythonw` launch,
  `Create_Shortcut.cmd`, drops on the desktop shortcut.

## Release checklist
1. Bump `ea_web/__init__.py` (`__version__`) and the title of `tools/root/README.md`.
2. Add the change to `docs/CHANGELOG.md` (with steps the owner can follow to check it) and a row to
   `docs/ROADMAP.md`; update `docs/ARCHITECTURE.md` when a module is added.
3. Run all tests, build with `tools/build_package.py`, unzip the result into an empty folder and run
   the tests there too.
4. Commit and tag `vX.Y.Z`.

## Working with the owner
- Answer in Traditional Chinese. Explain trade-offs plainly and ask before large or irreversible
  changes; deliver in small stages so any version can be rolled back.
- Say clearly what was verified and what could not be (no Windows / PowerPoint here).
- If they paste something that looks like confidential company material (e.g. a full circuit
  diagram), point it out.
