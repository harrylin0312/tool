# P4-B 第一輪獨立 QA

台灣時間 2026-11-29。固定候選 `bee0b5792b7b39058164f754866d47e7dda1e9f2`，受測程式 `327413201ac2444a7d5ec83800d89a4127b0eb7a`。兩 SHA 之間只差三份報告和 Reader README，執行程式相同。P2/P3 程式比對 `fbea21083d049f0188eff3932bba891562adbbb1` 無差異。候選工作差異未觸及正式頁、正式發布器或預覽。遠端 main 為 P4-A 驗收 SHA `99273d8992b49b16114f96f48ab197738c411883`。P4 分支本身從 P3 演進，並未納入 main 的預覽提交，本輪維持該分支歷史。

**工程驗收：FAIL。** 原有回歸全過。獨立 QA 重現連續閱讀中斷及可修復的快取中繼資料損毀造成線上鎖死。
**產品驗收：FAIL。** 連續閱讀行為尚未維持 P4-A 體驗，新訊息計數未實作。正式專屬作者識別、正式舊書籤設定及 Safari 實機仍待驗收。暫緩凍結 P4-B。

## 固定候選重跑

macOS 27.0 arm64，Python 3.14.5，Node 24.3.0，官方 SQLCipher 4.12.0 community，Playwright 1.65.1，實際 Chrome 158.0.8127.37 與 Playwright WebKit 27.2。TLS、合成資料、測試金鑰和網站均在隔離環境。測試未接觸私人聊天。

| 範圍 | 結果 |
| --- | --- |
| P2 原套件 | **PASS 52／52**，兩項 SQLCipher 加密 fixture 實際執行。 |
| P3 原套件 | **PASS 21／21**，Chromium Web Crypto 測試實際執行。 |
| P4 Node | **PASS 5／5** 檔案或子測試。adapter 檔內 13 項、cache 檔及另外三項測試均執行。 |
| P4 Chromium | **PASS 10／10** 原群組，含實際 IndexedDB 配額拒絕、安裝失敗及版本更新。 |
| P4 WebKit | **PASS 8／8** 原群組，實際 IndexedDB、Service Worker、Web Crypto。 |
| WebKit 實際耗盡儲存配額 | **BLOCKED**。沒有等效配額控制，未以 mock 補列結果。 |
| 正式 Safari 實機 | **BLOCKED**。Playwright WebKit 結果不涵蓋實體 iPhone／iPad、Safari 持久化及 OS 儲存回收。 |

原套件的 `waitRevision` 使用狀態文字包含判斷，無法精確區分版本前綴或「已驗證」和「保留」狀態。部分快取修復斷言只比較記錄比 Manifest 大，單獨不足以證明全部區塊已恢復。原 Service Worker 更新測試主要更改版本字串，涵蓋安裝和啟用，沒有證明新版模組與舊分頁在真正版本差異時都相容。原效能 fixture 的正文過短、變異度有限，結論不能外推。其瀏覽器最後可讀狀態及 P2/P3 加密測試確有執行。

## 獨立對抗案例

從 `pack.sh` 的 34 個檔案直接啟動網站，核對凍結協定模組的位元組，修改輸出內的 `deployment.mjs` 將資料改到另一 HTTPS Origin。共用實測涵蓋兩個瀏覽器，Chromium 剪貼簿及計時案例個別標記。

