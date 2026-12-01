# V3 憑證與權限

## 部署 Worker

在 Cloudflare 的 API Tokens 建立短效 Token，指定現有 `kakao-cipher-v3-isolated` Worker 的 **Editor** 角色；帳號限定為該 Worker 所在帳號。封住產品範圍通用權限，並在 Wrangler 明確設定該帳號 ID，避免依賴帳號自動搜尋。這是既有 Worker 的更新規格。新增 Worker 由帳號管理者單次操作。若介面只提供整個帳號的 Workers Scripts Edit，先由管理者確認權限範圍，再決定是否用於單次部署。

效期以單次部署所需為限，例如 1 小時。有穩定出口 IP 時可加 IP 限制。現有 workers.dev 路徑不需要自訂網域或路由權限，也不需要 Pages、R2、KV、D1、帳務或全域 API Key。CI 或 Wrangler 從私有憑證庫短暫注入，日常服務不載入這份 Token。使用完可撤銷。部署與 Free 方案狀態不由資料發布端點更改。

官方文件 https://developers.cloudflare.com/workers/authorization/workers/

## Mac 日常資料發布

每個資料集各產生 32 bytes 的加密安全亂數，以十六進位儲存。將值設為 Worker Secret `INGEST_SECRET_<大寫資料集 ID>`，Mac 僅向對應 `/<資料集 ID>/ingest/` 端點發送。配對的 `READER_ORIGIN_<大寫資料集 ID>` 綁定各 Reader。多資料集時個別設定缺少即拒絕，單一測試資料集仍相容原有 `INGEST_SECRET` 和 `READER_ORIGIN`。

Mac 上傳程式讀取 Git 之外的私有檔案，目錄 0700、檔案 0600。日常 Bearer 只用於資料集密文缺件查詢、上傳、提交、狀態與回收。它沒有 Cloudflare 帳號操作或部署權限。定期輪替時先保留待發布佇列，再更新 Worker Secret 及 Mac 憑證檔；以測試水位確認續傳。簽署私鑰、Reader 解鎖金鑰和資料庫均沿用現有 Mac 信任邊界。

## 本輪驗證

撤銷先前的測試 API Token 後，Pages 的 OAuth 仍有效，但缺少 Workers Scripts write；獨立 Workers OAuth 未登入。既有合成 Worker 公開 manifest 仍回應 HTTP 200。新權限變更只在本機 workerd 驗證，現有雲端 Worker 未重部署。

本機雙資料集測試確認正確金鑰的狀態查詢為 200、互用或全域金鑰為 401；錯誤 Reader Origin 為 403。上傳端測試確認 429、503 遵守 Retry-After，本地每日請求用完後以 UTC 日界計算續試時間。
