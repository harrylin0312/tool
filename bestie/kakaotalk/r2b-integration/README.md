# R2-B 正式來源候選與隔離歷史遷移

基準 `d69fbe3`。採用 P2 `bind-source`、`capture`、`import`、`sync`、`reconcile` 與配對見證。P2、Live 和 R2-A 保持原版。R2-B.1 仍可供局部契約驗證。

## 實機來源證據

沿用已批准的本機帳號快取及固定 MCP 讀取依賴 `5861a6a`。以一致的唯讀 SQLite 交易確認房間雙 ID、固定水位及分頁；獨立 P2 可信封存與原版 SQLCipher 讀取另行驗證。初次 P2 匯入 3,701 列、4,448 項變更；重啟同步讀重疊 100 列、0 變更；完整對帳 3,701 列、0 變更，三輪收據有效且隔離庫答覆 verify ok。舊截點跨程序補讀 10 列真實資料；本輪實際停機窗口後的同步尚未觀察到新列。既有來源有 19 列非零 revision 及 62 個可辨識收回目標，測試窗口沒有捕捉到舊列更正或新收回。這兩項實機條件繼續列為待驗。

`probe.mjs` 在本機執行。提供環境變數 `KAKAO_MCP_DIST`、`KAKAO_ACCOUNT_CACHE`、`KAKAO_ROOM_TITLE`；應使用既有核准快取。指定的 checkpoint 只存本機且權限為 0600，包含原生識別及資料摘要。

```sh
node probe.mjs seed /private/path/checkpoint
node probe.mjs resume /private/path/checkpoint
node probe.mjs seed /private/path/older-checkpoint --historical-anchor
node probe.mjs resume /private/path/older-checkpoint
```

從真實舊水位選截點可驗證可預期的資料重播；自然到訊驗收使用未截斷的 checkpoint，只在確認有新的提交後判定通過。

## 隔離遷移

先在 0700 的私人目錄用原版 P2 建立並匯入可信封存，將 Repository 及配對見證放在同一目錄，並在該目錄建立 `.isolated-migration` 標記。正式運行庫不適用此程序。以台北秒級時間、完全相符的作者與正文作雙向唯一匹配。同一來源的重複資料不猜配，分鐘時間不補造秒數。傳入已確認來源的 HTML 快照；檔案來源命名空間應保持穩定。

```sh
umask 077
python3 -B migrate.py --product "$PRODUCT" --repo "$REPO" --witness "$WITNESS" \
  --csv "$CSV" --html "$BILINGUAL_HTML" --references "$REVIEWED_REFERENCES" --audit "$PRIVATE_AUDIT"
```

先審核輸出，再用新的 audit 路徑加 `--apply`。每個已確認的 HTML 舊 ID 經 `map_legacy` 建立映射；繁中譯文用目前正文輸入版本經 `translate` 寫入。此候選以私人雙語 HTML 的本地留存版為證據；正式加密 HTML 和既有 Safari 收藏尚需分別驗證。公開 Reader 的跨 origin 實際匯入屬後續驗收。CSV 僅保存匹配的原始證據，列號不作書籤 ID。人工引用 artifact 僅留存來源證據並比對原生邊；未驗證的邊不寫入。審核檔只含私有定位 ID 與理由，原始檔與明文 Repository 均留在 Git 外。

| 項目 | 隔離結果 |
| --- | --- |
| 原生 | 3,701 列，930 筆 Threads 成員，包含 114 筆無中繼列的成員；保留原生關係 |
| CSV | 2,457 列；1,921 唯一匹配，494 未找到相符原生列，42 缺證據 |
| 雙語 HTML | 1,033 列；594 個舊 ID 已映射，105 未找到相符原生列，334 缺足夠證據 |
| 繁中譯文 | 556 筆符合正文字串與輸入版本，寫入隔離庫 |
| 人工引用 | 325 筆保存證據；20 與原生邊相符、60 無原生邊或相異、144 未能配對兩端、101 未提供目標 |

使用專案原版 `core verify` 核對資料庫與見證。合成契約測試不能替代自然變更的實機驗收。正式來源切換及發布尚未執行。

## 回歸

執行 `node --check probe.mjs`、`python3 -B -m unittest discover -s r2b -q`（由產品根目錄執行），並以相同輸入重跑隔離遷移。重跑應維持映射、譯文、Threads 與事件水位。若要重現實際 P2 來源驗證，使用 `native-v2/README.md` 的 `bind-source`、`capture`、`import`、`sync`、`reconcile`、`verify`，來源材料從核准的私人管道以 stdin 交予核心。
