# KakaoTalk Reader V2｜P4-B.2 第三輪獨立 QA

2026-11-29（台灣時間）。儲存庫 `harrylin0312/tool`，分支 `dev/kakaotalk-native-v2-p4`。

**發布前工程驗收 PASS。P4-B 可進入隔離測試站及手機驗收。** 四項已知缺陷均通過，指定回歸全數通過，已測範圍未發現 RELEASE BLOCKER。正式資料與裝置驗收仍待執行。

受測程式固定為 `67f02de490d6f4a1030c8329bf24b0fc62765d1f`，從正式本機儲存庫匯出至暫存目錄。記錄版本 `25ed7c0725f52e36b53e4fab828d0f74affaae59` 相對候選只增加修正文件。與第二輪獨立 QA `ae272e6baec29372d455ea1c8fd372f1ecca4e1b` 比對後，檢查封套與區塊驗證、IndexedDB 交易、前景刷新與旁檔工作、發布器的 P2 讀交易，以及對應測試。歷史探針原檔保留。本輪以正向斷言驗收已改變的行為。瀏覽器獨立探針在 Chromium 及 WebKit 各通過四案。 [第二輪 QA](P4-B.1-QA-REPORT.md) · [修正文件](P4-B.2-REMEDIATION.md)

## 四項缺陷

| 缺陷 | 結果 | 觀測與斷言 |
| --- | --- | --- |
| P4B1-QA-01 | **PASS** | 雙引擎均可從 `blocks` 為 null、缺欄位、型別錯誤、Map 項目異常、缺塊及內容損壞恢復。封套仍可認證時，冷開收到較舊的 Manifest 會拒絕顯示且保留原封套、摘要及損毀容器。中斷期間保持原記錄。兩頁競爭更新後都顯示新版，IndexedDB 存有新版封套與完整必要區塊，逐一核對大小及 SHA-256。Chromium 實際拒絕超配額交易時保留下界，解除限制後可修復。 |
| P4B1-QA-02 | **PASS** | 缺失、null、錯誤型別、截斷、錯誤 MAC 及結構錯誤均顯示可操作的確認入口。對話框說明清除會失去本機版本下界，重新連線可能收到已認證的舊版。取消保留選定的記錄。另一頁完成修訂 4 後，過期或重複確認均保留該版。冷開再遇較舊遠端仍保留修訂 4。 |
| P4B1-QA-03 | **PASS** | Chrome 和 WebKit 分別用手動更新及單獨 `online` 通知觸發，在修訂 2 的索引 HTTP 仍掛起時，各只需增加一次 Manifest 請求即可顯示修訂 3。Chromium 在舊回應放行前已顯示兩則新訊息。WebKit 偶有延遲，舊回應放行後顯示正確的兩則，未出現舊索引的一則計數。兩引擎皆維持修訂 3，回底清零。另在主區塊下載掛起時送出 12 次通知，主刷新總共兩次請求，包含一次補送。於 Web Crypto 驗證後延遲交付結果，回底及切換世代後均不套用過期索引。既有失敗退避及 online 恢復通過。 |
| P4B1-QA-04 | **PASS** | 以真實 P2 Repository 建立序號由 1 跳到 9 的 replay。認證 Manifest 的水位為 5 時，`--after 5` 和 `--after 0` 均以狀態 1 結束且無新旁檔。合法空區間（含水位 0、1、9）可以發布，解密內容為對應起點及空事件。歷史獨立發布器探針只在暫存副本調整水位 5 的斷言，另驗證真實結束水位的合法空區間。暫存正向版 1／1，並通過跨 Manifest、資料集與世代綁定，以及密文與內容結構驗證。 |

## 必要回歸

macOS 27.0 arm64、Node 24.3.0、Python 3.14.5、SQLCipher 4.12.0 community、Google Chrome 158.0.8127.37、Playwright 1.65.1 WebKit。瀏覽器使用合成資料、本機 HTTPS 以及實際 IndexedDB、Service Worker 與 Web Crypto。

