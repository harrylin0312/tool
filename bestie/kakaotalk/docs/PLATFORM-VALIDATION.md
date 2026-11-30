# R3 公開入口候選與本機驗收

## macOS 背景擷取

本機 macOS 27.0。來源是使用者擁有且 owner read 位元有效的 KakaoTalk App 容器普通檔案。前景程序可讀，GUI LaunchAgent 的 Python 在開檔時收到 EPERM。同秒 TCC 日誌有 Python 的 SystemPolicyAppData 記錄。跨 App 容器的 macOS 資料保護發生在 SQLCipher、解密、P2 綁定及 HTTPS 之前。未更動任何權限。[Apple App Data 權限分類](https://developer.apple.com/documentation/xcode/resetting-access-to-protected-resources-in-macos)

1. 目前最小範圍是由已核准的登入工作階段擷取，服務程序保留可信發布。日後若開啟經確認的專用擷取 App，macOS 出現存取 KakaoTalk 資料的提示，請核對要求者和目標後只允許該次存取。Apple 說明這類互動式同意會隨 App 結束而重設。[Apple 跨容器同意](https://developer.apple.com/videos/play/wwdc2023/10053/)
2. 若要驗收跨程序重啟的專用擷取：**系統設定 → 隱私權與安全性 → 完全磁碟取用權限 → 加號**，選已核准、可識別的專用擷取 App。若系統提供「選擇資料夾」，只選 KakaoTalk 資料容器，重啟該 App 後驗證。移除於同頁進行。Apple 說此細分選項自 macOS 27.3 起適用於部分 App，目前的 27.0 未驗證可用。[Apple 權限範圍與操作](https://support.apple.com/en-us/149699)
3. 若這台只提供整碟權限，範圍包括其他 App 資料。先停在現有工作階段方案；專用擷取者身分、授權及重啟測試另行批准。共用 Python、Node、Terminal、shell 與 launchd 保持既有權限，系統安全設定維持原狀。

本機 Basic 保護的健康端點分別提供 serviceOnline、sourceCaptureReady、lastSuccessfulCaptureAt、lastTrustedRelease。成功時間由受信任且已提交的 P2 封存取得，啟動後首次讀取前可為 null，失敗不覆蓋時間。可信版本和發布時間來自驗證過的 release。隔離 LaunchAgent 重啟前後均為服務在線、擷取未就緒，並保留相同最後成功時間與可信 revision 6。另於前景路徑確認 sourceCaptureReady 為 true，成功時間更新。原有欄位保留相容。未安裝長期服務。

## 公開組合可行性（2026-11-30）

- **Cloudflare Pages。** 可用固定專案 pages.dev 或自訂網域。純靜態請求免費且不限次數，Free 每月 500 builds、同時 1 個，每檔 25 MiB。用靜態 Headers 設 CSP、殼層、SW、公開 pin；這個拓樸不使用 Pages Functions。前端的 CSP 指向實際 Live 與備援兩個 origin。[Pages 限制](https://developers.cloudflare.com/pages/platform/limits/) · [靜態請求和 Functions](https://developers.cloudflare.com/pages/functions/pricing/) · [Pages Headers](https://developers.cloudflare.com/pages/configuration/headers/)
- **Tailscale Funnel。** 公眾不需加入 tailnet，在 MagicDNS、HTTPS 及 Funnel 政策核准後可取得 *.ts.net HTTPS，固定機器／tailnet 名稱才有固定 backend 地址，入口埠限 443／8443／10000。Funnel 適用所有方案（含免費 Personal），仍為 beta，有不可配置的頻寬上限，官方未列數字或承諾 SSE 長連線 SLA。CLI 的背景模式可在 Tailscale 重啟後恢復設定，Mac、來源擷取及網路仍須可用。官方同頁對 macOS 安裝型態支援有衝突描述，應以指定版本實機驗收反向代理。[Funnel 官方說明](https://tailscale.com/docs/features/tailscale-funnel) · [Funnel CLI 持續運行](https://tailscale.com/docs/reference/tailscale-cli/funnel)
- **GitHub Pages。** 既有密文備援沿用同資料集與簽署版本。發布站 1 GB 上限、每月 100 GB 軟限制、部署上限 10 分鐘。驗收須逐路徑核對無憑證 CORS，包括 Manifest、密文區塊、事件索引與簽章。若實際 CORS 不合，經主控選擇獨立站同源密文鏡像或受限代理。訪客網址仍保留在 Cloudflare 前端。[GitHub Pages 限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

Funnel HTTP 反向代理理論上可傳送 SSE；此為推論。用合成資料驗證目標 macOS 安裝型態、SSE 不緩衝、長時間空閒後收到推送、無憑證 CORS、同頁斷線重連、休眠恢復、以及冷開備援。Cloudflare 只服務殼層，SSE 走 Mac 的受限 Funnel 資料路由。任何公開真實資料需另行批准。

## 收回瀏覽器驗收

以唯讀使用已簽署 revision 6 的服務副本提供 Chromium 驗收。同一穩定 ID 顯示收回占位，原文搜尋不再回傳該 ID。該筆實機目標沒有既有譯文、指向它的引用預覽或 Threads 關係。

補跑合成 P2 → P3 簽署 → Reader Chromium 案例。原文、譯文及引用預覽均遮蔽，搜尋不回傳這些內容，穩定 ID 及討論串可用。由產品根目錄使用既有 Playwright 與 Chrome 環境，執行 node live-v2/tests/recall-browser.mjs "$PWD"。測試自行清理隔離資料。

未更動 P2、P3 核心、正式庫或對外部署，沒有啟用 Serve 或 Funnel。
