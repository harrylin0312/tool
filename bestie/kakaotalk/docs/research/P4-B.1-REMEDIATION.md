# P4-B.1 缺陷修正

基準 QA `1956101f405eff8715e9ab327e8d751fcd3c75f8`，受測程式 `ddd9f79b60c342be106e759d3aa38c279676b18f`。保留[第一輪獨立 QA](P4-B-QA-REPORT.md)與探針。P2／P3、main、正式網站及 v2-preview 未變更。

## 修正

**P4B-QA-01。** 首開載入尾端。捲到上方自動追加較早資料，保留既有 DOM，依可見穩定 ID 與像素位置補償。停用原生 scroll anchoring。增量按穩定 ID 比較，保留未變的節點。早期實作從尾端直接搜尋跳至 50,000 則資料的最早一筆時，一次補齊中間歷史耗約 7.8 秒，建立約 479,000 個子節點。最終僅明確的遠距跳轉重定位到目標附近，之後捲動時向兩側繼續追加。按最新可直接回到底。自然閱讀已載入的 DOM 不強制淘汰，也不切換手動頁段。

**P4B-QA-02。** 封套獨立通過 P3 認證後重新計算摘要，保留原版本下界。區塊完整時在同一 IDB CAS 交易修復摘要。CAS 核對原摘要及封套位元組，防止不同分頁覆寫。區塊損毀時以認證封套為下界，只有完整驗證後才提交。若封套本身無法認證，介面要求先核對解鎖連結並明確確認。只刪除當下核對過且仍未改變的記錄。清除會失去這份持久版本下界，重新連線仍可能收到已認證的舊版。

**P4B-QA-03。** 獨立發布擴充從可信 P2 replay 擷取 `message.created` 且 `historical === false` 的事件序號及穩定物件 ID。讀者只計已驗證主聊天室投影中的物件。這是 P2 觀察分類，並非實際發送時間。首開與換世代建立新基線。索引遲到可再試，驗證失敗或區間不足不猜測數字。聊天先顯示，旁路索引稍後驗證。分頁記憶體保留進度與去重，返回尾端確認目前水位並清除整個數字。離線冷開按首開規則處理。

## 事件索引與發布

AES-256-GCM 搭配隨機 HKDF salt 及 nonce。金鑰域與 AAD 綁定獨立用途、索引版本、資料集、世代、結束水位與原始 P3 Manifest 封套 SHA-256。起點與有序事件位於認證加密區。讀者拒絕重複、逆序、超水位、區間不足及跨 Manifest 混用。持共享金鑰者仍可產生可驗證封包。獨立發布者身分認證保留於 P4-C。

`events/<manifest-digest>.bin` 為可選的獨立旁檔。先在隔離發布樹準備塊與正確旁檔，再切換 Manifest。CDN 缺件只影響數字。每個 Manifest 包含 Checkpoint 合併後的新 Manifest 都使用各自旁檔。預設涵蓋世代起點，可用 `--after` 設定保留窗口，較舊分頁遇區間缺口時保持不計數。既有 P3 發布器與協定不變。

```sh
node reader-v2/publish-events.mjs --repo "$PRIVATE_REPO" --dataset "$DATASET" \
  --manifest "$STAGED_MANIFEST" --destination "$ISOLATED_DATA" < "$TEST_KEY_FILE"
```

## 完整回歸

macOS 27.0 arm64、Node 24.3.0、Python 3.14.5、官方 SQLCipher 4.12.0、Chrome 158.0.8127.37、Playwright 1.65.1 WebKit 27.2。全部為隔離合成資料。原測試改用確切版本字串，快取復原核對每個必要區塊的 SHA-256、大小與封套。Service Worker 升級實測不同 UI 模組與部署設定，並核對舊版和新版各自的行為。

| 套件 | 結果 |
| --- | --- |
| P2 | 52／52，兩項使用官方 SQLCipher |
| P3 | 21／21，含實際 Chromium |
| P4 Node | 7／7 測試檔或子測試，含 real Repository replay、跳版、Checkpoint、歷史分類、重複、離線及換世代 |
| P4 原 Chromium／WebKit | 10／10、8／8 |
| 第一輪獨立探針 | 原事件探針通過。原瀏覽器探針的固定打包清單拒絕新增索引模組，保留該原檔。新版探針保留其安全和操作情境並驗證新行為 |
| 新 Chromium／WebKit | 15／15、12／12（Chromium 另測實際配額拒絕及恢復）。涵蓋雙 HTTPS Origins、DOM 錨點及連續追加、快取摘要 CAS、舊遠端、防回放、封套確認恢復、缺塊關頁、跨分頁、晚到／竄改索引、回底 |
| 仍為 BLOCKED | 正式作者 ID、舊書籤來源、Safari 實機、WebKit 真實容量耗盡 |

