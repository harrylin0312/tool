# 舊交接入口（已結束）

2026-11-28 起以 [README.md](README.md) 為專案唯一現況入口。請依任務閱讀 [現行運作流程](docs/WORKFLOW.md)、[本機資料擷取研究](docs/RESEARCH.md) 或 [開發路線圖](docs/ROADMAP.md)。

原始交接文件完整保留於 [bda8ae8 歷史版本](https://github.com/harrylin0312/tool/blob/bda8ae8fb6f3c0d634cd4b10a61211593653761d/bestie/kakaotalk/HANDOFF.md)，供追溯本機工作區、歷史驗證與決策；其中舊數字和實作順序不得覆蓋最新文件。兩輪 QA 原報告仍在 live/。

## Live MVP 正式接入交接

- 已交付的 Live MVP、操作命令及隔離測試見 [Live MVP 實作與驗收](LIVE-MVP-IMPLEMENTATION.md)。R2/R3 私人樣本、全量及 Threads 產物、R4 研究腳本、既有 CSV、雙語 HTML、翻譯與人工引用成果仍可定位。已找回可執行的 SQLCipher 4.12.0。R2 授權啟動工具、R4 定位依賴和 P2 真實驗收暫存庫的原暫存位置已不存在；持續擷取還缺可重用、與現行來源配對的授權解鎖材料。
- 舊版持久庫與新建的空白 P2 庫各自保留。P2 實機驗收曾匯入 3,127 則，未驗收真實歷史與翻譯遷移。若找到可信 P2 與配對見證，優先沿用並驗證。歷史 CSV、雙語 HTML 及人工引用先保存來源證據。經唯一匹配且正文版本相符，才以 `map_legacy` 遷移舊 ID、以 `Repository.translate` 沿用繁中譯文。未匹配歷史須經審核後才發布投影。跨 origin 收藏以舊 ID／資料集映射另行遷移。
- 先取得本機正式讀取授權，核對指定房間的原生身分、真實新訊息、少量 Apple 本機翻譯品質及 Live 更新，再設定私人 HTTPS、安裝 LaunchAgent、驗收 iPhone 網址。原生檔、私有旁路、翻譯、金鑰及操作材料留在 Mac。
- 固定版備援沿用同一簽署 revision，以 `backup-export` 產出候選並由人工部署，`backup-confirm` 從實際 HTTPS 核對。固定版自動部署仍待完成。P2 已有獨立 SQLite 備份與見證約束還原，正式備份目的地、保留排程及隔離還原演練仍待安排。Mac 私人操作文件記錄實際路徑及尚缺項目。
