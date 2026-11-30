# 公開 Reader 傳輸｜三個隔離 HTTPS origin

實驗分支的 Reader 支援由既有公開部署設定傳入 primary 資料 base、eventsURL 和 backup。原本的單機路徑與同源使用方式維持原樣。跨來源傳輸使用既有憑證省略、資料驗證和備援信任下界。保留 P2、P3、簽署及資料核心。

用 node live-v2/tests/public-transport-browser.mjs 運行，需 CHROME 及 PLAYWRIGHT_MODULE。測試建立三個 loopback HTTPS origin 模擬 Cloudflare Pages 前端、Funnel Live 資料與 GitHub Pages 備援。全部資料是新建合成密文和簽署。檢查 primary 不在線時冷開備援、primary 恢復後取得新版本、SSE 通知於同頁生效、較舊備援不能倒退、請求不含 cookie 或 Authorization。測試無真實對外 DNS 或 provider 行為，實際平台的 CORS、長時間 SSE 與網路重連仍須用已核准的合成環境驗收。沒有部署。