| 指定順序 | 套件 | 結果 |
| --- | --- | --- |
| 1 | P2 | **52／52 PASS**，含兩項實際 SQLCipher 加密夾具，零跳過。 |
| 2 | P3 | **21／21 PASS**，含實際 Chromium Web Crypto，零跳過。 |
| 3 | P4 Node | **8／8 PASS**，含 adapter 子套件與真實 P2 水位案例。 |
| 4 | 原 Chromium／WebKit | **10／10、8／8 PASS**。 |
| 5 | P4-B.1 Chromium／WebKit | **15／15、12／12 PASS**。 |
| 6 | P4-B.2 targeted Chromium／WebKit | **4／4、3／3 組 PASS**。 |
| 7 | 50,000 則既有 Chromium 閱讀壓力 | **PASS**。遠距搜尋跳轉約 72 ms、240 列初始定位、向下跨 8 個邊界後達 2,160 列及回底。 |

安全及既有功能回歸涵蓋密文與錯誤金鑰拒絕、認證舊版回放拒絕、跨 Origin／CORS／重新導向、Service Worker 失敗安裝後更新、離線解鎖重開、多頁原子提交、連續追加及錨點、搜尋、討論串與書籤。50,000 則以既有腳本單趟驗證。210 次完整效能量測本輪未執行。

## RELEASE BLOCKER

已測範圍內無。

## NON-BLOCKING

- 兩個分頁先後讀取同一損毀封套時，第二頁取得的新恢復識別值會讓第一頁的確認失效，即使第二頁最後取消。資料保留，第一頁顯示「快取已更動，請重試」。直接沿用舊提示確認仍會失效，先按設定的「更新資料」可重新選定並成功恢復，雙引擎均實測。提示可直接指出取得新確認的操作。

- Playwright WebKit 偶爾在修訂 2 的索引 HTTP 掛起時延後請求修訂 3 的索引。首次獨立手動探針已顯示修訂 3，但等候徽章 30 秒逾時。診斷重跑的單獨 `online` 路徑也曾在舊回應放行前缺少徽章。放行後新版索引自動請求，徽章顯示兩則，聊天持續可讀且回底可正常清空。重現有時序差異，Safari 實機行為尚待驗證。

## BLOCKED

- 正式作者 ID 尚缺正式對照，合成同名作者測試已通過。
- 正式舊書籤來源及原 Origin 的實際搬移尚待核對，合成來源的唯一映射已通過。
- Safari 實機、觸控及實體手機長時間閱讀尚待驗收。桌面 Playwright WebKit 已通過指定套件。
- WebKit 真實配額耗盡尚待驗證。實際超配額拒絕與復原已在 Chromium 通過。

## 範圍與重現

P2 `native-v2/` 與 P3 `snapshot-v2/` 對凍結基準 `fbea21083d049f0188eff3932bba891562adbbb1` 差異為零。QA 提交僅新增本報告與獨立測試資源。本輪未修改產品、main、正式網站或 v2-preview，未部署或開始 P4-C。main 以同步的 `origin/main` 參照核對，仍為 `99273d8992b49b16114f96f48ab197738c411883`。正式網站與預覽的範圍判定依 Git 路徑與本輪操作紀錄。

指定套件從候選 SHA 匯出的 `bestie/kakaotalk` 執行，可依修正文件中的套件命令重現。獨立正向瀏覽器探針沿用候選的隔離 HTTPS 夾具。設定 `PLAYWRIGHT_MODULE` 和 `CHROME` 後，從本報告所在目錄執行。 [完整套件命令](P4-B.1-REMEDIATION.md) · [針對性套件命令](P4-B.2-REMEDIATION.md) · [獨立探針](p4-b-2-independent/browser.mjs)

```sh
node p4-b-2-independent/browser.mjs "$QA_CANDIDATE_ROOT" chromium
node p4-b-2-independent/browser.mjs "$QA_CANDIDATE_ROOT" webkit
```
