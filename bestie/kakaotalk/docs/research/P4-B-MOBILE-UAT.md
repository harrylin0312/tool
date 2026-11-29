# KakaoTalk Reader V2｜P4-B 手機驗收準備

2026-11-29（台灣時間）。正式本機儲存庫為 `/Users/linhengyu/Downloads/code/GHProjects/tool`，遠端為 `harrylin0312/tool`。本文件在 `dev/kakaotalk-native-v2-p4` 維護。

| 項目 | 版本 |
| --- | --- |
| 固定受測產品 | `67f02de490d6f4a1030c8329bf24b0fc62765d1f` |
| 第三輪獨立 QA | `0deb8ca90b23009385d791d55bfed46ad7823aa9` |
| GitHub Pages `main` 部署 | `350abf156e444a48eae70b58a292d901f84fde6d` |
| Service Worker 殼層 | `p4-b-mobile-uat-1` |

## 手機入口

| 資料集 | 公開入口（解鎖需片段金鑰） | 初版 |
| --- | --- | --- |
| 日常操作 | [開啟入口](https://harrylin0312.github.io/tool/bestie/kakaotalk/v2-test/reader-v2/?dataset=b1a3c1d9a1849daaf9a09a4808e1c139) | 修訂 1，2,000 則，4 個密文區塊 |
| 長時間閱讀 | [開啟入口](https://harrylin0312.github.io/tool/bestie/kakaotalk/v2-test/stress/reader-v2/?dataset=979d1a8d4b5e4f249e00ecd58accf796) | 修訂 1，50,000 則，78 個密文區塊 |

完整測試解鎖網址在交付訊息中提供。兩份資料使用獨立的測試金鑰。初次使用時，在連網的 iPhone Safari 開啟完整網址，等狀態顯示「已驗證版本 1」。離線時用原解鎖網址另開分頁，等狀態顯示「離線／保留版本 1」。開啟後應用程式會移除地址列的 Fragment，請從交付訊息重開。

## 資料與部署

- 初版由候選的 P2 Repository 寫入合成資料，P3 publisher 產生 Checkpoint，P4 產生與 Manifest 綁定的加密事件索引。初版把既有聊天標為歷史資料，所以兩組初版索引皆為 0 則新訊息。
- 兩組各有四位合成作者，搜尋 `민서` 會找到兩位同名作者。穩定合成原生 ID `980000011` 的發言出現在書籤的 `유디❤️` 分頁。另一位同名作者有自己的 ID。
- 日常版日期為 2025-01-01 到 2025-01-09（台灣時間），含 20 個討論串、40 則串內訊息、80 則回覆引用、20 則系統通知、20 則媒體占位。壓力版日期為 2025-01-01 到 2025-07-28，含 500 個討論串、1,000 則串內訊息、2,000 則回覆引用、500 則系統通知、500 則媒體占位。
- 文字有韓文原文、繁體中文翻譯和長短變化。搜尋 `UAT-01995` 可定位日常版的近尾討論串，搜尋 `UAT-00001` 可從壓力版跳到歷史開頭。
- 兩組前端皆以固定 SHA 的 `pack.sh` 打包，部署配置分別指向各自的 `../data/`。加密資料目錄可改放允許前端 Origin 的獨立 HTTPS 主機，只須調整部署配置並更新殼層版號。這次兩組均採同源分目錄配置。
- 兩個 Service Worker scope 分別是 `/tool/bestie/kakaotalk/v2-test/reader-v2/` 與 `/tool/bestie/kakaotalk/v2-test/stress/reader-v2/`。快取以 scope 與殼層版號命名。IndexedDB 在同源共用資料庫內以兩個公開資料集 ID 分開存放密文，背景設定及書籤也按資料集分開。
- 產品打包檔與固定 SHA 逐位元組核對，部署差異為兩份 `deployment.mjs` 配置及兩份 `sw.js` 版號。Pages 提交相較父提交有 156 個新增檔案，全部位於 `bestie/kakaotalk/v2-test/`。正式站與既有 `v2-preview` 的公開入口在發布前後皆為 HTTP 200，回應逐位元組一致。P2 與 P3 凍結原始碼維持原樣。

## 公開站快速驗證

Playwright 以 iPhone 13 裝置設定對公開 HTTPS 站執行 Chromium 與 WebKit 快速驗證。兩個引擎都能開啟日常版與壓力版，驗證正確金鑰並拒絕錯誤金鑰。載入的前端模組和 Service Worker 皆回傳 JavaScript MIME。網址片段開啟後已移除，請求中未出現金鑰。

兩個 scope 均確認註冊成功，離線另開的分頁由各自的 Service Worker 控制。殼層快取只含站殼資源，IndexedDB 的 Manifest 與區塊逐一核對至公開站密文雜湊。兩個資料集都能在斷網後使用完整解鎖網址另開，並讀到「離線／保留版本 1」。日常版亦驗證同名作者搜尋及特別作者書籤。WebKit 第一次執行時，已取得有效註冊的線上分頁未在 30 秒內回報 `controller`，後續檢查確認離線新分頁可以受控並讀取兩份快取。

公開站兩個 Manifest 與修訂 1 的發布成品逐位元組一致。日常版修訂 2 的新區塊與事件索引在公開站皆回傳 404。三份本機版本（日常版修訂 1、壓力版修訂 1、日常版修訂 2）均通過 P3 `verify`。

## 日常版增量驗收

修訂 2 已由 P3 `delta` 生成，水位由 `3964` 到 `3975`。新增 `UAT-NEW-1` 至 `UAT-NEW-3` 三則即時主聊天室訊息，一則既有翻譯更新（原 `UAT-01991`），一則既有訊息編輯（原 `UAT-01992`）和一則較早時間的 `UAT-BACKFILL`。P4 索引從水位 `3964` 建立並驗證，收錄 3 則新訊息。

收到使用者的發布指令後，從工作區的私有暫存 `.mobile-uat-private/daily/revision-2/` 取已驗證成品。以最新 `origin/main` 為基準，先確認線上的日常版 Manifest 仍為修訂 1。只在 `bestie/kakaotalk/v2-test/data/` 新增以下兩個檔案，保留既有區塊和索引，並用同一提交換上修訂 2 的 `manifest.json`。

- `blocks/037dddff760288f90bb3c4835ddac399e60067ef7f107544493324734d135f50`
- `events/9834268c3aba631a89faaa168444eb5788f9b9571c0f6fbbf0108fc140661dfb.bin`

確認 Pages 已提供新 Manifest（SHA-256 為索引檔名去掉 `.bin`）、新增區塊及索引後，再通知手機驗收。使用原解鎖網址和原日常分頁，先停在離底部有一段距離的舊訊息，再透過應用程式原有刷新或「設定 → 更新資料」取得修訂 2。應保留閱讀位置、顯示 3 則新訊息，回底後清零。可搜尋更新標記確認翻譯、編輯與歷史補載。

## 移除與清理

1. 在最新 `main` 建立單獨的移除提交，移除 `bestie/kakaotalk/v2-test/` 全目錄，核對差異後推送。等待 Pages 更新，確認兩個測試入口回傳 404，正式與預覽入口仍正常。公開 Git 歷史仍會保留已部署的合成密文。
2. 已開啟過的裝置可能仍有測試殼層與快取。若使用 Safari 網頁檢查器做範圍清理，關閉兩個測試站分頁，只解除上述兩個 scope 的 Service Worker，刪除這兩個 scope 的 `kakao-reader-shell:` 快取。從 `kakao-reader-v2-cipher-cache` 的 `datasets` store 刪除上表兩個 ID 的紀錄。自訂背景資料庫及 localStorage 項目則按 `kakao-reader-v2-<資料集 ID>` 名稱或前綴清除。
3. iPhone 設定中的 Safari 網站資料可按網站清除，這會連帶清除同一網站其他頁面的本機資料。若須保留正式站設定，請使用上述範圍清理。驗收完畢可刪除工作區暫存測試金鑰與下一版成品。

## 已知限制

- iPhone Safari 實機觸控、長時間閱讀及實際 WebKit 儲存配額仍待裝置驗收。50,000 則版的首次讀取須下載及解密全量快照，離線重開取決於瀏覽器是否保留殼層與密文。
- 媒體以「其他訊息」占位，系統通知的事件類型沿用候選的未驗證語意。正式作者 ID 與正式舊書籤搬移仍待核對。
- 第三輪的兩項非阻斷問題沿用既有狀態。跨分頁的舊快取恢復確認可能失效，可先用「設定 → 更新資料」重新取得確認。WebKit 在舊索引請求掛起時可能延遲顯示新訊息徽章。 [第三輪 QA](P4-B.2-QA-REPORT.md)
- GitHub Pages/CDN 的快取可能延後新版本生效，增量交付以實際 HTTPS 回應為準。
