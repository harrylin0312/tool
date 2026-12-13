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

## 2026-12-05 候選續作

- **Reaction Live 候選**。獨立於 P2 序列的同源 Live/SSE 路徑已接入，預設關閉。啟用後按 30 秒在主要工作後非同步啟動唯讀比對，子程序以低優先執行。若未有可重用快照，由現有來源規則建立穩定 DB/WAL 配對，以同一見證來源及房間雙 ID 在前後核對。此路徑不保留 Capture receipt 或改寫 transaction counter，以免與正式擷取競爭。未接入外部 Capture 的長存快照共用。
- **續接**。單一原子檔同存本機對帳狀態、最新簽署加密 checkpoint 及可供前一序號套用的簽署增量。連線首開或錯過多次更新時取 checkpoint。已持有前版時取對應增量。資料集、世代及更新基準寫入 AEAD 與簽章用途。缺列及未配對均不當作歸零，同 revision 衝突也不發布。Reader 儲存每世代最高序號，回退封套不套用。無內容改變時不推通知、不發布，也不觸發 Reader 資料 GET。只有本機 revision 改變的情況仍可記錄進度。
- **原生與合成證據**。12-05 兩次唯讀快照各可配對 1,052 列，沒有自然差異。前次已觀察 3 列既有訊息增加且 revision 前進。這兩輪未觀察到取消、切換、歸零或實機停機追趕。合成已簽署的序列驗過切換、精確基準增量、錯過版本以 checkpoint 追趕、重啟、明確空集合與重播拒絕。實機處理規則仍待隔離聊天室的受控原生操作。
- **素材接線**。聊天窗及討論串可顯示已核准貼圖，或 Reaction 圖案及計數。沒有清冊、代碼不在簽署清冊、請求或驗證失敗時保留純文字，不推測圖案。Pages 打包可用 `KAKAO_MEDIA_ASSET_CONFIG` 指定清冊及已核定的貼圖訊息映射，CSP 只加該獨立素材站。再查 Kakao 官方目錄仍無法把 4449906 對應到正式整套清單。既有試驗樣本與查得的 Reaction 代碼均未具備重新發布授權，未新增任何原始素材。[Kakao 權利保護政策](https://talksafety.kakao.com/en/policy/protectrights)。
- **跨版本媒體**。新可信 head 改變時逐列檢查訊息仍可見、正文版本與媒體種類。既有元件在等待新參照時不開新的 CDN 請求，比對到相同參照時保留 DOM。權限失效、內容變更、離線、備援來源、無媒體描述或驗證失敗時卸載。播放中的影片另由元件自行按 URL 到期時間停止。Chromium 與 WebKit 的已簽署 fixture 均驗到同一原圖元素跨版，且原圖只請求一次。實體 Safari、跨版的長影片與虛擬列表整列卸載重新進場仍需驗證。
- **WebKit fixture**。用合成 HTTPS origin 模擬公開 Reader Shell，透過測試攔截把本機已簽署 Live 的實際 bytes 原樣交給瀏覽器，沿用 publisher pin、P5 proof 及媒體封套。兩引擎均驗到新簽署版本、原圖及收回預覽。測試沒有發請求到真正的 CDN。
- **部署剩餘**。本次候選的 Reaction 僅接 Live 同源 SSE，現有公開分發的 Cloudflare WebSocket 路徑尚未接入，故公開站不具 Reaction 增量。公開 Reaction 還需核准並完成 Cloudflare 獨立序列的儲存、認證上傳和 UAT。貼圖與 Reaction 圖檔須取得各自權利人的發布範圍與清冊，之後才可核准素材 Pages 部署。照片影片仍需內容範圍核准與真實公開 UAT。所有候選在正式環境仍待主控審查。

## P6 公網候選

### Reaction 公開分發

- 現有 uploader 以相同資料集憑證和本機請求計數上限傳送 Reaction。上傳前以已釘選發布者和已確認主資料集世代驗證 checkpoint、增量及序號。Reaction 使用獨立確認檔與退避。重試同一內容可重入，未變更時沒有上傳。主資料上限仍是每日 15,000 個本機請求，Reaction 在共用計數達 12,000 時暫停並等下一 UTC 日。
- 現有 DO 另存最新 checkpoint 與前一版增量，採 SQLite 單列原子替換。僅認證 ingest 可改寫。資料集相同世代必須前進；切換世代需錨定已確認的最新正文版本。既有資料集容量限制仍適用，沒有新增 DO 綁定、R2、長連線或付費功能。
- 既有 WebSocket 同時承載正文通知與 `type: "reactions"`。重連先重送最新提示。Reader 按目前可信世代及本機序號定向 HTTPS 補件，落後且基準不等於 N−1 時回完整 checkpoint，同一序號可回 204。每份資料照原發布者 pin 驗簽。未取得可驗 Reaction 時仍可顯示正文。
- GitHub 備援匯出在既有正文備援週期中一併寫入最新、已驗證的 `reactions.bin`。HTTPS 讀回獨立核對簽章、資料集、世代與摘要。缺檔、驗簽失敗或版本較舊不阻塞已驗證的正文備援。只有 Reaction 變動時也沿用既有備援時間窗合併發布，所以備援可能落後 Cloudflare。
- Switches 預設關閉。Live 與備援使用私有設定 `reactions:true`，認證 uploader 另用 `KAKAO_CLOUD_REACTIONS=1`，Reader 包裝加 `--reactions`。首次公開測試只接獨立合成 dataset、Worker 及 Pages origin。關閉 switches 可停止 Reaction 分發，原有正文可信序列不改變。

### 驗證與仍待授權

- 本機 Workerd／SQLite DO 與 WebKit 合成測試通過認證閘門、WebSocket 分類、同一條連線接收更新、重連通知、DO 重載後資料保留、增量與 checkpoint 選擇、無變更上傳去重，以及阻斷主站後的已簽署備援冷開。Chromium 的本輪 Worker＋瀏覽器整合重跑遇本機磁碟 ENOSPC。獨立的 Chromium 與 WebKit 簽署媒體端到端均已通過，驗到新版到達時原圖未重抓，影片持續播放且保留進度。
- 現有 Wrangler OAuth 有 Pages Write，缺 Workers Scripts Write。公網 UAT 尚未部署。既有隔離 Worker 需授權短效 Workers Editor 或 Workers Scripts Write，若另建全新 Worker 則依 Cloudflare 權限模型需 Workers Admin。合成 ingest secret 由本機產生並透過部署工具讀取。真實媒體只使用另有明確分享範圍的資料，不用正式資料集代替 UAT。[Cloudflare Workers 角色](https://developers.cloudflare.com/workers/authorization/workers/)。
- 仍缺可執行原生新增、取消、切換與歸零的已授權隔離房間。合成結果檢查了每個流程及缺列保留，不能推定官方 App 的實際語義。未改動現有聊天室以製造事件。
- 4449906 完整清冊與發布授權仍未確認。現有已識別的 Reaction 素材也需權利人確認授權範圍。兩類均保留標籤。原生證據、安全限制、公開 UAT 與實機 Safari 未完成前不可切換正式環境。

## 公網 UAT 部署前確認

- 開始時 Mac APFS 顯示約 131 MiB 可用。清理 132,046 bytes 已辨識的 Wrangler 乾跑輸出及閒置合成影片，另清除本次 Workerd 使用的可重新下載 npm 安裝包。清理後顯示約 168 MiB 可用。已安裝測試工具、資料庫、見證、素材原檔、spool 與回退檔皆保留。磁碟仍接近滿載。
- Chromium／Miniflare Worker 整合補跑 **3 項全數通過**。包含 SQLite DO 重載、共用 WebSocket、Reaction 增量、無變更不再上傳、重連追趕及正文與已驗簽 Reaction 備援冷開。測試使用合成資料與本機 Workerd。
- 公開 UAT Pages 頁面及設定 HTTP GET 均回 200。現行指向既有 `kakao-cipher-p5-uat` WebSocket，Reaction 尚未啟用。候選使用同一 Worker 設定乾跑成功，保留 `CIPHER`、SQLite migration、512 MiB 上限及 `MIN_COMMIT_MS=2500`。現有 Wrangler OAuth 有 Pages Write，缺 Workers Scripts Write，本輪沒有公網寫入。
- 公網部署需對既有 `kakao-cipher-p5-uat` 授予短效 Editor／Workers Scripts Write。先比對生效設定並保存回退版本，沿用既有 Worker 和 DO。只以合成或已核准公開範圍的資料驗證增量、同一 WebSocket、斷線追趕、HTTPS 加密備援、無變更不發布及 12,000／15,000 請求保護。正式服務及 P5 排程不參與測試。[Cloudflare Worker 權限](https://developers.cloudflare.com/workers/authorization/workers/)。
- 原生 Reaction 請使用者提供可控制的隔離聊天室名稱及一則合成測試訊息。對同一則原本無反應的訊息，依序新增、改成另一款、取消至零，每步待唯讀快照確認再繼續。離線追趕則在隔離 Reader 暫離時做一次變更，重連後核對。缺列仍保留未知，須藉同一訊息新版 revision 和明確空清單證實歸零。
- Safari 實機集中在公網連結與核准樣本就緒後。一次完成圖片及相簿原圖、影片跳轉、跨版持續播放、到期提示、貼圖標籤、Reaction 增量及離線回線。4449906 完整清冊與素材發布權利仍未確認，未授權素材保持標籤。既有 Kakao 樣本的讀取驗證授權不延伸為公開部署。

### UAT Worker 已部署

既有 UAT Worker 已啟用版本 `a9f68a32-a4b7-4917-bfd1-8a6ce9cced1c`，程式基準 `68eb4367ce3d1f4bfdf82ea2f186681a5c363541`，回退版本 `7989dd31-674b-48e8-a249-1d81caeccf5e`。Wrangler 因 Mac 暫存寫入不足失敗，改用 Cloudflare 版本 API，逐項比對原綁定及生效設定後才啟用。原 512 MiB 上限、CIPHER、資料集、Origin、ingest secret 與 2,500 ms 最小提交間隔保留。公網冒煙確認正文 Manifest HTTP 200、新 Reaction 路由回 404「missing reactions」、未授權 ingest 回 401。Reaction 尚未灌入或啟用前端。公網增量、媒體、GitHub 備援與 Safari 驗收仍待隔離資料及分享範圍就緒。正式環境未切換。

### 公網合成驗收準備

- `public-platform/package-fixture.mjs` 在明確指定合成 dataset 且開啟 `KAKAO_TEST_REACTIONS=1` 時，產生含合成訊息的 Reader、4 份簽署加密 checkpoint、3 份增量與加密備援。無需開啟任何真實素材。首開、切換與歸零序列可依各封套的可信正文 anchor 驗證。本機已驗簽所有 checkpoint、增量及備援樣本。未發布這批產物。
- 現有合成 Pages 指向 `kakao-cipher-v3-isolated`，公網 Reaction 路由仍回 `404 route`。相對地 `kakao-cipher-p5-uat` 已有新路由，但該 Worker 目前唯一允許的是既有真實 UAT dataset。為避免合成計數或新 publisher 污染其序列，公網技術驗收需限定合成 Worker 與合成 dataset。既有 Pages 權限足夠，待合成 Worker 的短效 Editor 權限。這輪未寫入公網。
- 正式 Live 健康快照當下為在線、來源擷取就緒、repository 與 pipeline 均 `ready`。工作區和服務資料在同一 APFS Data volume，讀值約 136–146 MiB，先前已發生 ENOSPC，無法判定具備備份、WAL 或暫存尖峰所需的餘裕。僅清理本輪乾跑空目錄、無憑證的臨時部署程式及合成檢查自動暫存，未處理正式資料、素材、見證、spool 或回退檔。正式 P5 程序未重啟。
- 需集中協作的項目仍為原生隔離聊天室的新增、切換與取消至零，素材權利人與公開分享範圍，以及合成公網連結備妥後的 Safari 實機。圖片、影片、貼圖及跨版本播放的先前隔離瀏覽器證據保留。此次本機合成簽署結果不等同完整公網驗收。

### 公網合成媒體發布包已驗簽

- APFS Data volume 現有約 24 GiB 可用，工作區與正式資料共用。正式 Live 健康摘要起初短暫回報 repository busy，重查已回 `ready`，服務在線且來源擷取就緒。本輪未清理磁碟、重啟服務或修改 P5 排程。
- 合成包擴至四份已簽署 v2 正文版本、四份 Reaction checkpoint、三份增量及備援。每個 Reaction ingest anchor 和對應正文 digest 一致。合成資料含群組通知、單圖、相簿、影片、貼圖類型、已過期項及第四版收回。以 Reader 真實驗證流程讀回四版與備援，確認過期 URL 未進封套、第四版停止發布已收回媒體參照。CDN 測試路徑只供瀏覽器 fixture 攔截，沒有請求 Kakao 真實媒體或發布其網址。
- Chromium 因 ENOSPC 中斷的 Worker 整合已在 `c9480f6` 補跑通過，沒有重複。既有隔離瀏覽器的播放、原圖、CDN Range 與快取驗收仍有效。本次合成包的驗簽不代表所有較新媒體案例已在公網完成。
- `kakao-cipher-v3-isolated` 尚需資源限定的短效 Editor。現有 Wrangler OAuth 仍只有 Pages Write，沒有 Workers Scripts Write。合成 Worker、Pages 及 GitHub 合成備援均未更新，尚無 P6 公網驗收連結。隔離資料命名空間、加密 pin 及可信序列須與真實 UAT 分開。正式部署尚待公網與主控驗收。[Cloudflare Worker 權限](https://developers.cloudflare.com/workers/authorization/workers/)。
- 待使用者協作集中在隔離房原生 Reaction 新增、切換與取消至零，素材使用範圍與發布授權，以及取得公網合成連結後的 Safari 實機驗收。4449906 在官方目錄未核對到完整清冊，實際使用 Reaction 素材尚無對外發布授權。未授權素材留在純標籤，不影響合成簽署方案。[Kakao 權利保護](https://talksafety.kakao.com/en/policy/protectrights)。

### 公網路由複核與隔離閘門

- 正式健康摘要重查時 Live、來源擷取、Repository 與 pipeline 均就緒。共用 APFS Data volume 約 23 GiB 可用。本次檢查未發現前次 P6 驗收殘留的合成封套或部署暫存目錄，未清除正式資料、見證、素材、spool 或回退。Chromium／Workerd 的 ENOSPC 補跑已於 `c9480f6` 通過，沿用該驗收。
- 既有真實 UAT Worker `kakao-cipher-p5-uat` 的 P6 程式已部署。公網正文索引回 HTTP 200，Reaction 路由回 HTTP 404 `missing reactions`，Pages 設定仍未開啟 Reaction。未驗到公網增量或補件。
- 合成站由 `kakao-cipher-v3-isolated` 服務，正文索引回 HTTP 200，Reaction 回 HTTP 404 `route`。前次用該 Worker 專屬 Editor 憑證核對生效設定，發現仍含真實 UAT 等資料集的 Origin、白名單與 ingest 綁定。部署守門在上傳 Worker 版本前停止，沒有寫入 Cloudflare。名稱中的 isolated 不能用來判定機密資料的隔離範圍。
- 已簽署合成發布包的本機證據仍有效。下一步需主控核准一條經驗證的合成專用發布路徑。其中一案是在現有 Worker 上先證明可保留其他資料集的設定及分流，以獨立 dataset、DO ID、publisher pin 和 ingest secret 驗收。只有確認無法以既有資源清楚隔離時，才考慮獨立 Worker。這兩案均不應使用現有真實 UAT dataset 發布合成資料。
- 集中協作仍為一個可控制的 Kakao 隔離房及一則測試訊息，按新增、切換、取消至零逐步核對快照。Safari 於可用公網合成連結準備後一次驗收。4449906 完整清冊、使用中的 Reaction 素材重新發布權限及真實照片影片公開驗收範圍仍待確認。未授權資產原樣維持標籤。

### 獨立 P6 合成公網驗收

- 新建 Free 方案 Worker `kakao-cipher-p6-synthetic`，程式首次部署版本 `331f156b-c679-4e52-afb0-40184e02b9b2`，隨後設定獨立 `INGEST_SECRET`。配置全新 SQLite DO、合成 dataset、發布者 pin 及唯一來源 `https://reader-v3-fixture.pages.dev`。容量 128 MiB、最小提交間隔 2,500 ms，程式原 12,000／15,000 保護未改。既有正式、真實 UAT 和舊 isolated Worker 均未改動。
- 合成 Reader Pages 部署 `ed4ffee5`。既有 GitHub 合成備援路徑更新於 main `e1aeaf86a0616454c243da542b3416f065fe1417`。HTTPS 的正文封套與第 1 版 Reaction 逐位元組等於簽署產物。全新 Chromium 工作階段封鎖 Worker HTTP 和 WebSocket 後，從 GitHub 冷開並顯示已驗證正文版本 1 及 Reaction。初次備援視窗逾時，後續單獨複驗通過。
- 在 Chromium 實際連線 Pages 與 Worker，確認正文及 Reaction 共用 WebSocket，Reaction 1→2 取得 HTTP 增量，原圖與播放中影片跨版保留，且相簿過期項未向 CDN 發出請求。合成媒體 bytes 由測試瀏覽器攔截提供，公開 CDN 沒有發布這些樣本。第一次切入離線測試時版本 3 的提交被既有冷卻拒絕（HTTP 429），保持設定後重試通過。
- 第二次從版本 2 離線，公網發布 3／4，恢復網路後 Reader 追趕至版本 4 並取得從 2 補件的同世代 checkpoint，驗到第 4 版收回遮蔽。重送 4 返回相同確認，沒有第二次 Reaction 通知。未進行壓測。
- 原生受控 Reaction、真實媒體分享、4449906 完整清冊與素材權利、Safari 實機及正式切換仍需另行驗收。現行合成 Reader 未將未授權貼圖外部發布，顯示純標籤。這次沒有直接測公網取得 Kakao 真實媒體。

## 現有聊天室唯讀驗收與正式部署方案

主控最新驗收決策取代前文的「隔離聊天室與受控 Reaction」條件。保留已通過的合成狀態轉移測試。正式候選無須等待原生新增、切換、取消或歸零自然發生。

### 既有聊天室快照

2026-12-06，以正式設定的房間雙 ID 核對穩定 DB/WAL 快照，只輸出去識別統計。快照含 7,332 筆訊息列。此處是來源與投影規則核對，並未宣告所有訊息已在正式瀏覽器呈現。

| 項目 | 唯讀結果 |
|---|---|
| 系統通知 | 719 筆。加入 485、離開 51、收回 135。尚未核實語義的 13／25／26 分別為 5／35／8，仍採通用通知。 |
| 圖片／相簿／影片 | 單張圖片 140 筆、相簿 13 筆共 47 張、影片 55 筆。核對 CDN URL 期限時，仍在有效期內的參照為單圖 47、相簿內 13 張、影片 4。期限檢查未向 CDN 發出媒體請求。 |
| 回覆 | 原生 type 26／16410 有 337／8 筆，保留正文並沿用獨立引用與討論串。 |
| 貼圖 | type 12／20 和已知高位變體共 165 筆，另有 1 筆 type 25 和 1 筆有聲候選 type 6。4449906 仍只觀察到已核對的第 007 項一筆，無法從使用量推斷完整清冊。 |
| Reaction | 1,057 筆原生 meta 列，1,052 筆成功配對，5 筆不配對。141 筆配對列是明確空集合。配對資料有 114 種代碼，計數加總 15,644。三種新出現的代碼與其他未核准素材一樣顯示標籤。 |

「存在空集合」不能證明某列由取消動作變成歸零。看不到資料或失去配對時保留前次可信計數。只接受較新 revision 的明確空集合，遇到同 revision 矛盾則不發布。未見證的原生轉移留待自然更新驗證，不列為上線門檻。

### 公網 UAT 與部署次序

1. 真實媒體需以一則既有訊息及相應分享範圍核准。現有本機未找到 `media-approved.json`。先前可向 Kakao 驗證圖片來源的授權未載明可把該媒體分享給 UAT 網頁訪客。確認媒體明細、權利人及核准訪客範圍後，只在現有真實 UAT 以私有清冊輸入核准訊息的穩定 ID。無須建立聊天室或新增訊息。4449906 官網完整清冊與 Reaction 素材發布權仍未驗到，繼續以標籤呈現。[Kakao 權利保護規則](https://talksafety.kakao.com/en/policy/protectrights)。
2. 一次在 Safari 實機開啟現有 UAT 連結，選核准且未逾期的既有圖及影片。核對相簿順序、原圖、播放與跳轉、過期提示、異常降級及離線追趕。跨版播放、收回和原生反應變化可沿用合成證據並對自然事件做被動核對，不製造事件。此輪尚未做真實媒體公網或 Safari 驗收。
3. 主控核准正式切換後，先保存目前正式 Worker 與 Pages 版本、可信 head 及備援水位，部署能同時讀 P5 與 P6 選用欄位的 Reader，再更新既有正式 Worker 及已核准的 Live／uploader 候選。保留資料集、pin、DO、P5 排程、容量上限與 12,000／15,000 限額。先維持媒體與 Reaction switches 關閉，再按已核准範圍啟用。確認正文、Reaction 及備援分別可驗，沒有已核准素材時維持標籤。新資料出現時才確認實際水位前進。
4. 回退時先停用可選媒體／Reaction 發布和分發。若已發布帶 P6 欄位的可信 head，保留雙讀 Reader，直到同一可信序列已發布沒有選用欄位的新版為止。不得透過清空 DO、把 publisher pin 或正文水位倒回舊值回退。正式站此次未切換。

## 2026-12-10 正式切換第一步與全量對帳

- 正式 Pages 部署 `798c4337`，P5／P6 相容 Reader 以 `b7cca5751f0fd3a75f82799988f0321d6e612ed9` 打包，正式網址讀回 `ui.mjs`、`sw.js` 及 `live-settings.mjs` 均與發布包相同。既有信任設定及頭像／角色設定逐位元組相同，選用 Reaction 及媒體發布仍關閉。現有 OAuth 具 Pages Write，缺 Workers Scripts Write。下一步需限定正式 Worker `kakao-cipher-p5-formal` 的短效寫入權限，然後按既定順序更新 Worker，再更新 Live、uploader 和備援。
- P5 正式 Worker 公網清單的 SHA-256 與 Mac 上傳確認的 6726 版相符。穩定來源最新訊息為 12/10 22:22:55（台灣時間），查核時官方 KakaoTalk 執行中，Capture 持續成功。GitHub Pages 公開清單與 Worker 不一致，12/10 本機最後已驗簽確認備援為 6713，現行備援程序仍有 fetch／confirm 重試。尚未確認公網備援最新水位。
- 來源監控原先只診斷。[獨立 watchdog](source-watchdog.py) 已由 Mac GUI LaunchAgent 每 60 秒執行，連續缺席至少 60 秒才背景開啟一次。若 App 開啟失敗或很快結束，同一故障不再嘗試，需連續健康觀察至少五分鐘才重置。保留無法登入時的手動處理。已測狀態轉移及實機第一次狀態寫入，未關閉正在同步的官方 App 測試重開。維護時先卸載 `local.kakaotalk-reader-v3.source-watchdog` 再退出 KakaoTalk。
- 封存來源 DB/WAL 並確認房間雙 ID，依原生 logId 逐頁升冪讀取，與 P2 以單一唯讀交易按 native_id 配對。原生與 P2 各 9,600 筆，兩側均無單邊列，正文、發送時間、回覆目標與預覽及 Threads 成員均無差異。365 筆帶原生引用目標、1,863 筆有 Thread 參照。此為原生與 P2 核對，尚未驗證正式瀏覽器逐筆投影。
- 含韓文字元的原生文字資料中，6,244 筆有非空且正文版本相符的繁中譯文，381 筆沒有。用候選現行翻譯資格再查，有 237 筆可排入補譯。收回、字元集差異及任何已有該版本譯文列等排除條件仍由候選規則處理。未覆寫人工譯文，也尚未執行正式補譯。
- 新快照包含 853 筆系統事件。加入 533、離開 61、收回 183，其餘 feed 13／25／26／29 分別為 6／52／15／3，維持通用通知。新的 type 16411 一筆尚缺語義證據。Reaction 原生 1,452 筆均配對，其中明示空集合 191 筆。本輪沒有把缺列視為歸零，也尚未發布正式 Reaction；未核准媒體及缺圖素材維持既定標籤。

## 2026-12-11 正式後端切換與歷史修復

- 正式 Worker `f196d89f-c100-4e28-88ba-f8c2d0929d7e` 已承接 100% 流量。啟用前逐項比對前版 `8d94d841-3cbb-493b-8f7f-36e71c09e5a2` 的 DO、secret、資料集、Origin、容量與提交間隔綁定。正式 Pages `d392eb6d` 啟用選用 Reaction，保留原 pin、解鎖、媒體授權限制和歷史附件設定。Mac Live、uploader 與備援已切換 P6，沿用原擷取 App、見證、spool、排程和 watchdog。
- 受見證全量對帳比對 9,650 筆原生訊息及 9,650 筆 P2 訊息。雙向無缺列，正文、時間、原生引用及討論串關係未發現差異。公網 Worker 6807 版以正式 Reader 的協定驗證器和 adapter 讀出 9,650 筆原生訊息、6,421 則可見譯文、1,864 筆 Threads 關聯、358 筆可見引用及 183 筆收回遮蔽。分類為通知 853、文字 8,023、圖片 305、影片 85、貼圖 228、其他 162，包含 6 筆 Legacy History。已有的人工補充附件亦通過同一簽署驗證。
- 候選翻譯程序開始處理 237 筆符合資格的資料，保留已存在的現行正文版本譯文。原先 144 筆未入列中，5 筆已收回，131 筆只有韓文單字母及符號，8 筆混合單字母與其他文字。8 筆中 6 筆含漢字、2 筆含拉丁字母，均無完整韓文音節，未找到應強制翻譯的證據。即時擷取及公網可信發布在補譯期間持續前進。
- 首個正式 Reaction 快照讀得 1,458 筆原生列，1,429 筆通過當前可信投影的可見性條件，1,239 筆有非零計數。從已獲來源讀取權限的前景程序建立獨立簽署序列第 1 版。Worker 與 GitHub 讀回密文均與簽署檢查點完全相符。全新手機尺寸 WebKit 實測正常解鎖及顯示 52 個可視數字 Reaction 標籤；Safari 實機驗收延後。
- 背景 Live 從受保護來源讀取 Reaction 回 `PermissionError`，同期相同候選腳本的前景執行成功。初始版可用，背景 Reaction 自動續更尚未通過。後續應在已有來源權限的 Capture App 內產生觀測，經審查及驗收後再接回 Live。維持資料缺席與空集合的保守判斷。
- 正式備援設定仍指向 P5 的 GitHub 發布腳本，會拒絕帶有 `reactions.bin` 的合法待發布包。已指向 P6 腳本，且以既有簽署匯出建立一次性備援，沿用正常發布週期。GitHub main `7b64a46` 後公網讀回 **6802** 版，正文、歷史附件及 Reaction 1 驗簽通過。正常翻譯仍產生較新的 Worker 版本，備援按原週期追趕。先前 fetch 與 HTTPS 確認重試已有成功紀錄，未證明其原始網路原因。
- 回退保留正式 Worker 前版、原相容 Pages `798c4337` 與 Mac 私人回退目錄。需要停止 Reaction 時先停用選用分發；已驗證的正文 head、簽署 pin、資料集、DO、見證與備援歷史均保留。
- 額外以已完整驗簽的 6810 版逐列比對投影前後：原生列缺失、未遮蔽正文差異、現行譯文差異、原生引用差異、Threads 差異、已知類型差異及收回內容洩漏皆為 0。原生 365 筆引用中 7 筆按收回規則遮蔽，358 筆保留連結，無未配對目標。另有 6 筆歷史譯文與 40 筆人工查證引用由附錄呈現。
- 補譯佇列於 12:27:43（台灣時間）歸零。換版窗口內紀錄 238 次成功寫入，包含啟動時計入的 237 筆待補譯，沒有更動翻譯資格、正文版本或人工譯文優先授權。最後補譯進入可信正文 6822 版，Mac 擷取持續更新心跳。該版的逐列投影對帳結果同 6810 版，無新增差異。
- 最終一次公網讀回，正式 Worker 與 GitHub Pages 都驗簽為 **6822**，同為協定 v2，原生 9,650 筆、可見繁中 6,552 筆、Threads 1,864 筆、可見原生回覆 358 筆、收回 183 筆。兩端的 Reaction 第 1 版密文均與發布端檢查點一致。正常備援週期維持原設定。

## P6.2 素材交付

- 選擇要分享的既有照片或影片，提供台灣日期、時間及可辨識的簡短描述，並確認權利人同意供持有正式解鎖連結者閱覽。營運端按穩定 ID 加入 0600 私有媒體清冊，啟用既有 `mediaReferences`，待正常可信版發布後用原網址一次驗收。Kakao CDN 參照仍由瀏覽器按需直讀；過期顯示已過期。此次尚無指定核准項目，正式媒體仍維持標籤。
- 貼圖 4449906 已核對 WebP 第 007 項。官方公開資料未提供可驗證的完整清冊、商品名或可供 Reader 外部發布的許可。需由權利人或有權提供者給原檔／清冊及書面範圍。Kakao Studio 條款第 10 條列出原權利歸屬及另行約定的 Kakao 服務內授權。[官方條款](https://emoticonstudio.kakao.com/terms)
- 若權利方提供穩定、允許外嵌的原生 CDN，可優先直載。若只核准以原始檔重發，既有內容定址、加密簽署 Pages 素材庫可保留動畫、透明度與按需快取，並省去 Worker 媒體分發成本。未獲准的素材仍只顯示標籤或計數。
- 正式 Reaction 6 已簽署及確認，素材排序依該版計數，首批優先 1200509_029、1200509_021、1200509_036、1200509_001。正式備援最後確認正文 7009，尚未追上當時的正文 7014 與 Reaction 6。備援記錄顯示建立 Git worktree 重試，Mac 約剩 116 MiB，待發布包保留。

### 首批真實媒體候選核對

使用者提供的三則訊息均以正式 P2 的穩定 ID 唯讀定位。同一台灣日期的樣本包含兩組各兩張的相簿（原生 type 27）及一張 JPEG 照片（type 2）。Kakao CDN 五個縮圖回 HTTP 200、五個原圖回 HTTP 206，開頭位元組符合 JPEG 或 PNG。各組參照到期時間為原訊息時間加 72 小時。URL、存取參數與訊息 ID 留在私有環境。

相簿候選維持原生順序，以兩欄排列縮圖，開啟原圖後可左右滑動或點按上一張、下一張。390 px Chromium 在隔離頁驗證兩欄、原圖按需載入、滑動與按鈕切換、清除媒體來源。三則尚待確認正式分享範圍。此批樣本沒有影片，真實影片驗收另待樣本。
