# KakaoTalk Reader 工程交接

2026-12-13（台灣時間）更新。工程審查分支為 `codex/kakao-cloud-distribution-v3`。正式主工作樹 `dev/kakaotalk-native-v2-live` 與 V3 工作樹分開。先前的部署表、回退版本與事故當時水位保留在 [P6.1 審查前交接](https://github.com/harrylin0312/tool/blob/a8579b1027f488ad657a21d8c41ac0d7e088124c/bestie/kakaotalk/HANDOFF.md)。

## 目前正式部署

| 元件 | 實際狀態 |
| --- | --- |
| [正式 Reader](https://yujikakaotalk.pages.dev/) | Pages `94a08c3b`，相簿前端基準 `4b10e3410a5e068a3410e04ee2bc0c3cb6db0b08`。前端可回退至圖示版 `b401bf86`。凍結的外觀與設定頁基準為 Pages `d3b1fee1`、Git `837f48f718278dcbee4c0f533fa53c774adb8748`。沿用原解鎖連結、資料集與 pin。 |
| 正式 Worker／DO | P6 版本 `f196d89f-c100-4e28-88ba-f8c2d0929d7e`，沿用 SQLite DO 與正式 800 MiB 容量上限。舊 Worker 版本保留以供回退。 |
| 正式 Capture App | P6.1 已換版，使用與舊正式 App 一致的 Apple Development 簽署憑證及指定要求。原 App 保留回退。 |
| 正式 Live、uploader、備援 | P6 正式切換與歷史修復基準為 `f225073448cb5b6b52409472396f03c17f5cad8e`。P6.1 Live 已接入 Capture 的背景 Reaction 觀測，正常簽署及上傳。最新讀回水位見 P6.2 維護紀錄。 |
| [獨立 UAT](https://reader-uat-2252ff0.pages.dev/reader-v2/) | 使用正式擷取來源的唯讀投影，保留獨立資料集、pin、可信序列及備援。P6 合成驗收另在獨立合成環境完成。 |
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
| 收藏、作者分頁、搜尋、閱讀位置、背景、暱稱 | **已部署**。含三位核對作者的獨立頭像和皇冠，以穩定 ID 綁定。新舊站各自保有本機狀態，選用匯出／匯入可搬移新版收藏、偏好、背景與閱讀位置。WebKit 已驗證；裝置實機觀察見 [前端 UAT](reader-v2/UAT-CANDIDATE.md)。 |
| 舊版單一閱讀書籤遷移 | **已取消**。使用者不需要舊閱讀標記；既有匯出工具與證據保留於歷史。 |
| 初次載入與同頁解鎖 | **已部署並驗收**。顯示「正在載入歷史訊息…」，從不定進度切到實際已驗證區塊比例。已載入的頁面維持可讀，同頁補 Fragment 會重新初始化。錯誤 pin 仍拒絕。 |
| 照片、相簿及影片 | **首批照片已上線並以正式版 7357 驗收**。兩組相簿與一張單圖共五張，縮圖、原圖與相簿切換通過。未獲准的項目維持類型標籤。影片已有按需播放介面，真實影片及 Safari 實機仍待驗。 |
| Reaction | **91 款原生 PNG 已上線**。氣泡下方的膠囊按需直載 Kakao CDN，請求無 Referer，缺圖或失敗時顯示通用圖示與計數。33 款 WebP 維持降級。 |
| 自適應外觀 | **已上線並凍結設計**。預設、自訂圖片及純色在瀏覽器本機取樣，工具列與訊息介面共用色盤。滑桿拖曳時淡出設定背景，放開後恢復原捲動位置。個人外觀設定保存在本機。 |
| 貼圖擷取 | **標籤與透明貼圖樣式已上線**。57 件 WebP 的研究已保留，P6.2 優先處理照片及影片。 |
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
- 首批三則照片已正式啟用。後續待配置涵蓋未來貼文的分享範圍，並以獲准影片補驗播放及進度跳轉。未納入核准範圍的項目維持類型標籤。91 款 PNG Reaction 已正式直載，剩餘 WebP 保留研究紀錄。
- Mac 選單與正常登入、實體 Mac 離線、iPhone Safari 的長按、相簿、下拉以及長時間閱讀由使用者後續驗收。真實即時編輯及未觀察到的來源語意持續保留未知狀態。
- V3 區塊回收端點已實作，定期排程與帳號全域額度保護仍待維護。24 小時觀測及額外壓測已依決策取消，日常採被動監控。Cloudflare MCP 暫緩。
- Git 之外保留私人原圖、運行設定、資料庫、配對見證、日誌、授權和素材驗證細節。上傳用密鑰與 Cloudflare 部署權限分離。任何重建都依現有安全取用方式取得，避免將秘密或未加密資料放入提交。先前的合成、隔離及真實驗收證據請見 [V3 驗收](cloud-distribution/ACCEPTANCE.md)、[前端 UAT](reader-v2/UAT-CANDIDATE.md) 與 [App 實機驗收](capture-app/INTEGRATION-ACCEPTANCE.md)。

- [歷史唯讀驗收與正式部署方案](cloud-distribution/P6-IMPLEMENTATION.md#現有聊天室唯讀驗收與正式部署方案)。受控 Reaction 操作已取消，保留自然更新觀察。照片正式驗收及後續分享範圍見 P6.2 維護紀錄。


## P6.1 換版前唯讀審核

- 觀測在 P2 交易退出後執行，沿用已驗證的快照，不再次複製原生 DB/WAL。但它仍在 Capture 單次 worker 及 `capture.lock` 內；同一份唯讀快照三次實測含重新開啟、完整性核對及原子輸出為 36.1–44.1 ms。正常 3 秒時槽預估影響小，若整輪超過 3 秒，Swift 的單一子程序防護會跳過當輪時槽。正式併行負載尚待授權後驗證。
- 觀測 JSON 實測 1,461 列，194 列為明確空集合，共 198,362 bytes。2 MiB 上限尚餘 1,898,790 bytes，約 90.5%。這是暫存快照產物；正式觀測檔尚未建立。簽署 Reaction 封套另有 1 MiB 限制。
- 目前可按觀測檔 mtime 查最後成功時間，Live 每 30 秒檢查且拒收超過 90 秒的資料。Capture 掃描錯誤寫到 stderr，但 App 丟棄 stderr；過期、權限形態或世代不符的檔案多數提早返回，不會更新獨立健康狀態。現有健康檔沒有 Reaction 最後嘗試／成功／簽署／確認水位，無法從正文健康區分無變動與反應停更。後續宜以去識別欄位記錄這些狀態，並只在狀態轉換時記錄原因。
- 正式唯讀核對時，Capture 最近成功為 14:15:27，Repository 寫入探測可用，翻譯待辦 0。Live 全域發布狀態保留 `retry`，但公網 Worker 已驗簽到與本機相同的 6826，GitHub Pages 已驗簽到 6825。同為 9,652 筆原生訊息，Worker／備援可見譯文為 6,554／6,553，差一則譯文。兩端 Reaction 第 1 版密文均與本機檢查點吻合。

### P6.1 授權後換版嘗試

- 授權後從原候選路徑啟動，LaunchAgent 與一般 App 唯讀探測均回 `source-access-denied`。已恢復原 Capture App 與設定，正式 Reaction 第 1 版保留。
- 候選 Live 增加獨立觀測、對帳、簽署與上傳確認健康資訊。尚未正式啟用。
- 回退後原 App 一度擷取成功，其後磁碟近滿，建立測試暫存收到 `ENOSPC`，正式擷取也出現失敗。待容量恢復後重新驗證。

- 磁碟恢復至 19 GiB 可用後，原 Capture App 自動恢復，正文可信版與上傳均前進至 6992，當時待譯 0。候選原路徑再次唯讀探測仍回 `source-access-denied`，與磁碟不足分屬兩項問題。正式程序維持原 App 及 P6.0 Live。


### 2026-12-12 P6.1 簽署修復與正式啟用

- 原 App 與 ad hoc 候選 Bundle ID 相同，兩者均無嵌入 entitlements。候選無 Team ID，指定要求使用固定 cdhash。原 App 有 Apple Development Team 與 Apple 憑證指定要求。受限環境無法取得有效簽署身分且舊 App 驗簽回不可信。在可存取登入鑰匙圈的執行環境查到原 App 內嵌葉憑證的精確對應身分，葉憑證有效至 2027-03-17。另一身分已過期。
- 系統統一日誌未取得可歸因的 TCC 拒絕事件。但原候選的 Swift 唯讀探測在開啟原生 DB 時即遭拒，該探測尚未啟動 Python。保持 App 內容，改用與正式版相同憑證重簽獨立副本，驗簽與指定要求比對通過，原操作隨即可讀。更新建置入口可指定正式簽署身分。保留現有授權與舊 App。
- 正式 Capture 與 Live 已切換，回退副本 `p61-activation-lqp3cf_z`。背景 Python 已產生新觀測，Live 沿用正式既有序列簽署 Reaction **2**，Cloudflare 已驗簽讀回，健康欄位已確認 signed/confirmed 均為 2。切換後正文進至 7008、待譯 0。GitHub 查核時仍為正文 7001／Reaction 1，按原備援週期跟進。

### P6.2 維護與素材

長期媒體自動顯示採範圍核准。私有規則綁定正式資料集、已核對的聊天室與穩定作者 ID，記錄獲准的圖片／相簿／影片、適用時段，以及可由所有持有正式解鎖連結的訪客閱覽的依據。只對明確涵蓋未來貼文的規則自動接入。三則首批樣本沿用獨立的訊息核准清冊。

自動規則已實作及隔離驗收。沿用權限 0600 的 `media-approved.json`，在原有 `dataset`、`ids` 上加入 `room`、`link`、`exclude` 和 `rules`。每條規則填穩定 `author`、`kinds`（`image`、`album`、`video`）、Unix 秒數 `from`（含）、`until`（不含，開放期限用 `null`）、`revoked` 布林值。P2 在同一見證交易核對雙房間 ID。個別排除、收回、隱藏及明示撤回優先，即使同一訊息出現在逐則清冊。附件超過容量時優先保留逐則核准與較新候選。過期項目只發布狀態，有效參照經加密簽署後由瀏覽器按需向 Kakao CDN 取得。

撤回於下一次可信發布生效，Reader 取得新版參照後卸載對應媒體。舊版備援及已離開 Reader 的 CDN 網址仍受既有版本檢查與 Kakao 到期限制。正式環境目前沿用三則核准清冊，範圍規則候選須在取得涵蓋未來貼文的分享範圍後配置。

正式啟用前的容量查核，以同一房間 P2 最近 14 天觀測及 Kakao 參照期限重播。假設所有有效參照均獲准，查核時為 27 則、22,459 bytes，重疊峰值為 161 則、113,025 bytes。位元組包含序列化的完整參照記錄，估算保留每則起始有效欄位直至其最後一個參照到期，故為上界。現有 512 則及 256 KiB 密文正文上限足夠涵蓋本樣本。候選先配置尚有有效 URL 的記錄，剩餘容量才分配給過期標示。

只修改 `media-approved.json` 並不改變 P2 水位。隔離測試確認此時既有發布入口維持原 head，Live 的快速檢查也會略過。現有防倒退驗證要求同世代的新發布具有更高 P2 水位。若要讓規則單獨變更即可生效，需新增可驗證的政策變更發布途徑，例如受見證的 P2 管理事件，或獨立簽署、可防倒退的媒體水位。正式自動接入須待其中一條路徑獲核准與驗收，既有三則的同意範圍不延伸至未來貼文。

2026-12-14 已配置三則獲准照片的私有清冊並啟用正式 Live 的 `mediaReferences`。重新載入設定後 Capture 就緒、資料庫可寫及翻譯閒置。正式校驗時 Cloudflare 正文仍為 7355，該版既有簽署索引尚無媒體附件。沿用下一次正常來源交易發布，已簽版本維持原樣。回退可使用同目錄 0600 的 `settings.before-p62-photo.json` 恢復 Live 設定並重新啟動，後續可信版本會停止發布媒體參照。

設定依序為色調模式、文字大小、使用中文暱稱、聊天室背景、外觀設定、預設收合的進階外觀設定、恢復預設外觀、連線與資料。進階區保留外觀 JSON 匯出與匯入。舊網址搬移入口已移除，收藏及個人設定資料保留。設定頁已用 390 px Chrome 驗收，並實測面板底色按預設 99% 合成。

凍結的外觀預設如下，恢復預設時使用同一組生成參數。

```json
{"schemaVersion":1,"rules":"background-palette-v1","adaptive":true,"tone":"auto","protectContrast":false,"blend":90,"saturation":70,"toolbar":90,"bubble":90,"reaction":70,"thread":80,"notice":50,"floating":50,"panel":99,"shade":0,"blur":0,"wallpaperBlur":0}
```

- 正式 Capture 固定沿用同 Team ID、Bundle ID 與指定要求的簽署身分。現行 Apple Development 憑證於 2027-03-17 到期。到期前以續期憑證做獨立候選驗簽及背景來源探測，再切換，保留舊 App 回退。
- 2026-12-13 23:06（台灣時間）唯讀核對：Mac 可用 12 GiB，Capture 持續成功，Live 在線、Repository 可寫、翻譯待辦 0。Live 健康的發布欄仍顯示 `retry`，本機及 Cloudflare Worker 驗簽同為正文 7352、Reaction 322。GitHub HTTPS 驗簽讀回正文 7344、Reaction 318，備援近期仍有確認成功紀錄，這次查核分別落後 8 版和 4 版。
- 2026-12-14 後續驗收：正式 Reader 接受可信正文 7357。390 px Chrome 顯示三則的縮圖 2／1／2；五張原圖均可讀，兩組相簿均可滑動及返回上一張。三則均顯示 Reaction，第一則保有討論串入口，Reader 自適應外觀啟用。
