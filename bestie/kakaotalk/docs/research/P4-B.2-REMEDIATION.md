# KakaoTalk Reader V2｜P4-B.2 缺陷修正

候選程式 SHA 為 `67f02de490d6f4a1030c8329bf24b0fc62765d1f`，分支為 `dev/kakaotalk-native-v2-p4`。本報告以獨立文件提交記錄候選與測試結果。

從第二輪獨立 QA `ae272e6baec29372d455ea1c8fd372f1ecca4e1b` 開始。原產品候選為 `6985b5824d68ac2c5a8fc85a56e09d3bde28fe62`。P2／P3 目錄與凍結基準 `fbea21083d049f0188eff3932bba891562adbbb1` 的 Git 差異為零。檢查時 `origin/main` 為 P4-A 驗收基準 `99273d8992b49b16114f96f48ab197738c411883`。所有產品修改限於 `reader-v2/`。連續閱讀的初始定位、追加與遠距跳轉保留原實作。第二輪探針及報告按原樣保留。[第二輪獨立 QA](P4-B.1-QA-REPORT.md)

## 根本原因與修正前後

| 缺陷 | QA 基準上的失敗 | 候選上的回歸結果 |
| --- | --- | --- |
| P4B1-QA-01 | 雙引擎皆在 `boundedRecord()` 檢查 `blocks=null` 時中止，封套尚未認證，Manifest 請求為零。 | 先認證封套、重算摘要並保留版本下界，再驗證區塊容器。容器無法使用時只從網路取區塊。缺塊或內容損壞時可保留雜湊及長度通過的區塊。同版或更新版完成完整認證及投影驗證後，以 IndexedDB CAS 原子提交。雙引擎覆蓋 null、缺欄位、錯誤型別、Map 項目損壞、缺塊、內容竄改、舊遠端、網路中斷及兩頁競爭更新。Chromium 真實配額拒絕後舊封套與下界仍在。解除限額後完成修復。 |
| P4B1-QA-02 | 雙引擎皆把 `envelope=null` 視為一般快取錯誤。結構錯誤未進入 `CacheAuthenticationError`，原 CAS 也只接受位元組封套。 | 缺失、型別、截斷、封套結構及認證失敗統一進入確認。提示說明持久版本下界及舊版回放風險。取消保留原內容。選定時在 IndexedDB 交易中給記錄一個一次性識別值。清除時在同一筆讀寫交易再核對識別值及封套，舊確認失效後仍保留別頁新版。雙引擎驗證確認、取消、兩頁競爭、選定後記錄被替換、重複確認，以及重開後拒絕舊遠端。 |
| P4B1-QA-03 | 雙引擎從修訂 1 的歷史跳到修訂 2 後，旁檔 HTTP 掛起，手動與 `online` 刷新都沒發出修訂 3 的 Manifest 請求。根因是索引佔用主要 single-flight，且缺少補送。 | 主工作在聊天驗證及提交後完成。同批通知合併，在途主工作最多保留一個待補送請求。索引另有單一工作及最新待處理工作，切版或回底可取消舊下載，套用前重核資料集、世代、Manifest 摘要、事件水位、游標身分與工作身分。索引只發送計數通知，主刷新決定狀態與重試排程。雙引擎在索引仍掛起時顯示修訂 3，放行舊回應後仍為修訂 3 且維持正確的兩則未讀。另驗證 Web Crypto 驗證期間回底、世代切換、離線恢復、12 個通知合併與主請求補送。 |
| P4B1-QA-04 | 真實 P2 合成 replay 的序號由 1 跳到 9。認證 Manifest 結束水位 5，`--after 5` 讓 replay 迴圈完全跳過，命令回傳 0 並寫出空旁檔。 | 在一個 witness 鎖保護的 Repository 讀交易內，按 replay 的世代與序號範圍讀取，且明確驗證每個正數終點存在。水位 5 的空與非空區間都拒絕，結束碼 1，無旁檔。合法零水位、空／非空區間、舊 Manifest、Checkpoint 合併與世代不符均已驗證。 |

## 修改檔案

- `reader-v2/cache.mjs` 分離封套與區塊驗證，提供原子選定與確認刪除，讓旁檔 HTTP 可獨立取消。
- `reader-v2/controller.mjs` 分離聊天和事件索引工作，合併刷新訊號與驗證最新工作身分。
- `reader-v2/ui.mjs` 在既有確認提示綁定當時選定的記錄，索引事件只更新未讀徽章。
- `reader-v2/index-events.py` 在一致讀交易檢查精確水位。旁檔格式及發布命令沿用現有介面。
- `reader-v2/sw.js` 遞增殼層版本，讓使用舊 Service Worker 的客戶端能取得新版模組。
- `reader-v2/tests/arrivals.test.mjs` 測試非同步計數通知與真實 P2 的水位間隙。`tests/browser.mjs` 的更新夾具從受測 Service Worker 取得版號。`tests/remediation-browser.mjs` 新增 `targeted` 入口和可控制的旁檔回應。`tests/targeted-browser.mjs` 驗證實際 IDB、UI、網路、配額與驗證競爭。

