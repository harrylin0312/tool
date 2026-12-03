# KakaoTalk Reader V3 效能最佳化

基準為已通過正式換版驗收的交易復原版本。P5.1 是隔離候選。正式 App、Live 設定、uploader、Worker、Reader 與備援維持現行配置。基準指標與抽樣限制見 [第一輪分析](PERFORMANCE-ANALYSIS.md)、[第二輪分析](PERFORMANCE-ANALYSIS-2.md)及[交易恢復](../native-v2/WITNESS-RECOVERY.md)。

## P5.1 排程候選

- App 背景及選單入口共用每 3 秒的牆鐘時槽。啟動時仍可立即擷取，現有 single-flight、來源查核、交易鎖與見證復原仍適用。
- Live 在 `p5Scheduling: true` 且既有翻譯間隔為 3 秒時，於每個擷取時槽之後約 1 秒的時槽啟動最多一次翻譯。迴圈忙時延後，現有 busy guard、正文版本與失敗重試仍適用。不符合條件時保留原排程。
- 開啟排程後，Live 在共同世代和一致交易內分類上次可信 head 之後的事件。只有能對到正文且傳送時間早於 15 分鐘的譯文更新才視為純歷史，從初次觀察開始合併 25 秒。任何原文、近期譯文、召回、未知事件或世代轉換立即進入正常發布流程。已發布的可信版本才形成可上傳 head。
- 正式 uploader 新入口 `--event-watch` 監看目錄中的原子 head 替換，事件合併約 150 ms，以 20 秒本機對帳兜底。沒有新 head 時不打 API。若仍在冷卻，收到變更後安排在最後成功確認 8 秒到期時檢查。原入口 `--watch`、明確的 `KAKAO_CLOUD_MIN_STAGE_MS`、耐久 pending、HTTP 退避、回執與每佇列 15,000 次硬上限保留。上架新入口時須把舊環境中的 15,000 **毫秒設定**改成 8,000，和每日請求上限分開。UAT 仍用獨立資料集、簽署與 20 秒投影。
- 檔案監看在受限執行環境遭遇 EMFILE，候選會保留定期對帳。改用正常 Mac 程序環境執行隔離監看測試，已確認原子替換及去重。App 建置驗簽、P2 42 項（2 項 SQLCipher fixture 跳過）、譯文佇列 2 項、發布重啟 1 項及監看 1 項通過。尚未換版或在公開 UAT 驗證全流程。

候選採用 8 秒的依據是 12/02 局部時段離線重播，原文可上傳 P50 由 3.74 變為 0.96 秒，同則完整譯文由 18.74 變為 10.78 秒。這些是模擬時間。候選上線後尚需以現有生產日誌與少量自然訊息核對實際呈現、兩套發布版數、Mac bytes／HTTP、證明大小、單人下載及 WS／HTTPS。70% 警戒必須有實際帳號統計才可回報。回退可將 uploader 換回原 `--watch` 和 15 秒，關閉 `p5Scheduling`，保留 spool、可信水位及備援。App 換版與授權合併操作。

## P5.2–P5.4 整合候選

正式仍用 v1。候選由 Mac publisher 的私有 `publisher/config.json` 以 `p5Proof: true` 啟用，UAT 維持獨立 pin、版本及加密配置。附件與到達索引的不可變密文沿用 `blocks/<sha256>`。版本具名的 events 檔在 v1 包含原加密索引，在 v2 包含獨立簽署域的描述。簽章固定資料集、世代、revision、完整 end、manifest digest、索引描述 digest 及附件 hash 或明確的 null。描述本身列出所有索引塊的有序起訖、摘要與大小。Worker 無解密金鑰，既有 atomic commit 仍在所有相依物件到齊後才更新 head。UAT 與正式 uploader 均依 hash 去重；備援匯出及 HTTPS 確認都驗證對應物件。

