# 公開 Reader 平台候選｜僅合成資料

整合檢查固定 Live 基準 bef2763 與 App 候選 2e197cb4f07220670f7e476062581f078f616f17。從 App 候選用 Git archive 只匯出 reader-v2、snapshot-v2、live-v2 即可執行；不需要簽署 App 或執行 Menu Bar。兩個分支均保持原狀。

## 已驗證與限制

App 原有三個 loopback HTTPS origin 測試已重跑通過。另以完整靜態 Reader 殼層、既有 SW 與部署包跑合成驗收。正式站尚未建立。既有公開 GitHub 合成測試站實測 Manifest、區塊和事件索引 200、Access-Control-Allow-Origin 為 *；同 revision 的簽章路徑 404。該站是較早不具 Live P-256 簽章的預覽，不能當成這次簽署備援已完成。

## 打包與實際平台操作

1. Cloudflare Dashboard 登入後開啟 **Workers & Pages → Create → Pages → Direct Upload**。建立專用合成測試專案並確認固定 pages.dev 名稱。不要沿用正式站或選 Git 部署。Direct Upload 專案日後若改 Git integration，須另建專案。[Cloudflare Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
2. 在 GitHub 另用專用合成測試 repo／Pages 網址，Settings → Pages 選核准的發布來源。先給我 Pages base（含預定 /data/），不需要改現行正式 Pages 設定。新套件的 github-pages 內容發到該 data 目錄，.nojekyll 放網站發布根目錄。不要帶入舊資料夾。[GitHub Pages 發布來源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. Mac 安裝能做 Funnel 反向代理的官方 Tailscale 用戶端，登入核准的測試 tailnet，確認 MagicDNS、HTTPS 及 Funnel 節點政策。只允許該測試節點啟用 Funnel。管理者核准前不啟用，避免 CLI 的預設政策給全員 Funnel 能力。準備好後提供固定 ts.net 主機名稱。官方文件對 macOS 變體有不一致說明，先以合成受限入口核對 port forwarding。[Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel)
4. 確認三個 HTTPS origin／base 後打包：

```sh
node package-fixture.mjs "$PRODUCT" "$NEW_OUTPUT" "$PAGES_ORIGIN" "$FUNNEL_ORIGIN" "$GITHUB_BACKUP_BASE"
```

Cloudflare 只上傳 cloudflare-pages 目錄。備援只上傳 github-pages 產物到選定測試路徑。合成解鎖連結保留在 synthetic-unlock.txt，前端含公開 pin，簽署私鑰在打包程序結束後不留存。前端、Live 和備援必須使用同一次打包的產物。

5. Mac 的入口只服務合成 assets，先本機核對白名單，再把核准 test Funnel 指向此 port，禁止指向 App、正式 Live 或管理服務。服務收到符合 Reader origin 的 GET 才提供 Manifest、區塊、索引、簽章及 SSE。測試切換由本機 selector 檔完成，沒有遠端管理路由。

```sh
printf 'offline\n' > "$SELECTOR"
node fixture-live.mjs "$NEW_OUTPUT/live-assets" "$SELECTOR" "$PAGES_ORIGIN" 19451
# 管理者已核准且本機白名單通過後，於另一個終端啟用測試入口
tailscale funnel --bg --https=443 http://127.0.0.1:19451
```

6. 冷開 revision 1（Mac 入口離線），設定 selector 為 2，等同頁恢復 Live。保持 SSE 連線至少 30 分鐘，紀錄空閒心跳及斷開時間，再設定 3 查推送。停 Mac 入口或 Funnel，確認既有分頁不降回 1、新 profile 仍可從備援開頁；重啟入口後確認同 URL 自動更新。另跑錯誤金鑰、竄改簽章、跨來源無憑證、CSP、未核准 Origin 和私人路由拒絕。測試結束撤除專用 Funnel 入口，不切換資料來源或發布正式資料。長時間測試及真正平台連線仍需已啟用的測試環境。

本機重現：在本資料夾設定 CHROME 和 PLAYWRIGHT_MODULE，執行 node package-browser.mjs "$PRODUCT"。該測試使用臨時憑證、合成資料和臨時端口，測完自動清理。產物目錄及私有驗收紀錄勿加入 Git。

## 整合與回退

Live bef2763 是 App 2e197cb 的祖先，唯讀比較未見分岔。App 分支新增捕獲 App 和測試，並改 service.mjs、live-transport.mjs、ui.mjs、sw.js。後續若 Live 也改上述四檔，要逐項保留健康資訊、來源單一擁有者、部署端點及 SW 版號。P2、P3 共同基準無差異。跨來源候選 255012b 可獨立審查，不需要合併 Menu Bar。

App 負責原生可信捕獲，Live 以 externalCapture 讀同一組隔離 Repo／見證並作 Apple 轉譯與發布。排他規則禁止 Live 同時設定 capture。回退先停止 App，核對配對備份與現有可信發布，在隔離 Live 設回原前景擷取設定，重新驗證來源與水位。此交接不代替整合 App bundle 身分的實機測試。

## 歷史資料最小方案，待審查

- 六筆獨立 Legacy History 譯文仍保留在私人證據。現有 P2 公開歷史白名單及 P4 沒有承載其譯文的介面。最小候選是保持 P2 不動、由發布／閱讀層帶可驗證的附加資料，綁穩定歷史 ID、正文摘要、來源及同一發布版。此做法需主控先核准涉及的發布／驗簽介面，本輪未實作。
- 40 筆人工引用先逐筆複核雙端、引用預覽、相對時間與來源。採同一審核途徑，明示「人工核對引用」，原生邊存在時優先採用原生；正文版本或目標變動則停用人工邊。其餘證據繼續保留。
- 1,698 是上一輪 Reader 可顯示原生韓文的待譯基準。沿用 Apple、現有正文輸入版本及翻譯儲存；在 Live 排程先設定限流和新訊息優先，再用小批量驗證暫停、重啟與舊版拒絕。待核准再回補，本輪無批次。
- 正式舊 ID 經已備妥的加密 HTML 比對器核對正式 HTML 到本機 HTML，再接 P2 唯一映射。舊收藏從原瀏覽器匯出 origin、path 和舊 ID，遇非唯一映射保留待審。需要已核准的本機正式解鎖連結及書籤匯出位置。