## 完整回歸

macOS 27.0 arm64，Node 24.3.0，Python 3.14.5，官方 SQLCipher 4.12.0 community，Chrome 158.0.8127.37，Playwright 1.65.1 WebKit。瀏覽器依序執行，以雙本機 HTTPS Origin 和合成資料使用真實 IndexedDB、Service Worker、Web Crypto。兩項 P2 加密夾具與 P3 Chromium Web Crypto 案例均執行。

| 套件 | 結果 |
| --- | --- |
| P2 | 52／52。 |
| P3 | 21／21。 |
| P4 Node | 8／8 測試檔或子測試，內含 adapter 13 項及新增真實 P2 發布器回歸。 |
| 原 Chromium | 首次 9／10，Service Worker 測試寫死 `p4-b-1.1`，更新夾具未切換版本。改為讀取受測版本後重跑 10／10。 |
| 原 WebKit | 8／8。 |
| P4-B.1 Chromium／WebKit | 15／15、12／12。含真實 Chromium 配額、排程重試、索引遲到及錨點。 |
| 第二輪獨立 Chromium／WebKit 原探針 | 基準上各有三項確定缺陷、回底與閱讀壓力通過。候選原樣重跑時兩引擎均結束碼 1。區塊案例在兩引擎各等待 10 秒逾時，因為舊探針在等已不再出現的錯誤狀態。封套探針收到 `data-recover=yes`，索引探針已看到修訂 3，兩者均違背探針寫死的舊失敗預期。兩引擎的閱讀壓力仍通過。正向重跑結果見下一列。 |
| 新增針對性 Chromium／WebKit | 4／4、3／3 案例群組通過，三個瀏覽器缺陷均使用正向斷言，Chromium 多一組真實配額拒絕。 |
| 第二輪獨立 `publisher.test.mjs` | 基準結束碼 0，但輸出 `FAIL P4B1-QA-04` 且確實寫出水位 5 的空旁檔。候選原檔在斷言「應回傳 0」時因實際回傳 1 而結束碼 1。另用暫存副本把這段改為斷言拒絕且無檔案，完整跑到末尾，1／1，涵蓋原探針的跨 Manifest 及密文竄改驗證。 |
| Chromium 50,000 則既有壓力腳本 | 通過。遠距搜尋跳轉約 71 ms，定位時 240 列，向下連續跨 8 個邊界後 2,160 列，成功回底。 |

針對性單趟量測中，六種同版快取修復含新分頁開啟與等待畫面，Chromium 約 134–153 ms，WebKit 約 266–271 ms。修訂 2 旁檔仍掛起時，手動操作至修訂 3 顯示分別約 100 ms、135 ms。兩引擎的獨立閱讀壓力回歸均累積至 7,919 列，增量後錨點偏移 0 px。數字用於本輪操作回歸，未重跑 210 次完整效能取樣。

## 第三輪針對性獨立 QA

把候選 SHA 匯出到可寫暫存目錄。以下從匯出的 `bestie/kakaotalk` 執行。設定 `PLAYWRIGHT_MODULE`（已安裝 WebKit 的 Playwright 1.65.1 入口）與 `CHROME`，允許本機 HTTPS 服務。依序執行瀏覽器套件。原探針用於對照行為變化，候選上的正向驗收使用 `targeted` 和新增 publisher 斷言。

```sh
export QA_CANDIDATE_ROOT="$PWD"
node reader-v2/tests/remediation-browser.mjs targeted chromium
node reader-v2/tests/remediation-browser.mjs targeted webkit
node --test --test-name-pattern='missing end of an empty interval' reader-v2/tests/arrivals.test.mjs
node reader-v2/tests/remediation-browser.mjs stress chromium
node docs/research/p4-b-1-independent/run-browser.mjs "$QA_CANDIDATE_ROOT" chromium
node docs/research/p4-b-1-independent/run-browser.mjs "$QA_CANDIDATE_ROOT" webkit
node --test docs/research/p4-b-1-independent/publisher.test.mjs
```

完整套件另依照 [P4-B.1 重現指令](P4-B.1-REMEDIATION.md)，以本候選執行 P2、P3、P4 Node 及兩組雙引擎套件。

正式作者 ID、正式舊書籤來源、Safari 實機與 WebKit 真實配額耗盡仍為 **BLOCKED**。實體手機長時間累積閱讀也尚無裝置實測。交付限於開發分支，等待第三輪獨立 QA。