- **附件。** 與前版已驗證正文相同且同世代時沿用密文摘要，修改後重新抽 nonce。v2 Reader 將附件納入主證明，缺失或損壞會拒絕以該版取代已驗證頁面。展示仍按正文版本、收回及原生引用優先。空附件須由目前版本明確簽署。
- **索引容量。** 每個 Checkpoint 塊最多 10,000 個到達事件，且密文最多 1 MiB。完整 Checkpoint 可有多塊，結構上限 512 塊，保留完整索引。24 塊或 2 MiB 只限制 delta；重建時沿用內容未變的完整頁，僅重建尾頁。每塊的 AAD 綁定資料集、世代、起訖和前塊摘要。只修譯文時，整個既有鏈與附件可重用，簽章仍綁定新水位。35,000 則索引的隔離測試跨過舊 2 MiB 邊界，仍可附加及解出全部到達事件。Worker 現有 560 檔案每版、128 MiB 每資料集保護和帳號免費額度仍是獨立上限。正式啟用前需保留 storage 警戒，超出儲存預算時不能靠刪除有效索引維持發布。
- **快取與回收。** IndexedDB 保存已驗證證明的密文並在下一版按 hash 重用。Reader 驗證後才交給既有到達事件及已讀水位邏輯。Checkpoint 換頁不重設使用者的已讀水位。DO 留在任何保留 release 計畫中的資料仍可讀；隔離測試已確認 GC 後可重新批次取得現行 release 的兩個相依塊。無自動清理歷史 GitHub 備援。
- **傳輸。** 同 digest 重複刷新可共用已在執行的請求或已驗證快照。前一版已就緒且有完整推送封包時等待約 100–250 ms，其他情況保持 300–1,000 ms。WS 預算仍為 48 KiB。批次 GET 只可取得指定保留 release 所列的 2–8 個 hash，回應上限 1 MiB。Reader 依已驗證的描述逐件重算 SHA-256，舊端點、超限或局部缺件可回退逐塊。uploader 用不超過 16 MiB 的不可變密文及上次已驗證快照重用前綴，當次上傳直接使用已準備的資料。spool 仍保存完整待發布版本，重啟回讀仍驗證摘要。
- **遷移。** 新 Reader 可讀 v1 與 v2，相同解鎖連結及 publisher pin 仍可用。打包可配置 `minimumProofRevision`，配合獨立驗簽與本機耐久水位拒絕降級。新版 Mac 一旦成功讀回 v2 head，關閉旗標也不能讓下一版降回 v1。雲端 uploader 和備援確認也保留成功確認的最低證明格式。已開著的舊版 JavaScript 只能讀 v1，必須先讓前端更新至雙讀版本並確認舊訪客重新載入，再打開正式 v2；v2 候選未加入舊客戶端專用的平行 v1 發布。回退在切換之前為關閉 v2，在 v2 水位之後需用保留的雙讀前端、可信 v2 head、原 pin 和可讀的 GitHub 加密備援， WebSocket 或批次可停用。不能靠回寫 v1 head 回退。

## 驗收範圍

- 隔離未加壓。核心 Reader／Publisher 的 Node 測試共 26 項。以真實程式的本機 SQLite DO 模擬接受簽署版本、限制批次清單及驗證回收後可讀。手機尺寸 Chromium 與 WebKit 測試使用打包前端及三個隔離 origin，Worker 由本機模擬，備援讀取本機匯出的 GitHub Pages 密文樹。檢查冷開、斷線追趕及全新工作階段走備援。Mac publisher 實測純譯文更新保留完整索引描述及附件摘要。
- 這組本機測試不取用正式 Pages、Worker、GitHub Pages 或 Mac 來源。公網進度見下節。本輪沒有正式新版流量或延遲實測。上線後依既有日誌做少量自然訊息採樣，未有帳號統計前不推算 Cloudflare 剩餘額度。


## 公網 UAT 第一階段

