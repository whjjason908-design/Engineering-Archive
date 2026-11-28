# Engineering Archive

Engineering Archive（EA）是本機優先的工程資料整理工具，可將實驗記錄、圖表、
文件和附件收成資料卡，並依關鍵字或量測條件搜尋。內建簡體中文、繁體中文與 English。

## 在 Windows 啟動

**免安裝版（Standalone）**：解壓後雙擊 `EngineeringArchive.exe` 即可，內附 Python 執行環境，不需另外安裝。第一次若出現「Windows 已保護你的電腦」，點「其他資訊 → 仍要執行」。

從原始碼執行：

1. 安裝 Python 3.11 或更新版本：到 <https://www.python.org/downloads/> 下載，安裝畫面勾選 **Add python.exe to PATH**。
2. 解壓整份 zip 後，雙擊 `Create_Shortcut.cmd`：桌面會出現「Engineering Archive」捷徑，以後雙擊它就能開啟。
   不想建捷徑也可以直接執行 `Launch_Windows.cmd`。
3. 想先用虛構資料試操作，可執行 `Try_Synthetic_Demo.cmd`。

分享給別人時傳整個 zip 即可，**不要**附上自己的 `Data\` 資料夾（裡面是你的卡片與檔案紀錄）。

也可在專案根目錄執行 `python app/launch.py --no-window`，再用瀏覽器開啟終端機顯示的本機網址。

## 輕量原生視窗啟動器（Linux / macOS / Windows，選用）

如果想以系統內建 WebView 獨立視窗開啟（非 Electron，直接呼叫本機已安裝的 Python）：

- **Linux / macOS：** 執行 `./native-window/build.sh`（編譯約 850 KB 執行檔至根目錄、自動 `cargo clean` 清掉 `target/`，並註冊到系統搜尋列）。若已編譯過，可用 `./native-window/build.sh --register` 直接註冊。
- **Windows：** 執行 `native-window\build.cmd`（編譯並建立開始功能表捷徑）。
- **刪除整個資料夾時：** Linux（透過符號連結與 `TryExec=`）和 macOS（透過符號連結）會自動從系統搜尋列隱藏；Windows 建議先執行 `native-window\build.cmd --uninstall` 再刪除資料夾（或手動移除開始功能表捷徑）。

詳見 [native-window/README.md](native-window/README.md)。

EA 預設將使用者資料保存在 `Data/`，也可選用其他本機位置。請把實際量測資料、
資料庫、備份和原始附件放在自己的資料目錄。版本庫內的 `app/samples/` 提供虛構的示範資料。

## 測試與打包

在專案根目錄執行：

```sh
python app/run_tests.py
python app/tools/build_package.py 1.9.7 ../ea-release
```

打包工具會重建發行檔案清單，並輸出可解壓執行的 Windows 發行 ZIP。

- [架構](app/docs/ARCHITECTURE.md)
- [更新紀錄](app/docs/CHANGELOG.md)
- [第三方套件](app/vendor/README.md)
