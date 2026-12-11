# KakaoTalk Reader 工程交接

2026-12-02（台灣時間）核對。本文記錄實際運行狀態，較早的候選驗收紀錄請按其測試範圍理解。歷史交接可從 [上一版 HANDOFF.md](https://github.com/harrylin0312/tool/blob/4562c4c3ab2eb2ca2dadfb54a777fc662d5973b7/bestie/kakaotalk/HANDOFF.md) 追溯。

## 版本與部署

工程審查分支為 `codex/kakao-cloud-distribution-v3`。最後一個產品程式提交為 `eccd16b303ee802d0ed02ca550bda32af6aed0c9`。本交接隨同程式推送到該分支。正式本機主工作樹的 `dev/kakaotalk-native-v2-live` 與其遠端皆為 `c08107053536fd913b5d57dc99041bfb383b0b33`，另有共用 Git 資料的 V3 工作樹。V3 尚未合併至 Live 分支或 `main`。本次只提交程式和文件。

| 元件 | 實際運行程式或可核對的來源 | 部署與驗收 |
| --- | --- | --- |
| [正式 Reader](https://yujikakaotalk.pages.dev/) 根目錄 | `4562c4c3ab2eb2ca2dadfb54a777fc662d5973b7` | Pages `172cbf16-b3f8-4078-a85b-58beb5f0300f`。公網 `ui.mjs` 與本機發布包一致。手機尺寸 WebKit 使用正式解鎖連結驗證頭像與皇冠。 |
| [UAT Reader](https://reader-uat-2252ff0.pages.dev/reader-v2/) | P5 `7c8a5f4e6c59b380d69ed4ef80436ca21cf7672a`，使用原獨立 pin 與資料集 | Pages `f200247d`，獨立 Worker 版本 `683a2d5d-8965-4bce-851e-950bd3ded718`。Worker 與 GitHub Pages 備援均已在全新 context 驗簽冷開 v2 888。公網已驗證同頁自然跨版 888→889；自然完整 WS 直推待觀察。正式 P5 v2 已上線，最低協定門檻 4394。正式部署進度見 [驗收紀錄](cloud-distribution/PERFORMANCE-OPTIMIZATION.md#正式部署進度)。 |
| [舊正式 Reader](https://reader-live-7d2c.pages.dev/reader-v2/) | 接近 `d69bf7457b7de9fc19d7554c41800187c3874dca` 的提交前打包。公開 `ui.mjs` 與此提交唯一差異為尚未修正的 Threads 匯入 ID 驗證，因此無精確單一 SHA | Pages `4ea612cd-ceeb-4c4d-86e7-8c498a038768`。保留原解鎖連結、設定匯出及前往新站的入口。公網 `ui.mjs` 已比對。 |
| 正式 Cloudflare Workers／DO | Worker 來源 `d69bf7457b7de9fc19d7554c41800187c3874dca` | 活躍版本 `6ca748c4-557d-4741-b9cd-cac8f5744ebd`，100% 流量。正式新舊 Origin 共享同一正式資料集，UAT 隔離。 |
| 正式 Capture App | 已安裝的簽署版，Bundle 版本 `1`。內嵌 `worker.py` 與 `bef2763cbda4d50af12c02f9ecfab9f263c57d41` 相同，Repository 與 `aefb5e8170490c8edca7797d5470e79e89e75506` 相同。編譯出的 App 未嵌 Git SHA，無法證實整個二進位對應單一提交。 | 固定安裝版驗簽通過，由正式 LaunchAgent 用 `--run` 執行。整合基準見 [PR #6](https://github.com/harrylin0312/tool/pull/6) 與 [App 驗收](capture-app/INTEGRATION-ACCEPTANCE.md)。新版候選 `eccd16b` 曾安裝並驗簽。LaunchAgent 下遭 macOS 拒絕來源存取，已回退。待使用者授權。 |
| 正式 Live／翻譯 | worker、Live 服務、Repository 及見證修復已部署 `eccd16b`；發布模組沿用 `322363e` | 正式常駐運行。Apple 翻譯器仍使用先前已驗證的私有二進位，未嵌 Git SHA。`0c403ce` 的 Swift 原始碼與佇列改動均可審查，後者已上線。 |
| V3 Mac 上傳／UAT 投影 | 上傳 `17020c2aac5d7849a825692b307476dbbacc73ca`；投影基本程式 `dcc93c9`，快照與見證鎖更新 `eccd16b` | 正式與 UAT 各有持久上傳佇列，UAT 以定期獨立程序建立唯讀投影。舊 UAT 擷取與翻譯停用。 |
| GitHub 備援／Funnel | 備援監督檔匹配 `63091f3deeb0b3a8d824172976062755559d365a`，備援驗證與 Git transport 檔匹配 `322363ef20229794d70fd4a6d8111c7c67e9959f`；正式 Funnel 閘道匹配 `8e34b6f471b51da9fd70c32d27197a14aa532853` | 正式及 UAT 分開自動發布加密備援。正式 Funnel 保留舊正式 Origin 的 SSE 回退。UAT 舊 Live 已停止，UAT 現用 GitHub 備援。 |

Pages 使用 Direct Upload，平台顯示的 Source `da9bc35` 是部署指令當時所在外層工作區的標籤，無法用來定位產品原始碼。表內 Pages 程式版本採實際組裝來源與公網資產比對。私人打包設定及原圖不在 Git，精確重建公開包需在 Mac 以授權的素材及既有 pin 打包。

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
| 收藏、作者分頁、搜尋、閱讀位置、背景、暱稱 | **已部署**。含三位核對作者的獨立頭像和皇冠，以穩定 ID 綁定。新舊站各自保有本機狀態，選用匯出／匯入可搬移新版收藏、偏好、背景與閱讀位置。WebKit 已驗證；裝置實機觀察見 [前端 UAT](reader-v2/UAT-CANDIDATE.md)。 |
| 舊版單一閱讀書籤遷移 | **已取消**。使用者不需要舊閱讀標記；既有匯出工具與證據保留於歷史。 |
| 初次載入與同頁解鎖 | **已部署並驗收**。顯示「正在載入歷史訊息…」，從不定進度切到實際已驗證區塊比例。已載入的頁面維持可讀，同頁補 Fragment 會重新初始化。錯誤 pin 仍拒絕。 |
| 圖片擷取 | **證據已驗，產品接入未完成**。同房原生照片 type 2 有 78 筆縮圖及原圖參照。最近 5 組向 Kakao 驗證皆可讀開頭，隔離 WebKit 另成功直接解碼一組縮圖和原圖。未測長期有效性或其他媒體型別。 |
| 貼圖擷取 | **部分完成，前端素材尚未接入**。已驗指定 `4449906` 的一個動態 WebP 項目，整套素材清單及再散布授權待核對。 |
| Mac App 選單、登入自啟動 | **待使用者操作**。背景擷取及既有授權已驗；獨立選單 profile 已準備，暫停／續跑／退出及正常登入自啟動仍待實機。 |

- 正式 P5 先行換版完成雙讀 Pages `a0f9e772`、候選 App／Live／事件 uploader。正式 P5 Worker 生效版 `8d94d841-3cbb-493b-8f7f-36e71c09e5a2` 及 UAT Worker `7989dd31-674b-48e8-a249-1d81caeccf5e` 已分別讀回 800 MiB、512 MiB 容量及 70% 警戒。App 背景擷取通過，原 FDA 有效。v1 基線 4392 在新 Worker 與 GitHub 備援確認。正式 Pages 已於 253694b9 切換新 Worker；Chromium 驗簽 4398，GitHub v2 已驗簽 4394。

## 故障與修復

- **見證 9608／9609**。正式 SQLite 核對等於已提交 9608，見證留下待提交 9609，造成擷取與翻譯拒絕寫入，公網留在 2942。保存配對證據後使用既有受見證 restore 建立新世代，擷取補抓並發布高於 2942 的可信版本。隔離測試用 SQLite 讀鎖重現提交 `SQLITE_BUSY` 留下 pending 的缺陷；當時的實機紀錄只留下通用失敗，無法斷定原始觸發是鎖定、程序中斷或其他提交錯誤。
- **第二次停更與正式修復**。正式公網停在 2986，SQLite 與已提交見證均為 9679，待提交見證只有同步指紋不同。已受見證復原並補抓 145 則，保留原有 3,114 筆譯文。正式及 UAT 雲端先後確認 3006／571。Live 與 UAT 鎖修復已部署，固定 Capture App 待 macOS 授權。跨程序結果無法證明時仍會阻擋。[事故證據、故障注入與換版](native-v2/WITNESS-RECOVERY.md)
- **引用統計與空欄**。2942 版原生明確引用的可跳轉目標為 235 筆（原生帶目標共 240 筆）。隔離完整重抓 4,985 則另找到 926 筆可解析討論串根、無明確引用欄位的關聯。兩個實際截圖例能精確對上原生目標；926 是關聯數，沒有逐筆人工標記或配對。前端在缺明確原生引用時使用實際討論串根，並隱藏空翻譯欄。`60b9de9` 已經過 UAT 和正式同一案例。
- **根網址解鎖**。`f4d6eb5e` 缺 Fragment 時狀態提示不準確，且同頁補上 Fragment 沒有重新初始化。已在固定舊部署重現。`c8e7ea7` 加入清楚提示、本機貼入入口及 hashchange 重載。乾淨手機尺寸 WebKit 以完整正式連結驗簽並建立 WebSocket，也確認錯誤 pin 被拒絕。
- **P6 原生媒體調查**。[系統事件、訊息類型、貼圖與反應](cloud-distribution/P6-MEDIA-ANALYSIS.md)及[去識別清單](cloud-distribution/P6-MEDIA-INVENTORY.csv)記錄目前唯讀證據、容量與授權邊界。[照片與影片直載調查](cloud-distribution/P6-MEDIA-ANALYSIS.md#照片與影片直接從-kakao-cdn-載入)已核對兩引擎、影片 Range、約 72 小時的網址期限及加密參照限制。
- **P6 候選交付**。[實作與隔離驗收](cloud-distribution/P6-IMPLEMENTATION.md)記錄通知、媒體跨版保留、素材接線及 Reaction 同源 Live 簽署對帳。公開 Worker、認證 uploader、WebSocket 與加密備援候選已接入。Chromium 補跑與既有隔離 Worker 乾跑已通過。隔離 Worker 已啟用 P6 版本 `a9f68a32-a4b7-4917-bfd1-8a6ce9cced1c`。合成 P6 已在獨立 Worker 與既有合成 Pages 發布，Chromium 公網已驗 Reaction 增量、追趕與備援冷開。Safari、可公開的素材權利及正式切換尚待驗收。正式監測為 ready，磁碟約 23 GiB 可用。真實 UAT 未寫入合成資料，素材授權和正式切換仍待完成。
- **P6 正式切換**。正式 Pages `d392eb6d`、Worker `f196d89f-c100-4e28-88ba-f8c2d0929d7e` 及 Mac Live／uploader／備援已換版。全歷史對帳、補譯進度、備援讀回及背景 Reaction 權限限制見 [2026-12-11 紀錄](cloud-distribution/P6-IMPLEMENTATION.md#2026-12-11-正式後端切換與歷史修復)。
- **P6.1 Reaction 背景來源**。Capture worker 在已通過 P2 對帳的同一份穩定 DB/WAL 快照上，每 30 秒至多做一次 Reaction 觀測。資料只包含不透明訊息 ID、來源 revision 與反應計數，以私有檔案原子交接給 Live。Live 每 30 秒讀取同世代、新鮮且屬於當前使用者的觀測，沿用既有第 1 版檢查點、簽署、缺列保留及明確空集合規則。捕獲錯誤獨立於正文交易。
- **P6.1 驗收與換版狀態**。既有 Node checkpoint 回歸與 3 項 Python 反應回歸通過，隔離真實來源唯讀快照取得 1,459 筆觀測，其中 193 筆為明確空集合。確認輸出檔權限 0600 且限頻不重寫。正式背景換版探測回 `source-access-denied`，已還原舊 App 與設定並確認 `capture-ok`、翻譯閒置與可信正文 6822，Live 仍使用原正式設定。待使用者對已保留的同一簽章候選授予完全磁碟取用，再把 Capture 設定開啟 `observeReactions`，將正式 Live 的 `reactionObservation` 指向該固定 Capture 私有目錄的 `reaction-observation.json`，核對自然變化。回退時恢復 App、LaunchAgent 和設定，保留獨立 Reaction 檢查點與所有可信水位。
- **媒體風險與界線**。現有 P2 投影排除原生附件全文。新照片與影片樣本可由瀏覽器直接向 Kakao 載入。實作前須核准分享授權及版號綁定的加密簽署參照，並處理到期與收回。禁止把含存取參數的網址寫入公開資產、日誌或 Git。貼圖參照包含檔名及原生標籤，指定項目已驗到素材，仍須確認發布權利。

## 運行、監控和回退

- 復原後核對正式本機可信發布 **3008**、Cloudflare 確認 **3006**、UAT Cloudflare **571**。當時 GitHub 已確認正式 **2986**、UAT **567**，新備援由既有排程接續。來源就緒、寫鎖探測通過。最新狀態請分讀擷取健康、Live head、上傳收據及備援確認。
- Cloudflare 維持 Free。上傳程式每佇列每日 UTC 15,000 請求本地上限，現行合併等待 15 秒，保留持久待上傳及 `Retry-After` 退避。小型更新優先由 WebSocket 帶密文，較大更新改讀 HTTPS。達額度時保留已驗證密文快取及 GitHub 備援，留在有效的可信版，不啟用付費。兩資料集共享帳號額度。歷史壓測與預算見 [驗收紀錄](cloud-distribution/ACCEPTANCE.md)。
- Mac 離線時雲端仍可供應最後已發布密文，GitHub 可獨立冷開。連線恢復後 Reader 追趕及驗簽。來源停更或 KakaoTalk 關閉時即時服務可在線但資料過時，查 [來源健康](cloud-distribution/source-health.mjs) 的最後成功擷取與可信發布時間。程序中斷後由 LaunchAgent 按角色自行重啟或定期執行。
- 啟停時用 [正式操作手冊](public-platform/PRODUCTION.md) 的 `manage.mjs install/start/stop/status` 管理 Live、gateway、backup；既有 V3 LaunchAgent 依各自的角色管理上下傳與投影。重啟前保留運行設定、配對見證、索引、封套與待發布資料。遇到見證不一致，先保留現場，再用已核對備份執行 [受見證 restore](native-v2/README.md)。不要手工清除 pending 或覆蓋正在運行的資料庫。
- Pages 回退可恢復上一個驗收包，同一資料集、pin 和既有連結繼續可用。正式 Funnel 的 SSE 閘道以前一個正式 Origin 設定保留；若切回 Funnel，使用相符 Origin 的回退包並比對最新可信水位。GitHub 可讀水位低於瀏覽器已接受版時，維持原防倒退驗證，等待備援追上或使用已驗證的本機快取。備援發布僅使用其限定路徑，禁止回推較舊封套。

## 待辦、技術債與安全

- 排定正式 Capture App 安全升級，保留固定安裝和權限回退，再驗證新交易修復及失敗分類的正式運行。跨程序的未確定提交仍需人工確認。
- 規劃照片參照的加密簽署接入、縮圖預設與載入原圖，並驗證網址失效行為。貼圖資源取得及其他媒體類型先保留。
- Mac 選單與正常登入、實體 Mac 離線、iPhone Safari 的長按、相簿、下拉以及長時間閱讀由使用者後續驗收。真實即時編輯及未觀察到的來源語意持續保留未知狀態。
- V3 區塊回收端點已實作，定期排程與帳號全域額度保護仍待維護。24 小時觀測及額外壓測已依決策取消，日常採被動監控。Cloudflare MCP 暫緩。
- Git 之外保留私人原圖、運行設定、資料庫、配對見證、日誌、授權和素材驗證細節。上傳用密鑰與 Cloudflare 部署權限分離。任何重建都依現有安全取用方式取得，避免將秘密或未加密資料放入提交。先前的合成、隔離及真實驗收證據請見 [V3 驗收](cloud-distribution/ACCEPTANCE.md)、[前端 UAT](reader-v2/UAT-CANDIDATE.md) 與 [App 實機驗收](capture-app/INTEGRATION-ACCEPTANCE.md)。

- [P6 現有聊天室唯讀驗收與正式部署方案](cloud-distribution/P6-IMPLEMENTATION.md#現有聊天室唯讀驗收與正式部署方案)。受控 Reaction 操作已取消，保留保守資料處理及自然更新觀察。真實媒體等候明確分享範圍，Safari 公網實機及正式切換仍待驗收。