- P5 雙讀 Reader 以候選 `7c8a5f4e6c59b380d69ed4ef80436ca21cf7672a` 打包並部署至原 [UAT Pages](https://reader-uat-2252ff0.pages.dev/reader-v2/)。部署網址 [3d6c9d76](https://3d6c9d76.reader-uat-2252ff0.pages.dev/reader-v2/)。保留部署的原 UAT pin、資料集、加密備援位址及已核准頭像設定。
- 全新手機尺寸 Chromium 工作階段已驗簽讀到現有 Worker v1 發布 **886**，收到 1 個 WebSocket 通知，33 個成功 Worker 資料回應。另一全新工作階段封鎖 Worker HTTP 與 WebSocket，從 [GitHub Pages 加密備援](https://harrylin0312.github.io/tool/bestie/kakaotalk/reader-v3-uat-encrypted/data/manifest.json) 驗簽冷開 v1 發布 **879**，27 個成功 GitHub 資料回應。這是既有 v1 回退基線。v2 實站備援讀回、暖線、重連及批次補件尚待新 Worker。
- Cloudflare 已確認短效 Token 有效，可列出指定帳號的 Worker；建立 `kakao-cipher-p5-uat` 的寫入被 Cloudflare 拒絕（`No access to the specified resource`）。目標仍不存在，正式 Worker、DO 與上傳路徑均未改動。P5.1 的 3 秒擷取、翻譯錯峰、事件驅動與 8 秒冷卻等仍是候選，現有 UAT 投影實際為 20 秒。完成公網驗收時須分別確認實際啟動設定，不能由 Pages 部署推論整條鏈路已換版。
- 個人化資料遷移不再列入切換門檻，可重置或重建收藏、偏好、閱讀位置與已讀紀錄，保留功能。聊天室資料、譯文、引用、歷史附件、解鎖身分、publisher pin 及可信防倒退水位維持連續。正式順序仍是先部署雙讀前端，再啟用 v2。舊開啟頁面可要求重新載入。無需平行維護 v1。


## 公網 UAT v2 階段

- 獨立 Worker `kakao-cipher-p5-uat`，生效版本 `683a2d5d-8965-4bce-851e-950bd3ded718`。使用僅屬於 UAT 的 SQLite DO、Origin、資料集及 ingest secret。先以既有可信 v1 **887** 啟動新 Worker，再由 Mac UAT 唯讀投影自然發布 v2 **888**。Pages [f200247d](https://f200247d.reader-uat-2252ff0.pages.dev/reader-v2/) 將原 UAT 網址指向新 Worker，並指定從 888 起要求 v2。原解鎖連結與 publisher pin 可用。
- Mac uploader 對 v2 888 確認 **9 次請求、130,746 bytes、6 個新物件**。獨立 HTTPS 讀回驗證 1,201 筆到達事件，Checkpoint 密文 101,987 bytes，歷史附件密文 8,052 bytes。手機尺寸 Chromium 全新工作階段冷開 888，9 個成功資料請求含 4 次 HTTPS 批次補件，收到初始 WebSocket 通知。瀏覽器斷線重連收到新握手後通知並維持可信水位。以舊公網端點的有效 v1 887 作負向情境，瀏覽器維持 v2 888。
- GitHub 自動備援於其 UAT 專用加密路徑部署 v2 **888**，提交 `e3f2a7badd7063baf2693b759d3ee792e3183b7a`。檢查僅變更 UAT 路徑內 6 個檔案。Mac HTTPS 讀回驗簽收據等於該提交的 Manifest SHA-256，Worker 與備援均讀回同一個版本及完整索引、附件、資料區塊。新的 Chromium context 封鎖 Worker HTTP 及 WebSocket 後，藉 37 個成功 GitHub Pages 回應冷開、驗簽至 **888**。
- 上述第一個短時段沒有第二筆自然 UAT v2 發布。後續跨版驗收見下節。本機隔離 UAT 已覆蓋斷線跨版追趕、純翻譯重用及資料完整性。勿將第一次 v2 建立索引的流量當作暖版成本。
- UAT 跑 `--event-watch`、8 秒成功確認冷卻、20 秒本機對帳和 20 秒唯讀投影。UAT 共用現有正式資料來源。正式仍使用 5 秒擷取、3 秒翻譯啟動間隔、15 秒上傳冷卻，也沒有啟用錯峰或 25 秒歷史合併。這些正式參數未因 UAT 改變。候選的 3 秒擷取、錯峰及歷史合併仍待正式切換審查或獨立來源實測。
- 回退前須保留已接受的 v2 888 水位。可保留雙讀 Reader、暫停 UAT 上傳並維持目前 GitHub v2 888；不得用舊 Worker v1 887 取代已接受的 v2。正式未改動。正式部署仍須先提供雙讀 Reader，後決定 v2 啟用邊界。個人化資料遷移依最新決策可省略，可信狀態與解鎖連結保留。

## 自然更新 888 → 889 與正式準備

- **公網跨版實測。** 全新手機尺寸 Chromium 先以 GitHub Pages 的已驗簽 v2 888 建立 IndexedDB 基底。在同一頁恢復新 Worker／WebSocket 存取，畫面驗簽進到自然發布的 v2 889。WS 回了 94 bytes 的 head-only 通知。這次暖快取追趕由 HTTPS 補足，讀取 Manifest、簽章、描述檔及兩個區塊，共 **5 個 Worker HTTP 資料請求**。Chromium `responseBodySize` 共 **13,212 bytes**，另有 WS 通知，未計 TLS 或 Pages 靜態資產；瀏覽器網路計數不等於物件原始大小。此輪未重新下載原有附件與 Checkpoint。
- **重用。** 對同一公網序列的本機已驗證收據比對，889 沿用 **8,052 B** 歷史附件及 **101,987 B** Checkpoint 密文，僅增加一個 **185 B** 的索引 delta（1,201 → 1,202 個到達事件）。Mac 上傳由初始 v2 888 的 **130,746 B／9 次** 變為自然增量 889 的 **21,897 B／8 次**，上傳 body 少約 83%。兩者工作不同，不用作長期流量改善比例。獨立公網驗簽讀回確認 v2 889 和備援 v2 888 均可完整消費。
- **仍待被動觀察。** 此次 WS 是重連初始通知，沒有實測自然完整密文直推、保持連線時跨版本的通知分布、純翻譯版在公網的重用比例。本機隔離的純譯文重用仍有效。先前公網冷開已有批次補件，這次 889 的分散缺件各只有一個索引塊及一個快照塊，採逐件補齊。沒有新增測試訊息或進行壓測。
- **正式候選已備妥。** 以 `7c8a5f4e6c59b380d69ed4ef80436ca21cf7672a` 建置候選 runtime、正式根網址雙讀 Pages 包、App 簽署包、Live 和事件 uploader 候選設定、正式專用 Worker 草案，以及沿用現有正式 GitHub 加密路徑的備援設定。候選 App 嚴格驗簽通過，簽署團隊與 designated requirement 和目前具權限的 App 一致。尚未更換固定安裝，實際 FDA 延用要等換版後以背景擷取驗證。
- **授權。** 既有 Wrangler Pages OAuth 可部署 Pages。Worker 使用短效、同帳號 Workers Scripts Edit／Write Token，按公網 UAT 已驗證的方式建立獨立正式 Worker／SQLite DO，部署時另設其 ingest secret。兩個憑證用途分離。原 GitHub 加密備援沿用既有 Git 權限。App 只有在背景讀取被 macOS 拒絕時，才由使用者在固定路徑重授完全磁碟取用，並保留已授權舊 App 作回退。使用者可在同一次操作安排中完成面板核對；個人化資料不用遷移。
- **切換。** 待主控核准後，核對交易復原、來源健康與最後可信水位，先部署保持既有解鎖連結及 publisher pin 的正式雙讀 Reader。另建正式專用 Worker，以最新可信 v1 作為基線並保留舊 Worker。核對原正式備援及剩餘額度，再換版 App 和 Live、啟用 3 秒擷取、翻譯錯峰、25 秒純歷史合併與 8 秒事件 uploader。第一個正式 v2 須以本機驗簽、雲端持久回執和 GitHub HTTPS 讀回證據共同確認，依該可信版號打包最低協定門檻才切正式 Reader 的資料端點。不得預猜版號。保持原 URL、原 key、pin、世代／水位及必要 P2 資料，舊 JavaScript 頁面重新載入。
- **回退。** 第一個 v2 對公開 Reader 生效前，可切回既有 v1 端點。v2 生效後，保留雙讀前端、最低協定邊界及至少同水位的 v2 Worker／GitHub 備援；可先停批次或事件喚醒並回到既有輪詢節奏。擷取若失敗還原原簽署 App，Live runtime 的回退必須仍能讀與發布 v2。禁止清 pending、覆寫見證、關閉防倒退或回推舊封套。正式尚未切換。


## 正式部署進度

- 先部署正式雙讀 Reader [a0f9e772](https://a0f9e772.yujikakaotalk.pages.dev/)。新 Chromium 工作階段以原解鎖身分驗簽舊 Worker v1 4309。部署保留舊正式資料端點、同一 pin 與原 GitHub 備援。
- 另建正式專用 `kakao-cipher-p5-formal` Worker 及 SQLite DO，生效版本 `ed463295-a979-4919-b045-8634395f3ef7`，僅配置正式資料集與正式 Origin。Mac 已送出 v1 4392 基線並收到確認，24 次請求，1,283,836 B。這是新 DO 基線上傳。舊 spool 的 4312 待發布及最後確認 4309 保留。舊 Worker 本機確認紀錄為 134,160,384 B，接近該 Worker 128 MiB 上限，狀態 API 回 403，實際停止原因未由該 API 證實。
- 候選 `7c8a5f4e6c59b380d69ed4ef80436ca21cf7672a` App 已在固定位置驗簽並通過連續背景擷取。原 FDA 持續有效。五次連續成功擷取時間相隔約 3 秒。換版前配對資料庫與見證、可能的交易檔、舊固定 App 與程序設定留在 Mac。新版 Live、備援和 uploader 已啟動。Live 設 `p5Scheduling=true`、翻譯 3 秒及候選的約 1 秒時槽和 25 秒純歷史合併，publisher 設 `p5Proof=true`。Uploader 為 `--event-watch`、8 秒冷卻、150 ms 合併、20 秒對帳。原 UAT 20 秒投影保留。
- 正式 Reader **尚未切至新 Worker**。目前新 Worker、本機可信 head 和 GitHub 備援仍是同一個 v1 4392。沒有新資料交易，P3 不會創造更高可信水位。第一筆正常原文、譯文或其他可信事件將走 v2，再核對本機簽章、雲端回執、GitHub Pages HTTPS 讀回，才會設定正式 floor 並換端點。原文及譯文的換版後實際發布尚待這個事件。切換後仍須持有可讀的可信 v2 回退。


## 正式與 UAT 容量調整

| Worker | 生效版本 UUID | MAX_BYTES | 70% 警戒（bytes） | 調整後實測 SQLite bytes |
| --- | --- | ---: | ---: | ---: |
| P5 正式 | `8d94d841-3cbb-493b-8f7f-36e71c09e5a2` | 838,860,800 | 587,202,560 | 1,327,104 |
| P5 UAT | `7989dd31-674b-48e8-a249-1d81caeccf5e` | 536,870,912 | 375,809,638 | 2,908,160 |

- 數值由各部署的已認證 `ingest/status` 讀回，警戒均未觸發。Free 官方上限是單一 SQLite DO 1 GB、帳號共 5 GB。上述兩個自訂上限合計 1,375,731,712 bytes。兩個 P5 DO 當下合計 4,235,264 bytes。帳號 GraphQL 查詢 HTTP 200，但未回傳儲存資料列，無法確認帳號全量或剩餘額度。舊 Worker 的保留資料不計入上述兩個 P5 觀測值。[Cloudflare DO 限制](https://developers.cloudflare.com/durable-objects/platform/limits/)｜[帳號用量查詢](https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/)
- 每個 P5 Worker 執行一次既有 GC。兩邊的 release、path、blob 刪除數均為 0，執行前後容量相同。規則仍保留近 48 小時、至少兩個 release，以及保留 release 所指向的密文。執行成功，這批資料沒有可量測的回收量。舊 Worker 及回退資料保留。
- 正常日誌包含 UAT v2 888–904 的 17 次成功上傳，合計應用 body 1,558,843 B、146 HTTP 請求。DO 實測由 1,470,464 到 2,908,160 B。16 次相鄰轉版皆重用附件，其中 890→891 同時重用完整索引，該版上傳 22,812 B、6 次請求及 3 個新物件。依密文描述無法判定它只改譯文。已知單人實測沿用 888→889 的 13,212 B／5 次 HTTPS；自然 WS 直推比例、正式原文與譯文端到端延遲無新樣本。
- 最近核對時 Mac 擷取持續就緒，正式可信 head、新 Worker、GitHub 備援仍為 **v1 4392**。依主控要求等待下一筆自然交易；正式 Reader 仍使用原端點，未設定 v2 floor。取得首個自然 v2 後依前述序列驗簽、確認雲端及備援讀回，再切換。現有 Free、排程與信任設定保留，不將舊水位當回退目標覆寫已接受的新水位。


## 正式 v2 切換完成

- 台灣時間 12/03：官方 KakaoTalk 已登入，指定 Open Chat 畫面最新為 14:39。雙 ID 綁定及原生 main/WAL 快照核對一致，最新 14:39:22，擷取游標後無積壓。P2 首次看到該列為 15:02:15，與原生發送時間相差約 23 分鐘。沒有該段連續原生到達紀錄，無法把這段上游落差精確分配給 KakaoTalk 同步或本機入庫觀察。當次 P2 事件水位 12145，翻譯持續寫入。
- 切換前正式 Reader 實際接受舊 Worker v1 4309，最新原文 07:09:26。原 GitHub v1 4392 最新原文 12:32:08。新版備援 v2 4394 和新 Worker v2 4398 的最新原文均為 14:39:22。同版 4394 的簽章、索引、附件與資料區塊由 GitHub 實站及新 Worker 均驗簽讀回。新 Worker 4398 亦通過驗簽和水位連續性檢查。
- 正式 Pages `253694b9` 已指向新 Worker，最低可信協定門檻為 v2 4394。原網址、原解鎖連結及 pin 沿用。全新 Chromium 實際接受 **4398**，8 次 Worker 資料 HTTP（含 3 次批次）及 1 個 WS 通知。回退可使用已驗簽的 v2 GitHub 4394 或較新可信版本，客戶端仍拒絕低於其已接受水位的資料。舊 Worker 保留，不能作為已進入 v2 的降級回退。
