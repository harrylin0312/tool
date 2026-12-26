# KakaoTalk Reader 工程交接

2026-12-14（台灣時間）更新。工程審查分支為 `codex/kakao-cloud-distribution-v3`。正式主工作樹 `dev/kakaotalk-native-v2-live` 與 V3 工作樹分開。先前的部署表、回退版本與事故當時水位保留在 [P6.1 審查前交接](https://github.com/harrylin0312/tool/blob/a8579b1027f488ad657a21d8c41ac0d7e088124c/bestie/kakaotalk/HANDOFF.md)。

[最終驗收與風險紀錄](cloud-distribution/FINAL-ACCEPTANCE.md) · [長期維護手冊](cloud-distribution/MAINTENANCE.md)

## 目前正式部署

2026-12-26 閱讀操作更新已部署至 [正式 Pages `a7d82caa`](https://a7d82caa.yujikakaotalk.pages.dev/)，Reader 版本 `769dfe03d2b01dfb`，程式基準 `0db3c877b4b873ab03b2112952f0894272fa4db9`（`codex/kakao-art-release`）。歷史補載、相簿手勢與面板動效通過 Chromium／WebKit 手機尺寸回歸，正式入口、相簿模組、Service Worker 及版本檔已讀回。可回退至 `1f80aed5-fb1d-4bd0-82b2-eb79433b0e6c`。下表的前端版本保留作歷史紀錄。

| 元件 | 實際狀態 |
| --- | --- |
| [正式 Reader](https://yujikakaotalk.pages.dev/) | Pages `b82f95fa` 已啟用動態素材，直接回退點 `168ce3c1`。閱讀修復 `b40402aecb332ea4571418a9d55dd72c059867b8`，閱讀修復直接回退點為 `900125e3`。媒體介面基準 `689510d983e2fd165e67c0f8a9dfc5b220a23cad`，前端回退至 `439d1db4`。凍結的外觀與設定頁基準為 Pages `d3b1fee1`、Git `837f48f718278dcbee4c0f533fa53c774adb8748`。沿用原解鎖連結、資料集與 pin。 |
| 正式 Worker／DO | P6 版本 `f196d89f-c100-4e28-88ba-f8c2d0929d7e`，沿用 SQLite DO 與正式 800 MiB 容量上限。舊 Worker 版本保留以供回退。 |
| 正式 Capture App | P6.1 已換版，使用與舊正式 App 一致的 Apple Development 簽署憑證及指定要求。原 App 保留回退。 |
| 正式 Live、uploader、備援 | 全房媒體 Runtime 已換至 `p62-ux-live-689510d`，uploader 為 `p62-ux-distribution-689510d`，正式備援另已換版至 `p62-backup-maintenance-4ad5a7f4b0a5`。15:57 正式 Worker 與 GitHub 驗簽正文同為 7973，Reaction 分別為 726／725。擷取與翻譯沿用既有程序與設定。詳見 [正式全聊天室自動接入](cloud-distribution/P6-MEDIA-POLICY-ACCEPTANCE.md#正式全聊天室自動接入)。 |
| [獨立 UAT](https://reader-uat-2252ff0.pages.dev/reader-v2/) | Pages `d698d676`，保留原獨立資料集、pin、可信序列及備援。兩個引擎公開驗簽 2545。閱讀修復經 iPhone Safari 實機驗收後已正式上線。詳見[閱讀修復驗收](reader-v2/READING-BOUNDARY-ACCEPTANCE.md)。P6 合成驗收另在獨立合成環境完成。 |
| GitHub 備援及 Funnel | 正式 GitHub Pages 已能驗簽讀回 P6 正文、歷史附件及 Reaction。Funnel 保留舊正式入口回退能力。 |

## 架構與閱讀入口

- **擷取與 P2**。固定 Capture App 從已授權的房間建立一致來源快照，核對 `chatId`／`linkId` 後使用增量游標、重疊窗口及週期對帳。SQLite Repository 保存原生穩定 ID、引用、Threads、正文版本與對應外部見證。參閱 [來源契約](r2a/SOURCE-CONTRACT.md)、[原生 Repository](native-v2/README.md)、[資料模型](docs/architecture/DATA-MODEL.md) 和 [事件契約](docs/architecture/EVENT-PROTOCOL.md)。
- **翻譯與歷史**。正式 Live 是唯一翻譯執行者，使用 Apple 本機翻譯，按正文版本持久去重。最近訊息優先，每八次優先成功後為最舊可執行項目留一輪。錯誤退避、正文改版重排、暫停旗標及既有人工譯文保護仍在。參閱 [Live 正式操作](public-platform/PRODUCTION.md)、[歷史遷移](r2b-integration/README.md)。
- **可信發布**。P3 生成加密 checkpoint／delta；P4 使用既有 pin 驗證發布者簽署、事件索引和版本鏈。Reader 在瀏覽器驗簽解密。6 筆歷史譯文及 40 筆核對引用由獨立簽署加密附件提供，與該版封套摘要綁定。參閱 [快照協定](docs/architecture/SNAPSHOT-PROTOCOL.md)、[加密設計](docs/architecture/ENCRYPTION-DESIGN.md)、[歷史附件](r2b-integration/HISTORY-ATTACHMENT-FORMAT.md)。
- **V3 與單一生產者**。正式和 UAT 讀同一正式擷取／翻譯來源。UAT 另以唯讀配對快照、獨立世代投影及簽署憑證發布，既有信任與版本序列保持獨立。Mac uploader 先補上內容定址的密文物件再提交 head；DO 各資料集分開保存，採 SQLite 與休眠 WebSocket，必要時 Reader 以 HTTPS 補件。參閱 [分發實作](cloud-distribution/worker.mjs)、[上傳與退避](cloud-distribution/upload.mjs)、[UAT 投影](cloud-distribution/project-publish.mjs)、[免費額度與公網驗收](cloud-distribution/ACCEPTANCE.md)、[同步延遲、流量與額度分析](cloud-distribution/PERFORMANCE-ANALYSIS.md)、[第二輪實際規模、離線重播與補件分析](cloud-distribution/PERFORMANCE-ANALYSIS-2.md)、[P5 排程、分塊索引、傳輸及隔離驗收](cloud-distribution/PERFORMANCE-OPTIMIZATION.md)。
- **營運分工**。App 負責擷取；Live 負責翻譯、加密、簽署及 Funnel 所用 SSE；獨立 LaunchAgent 管理兩組 V3 上傳、UAT 投影及兩組 GitHub 備援。正式 App 在背景模式，選單／登入驗收用已準備的隔離 profile。參閱 [App 安裝、登入與回退](capture-app/README.md)、[憑證分離](cloud-distribution/CREDENTIALS.md)。

## 功能與驗收狀態

| 項目 | 狀態及範圍 |
| --- | --- |
| 原生引用、原生討論串回覆 | **已上線並定點驗收**。明確引用可跳轉；只存於原生討論串關聯的回覆顯示「給⋯的留言」，與原訊息下方的討論串回覆數分開。目標缺失時保守顯示已有證據，收回仍遮蔽。 |
| 歷史附件 | **已上線並驗收**。正式 2542 版驗證 UI 及 GitHub HTTPS 讀回；6 筆歷史譯文、40 筆人工引用獨立標示，逐版重新核對。額外 20 筆歷史證據仍未核准，未進入發布。 |
| 翻譯及增量補抓 | **已上線**。最近待譯為 0；單獨韓文字母或表情保留原文，無譯文時前端隱藏翻譯欄。暫時失敗保留重試，正文更新後重新排入。停機補抓已有 66／66 及本次復原證據；真實即時編輯仍待觀察。 |
| 收藏、作者分頁、搜尋、閱讀位置、背景、暱稱 | **已部署**。含三位核對作者的獨立頭像和皇冠，以穩定 ID 綁定。新版收藏與個人偏好保存在瀏覽器。設定頁已移除舊站搬移入口，進階外觀仍可匯入／匯出 JSON。WebKit 已驗證；裝置實機觀察見 [前端 UAT](reader-v2/UAT-CANDIDATE.md)。 |
| 舊版單一閱讀書籤遷移 | **已取消**。使用者不需要舊閱讀標記；既有匯出工具與證據保留於歷史。 |
| 初次載入與同頁解鎖 | **已部署並驗收**。顯示「正在載入歷史訊息…」，從不定進度切到實際已驗證區塊比例。已載入的頁面維持可讀，同頁補 Fragment 會重新初始化。錯誤 pin 仍拒絕。 |
| 照片、相簿及影片 | **正式全房自動接入已上線**。既有及未來獲授權的照片、相簿及影片沿用原解鎖連結。真實影片在 Chromium、WebKit 播放與跳轉通過，Safari 裝置驗收待補。 |
| Reaction | **91 款原生 PNG 已上線**。氣泡下方的膠囊按需直載 Kakao CDN，請求無 Referer，缺圖或失敗時顯示通用圖示與計數。33 款 WebP 維持降級。 |
| 自適應外觀 | **已上線並凍結設計**。預設、自訂圖片及純色在瀏覽器本機取樣，工具列與訊息介面共用色盤。滑桿拖曳時淡出設定背景，放開後恢復原捲動位置。個人外觀設定保存在本機。 |
| 貼圖擷取 | **標籤與透明貼圖樣式已上線**。57 件 WebP 共用一種未能標準解碼的前段封裝，原圖及動畫完整性仍待驗。[來源與格式核對](cloud-distribution/P6-WEBP-SOURCE-INVESTIGATION.md)。 |
| Mac App 選單、登入自啟動 | **待使用者操作**。背景擷取及既有授權已驗；獨立選單 profile 已準備，暫停／續跑／退出及正常登入自啟動仍待實機。 |

- 正式 P5 先行換版完成雙讀 Pages `a0f9e772`、候選 App／Live／事件 uploader。正式 P5 Worker 生效版 `8d94d841-3cbb-493b-8f7f-36e71c09e5a2` 及 UAT Worker `7989dd31-674b-48e8-a249-1d81caeccf5e` 已分別讀回 800 MiB、512 MiB 容量及 70% 警戒。App 背景擷取通過，原 FDA 有效。v1 基線 4392 在新 Worker 與 GitHub 備援確認。正式 Pages 已於 253694b9 切換新 Worker；Chromium 驗簽 4398，GitHub v2 已驗簽 4394。

## 故障與修復

- **見證 9608／9609**。正式 SQLite 核對等於已提交 9608，見證留下待提交 9609，造成擷取與翻譯拒絕寫入，公網留在 2942。保存配對證據後使用既有受見證 restore 建立新世代，擷取補抓並發布高於 2942 的可信版本。隔離測試用 SQLite 讀鎖重現提交 `SQLITE_BUSY` 留下 pending 的缺陷；當時的實機紀錄只留下通用失敗，無法斷定原始觸發是鎖定、程序中斷或其他提交錯誤。
- **第二次停更與正式修復**。正式公網停在 2986，SQLite 與已提交見證均為 9679，待提交見證只有同步指紋不同。已受見證復原並補抓 145 則，保留原有 3,114 筆譯文。正式及 UAT 雲端先後確認 3006／571。Live 與 UAT 鎖修復已部署，固定 Capture App 待 macOS 授權。跨程序結果無法證明時仍會阻擋。[事故證據、故障注入與換版](native-v2/WITNESS-RECOVERY.md)
- **引用統計與空欄**。2942 版原生明確引用的可跳轉目標為 235 筆（原生帶目標共 240 筆）。隔離完整重抓 4,985 則另找到 926 筆可解析討論串根、無明確引用欄位的關聯。兩個實際截圖例能精確對上原生目標；926 是關聯數，沒有逐筆人工標記或配對。前端在缺明確原生引用時使用實際討論串根，並隱藏空翻譯欄。`60b9de9` 已經過 UAT 和正式同一案例。
- **根網址解鎖**。`f4d6eb5e` 缺 Fragment 時狀態提示不準確，且同頁補上 Fragment 沒有重新初始化。已在固定舊部署重現。`c8e7ea7` 加入清楚提示、本機貼入入口及 hashchange 重載。乾淨手機尺寸 WebKit 以完整正式連結驗簽並建立 WebSocket，也確認錯誤 pin 被拒絕。
- **P6 原生媒體調查**。[系統事件、訊息類型、貼圖與反應](cloud-distribution/P6-MEDIA-ANALYSIS.md)及[去識別清單](cloud-distribution/P6-MEDIA-INVENTORY.csv)記錄目前唯讀證據、容量與授權邊界。[照片與影片直載調查](cloud-distribution/P6-MEDIA-ANALYSIS.md#照片與影片直接從-kakao-cdn-載入)已核對兩引擎、影片 Range、約 72 小時的網址期限及加密參照限制。
- **P6 原生素材視覺驗收**。[解碼與手機尺寸驗收](cloud-distribution/P6-NATIVE-ART-VALIDATION.md)和[逐檔清冊](cloud-distribution/P6-NATIVE-ART-VALIDATION.csv)記錄原生端點取得、可解碼影格、本機呈現及正式啟用狀態。
- **P6 歷史候選驗收**。[實作與隔離驗收](cloud-distribution/P6-IMPLEMENTATION.md)記錄通知、媒體跨版保留、素材接線與 Reaction 簽署分發。隔離 Worker 曾以版本 `a9f68a32-a4b7-4917-bfd1-8a6ce9cced1c` 驗收，合成 UAT 核對 Reaction 增量、追趕與備援冷開。後續正式上線狀態見下一項。
- **P6 正式切換**。正式 Pages `d392eb6d`、Worker `f196d89f-c100-4e28-88ba-f8c2d0929d7e` 及 Mac Live／uploader／備援已換版。全歷史對帳、補譯進度、備援讀回及背景 Reaction 權限限制見 [2026-12-11 紀錄](cloud-distribution/P6-IMPLEMENTATION.md#2026-12-11-正式後端切換與歷史修復)。
- **P6.1 Reaction 背景來源**。Capture worker 在已通過 P2 對帳的同一份穩定 DB/WAL 快照上，每 30 秒至多做一次 Reaction 觀測。資料只包含不透明訊息 ID、來源 revision 與反應計數，以私有檔案原子交接給 Live。Live 每 30 秒讀取同世代、新鮮且屬於當前使用者的觀測，沿用既有第 1 版檢查點、簽署、缺列保留及明確空集合規則。捕獲錯誤獨立於正文交易。
- **P6.1 驗收與換版**。既有 Node checkpoint 回歸與 3 項 Python 反應回歸通過。隔離真實來源唯讀快照取得 1,459 筆觀測，其中 193 筆為明確空集合。早期候選遇到 `source-access-denied`，後續以正式簽署身分完成換版，詳見下方 2026-12-12 紀錄。回退時恢復 App、LaunchAgent 和設定，保留獨立 Reaction 檢查點與所有可信水位。
- **媒體風險與界線**。現有 P2 投影排除原生附件全文。新照片與影片樣本可由瀏覽器直接向 Kakao 載入。實作前須核准分享授權及版號綁定的加密簽署參照，並處理到期與收回。禁止把含存取參數的網址寫入公開資產、日誌或 Git。貼圖參照包含檔名及原生標籤，指定項目已驗到素材，仍須確認發布權利。

## 運行、監控和回退

- 歷史故障復原時，核對正式本機可信發布 **3008**、Cloudflare 確認 **3006**、UAT Cloudflare **571**。當時 GitHub 已確認正式 **2986**、UAT **567**，新備援由既有排程接續。來源就緒、寫鎖探測通過。最新狀態請分讀擷取健康、Live head、上傳收據及備援確認。
- Cloudflare 維持 Free。上傳程式每佇列每日 UTC 15,000 請求本地上限，正式採事件驅動、150 ms 合併、8 秒冷卻及 20 秒本機對帳。擷取與翻譯週期各 3 秒並錯峰，純歷史補譯合併 25 秒。UAT 維持 20 秒唯讀投影，投影最小間隔 15 秒，雲端上傳冷卻 8 秒。上傳保留持久待辦及 `Retry-After` 退避。小型更新優先由 WebSocket 帶密文，較大更新改讀 HTTPS。達額度時保留已驗證密文快取及 GitHub 備援，留在有效的可信版，不啟用付費。兩資料集共享帳號額度。歷史壓測與預算見 [驗收紀錄](cloud-distribution/ACCEPTANCE.md)。
- Mac 離線時雲端仍可供應最後已發布密文，GitHub 可獨立冷開。連線恢復後 Reader 追趕及驗簽。來源停更或 KakaoTalk 關閉時即時服務可在線但資料過時，查 [來源健康](cloud-distribution/source-health.mjs) 的最後成功擷取與可信發布時間。程序中斷後由 LaunchAgent 按角色自行重啟或定期執行。
- 啟停時用 [正式操作手冊](public-platform/PRODUCTION.md) 的 `manage.mjs install/start/stop/status` 管理 Live、gateway、backup；既有 V3 LaunchAgent 依各自的角色管理上下傳與投影。重啟前保留運行設定、配對見證、索引、封套與待發布資料。遇到見證不一致，先保留現場，再用已核對備份執行 [受見證 restore](native-v2/README.md)。不要手工清除 pending 或覆蓋正在運行的資料庫。
- Pages 回退可恢復上一個驗收包，同一資料集、pin 和既有連結繼續可用。正式 Funnel 的 SSE 閘道以前一個正式 Origin 設定保留；若切回 Funnel，使用相符 Origin 的回退包並比對最新可信水位。GitHub 可讀水位低於瀏覽器已接受版時，維持原防倒退驗證，等待備援追上或使用已驗證的本機快取。備援發布僅使用其限定路徑，禁止回推較舊封套。

## 待辦、技術債與安全

- P6.1 已啟用。持續按既有排程觀察後續自然 Reaction 增量及備援水位。
- 真實照片、相簿及影片已正式接入。91 款 PNG Reaction 已正式直載，57 件 WebP 保留既有降級。原生貼圖載入路徑含以金鑰解密的階段，後續以官方或獲准的標準素材為主。見 [原生實際載入觀測](cloud-distribution/P6-NATIVE-WEBP-OBSERVATION.md) 與 [處理管線研究](cloud-distribution/P6-NATIVE-WEBP-PIPELINE.md)。 動態素材的簽署打包與瀏覽器接入已通過隔離驗收，真實來源與公開 UAT 尚待確認。見 [接入及發布準備](cloud-distribution/P6-ANIMATED-ASSETS-DELIVERY.md)。
- Mac 選單與正常登入、實體 Mac 離線、iPhone Safari 的長按、相簿、下拉以及長時間閱讀由使用者後續驗收。真實即時編輯及未觀察到的來源語意持續保留未知狀態。
- V3 區塊回收已通過隔離 SQL 驗證。例行容量檢查、觸發回收條件、備援重試與帳號用量查核見[長期維護手冊](cloud-distribution/MAINTENANCE.md)。
- Git 之外保留私人原圖、運行設定、資料庫、配對見證、日誌、授權和素材驗證細節。上傳用密鑰與 Cloudflare 部署權限分離。任何重建都依現有安全取用方式取得，避免將秘密或未加密資料放入提交。先前的合成、隔離及真實驗收證據請見 [V3 驗收](cloud-distribution/ACCEPTANCE.md)、[前端 UAT](reader-v2/UAT-CANDIDATE.md) 與 [App 實機驗收](capture-app/INTEGRATION-ACCEPTANCE.md)。

- [歷史唯讀驗收與正式部署方案](cloud-distribution/P6-IMPLEMENTATION.md#現有聊天室唯讀驗收與正式部署方案)。受控 Reaction 操作已取消，保留自然更新觀察。照片正式驗收及後續分享範圍見 P6.2 維護紀錄。


## 歷史紀錄 · P6.1 換版前唯讀審核

- 觀測在 P2 交易退出後執行，沿用已驗證的快照，不再次複製原生 DB/WAL。但它仍在 Capture 單次 worker 及 `capture.lock` 內；同一份唯讀快照三次實測含重新開啟、完整性核對及原子輸出為 36.1–44.1 ms。正常 3 秒時槽預估影響小，若整輪超過 3 秒，Swift 的單一子程序防護會跳過當輪時槽。正式併行負載尚待授權後驗證。
- 觀測 JSON 實測 1,461 列，194 列為明確空集合，共 198,362 bytes。2 MiB 上限尚餘 1,898,790 bytes，約 90.5%。這是暫存快照產物；正式觀測檔尚未建立。簽署 Reaction 封套另有 1 MiB 限制。
- 目前可按觀測檔 mtime 查最後成功時間，Live 每 30 秒檢查且拒收超過 90 秒的資料。Capture 掃描錯誤寫到 stderr，但 App 丟棄 stderr；過期、權限形態或世代不符的檔案多數提早返回，不會更新獨立健康狀態。現有健康檔沒有 Reaction 最後嘗試／成功／簽署／確認水位，無法從正文健康區分無變動與反應停更。後續宜以去識別欄位記錄這些狀態，並只在狀態轉換時記錄原因。
- 正式唯讀核對時，Capture 最近成功為 14:15:27，Repository 寫入探測可用，翻譯待辦 0。Live 全域發布狀態保留 `retry`，但公網 Worker 已驗簽到與本機相同的 6826，GitHub Pages 已驗簽到 6825。同為 9,652 筆原生訊息，Worker／備援可見譯文為 6,554／6,553，差一則譯文。兩端 Reaction 第 1 版密文均與本機檢查點吻合。

### P6.1 正式 Reaction

背景來源由已簽署的 Capture App 觀測，Live 沿用正式的 Reaction 可信序列。原始授權故障、重簽與換版證據保留於 [P6.1 換版後交接](https://github.com/harrylin0312/tool/blob/18339b29185a0cfb90972c99d31cdd00a8d1ba72/bestie/kakaotalk/HANDOFF.md#2026-12-12-p61-簽署修復與正式啟用)。

### P6.2 維護與素材

媒體介面重製已上線，正式驗收見工程報告。[候選報告與前後對照](cloud-distribution/P6-MEDIA-UX-ACCEPTANCE.md)。

正式全房媒體沿用受見證的核准及撤回，個別排除、原生收回及期限仍生效。原三則照片驗收留在歷史紀錄。規則契約、容量、影片測試、備援與回退見 [P6 媒體政策工程報告](cloud-distribution/P6-MEDIA-POLICY-ACCEPTANCE.md)。

設定依序為色調模式、文字大小、使用中文暱稱、聊天室背景、外觀設定、預設收合的進階外觀設定、恢復預設外觀、連線與資料。進階區保留外觀 JSON 匯出與匯入。舊網址搬移入口已移除，收藏及個人設定資料保留。設定頁已用 390 px Chrome 驗收，並實測面板底色按預設 99% 合成。

凍結的外觀預設如下，恢復預設時使用同一組生成參數。

```json
{"schemaVersion":1,"rules":"background-palette-v1","adaptive":true,"tone":"auto","protectContrast":false,"blend":90,"saturation":70,"toolbar":90,"bubble":90,"reaction":70,"thread":80,"notice":50,"floating":50,"panel":99,"shade":0,"blur":0,"wallpaperBlur":0}
```

- 正式 Capture 固定沿用同 Team ID、Bundle ID 與指定要求的簽署身分。現行 Apple Development 憑證於 2027-03-17 到期。到期前以續期憑證做獨立候選驗簽及背景來源探測，再切換，保留舊 App 回退。
- 2026-12-14 後續驗收：正式 Reader 接受可信正文 7357。390 px Chrome 顯示三則的縮圖 2／1／2；五張原圖均可讀，兩組相簿均可滑動及返回上一張。三則均顯示 Reaction，第一則保有討論串入口，Reader 自適應外觀啟用。

## 動態素材發布候選

[啟用順序、准入策略及回退](cloud-distribution/ART-RELEASE.md)。本分支包含可公開維護的 Reader、Mac 上傳協調及 Worker 程式。

2026-12-17 已正式啟用動態素材。正式 Worker `9c54a487-86a8-4932-a888-ada6abef5647`，Reader `b82f95fa`。Worker 及 GitHub 實站最後驗簽正文 `8581`／水位 `20709`、Reaction `1132`。素材清冊第 `1` 版。詳見 [正式驗收與回退](cloud-distribution/ART-RELEASE.md#2026-12-17-正式啟用)。

## 2026-12-19 閱讀水位與雙跳轉

正式 Pages 1df53aa7，程式 d6c18d1245d49c9eaa7d27a4f9d03bc0f766add5。直接回退至 d32fab31-f3a6-46da-80fd-19b353bdf9f1。正式設定、publisher pin、素材下載、Worker 與 Mac 程序皆沿用現行版本。

兩顆跳轉按鈕均使用不透明深灰。未讀使用青綠字及箭頭。新預設使用深色，已儲存選擇會保留。取消到達未讀索引後的第二次啟動定位，重載以原訊息 ID 與偏移恢復。視窗完成定位並穩定後依底緣提交單向水位。回看舊訊息不降低水位。iPhone 實機不在本輪驗收範圍。

390 px Chromium 與 WebKit 回歸通過，包含冷開、重新整理、800 則未讀、單步捲動偏移、大幅跨越、媒體高度變化及雙按鈕。6 項閱讀／外觀單元測試通過。公網回讀核對正式及版本網址的 HTML 按鈕樣式、UI、controller、外觀、Service Worker 及解鎖設定。

## 2026-12-19 正式同步復原

Cloudflare 正文在 9414 停止推進。當時同一 SQLite DO 使用 838,615,040／838,860,800 B，剩 245,760 B，待發布區塊為 341,940 B。現行擷取與翻譯仍運作。使用既有回收端點後，容量降至約 258 MiB，原 spool 先補上 9415，再追上 Mac 可信 9574／Repository 21853，未重建資料庫或重置水位。公網 Worker、GitHub Pages 驗簽及 WebSocket 讀回至 9574，Reaction 1444，素材清冊已前進至 12。擷取游標與 Repository 最新已擷取原生訊息相符，翻譯待處理為 0。此水位含各種事件，不等於訊息數。

GitHub 本機確認曾停在 8871，確認程序沒有繼續寫入日誌。重啟既有備援作業及套用整體 HTTPS 確認時限後，備援收據也追至 9574。停滯的原始 HTTP 呼叫未留下足夠紀錄供精確辨識。正式 Worker、Pages、Capture App、翻譯設定均維持原版。Mac 上傳端使用既有 70% 儲存警戒預先觸發回收，在收到容量拒絕時亦可觸發，同一 spool 一小時至多一次，保留待發布內容與原有退避。

Mac 回退檔在 cloud-v3-production/recovery-20261219，含 uploader 及備援模組的上一版副本。回退後只重啟對應的 LaunchAgent。若容量再接近上限，依維護手冊使用既有回收，不刪除 namespace 或待發布資料。帳號當日檢查為 1,380 次 Worker 請求、0 報表錯誤、約 7.024 DO GB-s、192,014 列讀、40,659 列寫，未達免費上限。

## 2026-12-19 首屏載入與即時未讀

正式 Pages dba537ea。回退版本為 1df53aa7-72ee-4f7f-9ca6-507e28af6d77。沿用原解鎖設定、素材和後端。視窗以每畫面更新未讀，持久化批次間隔 250 ms。首屏確認後才開始推進水位。上次閱讀位置由開啟時的保存水位取得，跟觀看位置分開。無記錄的舊版本資料以當時已知未讀交界回推。標記在本次閱讀保持固定。載入使用不透明遮罩、下載及驗證階段的百分比，首屏定位及渲染後到 100% 並淡出。失敗保留重試入口。

390 px Chromium 與 WebKit 均通過，涵蓋畫面仍在連續捲動時的未讀更新、800 則未讀跨越、首屏結束時 100%、固定標記、重新整理位置及媒體長高。正式和部署域名回讀核對。iPhone 實機待驗。

## 2026-12-20 首屏附近媒體與載入進度

初次驗簽與觀看位置恢復後，首屏遮罩保留到附近媒體完成或最佳努力的 4.2 秒上限。媒體預載限於目標視窗及上下各 200 px。影片只取既有封面，播放仍需點擊。逾時的圖片保留原尺寸與降級文字，貼圖及 Reaction 使用既有佔位。揭開前重新確認閱讀錨點與雙跳轉按鈕，並取消初始定位觀察器。階段與已完成的媒體控制進度目標，填充與百分比共用動畫數值。100% 代表聊天室已完成定位並可閱讀。

隔離 Chromium 與 WebKit 驗收涵蓋 30 張合成相簿、900 ms 回應及單張 5.5 秒逾時。兩引擎各請求 12 張相簿照片，驗證遮罩等待、進度同步、逾時降級、動態素材及閱讀位置。390 px 閱讀回歸涵蓋冷開、重整、800 則未讀、媒體重新排版與跳轉按鈕。iPhone Safari 實機待驗。回退 Pages 版本為 dba537ea-5856-42ec-b47d-7d7b253613a3。

正式 Pages e710eab8 已上線，程式 SHA `becb08b858f60a6ad26ab858daef9418bdb04e77`。已回讀正式與部署域名，比對進度條標記、媒體模組、Service Worker 和正式連線設定。

## 2026-12-21 本機完整重置與版本資訊

設定「連線與資料」顯示執行中的程式內嵌版本和即時查詢的正式版本。獨立重置頁須帶有設定確認後產生的本分頁授權。重置把其他活動 Reader 分頁導向暫停畫面，解除本儲存區的 Service Worker 註冊，清除 Web Storage、IndexedDB 和 CacheStorage，最後從帶有新查詢值的首頁重新解鎖。入口程式也使用發布版號網址。Safari 與主畫面 Web App 若由系統分配不同儲存區，須分別操作。回退 Pages 版本為 0b2656c3。

隔離 Chromium 與 WebKit 均驗證了版本相同及不同、取消、無確認入口、跨分頁通知、舊 Service Worker 解除註冊、快取與資料庫清除、返回解鎖畫面。iPhone Safari 與主畫面實機待驗。

完整重置已改為保留目前 Reader 的解鎖憑證及 publisher pin。重置頁與返回 Reader 均透過 URL Fragment 轉交，完成後依正常簽章與發布者驗證自動進入。完整清除的範圍不變。Chromium 和 WebKit 已用隔離簽署資料確認自動解鎖、清除舊設定及憑證不出現在請求、Referer 或 Web Storage。回退 Pages 版本為 50a7be2c。
