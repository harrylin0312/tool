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
- 上述短時段沒有第二筆自然 UAT v2 發布，沒有判定公網暖線推進、斷線跨版追趕、WS 完整密文直推或純翻譯線上重用已通過。本機隔離 UAT 已覆蓋斷線跨版追趕、純翻譯重用及資料完整性。勿將第一次 v2 建立索引的流量當作暖版成本。
- UAT 跑 `--event-watch`、8 秒成功確認冷卻、20 秒本機對帳和 20 秒唯讀投影。UAT 共用現有正式資料來源。正式仍使用 5 秒擷取、3 秒翻譯啟動間隔、15 秒上傳冷卻，也沒有啟用錯峰或 25 秒歷史合併。這些正式參數未因 UAT 改變。候選的 3 秒擷取、錯峰及歷史合併仍待正式切換審查或獨立來源實測。
- 回退前須保留已接受的 v2 888 水位。可保留雙讀 Reader、暫停 UAT 上傳並維持目前 GitHub v2 888；不得用舊 Worker v1 887 取代已接受的 v2。正式未改動。正式部署仍須先提供雙讀 Reader，後決定 v2 啟用邊界。個人化資料遷移依最新決策可省略，可信狀態與解鎖連結保留。
