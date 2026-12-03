# P6 實作與隔離驗收

2026-12-03，候選基準 `22618177fafaa8ee5f9181738e860ba2853cca79`。[原生調查](P6-MEDIA-ANALYSIS.md)及[素材清單](P6-MEDIA-INVENTORY.csv)保留計數、容量和來源限制。未更新正式 App、Live、Cloudflare、UAT 或 GitHub Pages 資料。

| 階段 | 候選狀態 | 剩餘項目 |
|---|---|---|
| P6.1 通知、媒體分類、回覆 | Reader 已接入。2、4 使用原生人名及繁中模板，14 按原有精確 logId 規則遮蔽。26／16410 還原文字正文及既有引用、thread 投影，Live 佇列辨識韓文正文並按原版本翻譯。 | 13、25、26 的 feed 語義仍不充分。事件文案維持通用。涉及明確舊目標 ID 的事件，在確認前保守停用媒體與引用預覽，無法因此推論原生已收回。 |
| P6.2 CDN 照片及影片 | 隔離接通 Reader、Live、簽署發布及備援匯出。既有 Cloudflare uploader 經同一 release index 驗證並收錄物件，資料仍走 `blocks/<sha>`，媒體本體向 Kakao 直載。 | 未用真實私人參照啟用功能。公開 Worker/UAT 及 Safari App/iPhone 尚未驗收。分享權利要逐範圍核准。 |
| P6.3 貼圖／反應靜態素材 | 已有獨立靜態素材加密、簽署清冊、解碼、按可視區載入、快取及請求去重元件。 | 4449906 套裝名、全集與再發布權利未確認。111 種 Reaction 的授權未確認。尚未建立 Pages 素材庫或讓 Reader 聊天串自動引用素材，維持標籤。 |
| P6.4 Reaction | 真實唯讀全表掃描已量測，正規化與低成本比對已實作。合成案例覆蓋加入、替換、歸零、沒有變動、revision 倒退、未配對及不可見。 | 尚未證明官方 App 的取消與歸零語義。未接上 Live 週期、耐久 checkpoint 或獨立簽署增量。 |

## 候選協定及安全邊界

- [正規化](../reader-v2/media-reference.mjs)保留相簿索引與尺寸，來源限精確 Kakao HTTPS origin，依 URL 到期秒數排除已過期 URL。無法分類的下載錯誤顯示「暫時無法載入」。[本機可視範圍及控制元件](../reader-v2/media-view.mjs)在點擊後才設定影片 src，使用瀏覽器原生 MP4 串流與 seek。
- 候選需同時使用 P5 proof v2、Live 設定 `mediaReferences:true` 和本機 `0600` 的 `media-approved.json`。檔內只允許本資料集與經核准的穩定訊息 ID，連線網址由已見證的 P2 原生欄位在記憶體中投影。水位不完全一致、權限或素材有問題時，該版本仍可正常發布正文。來源擷取子程序採 250 ms timeout，原生附件及同批參照不輸出至日誌或明文持久儲存。
- [獨立媒體封套](../reader-v2/media-attachment.mjs)使用分離用途的 HKDF、AES-GCM 與已 pin 的發布者 ECDSA，綁定 dataset、generation、revision、end、head digest、穩定訊息 ID、正文版本及陣列位置。v2 release index 的第四欄可選，綁定加密封套摘要及長度，原有三欄 proof 仍可讀。Reader 先顯示正文，第一來源已證明 head 才另行讀媒體區塊，失敗不影響正文。此欄由新 Reader 支援，舊 Reader 遇到四欄會拒絕，故須先在隔離 UAT 驗證，再於未來切換時先上雙讀 Reader、再打開媒體。回退可關閉媒體設定並發布新可信版本，不能使既有水位倒退。
- 載入下個可信 head、斷線、回退到備援或驗證出錯時卸除播放器及圖片。引用預覽遇到辨識的收回及未釐清的遮蔽訊號時會隱藏已知目標內容。瀏覽器快取、已離開 Reader 的 URL 與已下載的媒體無法由 Reader 撤回。公開主機和受支援的分享方式仍須單獨核准。
- [獨立 Pages 素材元件](../reader-v2/media-assets.mjs)用固定 HTTPS origin 及預期清冊雜湊，先驗發布者簽章，從 `/objects/<sha>` 取得經驗證密文。加密使用獨立的用途與範圍衍生金鑰。靜態檔可按同授權範圍重用，持久快取只存密文，同一摘要同時讀取合併。正式啟用須將經核准的清冊摘要與資料集信任設定綁定，新增精確 Pages origin 至 connect-src，並取得素材允許外部發布的證據。媒體庫不會透過現有 DO 或 Worker 發布素材本體。

