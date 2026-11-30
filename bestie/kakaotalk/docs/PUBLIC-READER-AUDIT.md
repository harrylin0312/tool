# 公開 Reader HTTPS｜現行能力唯讀核對

查核基準為正式分支 `9a30521`。本輪核對 Reader、P3、Live 及部署規格；未選定或啟用公開平台／Tunnel。Tailscale 加入和 Serve 流程暫停。

| 項目 | 現況 | 最小修改 |
| --- | --- | --- |
| 網址與前端 | P4 可獨立部署殼層；Live 目前由 Mac 提供殼層。 | 獨立 HTTPS origin 同時提供 Reader、模組、SW 及公開部署設定。對外連結固定使用此 origin；前端來源可由 GitHub 建置。|
| 即時跨來源與 CORS | `httpsSource` 支援絕對 HTTPS，拒絕重新導向，預設不帶憑證。簽署 Live 的 primary 目前寫死同源 `./data/` 且用 same-origin credentials，backup 已可指向跨來源。 | 擴充 `live-settings.mjs` 的公開設定加入 primary 資料 base 和 SSE URL。兩者鎖定部署配置且只用 HTTPS；訪客請求不帶跨來源憑證。Live 與備援傳回 Reader origin 的 CORS／Vary；逐一驗 Manifest、區塊、簽章、事件索引與 SSE，不能只驗 Manifest。若備援已提供適當公開 CORS，沿用其實際行為。 |
| SSE 與回復 | `watchLive` 使用同源 `./versions`，SSE 僅通知，重新抓取仍經驗證。已有斷線輪詢、回前景和上線恢復。 | 接收核准的 SSE URL，以無憑證 EventSource 連線。Tunnel 須支援 event-stream 串流、不緩衝。保留現有輪詢；驗證 Mac 恢復時重接與更新，不換頁。 |
| 公開 Mac 表面 | 既有服務全部路徑先做 Basic，並可提供健康與完整殼層。 | 保留本機服務及其 Basic。新增獨立、受限資料路由或在 Mac 本機代理實作等效固定路由，只允許 GET 到 Manifest、雜湊命名區塊／簽章／事件索引、SSE。訪客不用登入；管理、健康、原始庫、日誌、任何檔案路徑或殼層不出現在公開 Tunnel。Tunnel 不應指向任意檔案或無路徑限制的服務。 |
| CSP／SW | CSP 允許 HTTPS connect，script／worker 限同源；SW 只快取前端殼，不快取跨來源資料或 SSE。資料走 IndexedDB 認證快取。 | 由獨立站供應殼層和固定部署設定；將正式 CSP connect-src 限定實際 Live／備援 origin 並保留所需同源讀取。更新殼層版本，讓發布 pin 和端點設定同一版本交付。SW 不必轉發跨來源資料。 |
| 信任初始化 | 解鎖 Fragment 綁部署 pin 的指紋；pin 包含資料集、公鑰、世代及初始信任下界。Live 目前從 Mac 動態提供設定。 | 把經核准的公開 pin 與初始下界隨獨立站部署。用既有方式在固定前端網址產生 Fragment。前端不依賴 Mac 取得 pin；勿為日常 revision 任意變更 pin。初次交付前，備援必須至少有可通過初始 pin 的版本。 |
| 備援及防倒退 | ReaderSession 支援 primary 失敗後試 fallback；同一驗簽／防倒退規則適用兩者。直接使用瀏覽器離線模式時使用本機驗證快取。 | 備援沿用同一已簽署 revision 序列、區塊和索引。要求冷開且 Mac 離線時能成功從 GitHub 驗證；若備援比已驗證快取舊，保留本機版本。測量 primary 黑洞的逾時，現有 data fetch 最長 15 秒，不用降低驗證換速度。 |

平台選定後才實作端點與部署組態。先以三個隔離 HTTPS origin 驗證：冷開 Mac 離線、主機回復與 SSE、備援落後不倒退、錯誤金鑰及竄改拒絕、未核准 Origin 和非允許路由不可讀，以及 Finder／Safari 重載和離線殼。接收資料全程留在同一 Reader 頁面。P2、P3 協定及簽署格式維持既有。

查核入口：產品內的 reader-v2/{deployment,live-settings,live-transport,cache,ui,authenticity}.mjs、reader-v2/index.html、reader-v2/sw.js、live-v2/service.mjs 及 P4-B-DEPLOYMENT-GUIDE.md。

## 本輪隔離驗收

- 已知收回事件採用實機核對的原生 feed 條件。Reader 在保持穩定訊息身分與 Threads 的前提下，遮蔽原文、譯文與指向該訊息的引用預覽。對 revision 6 驗簽後重建模型，確認該筆真實目標不再暴露原文。此處只改 Reader 呈現，既有簽署密文與已下載快照仍依現行保留政策處理。
- LaunchAgent 搬至專用 Application Support 後成功監聽。在來源被拒的情況下，授權的 loopback 健康端點回傳 200、保留可信 revision 6。強制程序重啟後重驗通過。獨立 launchd 探針在開啟原生來源檔時得到 PermissionError，errno 1。來源的背景讀取尚未就緒。前景讀取已可用，後續需核准實際背景擷取執行身分的來源存取，或以目前已授權的登入工作階段執行擷取，讓背景服務只讀已驗證的發布狀態。
- 試跑後隔離 LaunchAgent 已卸載。原 R3 候選、正式庫、R2-A 和歷史規格審查證據均保留。
