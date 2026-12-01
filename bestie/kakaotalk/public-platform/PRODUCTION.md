# Reader V2 正式上線候選

## 分工及前置驗收

1. 將固定提交的執行檔與依賴匯出到受保護的私有運行目錄，再從該固定版本安裝 LaunchAgent。避免從可能觸發背景檔案授權的 Downloads 路徑啟動。現有固定安裝 Capture App 是唯一擷取者。使用原有 App 授權和隔離 profile。Live 採 `externalCapture=true`，設定同一組 P2 Repository／見證並移除 `capture`。核對房間雙 ID、來源世代及最後成功擷取。再次正常登入的 App 及 Menu Bar 實機驗收由使用者有空時完成。
2. Live LaunchAgent 保留內部 HTTPS 與認證。核對 `serviceOnline`、`sourceCaptureReady`、`lastSuccessfulCaptureAt` 和 `lastTrustedRelease`，再比對 P2 水位、SSE 及實際 Reader 解密呈現。新版翻譯以正文版本去重，優先最新送達時間，同時辨識原生收回。待譯清單由 P2 重建，失敗延遲保存在私有 SQLite。節流 `translationIntervalSeconds` 默認 0.5 秒，私有候選設定 3 秒。建立 `STATE/translation.pause` 即暫停新翻譯和未提交的結果，移除後續接。現有正確譯文含 zh-Hant 及 zh-TW 均跳過。
3. `node live-v2/manage.mjs install STATE gateway` 和 `start STATE gateway` 管理獨立 Gateway。它只聽 loopback，驗證 Live 憑證，僅轉送 Manifest、加密區塊、加密事件索引、簽章及 SSE。核對路由、TLS、CORS 和故障情形。Funnel 必須指向 Gateway 埠。Cloudflare 站回到 Reader 同一 URL，公開 CORS 僅作瀏覽器限制，保密依靠客戶端解密。
4. Cloudflare 預留獨立 Pages 專案 `reader-live-7d2c`。經正式批准後，以 `node public-platform/package-reader.mjs PRODUCT TRUST_JSON NEW_OUTPUT FRONT_ORIGIN LIVE_ORIGIN BACKUP_BASE` 產生包。此包只收錄指定的靜態資源、公開 pin 及連線設定。用實際核准 origin 打包，Page CSP 限制連線，SW 版本按包內容更新。Reader 的地址為 `/reader-v2/`。空站預留階段沒有 Reader 頁面。

## 自動加密備援

在個別私有設定填寫以下欄位。目的地路徑及帳號由主控在正式發布前核對，與測試及既有正式站分開。

```json
{
  "backupURL": "https://example.invalid/project/bestie/kakaotalk/reader-v2-encrypted/data/",
  "backupDeploy": ["/absolute/node", "/absolute/product/live-v2/pages-deploy.mjs",
    "/absolute/approved-pages-checkout", "bestie/kakaotalk/reader-v2-encrypted/data"]
}
```

背景 Git 應使用私有運行根目錄下的獨立 bare metadata。經核准後，用 `git init --bare TRANSPORT` 建立空倉庫，設定 `origin` 為已核准的 GitHub remote，再在該倉庫設定發布者 Git identity。使用與備援 LaunchAgent 相同的帳號及 PATH 驗證 `git -C TRANSPORT rev-parse --git-dir` 和 `git -C TRANSPORT ls-remote --exit-code origin refs/heads/main`。設定中的 `approved-pages-checkout` 指向這個私有 transport。正式開發副本仍可供操作者使用。備援 job 存取 Downloads 專案可能在 Git 開始時逾時。

使用 `node live-v2/manage.mjs install STATE backup` 與 `start STATE backup`。備援程序持有獨立鎖，沿用 P3 備援節奏。它先從可信 Live head 匯出已驗簽的版本，再把完整的待發布目錄持久保存。Git 將加密檔、簽章及封套在同一限定路徑提交，保留以往的不可變檔。第一次 HTTPS 讀回通過後才更新確認水位並清除待發布版。部署或 CDN 讀回失敗會退避重試，程序重啟可接回原版本。啟用自動程序後，手動 export／confirm 只在停止它且無待發布資料時操作，目的地由單一發布者管理。

必要驗收用獨立 Git 及 HTTPS 測試床完成，覆蓋首次部署失敗、程序重啟後從同一版續跑、Git 路徑範圍、完整 HTTPS 驗簽及 Git 與 Live 封套逐位元相同。正式 GitHub Pages 批准後才開啟正式備援 LaunchAgent。

## 資料核對、切換及回退

- 在切換前記錄固定提交、App 簽署、房間與資料分享對象及範圍、P2 水位、原生 ID 與 Threads 成員、收回及引用、有效譯文數、舊 ID 證據、簽署版與備援確認版。核對資料分享許可、雲端密文留存與可取得完整解鎖連結的對象，批准後才部署真實資料。
- 在停止寫入的隔離窗口備份 Repository 並配對保存見證，另存 Live 設定、信任 pin 和發布狀態。演練隔離 restore 並以 P2 verify 核對。維持核准的 App 安裝。正常登入後驗收 App 和 Live 可各自恢復。資料共享核准及正式網址核准後，依序發布備援、空站前端和正式 Funnel 路由，再用兩批原生訊息及收回對帳比對可信版本。
- 上線後有錯先關閉公網轉送與備援寫入，保留可驗證備援。停候選 App 和 Live 才切回已驗證的前景擷取配置。P2 SQLite 與見證一起還原，P3 遵從既有世代轉換前進到下一個可信版本。避免恢復較舊的公開版本。備援要重新 HTTPS 讀回確認。
- 舊收藏保留既有正式 HTML 私人比較器與 594 個本機舊 ID 映射。待受保護的舊解鎖連結及原瀏覽器匯出，經唯一對照再匯入。待審、衝突及無映射留存。
