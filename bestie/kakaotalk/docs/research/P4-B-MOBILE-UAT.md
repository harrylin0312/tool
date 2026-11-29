# KakaoTalk Reader V2｜P4-B 手機驗收準備

2026-11-29（台灣時間）。正式本機儲存庫為 `/Users/linhengyu/Downloads/code/GHProjects/tool`，遠端為 `harrylin0312/tool`。本文件在 `dev/kakaotalk-native-v2-p4` 維護。

| 項目 | 版本 |
| --- | --- |
| 固定受測產品 | `67f02de490d6f4a1030c8329bf24b0fc62765d1f` |
| 第三輪獨立 QA | `0deb8ca90b23009385d791d55bfed46ad7823aa9` |
| GitHub Pages `main` 初版部署 | `350abf156e444a48eae70b58a292d901f84fde6d` |
| GitHub Pages `main` 日常版修訂 2 | `babab4e53d00fa30e5469f295089d410f35543e3` |
| Service Worker 殼層 | `p4-b-mobile-uat-1` |

## UAT.1 更新狀態

| 項目 | 版本或狀態 |
| --- | --- |
| 固定產品候選 | `eab52bae63e0518679f5aa5dae69c727033c1840` |
| 獨立複驗 | P4B-UAT-QA-01 通過 |
| GitHub Pages 部署提交 | `6a0d4b431f42b82efaa5e3f44435971f62dfd944` |
| 公開資料基準 | 日常版修訂 2、壓力版修訂 1 |
| 公開 Service Worker 殼層 | `p4-b-uat-remediation-2` |

已按候選的 `pack.sh` 打包，保留兩個 scope 與原 `deployment.mjs`。部署提交只包含兩套隔離前端的 12 個檔案。正式站與 `v2-preview` 公開入口、日常及壓力版 Manifest 均與部署前的 HTTPS 回應逐位元組一致。測試密文、資料集、金鑰及設定沿用。 [針對性 QA](P4-B-UAT.1-QA-REPORT.md)

Chromium 與 WebKit 以 iPhone 13 裝置設定檢查兩個公開 HTTPS 入口。HTML、Manifest、JavaScript 模組及 Service Worker 的 MIME 正確。兩個 scope 都由新版 Worker 控制，公開回應、受控頁面取得的 `ui.mjs` 與 `reading.mjs`、殼層快取中的 `ui.mjs` 均符合固定候選。冷開時暫緩密文下載，以確認首次載入提示及下載階段。兩版均顯示半透明 `YYYY/MM/DD` 日期標籤。正確金鑰能解密及讀取現有密文，錯誤金鑰在乾淨環境被拒絕。重新整理保留 Fragment，離線用原連結另開仍由 Worker 控制，並顯示日常修訂 2 或壓力修訂 1。

公開站直接跨部署保留舊分頁的測試逾時。另以部署前後的實際 Pages 檔案在本機 HTTPS 重播換版，Chromium 與 WebKit 在日常版及壓力版均先由舊 Worker 控制，再關閉舊分頁以啟用新版。重開後舊殼快取已移除，實際取得的模組符合候選，先前選定的背景色仍保留。公開站的新版 Worker 控制和模組比對另由上述公開 HTTPS 驗證確認。

### 下一輪日常版 Revision 3

已從與公開修訂 2 Manifest 逐位元組一致的私有工作副本，用實際 P2 Repository、P3 publisher 與 P4 事件索引工具產出修訂 3。兩版同 dataset、generation 與金鑰，版本連續性通過 P3 freshness。水位從 `3975` 到 `3984`，保留 Checkpoint 及既有 Delta，新增一個 Delta 後共 6 個密文區塊及 2,011 則訊息。

P3 `verify`、密文區塊雜湊、快照解密及事件索引認證通過。索引完整覆蓋 `0` 至 `3984`，含兩輪共 9 則即時建立事件。從修訂 2 水位呼叫產品未讀篩選，精確得到 `UAT-R3-NEW-1` 至 `UAT-R3-NEW-6`，前三則短、後三則長。`UAT-R3-TRANSLATION`、`UAT-R3-EDIT` 與 `UAT-R3-BACKFILL` 可在重建的內容中找到，且均未列入新訊息。Manifest SHA-256 為 `1178eb03c8fb7846bf83351c504757c34a899a520389bf05117766bdc7580bad`。

成品保留在本次工作區的私有暫存 `.mobile-uat-private/revision-3/published/`，尚未發布。請先在 iPhone Safari 的日常版修訂 2 建立持久化閱讀基準，待使用者另行下達發布指令，才進行跨工作階段驗收。

## 日期修正與延後驗收

WebKit 在 iPhone 13 尺寸載入公開 Pages `6a0d4b4` 的日常 Revision 2 與壓力 Revision 1。兩個入口在貼底時均已產生日期分隔標籤，但都在 viewport 之外。以同一份公開日常版 Manifest 和原密文區塊重播候選後，Chromium 與 WebKit 均在貼底顯示 `2025/01/09`。捲到跨日分隔時保留原有行內標籤，當天分隔離開畫面後顯示目前閱讀日期。驗證瀏覽器使用美西時區，產品仍依 Asia/Taipei 分日。標籤維持置中、半透明及圓角。此修正留在開發分支。

