# R2-A 本機串流驗收

隔離展示使用既有 Live MVP 及 Reader，輸入是操作者提供的指定房間 NDJSON。只接受有正文的文字／回覆；去重使用房間與訊息 ID。原生 scope、Threads、revision 不由展示推定。Reader 使用既有文字呈現分類；保留上游文字分類供核對。

## 重現

在本目錄執行。需 Node 24、Python 3.11 或以上、Chrome 及已驗證的 Apple Translation adapter。adapter 保存在 V2 私人 Application Support 根目錄，現行環境使用 Apple 已安裝的韓文與繁中語言套件。瀏覽器觀測使用同一私人目錄 `dependencies/playwright-1.65.1/node_modules` 的 Playwright 1.65.1；可用固定版 npm 依賴在該私人位置重建。兩個目錄均應以 0700 保護。

```sh
export KAKAO_R2A_ROOT="$HOME/Library/Application Support/KakaoTalkReaderV2/r2a"
sh init.sh real 18443
python3 ../live-v2/worker.py serve "$KAKAO_R2A_ROOT/real/state"
```

在另一個終端執行 `node accept-live.mjs` 可等待首則完整通過的觀測結果。驗收前，隔離庫需已有一則可見訊息供基準排除。開啟狀態目錄旁的 `reader-url.txt` 取得完整本機網址，HTTP Basic 帳號為 `reader`，密碼存於隔離狀態的 `access.key`。自簽憑證適用於本機展示；服務只監聽 loopback。若延續既有展示，令 `KAKAO_R2A_ROOT` 指到現有目錄，沿用已啟動的服務和已建立的狀態。

由來源操作者將已授權的房間輸出以管線送入 `python3 receive.py real CHAT_ID`。用 `python3 test_receive.py` 核對欄位契約。程式、測試與下列去識別驗收摘要可以保存於 Git；展示狀態與原始輸出留在私人位置。

## 去識別驗收摘要

2026-11-30，單則指定房間真實訊息。已連線 Reader 收到 SSE 更新後先顯示原文，接著更新同則 Apple 繁中譯文。從接收器讀到 NDJSON 起算，原文 **378 ms**、譯文 **3,930 ms**，頁面重載 **0**。合成隔離流程另測得原文 291 ms、譯文 4,039 ms，另驗證跨房間排除與重送去重。數字不涵蓋上游網路至 NDJSON 的傳輸時間。