## Reaction 實測與接入條件

真實已核對房間快照中，正確配對且通過房間雙 ID 條件的 Reaction 為 986 列，其中 135 列為明確空集合。五次同快照全掃加對帳的耗時 **9.92、8.97、7.84、7.73、7.69 ms**，第一輪含冷 SQL 讀取，其後同開啟交易。做穩定配對快照 10.84 ms，驗證後開啟 19.65 ms，皆為本機單樣本。無變更的最後一輪回傳 0 更新，未發送任何網路請求。另比對兩份獨立自然快照，共同可配對 986 列，3 列既有訊息的反應計數增加且 revision 皆前進，另有 2 列新增。沒有觀察到計數下降、取消、改圖案或歸零。

[掃描與比對](../media-v2/reactions.py)只保留原生 logId 的本機對應、revision、圖案代碼、計數和內容指紋。不取 `extra` 或 myRx。按原生出現的正數計數建立排序集合，缺列與未配對不視作反應歸零。合成驗收中較新 revision 的空列表才可代替既有非空集合。正式增量在核對原生語義前不能啟用。

現有成本支持先以低優先、30 秒對帳候選，與已存在的穩定快照搭配。正式接入時必須使用獨立 signed state、耐久已確認 checkpoint、穩定訊息 ID、合併窗口及重啟重讀。不能為反應單獨偽造已見證 P2 水位，也不能為了省流量而漏掉移除。先以受控隔離房觀察新增、取消、切換、歸零與長時間停機的自然來源，再核准是否以空陣列清除。

## 重現與驗收

- `node --test reader-v2/tests/{adapter,cache,history-attachment,media-reference,media-attachment,media-assets,publication-proof}.test.mjs`。含 30 個 adapter 斷言、限制來源、過期網址不進密文、錯誤簽章和跨版本拒絕、靜態資產去重與快取。
- `node --test live-v2/tests/publish.test.mjs`。三項通過，包含隔離 P2／見證、同一 P5 發布、可選媒體密文、備援匯出讀回及缺媒體時正文 proof 可驗。
- `python3 live-v2/tests/translation-queue.py`、`python3 media-v2/reactions_test.py`。兩項既有佇列與三項反應候選驗收通過。
- 瀏覽器針對性驗收使用 `reader-v2/tests/media-view-browser.mjs` 及 `live-v2/tests/recall-browser.mjs`。需 Playwright、ffmpeg 和 img2webp，390×844 下 Chromium 158 和 WebKit 27.2 的元件測試均通過縮圖順序、原圖、到期不請求、MP4 seek、卸載與加密 WebP 動畫。另在 Chromium 以本機 HTTPS／Live 跑通 P2、簽署媒體、Reader 點原圖，以及收回／引用／搜尋／討論串。相同端到端 fixture 在 WebKit 可驗證 head 並顯示原圖按鈕，但其 localhost／Basic Auth 測試未觀察到 CDN 攔截，無法宣告這一條網頁流程通過。影片、PNG 與 WebP 素材皆在暫存目錄合成，測試未向 Kakao 發送媒體請求。
- 舊 `reader-v2/tests/browser.mjs` 的隔離 fixture 未提供目前 Reader 需要的 deployment export（如 `REVIEWED_AVATARS`）及正式信任初始化資料，無法作為本次完整產品通過證據。既有正式未改動。接續以可簽署 fixture 取代該舊 fixture 的網頁回歸，並集中安排 Safari 實機驗收。