擁有者同意延後 iPhone 捲動閃爍、歷史訊息閱讀位置跳動、手動更新的閱讀錨點不穩定、原生下拉刷新和剩餘未讀實機驗收。現有實作與測試保留，這些事項尚未完成。暫停 Revision 3 合成資料驗收及發布。後續正式快照整合毋須等待完整前端 UAT。 [更新路線圖](../ROADMAP.md)

## 手機入口

| 資料集 | 公開入口（解鎖需片段金鑰） | 公開版本 |
| --- | --- | --- |
| 日常操作 | [開啟入口](https://harrylin0312.github.io/tool/bestie/kakaotalk/v2-test/reader-v2/?dataset=b1a3c1d9a1849daaf9a09a4808e1c139) | 修訂 2，2,004 則，5 個密文區塊 |
| 長時間閱讀 | [開啟入口](https://harrylin0312.github.io/tool/bestie/kakaotalk/v2-test/stress/reader-v2/?dataset=979d1a8d4b5e4f249e00ecd58accf796) | 修訂 1，50,000 則，78 個密文區塊 |

完整測試解鎖網址在交付訊息中提供。兩份資料使用獨立的測試金鑰。初次使用時，在連網的 iPhone Safari 開啟完整網址，等狀態顯示「已驗證版本」及對應版本號。離線時用原解鎖網址另開分頁，畫面會顯示「離線／保留版本」及本機快取版本號。UAT.1 會在重新整理及離線重開時保留 Fragment，舊殼移除過 Fragment 的裝置可用交付訊息中的完整網址重開。

## 資料與部署

- 初版由候選的 P2 Repository 寫入合成資料，P3 publisher 產生 Checkpoint，P4 產生與 Manifest 綁定的加密事件索引。初版把既有聊天標為歷史資料，所以兩組初版索引皆為 0 則新訊息。
- 兩組各有四位合成作者，搜尋 `민서` 會找到兩位同名作者。穩定合成原生 ID `980000011` 的發言出現在書籤的 `유디❤️` 分頁。另一位同名作者有自己的 ID。
- 日常版日期為 2025-01-01 到 2025-01-09（台灣時間），含 20 個討論串、40 則串內訊息、80 則回覆引用、20 則系統通知、20 則媒體占位。壓力版日期為 2025-01-01 到 2025-07-28，含 500 個討論串、1,000 則串內訊息、2,000 則回覆引用、500 則系統通知、500 則媒體占位。
- 文字有韓文原文、繁體中文翻譯和長短變化。搜尋 `UAT-01995` 可定位日常版的近尾討論串，搜尋 `UAT-00001` 可從壓力版跳到歷史開頭。
- 兩組前端皆以固定 SHA 的 `pack.sh` 打包，部署配置分別指向各自的 `../data/`。加密資料目錄可改放允許前端 Origin 的獨立 HTTPS 主機，只須調整部署配置並更新殼層版號。這次兩組均採同源分目錄配置。
- 兩個 Service Worker scope 分別是 `/tool/bestie/kakaotalk/v2-test/reader-v2/` 與 `/tool/bestie/kakaotalk/v2-test/stress/reader-v2/`。快取以 scope 與殼層版號命名。IndexedDB 在同源共用資料庫內以兩個公開資料集 ID 分開存放密文，背景設定及書籤也按資料集分開。
- 產品打包檔與固定 SHA 逐位元組核對，部署差異為兩份 `deployment.mjs` 配置及兩份 `sw.js` 版號。Pages 提交相較父提交有 156 個新增檔案，全部位於 `bestie/kakaotalk/v2-test/`。正式站與既有 `v2-preview` 的公開入口在發布前後皆為 HTTP 200，回應逐位元組一致。P2 與 P3 凍結原始碼維持原樣。

## 初版公開站快速驗證

Playwright 以 iPhone 13 裝置設定對公開 HTTPS 站執行 Chromium 與 WebKit 快速驗證。兩個引擎都能開啟日常版與壓力版，驗證正確金鑰並拒絕錯誤金鑰。載入的前端模組和 Service Worker 皆回傳 JavaScript MIME。網址片段開啟後已移除，請求中未出現金鑰。

兩個 scope 均確認註冊成功，離線另開的分頁由各自的 Service Worker 控制。殼層快取只含站殼資源，IndexedDB 的 Manifest 與區塊逐一核對至公開站密文雜湊。兩個資料集都能在斷網後使用完整解鎖網址另開，並讀到「離線／保留版本 1」。日常版亦驗證同名作者搜尋及特別作者書籤。WebKit 第一次執行時，已取得有效註冊的線上分頁未在 30 秒內回報 `controller`，後續檢查確認離線新分頁可以受控並讀取兩份快取。

初版發布時，公開站兩個 Manifest 與修訂 1 的發布成品逐位元組一致。當時日常版修訂 2 的新區塊與事件索引在公開站皆回傳 404。三份本機版本（日常版修訂 1、壓力版修訂 1、日常版修訂 2）均通過 P3 `verify`。

## 日常版增量驗收

使用者回報 iPhone 實機第一階段 15／15、第二階段 7／7 通過。第三階段使用日常版修訂 2，實機增量驗收待執行。

修訂 2 已由 P3 `delta` 生成，水位由 `3964` 到 `3975`。新增 `UAT-NEW-1` 至 `UAT-NEW-3` 三則即時主聊天室訊息，一則既有翻譯更新（原 `UAT-01991`），一則既有訊息編輯（原 `UAT-01992`）和一則較早時間的 `UAT-BACKFILL`。P4 索引從水位 `3964` 建立並驗證，收錄 3 則新訊息。

收到使用者的發布指令後，先在公開 HTTPS 站認證修訂 1 的 Manifest、4 個 Checkpoint 區塊及原事件索引。接著從工作區私有暫存 `.mobile-uat-private/daily/revision-2/` 取出已驗證成品，以同一提交更新 `bestie/kakaotalk/v2-test/data/manifest.json` 並新增下列兩個檔案。既有區塊及索引保留。

- `blocks/037dddff760288f90bb3c4835ddac399e60067ef7f107544493324734d135f50`
- `events/9834268c3aba631a89faaa168444eb5788f9b9571c0f6fbbf0108fc140661dfb.bin`

公開 HTTPS 已回傳修訂 2。實際下載並認證新版 Manifest、4 個 Checkpoint 區塊、1 個 Delta 區塊和新版 P4 索引，重建後共有 2,004 則訊息。索引中的物件 ID 與產品的未讀篩選結果都精確對應 `UAT-NEW-1`、`UAT-NEW-2`、`UAT-NEW-3`。翻譯更新、既有訊息編輯及歷史補載均未計入。提交差異只有上述 3 個日常版資料檔。公開正式站、原 `v2-preview`、壓力版入口與 Manifest，以及抽查的日常版殼層檔案皆與發布前逐位元組一致。

手機驗收請保留原本已載入修訂 1 的日常分頁，停在離底部有一段距離的舊訊息，再透過應用程式原有刷新或「設定 → 更新資料」取得修訂 2。應保留閱讀位置、顯示 3 則新訊息，回底後清零。可搜尋更新標記確認翻譯、編輯與歷史補載。新開分頁直接讀到修訂 2 時，可驗證更新後內容。

## 初版實機改善需求

| 編號 | 需求 | 狀態 |
| --- | --- | --- |
| UAT-01 | 重新整理後失去解鎖金鑰，需要重新開啟原解鎖連結。 | UAT.1 工程與公開站驗證通過，待 iPhone 驗收 |
| UAT-02 | 首次載入偏慢，需要加入載入動畫，並依實際下載、驗證與處理進度顯示階段提示。 | UAT.1 工程與公開站驗證通過，待 iPhone 驗收 |

## 移除與清理

1. 在最新 `main` 建立單獨的移除提交，移除 `bestie/kakaotalk/v2-test/` 全目錄，核對差異後推送。等待 Pages 更新，確認兩個測試入口回傳 404，正式與預覽入口仍正常。公開 Git 歷史仍會保留已部署的合成密文。
2. 已開啟過的裝置可能仍有測試殼層與快取。若使用 Safari 網頁檢查器做範圍清理，關閉兩個測試站分頁，只解除上述兩個 scope 的 Service Worker，刪除這兩個 scope 的 `kakao-reader-shell:` 快取。從 `kakao-reader-v2-cipher-cache` 的 `datasets` store 刪除上表兩個 ID 的紀錄。自訂背景資料庫及 localStorage 項目則按 `kakao-reader-v2-<資料集 ID>` 名稱或前綴清除。
3. iPhone 設定中的 Safari 網站資料可按網站清除，這會連帶清除同一網站其他頁面的本機資料。若須保留正式站設定，請使用上述範圍清理。驗收完畢可刪除工作區暫存測試金鑰與下一版成品。

## 已知限制

- 第三階段增量行為與實際 WebKit 儲存配額仍待裝置驗收。50,000 則版的首次讀取須下載及解密全量快照，離線重開取決於瀏覽器是否保留殼層與密文。
- 媒體以「其他訊息」占位，系統通知的事件類型沿用候選的未驗證語意。正式作者 ID 與正式舊書籤搬移仍待核對。
- 第三輪的兩項非阻斷問題沿用既有狀態。跨分頁的舊快取恢復確認可能失效，可先用「設定 → 更新資料」重新取得確認。WebKit 在舊索引請求掛起時可能延遲顯示新訊息徽章。 [第三輪 QA](P4-B.2-QA-REPORT.md)
- GitHub Pages/CDN 的快取可能延後新版本生效，增量交付以實際 HTTPS 回應為準。