| 案例 | 結果 |
| --- | --- |
| 打包、跨來源、HTTPS／CORS | **PASS**。獨立 Origin 可讀，302 和缺 CORS 皆拒絕。請求未帶金鑰或 Referer。 |
| 鑑別、竄改及回放 | **PASS**。損毀密文在新會話沒有呈現訊息。已驗證會話拒絕回放。錯誤金鑰及 Manifest 竄改於原套件以真實瀏覽器重跑。 |
| 多分頁與原子性 | **PASS**。三個分頁從同一水位競爭更新後，IDB 封套摘要與新版完全一致，新分頁仍拒絕後續回放。中途關頁、缺塊、配額不夠及重試原套件均重跑。 |
| XSS／持久化 | **PASS（已測範圍）**。經認證的 HTML／URL 標記仍為純文字，DOM 無該元素。檢視請求、localStorage、IDB 及 Cache Storage，未發現合成聊天正文或測試金鑰被持久化。UI 動態欄位經跳脫，URL 來源固定在部署設定。 |
| 書籤與作者 | **PASS（合成）**。同一來源唯一映射可以遷移，一對多不遷移。同名作者不會命中已配置的原生 ID。 |
| UI 比較 | **PASS（已測範圍）**。P4-A 的氣泡、雙語、引用／Threads、搜尋、書籤、行事曆、背景入口仍在。跨段搜尋及 Threads 返回的位移 ≤2 px，實測同世代更新閱讀錨點位移 0 px。Chromium 剪貼簿確有讀回雙語，觸控長按保留選單於原套件通過。 |
| 自動刷新 | **PASS（Chromium）**。12 個同步 online 通知只產生一次邏輯請求，5 次真實失敗後停止，online 後更新。用瀏覽器時鐘加速排程，HTTP、Web Crypto 與儲存照常執行。TCP 中斷可能觸發瀏覽器自己的傳輸重送，獨立計數採瀏覽器邏輯請求。 |
| Service Worker | **PASS（隔離）**。兩個來源實際中斷可重新開頁，效能 40 次離線啟動全部由 Service Worker 回應。安裝失敗、後續更新重跑通過。實際主機更新、含新舊配置並存的跨版本流量及舊分頁關閉時機仍需驗收。 |

P4-A 前端原有的連續捲動變成手動切段，新訊息數字消失。舊作者收藏需配置審核 ID 才會顯示。預覽的示範星號種子、模擬收到訊息按鈕與示範媒體類別屬夾具行為，P4-B 以實際投影和保守類型顯示取代。對真實媒體類型的等價標記尚無已驗證映射。未配置跨 Origin 舊書籤時，遷移不會自動發生。以上需要在產品驗收明確確認。

## 問題單

### P4B-QA-01｜FAIL｜高｜240 則分段中斷連續閱讀

- 重現：用獨立探針載入 750 則，跳到最新，捲至該段頂端再向上捲動。首筆維持原位置，只能按「載入較早訊息」。按後跳到上一段的最頂部，`scrollTop=0`。Chromium／WebKit 相同。
- 預期：沿時間軸連續讀取，跨段前後既有邊界仍在視野。實際：手動換段一次移動約 240 個主聊天室列。搜尋、日期及 Threads 的指定跳轉可達，但無法替代連續捲動。
- 原因：UI 以 `slice` 替換整段，切換處理器一律設頂端。
- 建議及回歸：使用可連續載入且限制 DOM 的視窗，向上載入時保留首個可見穩定 ID 與像素偏移。覆蓋滾輪、觸控、鍵盤、焦點、跨段反向捲動、日期搜尋、Threads 返回、增量及世代切換，測 239／240／241／750／50,000 則。

### P4B-QA-02｜FAIL｜中｜已認證封套的本機摘要損毀後無法線上恢復

- 重現：先載入 revision 4，只改 IDB 的 `digest`，封套及區塊保持原樣。開新分頁、網路正常，點更新或觸發 online。
- 預期：可重新驗證 HMAC 封套並在已知可信水位下修復衍生摘要。實際：新頁一直報「無法驗證資料」，重新更新沒有向資料來源發送請求，移除該記錄方能恢復。雙引擎一致。此案例未造成未驗證資料顯示。
- 原因：`cache.mjs` 的摘要一致性檢查先中止整個讀取流程。封套雖通過 HMAC，仍未成為回放下界。
- 建議及回歸：先獨立驗證封套，重算摘要，在同一 CAS 交易內修復衍生欄位並保留認證水位。封套也損毀時顯示清楚的受控恢復指引，並處理重放風險。測 digest-only、封套／區塊分別損毀、新舊遠端、兩分頁修復競爭、配額不足、中途關閉。

