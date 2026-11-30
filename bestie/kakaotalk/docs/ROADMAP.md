# 開發路線圖與驗收門檻

更新於 2026-11-29。擁有者選擇直接交付即時更新版。Mac 私人 HTTPS 是主要路徑，GitHub Pages 保留加密備援。

| 階段 | 狀態 | 完成條件 |
| --- | --- | --- |
| P0 原文批次發布器 | 程式已合併；正式快照首次遷移待辦 | 兩輪 QA 已通過。首次正式遷移須可信 CSV、正式 linkedom、隔離驗證、獨立 commit；不得用合成測試資料。 |
| P1 本機擷取研究 | R1 完成；R2 已唯讀取得 50 則原生樣本，6 組回覆與快照一致，畫面待補驗，見 [PoC](research/LOCAL-EXTRACTION-POC.md)；R3 已盤點原生資料及 Threads 並比對 CSV／HTML，R4 完成原生副本與合成可靠性驗證，實際 App 共用連線、生命週期及畫面仍待驗。見 [增量研究](research/INCREMENTAL-EXTRACTION-REPORT.md)。見 [原生盤點](research/NATIVE-DATA-AUDIT.md) 及 [研究報告](research/LOCAL-EXTRACTION-REPORT.md) | [R1–R4](RESEARCH.md)；完成候選審查、Mac 實機 PoC、正確性及效能測量，決定原生資料讀取是否可採用。 |
| P2 統一資料模型與來源 adapter | P2.3 通過第四輪獨立 QA，52／52 通過，八項缺陷均修正。核心契約凍結於 `aefb5e8`。[第四輪 QA](research/P2-QA-REPORT-ROUND4.md) | 保留穩定 ID、增量游標、回覆、歷史及有效翻譯契約。Mac 長期運行、休眠補抓、App 並行擷取與真正斷電仍待驗。 |
| P3 加密快照與自適應發布 | 隔離候選已完成，待 Work 獨立驗收。[P3 實作](research/P3-IMPLEMENTATION-REPORT.md) | Checkpoint／Delta、Manifest、回退與發布重試、可配置發布政策、最小瀏覽器驗證。正式 Pages 接合與手機備援列入後續。 |
| P4 整合 | P4-B 日期修正已納入。P4-C 發布者認證通過隔離驗收。 | 釘選公鑰、完整驗簽與失敗復原，正式資料首發與原生 Safari 尚待驗。 |
| P5 即時更新 | Live MVP 已實作，合成 SQLCipher 到 Reader 自動更新通過。 | 正式來源授權、LaunchAgent、私人 HTTPS、iPhone Safari 與真實兩批新訊息的端到端驗收。 |

P0 的首次遷移是維護工作，不是 P1 研究的前置阻礙。現在沒有 Mac 可操作時，先完成靜態研究；不能把 Mac 實機測試寫成已完成。現行快照保持可讀，不為測試犧牲穩定版本。

## Live MVP 與正式接入

固定產品 SHA 為 `1a57789024b6b97116fb98e490fe865a83054c06`。Mac 服務以 P2 擷取和獨立本機翻譯驅動；以單一 P3 revision 序列發布簽署快照，Reader 用 SSE 通知、驗證增量及輪詢補抓。GitHub Pages 直接複製已簽署版本，依自己的 15／30 分鐘政策及 HTTPS 讀回確認。完整操作、安全邊界、測試與階段量測見 [Live MVP 實作與驗收](../LIVE-MVP-IMPLEMENTATION.md)。

已完成隔離 SQLCipher、Chromium、Playwright WebKit 與 Apple 裝置端翻譯驗收。正式來源、持續排程、私人 HTTPS、原生 Safari／iPhone 和首次發布仍待接入與批准。捲動閃爍、閱讀錨點及原生刷新仍依既定順序延後。

## R2-B 來源與歷史遷移（2026-11-30）

正式來源選用 P2 可信封存、房間雙 ID 綁定、增量／重疊查詢和週期對帳。真實資料已通過隔離匯入、可信收據、跨程序重查、固定視圖和舊游標補讀。R2-B.1 保留局部研究用途。最新隔離遷移驗證 594 個舊 ID 和 556 筆正文版本相符的譯文，原生 Threads 成員全數保留。剩餘草案須驗收真實停止期間到訊、實際舊列更正、正式快照身分與 iPhone 書籤，以及常駐和備份復原。正式庫與部署尚未切換。見 [R2-B 整合候選](../r2b-integration/README.md)。

隔離遷移第二輪已完整保留 CSV、HTML 及人工引用證據。經交叉核對去重後補回 6 筆 Legacy History；隔離 Live revision 2 及簽署備援匯出通過。正式舊快照映射、實際中斷到訊、舊列更正及 iPhone 驗收仍待完成。見 [第二輪隔離遷移與 Live](../r2b-integration/ROUND2.md)。

## R3 私人 Live 候選

獨立候選已用真實資料、Apple 轉譯、P3 加密／簽署及 Chromium SSE 驗收同頁更新。隔離備援匯出及 SQLite 還原核對通過。真實中斷期間到訊和舊列更正、私人 HTTPS、iPhone 與正式舊收藏仍待實際驗收。見 [R3 驗收與運行準備](../r3/README.md)。

## 代理分工及交付

開發代理：寫方案、程式、永久測試；開測試分支；提交候選 SHA。獨立 QA（Work）：固定候選 SHA，真實依賴及授權資料隔離驗證，不修改正式程式或 main；報告可重現的缺陷及限制。擁有者決定方案與正式合併／發布。需要 Mac 實機及權限時由擁有者操作或明確授權，不假裝可遠端存取。

每個階段更新 README 和此表，研究結果追加於 RESEARCH 或新的實驗報告；已完成 QA 報告不得重寫。版本管理先核對分支與 blob，任何資料變更、程式變更與純文件整理應分開提交。私有資料留在授權工作區。
