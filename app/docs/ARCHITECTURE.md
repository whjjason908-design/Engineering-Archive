# 架構

只用 Python 標準函式庫與 SQLite，完全在本機執行，不連網路。外部原始檔案只會以唯讀方式開啟，程式裡沒有修改、移動或刪除原檔的路徑。

## 組成

| 部分 | 位置 | 角色 |
|---|---|---|
| 資料層 | `ea_stage_a/store.py` | SQLite 資料庫、卡片、附件指紋、分類與標籤、升級 |
| 監看 | `ea_stage_a/inbox.py` | 掃描監看資料夾，穩定的新檔建立未分類卡片 |
| 保存副本 | `ea_stage_a/vault.py` | `vault/<sha[:2]>/<sha>` 依內容存一份；版本記錄（`file_versions`）跟著檔案位置而不是卡片，所以編輯、合併卡片不會遺失；背景每 5 分鐘檢查 |
| 完整備份 | `ea_stage_a/fullbackup.py` | 資料庫快照、`vault/` 和代存附件共用一份 ZIP。代存附件在快照中記為保存版本，以 SHA-256 去重。還原到新資料夾 |
| 關鍵字比對 | `ea_stage_a/search.py` | 共用斷詞、數值與單位辨識、詞界及索引篩選規則 |
| 拖放 | `ea_stage_a/intake.py` | 展開捷徑拖入的路徑；拖進視窗的檔案依內容指紋、名稱與大小在已知位置找回原檔；儲存找不到的檔案 |
| 公式 | `ea_web/static/katex/` | KaTeX 0.16（MIT），第一次遇到公式時才載入；以 DOM 方式產生，不需放寬 CSP |
| 工作列 | `ea_web/winshell.py` | 捷徑與 Edge 應用視窗設定同一個 AppUserModelID 與重新啟動指令（ctypes 呼叫 Windows 屬性存放區），讓釘選與執行中的視窗合為一個按鈕；失敗時不影響其他功能 |
| 簡報封面 | `ea_stage_a/renders.py` | 偵測 PowerPoint；一個 PowerShell 程序批次以唯讀方式開啟簡報、匯出第一張投影片；逾時就停；結果快取在 `covers-cache`（可刪） |
| AI 匯入 | `ea_stage_a/ai_import.py` | 解析 AI 回覆的 JSON（寬鬆）、依路徑或檔名對應檔案、產生預覽，確認後逐張寫入；預覽只存在記憶體 |
| 內文索引 | `ea_stage_a/content.py` | 唯讀讀取附件文字與位置（行、儲存格、投影片、頁）；PDF 透過 `vendor/pypdf`（BSD-3，缺少時 PDF 自動視為不支援），存在資料庫旁的 `content-index-2.sqlite3`（1.5 起；舊的 `content-index.sqlite3` 自動刪除） |
| 本機服務 | `ea_web/server.py` | 只在 127.0.0.1 提供 JSON API 與介面檔案；每次啟動產生隨機密鑰 |
| 介面 | `ea_web/static/` | `theme.css`（所有外觀數值）、`app.css`（版面）、`js/NN-*.js`（行為，依功能分成十幾個檔案，依序載入） |
| 啟動 | `ea_web/app.py`、`launch.py` | 開啟資料庫、啟動服務、以 Edge／Chrome 應用程式視窗顯示 |
| 資料位置 | `ea_web/config.py` | 程式旁的 `Data` 資料夾、記住上次的資料庫、示範重建 |

視窗與服務之間保持一條連線（`/api/events`）。視窗關閉時連線中斷，服務在幾秒後結束；服務結束時視窗偵測到斷線並自行關閉。資料變更時服務透過同一條連線通知視窗更新。

## 資料庫 schema 4

- `cards`：標題、概括、筆記、內容日期、整理狀態（unclassified／classified／ignored）、revision、`keep_copies`（schema 4：是否保存副本）。revision 用於衝突檢查：任何影響卡片的修改都會讓它加一，過時的編輯畫面無法覆蓋新內容。
- `attachments`：每張卡片連結的原檔路徑、名稱、SHA-256、大小、修改時間。
- `categories`、`card_categories`：分類是獨立紀錄，有使用者排定的順序；卡片依序連結。
- `tags`、`card_tags`：標籤以（分組, 名稱）為唯一鍵；卡片依序連結。
- `watch_folders`、`discovered_items`：監看根目錄與每個被發現檔案的狀態。
- `file_versions`（schema 4）：保存的版本，以檔案位置（path_key）與內容（SHA-256）為鍵，內容存在 `vault/`。
- `settings`：語言、檢視、主題、自訂封面（`cover:<卡片>`）、監看資料夾收錄方式、簡報封面開關、最近一次完整備份。1.7 添加 `summary_stale:<卡片>`、`tableindex:<附件>` 設定，沿用 schema 4（1.7.0 的 `curated:<卡片>` 自 1.7.1 起不再使用，隨卡片刪除）。

分類與標籤改名、合併、刪除時，所有連結的卡片一起更新並各自 revision 加一，但不改「最近更新」時間。刪除分類或標籤只移除連結，不刪卡片。

## 內文索引

`content-index-2.sqlite3` 是可隨時刪除重建的衍生資料，不改動主資料庫格式，也不放進備份。`sources` 記錄每份附件讀取時的大小、修改時間與結果；`segments` 存文字片段與位置（文字檔每 40 行一段、表格每列一段並保留每格位址、投影片與備忘稿各一段）。背景執行緒在啟動、掃描、存檔後與每分鐘檢查一次，只重讀大小或修改時間改變的檔案。原檔暫時找不到時保留先前的文字。

搜尋時先在 SQLite 用子字串篩選，再比對詞界、數值與單位。多關鍵字會利用附件和位置驗證同一列或投影片是否全部命中。原檔找不到時，優先從符合原記錄的保存版本擷取，若只有較舊的版本則會標出副本來源。索引依附件的來源、副本版本及表格設定決定是否重建。安全限制包括單檔 64 MB、Office 檔內單一部分解壓後 64 MB、整份 256 MB，以及每份附件最多 200 萬字。含 DTD 的 XML 一律拒絕。

## 升級

開啟較舊版本（1 或 2）的資料庫時，必須由使用者確認才升級。升級前先用 SQLite backup 把整份舊資料庫存到 `backups/workwall-…-before-upgrade-vN.sqlite3`，之後所有步驟在同一個交易中完成；任何一步失敗都會完整回復，快照保留。v2 → v3 把每張卡片 JSON 裡的標籤、settings 裡的分類搬到獨立資料表，然後移除舊欄位與舊表。

## 測試

`run_tests.py` 執行 `tests/` 內所有測試，只使用暫存資料夾與虛構檔案，不開任何視窗。`tests/legacy_schema.py` 保存 v1、v2 的原始建表語句，升級測試從真正的舊格式開始。
