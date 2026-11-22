# Engineering Archive

Engineering Archive（EA）是本機優先的工程資料整理工具，可將實驗記錄、圖表、
文件和附件收成資料卡，並依關鍵字或量測條件搜尋。內建繁體中文與 English。

## 在 Windows 啟動

1. 安裝 Python 3.11 或更新版本。
2. 解壓整份專案後，執行 `Launch_Windows.cmd`。
3. 想先用虛構資料試操作，可執行 `Try_Synthetic_Demo.cmd`。如需桌面捷徑，可執行 `Create_Shortcut.cmd`。

也可在專案根目錄執行 `python app/launch.py --no-window`，再用瀏覽器開啟終端機顯示的本機網址。

EA 預設將使用者資料保存在 `Data/`，也可選用其他本機位置。請把實際量測資料、
資料庫、備份和原始附件放在自己的資料目錄。版本庫內的 `app/samples/` 提供虛構的示範資料。

## 測試與打包

在專案根目錄執行：

```sh
python app/run_tests.py
python app/tools/build_package.py 1.9.4 ../ea-release
```

打包工具會重建發行檔案清單，並輸出可解壓執行的 Windows 發行 ZIP。

- [架構](app/docs/ARCHITECTURE.md)
- [更新紀錄](app/docs/CHANGELOG.md)
- [第三方套件](app/vendor/README.md)
