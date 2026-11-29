# P4-B 隔離靜態網站打包與驗證

保留 `reader-v2/` 和 `snapshot-v2/protocol.mjs` 的相對位置。在儲存庫根目錄執行以下指令，輸出目錄須尚不存在。

```sh
sh bestie/kakaotalk/reader-v2/pack.sh /absolute/path/reader-site
```

將輸出目錄作為靜態網站根目錄。入口是 `/reader-v2/`，主機須將它解析為同目錄下的 `index.html`，並以 JavaScript MIME 類型提供 `.mjs` 和 `.js`。正式前端使用 HTTPS，開發可用瀏覽器信任的 loopback。跨來源資料使用獨立的 HTTPS 主機，無需反向代理或 GitHub 專屬執行環境。

1. 配置打包目錄中的 `reader-v2/deployment.mjs`。將 `DATA_BASE` 設為資料夾的絕對 HTTPS URL 或同源相對路徑。保留尾端斜線。資料目錄須提供 `manifest.json` 與 `blocks/<密文雜湊>`。
2. 跨來源資料服務須讓 Manifest 及所有區塊均回傳允許前端 Origin 的 CORS 標頭，可使用 `Access-Control-Allow-Origin: *`。讀取不帶憑證。直接提供檔案，避免重新導向。部署後須從實際前端 Origin 測試。
3. 依需要設定經人工核對的 `SPECIAL_AUTHOR_IDS`，鍵為資料集，值為十進位原生作者 ID。正式角色的 ID 未配置。核對時使用可信身分證據，避免以顯示名稱比對。
4. 舊書籤如已在相同 Origin 上，經審核可配置 `LEGACY_BOOKMARK_SOURCES` 的 `sourceRef` 與 `storageKey`。來源鍵為 P2 投影的 `source_ref`，儲存值須為舊 ID 陣列。跨 Origin 的舊書籤無法直接讀取，需由持有人個別授權將舊 ID 移至新 Origin。保留歧義及未映射原始資料供核對。
5. 從可信渠道交付 `/reader-v2/?dataset=<公開資料集 ID>#<私人金鑰>`。金鑰只保留於 URL Fragment 與分頁執行記憶體。重新整理或使用完整解鎖連結重開時，分頁可重新讀取金鑰。離線重開取決於殼層及密文快取。瀏覽器可能把含金鑰的完整網址保留在歷史紀錄。Fragment 不會隨 HTTP 請求送出。避免透過分析程式讀取網址、收集分頁記憶體或記錄完整解鎖連結。
6. 每次變更前端檔案或已打包配置時更新 `sw.js` 的 `VERSION`。瀏覽器待舊受控分頁關閉才啟用新殼層。Service Worker 只快取殼層／背景，IndexedDB 只保存加密資料。清理站點資料將一併清除本機快取與閱讀設定。

可使用部署檔案驗證 CSP、CORS、SW、離線重開與真實資料，但 P4-B 候選只授權隔離測試。正式 P3 共用金鑰下，持鑰者能產生通過 HMAC 的版本。獨立發布者身分驗證留待 P4-C。 [P3 加密設計](../architecture/ENCRYPTION-DESIGN.md)
