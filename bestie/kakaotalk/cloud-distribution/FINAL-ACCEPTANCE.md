# KakaoTalk Reader V3 最終驗收

2026-12-14，Asia/Taipei。使用者已確認正式媒體介面並凍結整體外觀。正式 Pages 為 `900125e3`，程式基準為 `689510d983e2fd165e67c0f8a9dfc5b220a23cad`。此輪只換版正式 GitHub 備援程序，沿用既有正式網址、解鎖連結、資料集、publisher pin 及各可信序列。

## 正式驗收與保留的證據

| 項目 | 證據 |
| --- | --- |
| 照片、相簿、Lightbox、影片 | 使用者確認新版介面。Chromium／WebKit 尺寸與手勢驗收、瀏覽器真實影片播放及跳轉、收回與跨版保留沿用[媒體介面報告](P6-MEDIA-UX-ACCEPTANCE.md)及[全房媒體驗收](P6-MEDIA-POLICY-ACCEPTANCE.md)。 |
| 擷取、同步、可信發布 | 15:42 確認擷取就緒、Repository 可寫、待譯 0。正式 Worker 正文 7968／水位 20012，簽署 v2，與當次本機 head 密文摘要一致。解密投影為 10,461 筆原生訊息、10,467 筆可見訊息、7,142 筆譯文，另有 6 筆歷史譯文與 40 筆核對引用。 |
| 媒體和 Reaction | 同一可信版有 416 則媒體，49 則有有效參照，367 則已過期且不附媒體網址。80 則影片有長度資料。正式 Reaction 水位 719。91 款 PNG 沿用官方 CDN，未取得的動態圖保留既有降級。 |
| GitHub HTTPS 備援 | 當次以既有正式 pin 讀回完整密文正文 7966／水位 20010、簽署 v2、歷史附件及獨立 Reaction 711。這是兩個獨立水位的快照。正文較即時端差兩版，Reaction 差八版。15:57 再次獨立讀回，正式 Worker、本機及 GitHub 正文皆為 7973／水位 20018，封套摘要一致。兩端的 Reaction 均通過驗簽，Worker 已到 726，備援為該批次的 725。 |
| UAT 與正式隔離 | UAT Worker 2502 與其本機上傳收據摘要一致。UAT 為獨立資料集、信任與備援，保留原 Pages `16f899eb`。之後以 UAT 的 pin 獨立 HTTPS 驗簽，Worker 2505／水位 20018，GitHub Pages 2501／水位 20010，兩端均為簽署 v2；讀回當時備援落後四版。 |
| 動態素材 | 57 件的共同非標準前段，加上代表樣本的 CDN 格式協商結果，已整理於 [WebP 調查](P6-WEBP-SOURCE-INVESTIGATION.md)。沒有新增完整解碼或上線的動態素材。 |

## 問題與修正

### OPS-01 · 正式備援部分成功被當成全部完成 · 中

2026-12-14 審核保留的自動備援日誌。正式累計 13 筆 `state=confirmed, reactionsConfirmed=false`。正文可完整驗簽，Reaction 若尚未與該批快照相符，程序仍直接清除 pending，後續只能等下一次匯出。這是程式分支已證實的原因。各次內容不相符的外部原因缺少逐筆證據，常見可能性包含 GitHub Pages 檔案尚未生效或 HTTPS 讀取暫時失敗。歷史日誌亦有 deploy、readback 與 export 錯誤；跨版本累計不可換算現行失敗率。

在 [備援程序](../live-v2/backup-auto.mjs) 分開處理正文與 Reaction。正文已確認時，保留同一份待確認檔並優先讀回，現行程序對同一 Reaction 摘要只部署一次。從首次正文驗證起算五分鐘，起點以封套和 Reaction 摘要綁定後持久保存。期間沿用原退避，仍未確認時記成 `degraded`，讓後續排程追趕並避免 Reaction 長期佔用正文隊列。單純無期限保留同一匯出會阻塞後續正文；每次讀回失敗都重推則會增加 Git 與 Pages 工作量。修正只改備援調度，保留格式、簽章、可信水位、專用 Git 路徑及還原門檻。