### P4B-QA-03｜NOT IMPLEMENTED｜高｜新訊息計數

- 重現：遠離尾端，載入具有新原生 ID 的同世代 Delta。畫面更新，最新按鈕無數字。`controller.mjs` 固定 `arrivals:[]`。
- 預期：只計入可信的同世代新訊息，排除翻譯、編輯、歷史補載及還原。實際：所有類型一律計零。
- 原因：P2 `sync.py` 的 `historical` 依首次匯入、來源替換或 logId 不高於先前高水位判斷。它表示擷取時的歸類，無法單獨證明實際發送時刻，特別是高 ID 延遲補載。認定須限制在 `message.created` 且 `historical===false` 的事件。翻譯或 `message.updated` 不適用。P2 `changes` 輸出終態 bundle，P3 只加密這些 bundle。用真實 Repository 分別寫入一筆 historical true 和 false，在排除隨機世代後，公開 snapshot 及 changes 完全相同，但 replay 旗標不同。見 [事件探針](p4-b-qa/events.py)。
- 優先方案：獨立的可選加密／認證事件索引。只發布最小必要事件資訊，保護資料集、世代、起訖水位、事件序號、物件 ID、獨立索引協定、用途，以及確切 P3 Manifest 摘要。可由新發布擴充讀取已核對水位內的 P2 replay，新客戶端以相同世代且完整涵蓋區間才啟用，舊客戶端持續讀原 P3。HMAC 的共享持鑰限制仍在。世代不同或存在缺口時清空計數基線，不猜測。不因索引缺失而擋住聊天讀取。
- 一致性：到達事件按十進位序號去重，只對已成功套用且在目前可見投影中的主聊天室物件計數。增量多版本跳躍時驗證完整覆蓋，Checkpoint 合併維持獨立索引區間或重新建立 unread 基線，離線與新分頁同時驗證認證索引及其綁定的 Manifest。先分清 P2 觀察的新訊息和實際發送的新訊息，再核定產品語義。
- 替代方案：新增可選且經認證的批次欄位保存事件，舊版對未知欄位可繼續消費，但需正式變更發布合約和相容性測試。只在終態物件新增「最新 change 類型」會在多次修改和 Checkpoint 合併遺失出生事件。P2 現有 replay 可供兩案使用，P2/P3 凍結檔案本輪無變更。
- 回歸：新增、編輯、翻譯、低 ID 補載、較晚被看見的高 ID、連續 Delta 跳版、Checkpoint 合併、相同水位重放、索引缺失／竄改、世代切換、離線重開及多分頁去重。

### P4B-QA-04｜BLOCKED｜中｜正式作者和舊書籤身分尚未配置

- 重現及實際：以原候選的空部署設定開啟，專屬作者及既有 Origin 書籤無法完成正式對照。合成同名案例及唯一映射測試通過。
- 預期：依經人工核對的原生作者 ID 啟用專屬清單，且只遷移可驗證舊來源與唯一映射。
- 原因及建議：候選沒有可信的正式 ID、來源摘要與儲存鍵。跨 Origin 本身也沒有原本 localStorage 讀取權限。由擁有者核對後配置，在私密環境實測唯一／歧義、遷移既有偏好、暱稱改名及同名。

### P4B-QA-05｜BLOCKED｜中｜Safari 實機與 WebKit 容量耗盡

- 重現及實際：可啟動 Playwright WebKit，但本輪沒有 Safari 實體行動裝置或對應 WebKit 限額控制。未以 mock 或 Chromium 結果補列。
- 預期、建議及回歸：授權實機以受控合成資料驗證配額和 OS 回收、PWA／Safari 重開、觸控、剪貼簿與低空間保留前版。瀏覽器及 OS 需分別紀錄。