## 效能

375 × 812 Chromium。16 位作者、韓文、繁體譯文、多日、不同高度及壓縮率、歷史、引用和 Threads。各規模各 10 次冷、暖、離線開，共 210 次。冷／暖以兩段 Delta 的可用版，離線以其後一段增量版本。p95 為 nearest-rank。在 10 次樣本中 p95 等於最大值。表內為 ms。

| 則數 | 冷開 median／p95／max | 暖開 | 離線開 | 自動追加 | 增量 | 搜尋跳轉 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 239 | 91.0／277.7／277.7 | 75.3／155.9／155.9 | 76.9／253.7／253.7 | — | 27.5／42.9／42.9 | 73.0／230.5／230.5 |
| 240 | 85.3／90.3／90.3 | 73.8／85.4／85.4 | 74.2／76.4／76.4 | — | 27.4／28.9／28.9 | 71.1／72.9／72.9 |
| 241 | 85.6／93.2／93.2 | 75.1／83.1／83.1 | 74.6／77.2／77.2 | — | 27.4／28.9／28.9 | 70.3／75.7／75.7 |
| 750 | 88.1／91.9／91.9 | 79.1／80.7／80.7 | 79.4／99.2／99.2 | 40.6／41.4／41.4 | 29.7／32.1／32.1 | 95.0／110.9／110.9 |
| 2,000 | 97.0／147.1／147.1 | 87.1／107.3／107.3 | 90.4／108.1／108.1 | 41.2／44.3／44.3 | 29.9／46.4／46.4 | 94.9／125.7／125.7 |
| 10,000 | 181.5／684.0／684.0 | 152.1／578.0／578.0 | 147.1／322.6／322.6 | 44.6／72.2／72.2 | 65.5／87.2／87.2 | 127.2／277.1／277.1 |
| 50,000 | 409.3／474.6／474.6 | 374.4／387.6／387.6 | 371.6／386.6／386.6 | 41.4／43.6／43.6 | 193.8／203.0／203.0 | 129.1／144.3／144.3 |

[完整效能統計](p4-b-1-qa/performance.jsonl) 另含驗證解密、渲染、捲動、DOM 頂層數、JS heap、程序 RSS、有效密文、來源傳輸與瀏覽器儲存使用量，每項含 median、p95、max。JS heap 約 20 ms 取樣。RSS 是測量前後的 Chromium 多程序合計，包含共用頁及輔助程序。儲存為 StorageManager usage，含殼層。數值不代表實體手機全程峰值。

50,000 則探針從尾端直接跳到最早訊息約 113 ms。跳轉當下為 240 則、2,403 個子元素，JS heap 約 60.9 MB。連續向下跨 8 個邊界後保留 2,160 則，成功返回尾端。正常閱讀會累積 DOM。實體行動裝置長時間閱讀的記憶體壓力仍待驗收。

## 第二輪 QA 重現

從 `bestie/kakaotalk` 執行。Playwright 安裝在 Git 外，`PLAYWRIGHT_MODULE` 指向 Playwright 1.65.1 模組，`npx playwright install webkit` 安裝 WebKit，`CHROME` 指向 Chromium。需允許本機雙 HTTPS Origin。SQLCipher 暫存建置可能需設定 `DYLD_LIBRARY_PATH`。

```sh
(cd native-v2 && KAKAO_TEST_SQLCIPHER="$SQLCIPHER_LIB" KAKAO_TEST_SQLCIPHER_CLI="$SQLCIPHER_CLI" python3 -m unittest discover -s tests -v)
KAKAO_TEST_CHROME="$CHROME" node --test snapshot-v2/tests/p3.test.mjs
node --test reader-v2/tests/*.test.mjs
node reader-v2/tests/browser.mjs chromium
node reader-v2/tests/browser.mjs webkit
python3 docs/research/p4-b-qa/events.py
node reader-v2/tests/remediation-browser.mjs checks chromium
node reader-v2/tests/remediation-browser.mjs checks webkit
node reader-v2/tests/remediation-browser.mjs perf chromium
node reader-v2/tests/remediation-browser.mjs stress chromium
```

本輪停止於開發分支，等待第二輪獨立 QA。未部署正式資料。