- **修復前重現**。取舊版分支條件可在 Reaction 404、正文已驗證時得到 `state=confirmed, reactionsConfirmed=false`，待發布檔同輪被移除。
- **隔離回歸通過**。執行 `node bestie/kakaotalk/live-v2/tests/backup-auto.mjs`。合成簽署資料及本機 HTTPS 重現首次部署失敗、正文可讀但 Reaction 暫時 404，將 pending 的檔案時間提前一小時，確認仍以首次正文讀回起算。重啟保留起點與待確認資料，待 Reaction 出現後完成兩者讀回，且 Git 只修改限定路徑。另以逾期的確認起點重現持續 404，確認標為 `degraded` 後釋放 pending。這些都是隔離故障注入。
- **正式套用**。15:47 完成正式備援 LaunchAgent 最終換版至 `p62-backup-maintenance-4ad5a7f4b0a5`，啟動檢查通過。第一次換版啟動後，在下一次獨立檢查曾找不到 launchd 服務，依原 plist 路徑重新載入後確認同一正式狀態只有一個備援程序；未取到可歸因的退出紀錄。原 plist、完整舊 runtime 與同一狀態目錄保留可回退。Capture、Live、uploader、Reader、Worker、UAT 均沿用現行版。15:56:24 換版後首輪自然排程完成 GitHub Pages HTTPS 驗簽，確認正文 7973 與該批 Reaction 密文，pending 正常清除。正式若再自然發生正文與 Reaction 分批到站，另依手冊被動追蹤。

### OPS-02 · SQLite 容量會成長，回收目前由維運觸發 · 中

完整核對 [Worker 回收交易](worker.mjs)。以現行三個 SQL 語句在隔離 SQLite 植入四個正文版本、共享區塊、前兩版、兩種年齡孤塊及獨立 Reaction head。刪除 2 份舊封套紀錄、2 個舊路徑與 5 個超齡不再引用的密文；目前 head、回退版、跨版本共享檔、未達保留期的孤塊及 Reaction 未受影響。此為隔離結果；正式與 UAT 的 DO 都低於容量警戒，本輪未發送正式刪除指令，實際正式回收量未知。

選擇維持現有受認證回收，加上[維護手冊](MAINTENANCE.md)中的例行檢查與觸發門檻。固定高頻清理會消耗 SQLite 寫入額度，GitHub 歷史重寫則會傷及回退能力。現有水位離警戒有足夠空間，先用被動趨勢確認需求。

## 容量與免費額度基準

| 項目 | 實際可觀測數值 |
| --- | --- |
| 正式 DO | 307,785,728 bytes（293.53 MiB）／800 MiB 自訂上限，使用 36.7%。70% 警戒為 587,202,560 bytes。 |
| UAT DO | 152,432,640 bytes（145.37 MiB）／512 MiB 自訂上限，使用 28.4%。70% 警戒為 375,809,638 bytes。 |
| Mac 已計入的上傳請求 | UTC 2026-12-14 觀測時為正式 4,434、UAT 1,715，共 6,149。只涵蓋各 Mac uploader 的計數，訪客及帳號其他用量未知。 |
| Mac 檔案系統 | 可用 18 GiB。Capture 家目錄約 1,336 MiB，正式雲分發目錄 801 MiB，其中正式 Live 狀態約 768 MiB 位於 Capture 家目錄。UAT 備援 Git 工作區約 350 MiB。 |
| GitHub `main` 檔案清單 | 8,191 個檔案共 314,201,130 bytes。正式備援 4,271 檔、163,588,146 bytes，UAT 備援 3,602 檔、120,208,991 bytes。以當下 Git tree blob 大小加總，實際網站建置大小與 Git 歷史壓縮大小另計。 |

帳號全域 Cloudflare 請求、運算及 SQLite 使用量未取得，不能由本地計數推算剩餘量。維運依 Cloudflare Dashboard 的帳號值與手冊門檻判斷。此輪只使用既有日誌、必要讀回、小量來源請求與隔離回歸。 [Workers Free 限制](https://developers.cloudflare.com/workers/platform/limits/) · [Durable Objects 費用與免費額度](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [GitHub Pages 限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## 維護清單

- 動態素材有完整可信來源時再接續。第 007 項只有 19 幀可讀候選，完整首幀及循環未找到；24 件貼圖是否全集未證實。
- 影片封面是選用改善，保留現有可信封面與既有播放方式。Safari 實體裝置、Mac 選單及正常登入自啟動可利用日常使用補驗。
- 保留自然來源即時編輯與尚未出現的原生 Reaction 語意觀察。正式 GC 首次因實際需求執行時，記錄產出與讀回。日常維護依[長期手冊](MAINTENANCE.md)。