## 獨立效能

Chromium 375 × 812、同一測試瀏覽器，四種資料量分別 10 次冷啟動、10 次暖啟動、10 次離線啟動，共 120 次。冷為新瀏覽器 context，暖為同 context 的獨立新分頁，離線為兩 HTTPS 伺服器中斷後重新開啟分頁。16 位作者，韓文原文／繁體譯文、長短及高低重複度、雜湊混入內容、回覆、Threads、跨日時間、歷史及三段 Delta。無正式資料。延遲以毫秒呈現，P95 採 nearest-rank，因此 10 次樣本的 P95 等於最大值。

| 訊息數 | 冷 median／p95／max | 暖 median／p95／max | 離線 median／p95／max | 八次段內捲動 median／p95／max | 較早段切換 median／p95／max |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 70.02／233.21／233.21 | 63.83／162.04／162.04 | 63.11／110.61／110.61 | 50.96／85.20／85.20 | 不適用 |
| 2,000 | 98.09／101.62／101.62 | 87.34／97.49／97.49 | 86.84／89.78／89.78 | 50.32／55.37／55.37 | 83.80／88.70／88.70 |
| 10,000 | 151.60／158.94／158.94 | 133.51／134.77／134.77 | 133.06／136.13／136.13 | 41.14／55.71／55.71 | 84.27／89.61／89.61 |
| 50,000 | 411.43／466.05／466.05 | 388.11／403.72／403.72 | 369.79／386.78／386.78 | 51.57／60.05／60.05 | 83.73／86.53／86.53 |

段內捲動包含 8 次自動化操作及兩次 frame 等待，切段含按鈕自動可見性及 DOM 更新。兩者皆不是每幀延遲。50,000 則暖啟動的 JS heap 取樣最高約 81.5 MB。另外量測 Chromium 多程序 RSS，暖啟動 50,000 則最高樣本約 1.35 GB，含瀏覽器、渲染、GPU／輔助程序與共用頁的重複計量，兩點取樣不代表精確全程峰值或單分頁成本。有效密文約 2.07 MB，瀏覽器 `storage.estimate().usage` 約 2.40 MB，包含殼層及實際儲存開銷。暖啟動下載約 11.2 KB Manifest，離線資料下載 0 B。各大小、模式、JS heap、RSS、渲染及傳輸完整統計在 [獨立效能資料](p4-b-qa/performance.jsonl)。

## 重現

於 `bestie/kakaotalk` 執行，`PLAYWRIGHT_MODULE` 指向獨立安裝的 Playwright 1.65.1 模組，`CHROME` 指向 Chrome 執行檔。安裝 WebKit 指令為 `npx playwright install webkit`。QA 探針會建立本機 TLS 及測試網站，已知缺陷會使 checks 結束碼非零。

```sh
(cd native-v2 && KAKAO_TEST_SQLCIPHER="$SQLCIPHER_LIB" KAKAO_TEST_SQLCIPHER_CLI="$SQLCIPHER_CLI" python3 -m unittest discover -s tests -v)
KAKAO_TEST_CHROME="$CHROME" node --test snapshot-v2/tests/p3.test.mjs
node --test reader-v2/tests/*.test.mjs
node reader-v2/tests/browser.mjs chromium
node reader-v2/tests/browser.mjs webkit
python3 docs/research/p4-b-qa/events.py
node docs/research/p4-b-qa/probe.mjs checks chromium
node docs/research/p4-b-qa/probe.mjs checks webkit
node docs/research/p4-b-qa/probe.mjs perf chromium
```

macOS 的 SQLCipher 暫存建置若以相對安裝名連結，另設定 `DYLD_LIBRARY_PATH`。本報告及測試資源可以進入 P4 分支。候選產品程式、main、正式網站及 P4-C 不在這次變更內。
