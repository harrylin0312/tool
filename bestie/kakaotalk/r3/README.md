# R3 私人 Live 運行候選

以 `c94d3de` 產品建立獨立 SQLite 與見證副本，再使用既有 Live 管理器建立新發布資料集、簽章、TLS、Reader 及存取材料。候選與 R2-A、正式庫及第二輪遷移庫分開。來源使用已驗證的 P2 可信封存及房間雙 ID。驗證帳號快取沿用已核准的既有狀態。

## 真實鏈路結果

- 隔離來源固定視圖 3,701 筆原生列，另有 6 筆已複核 Legacy History。起始 revision 1，既有 Reader 實際驗證並顯示一則先前未翻譯的真實原文。
- 開啟測試閘後，既有 worker 呼叫 macOS Apple Translation，成功寫入符合正文版本的譯文。服務經 P3 發布及 SSE 通知，Reader 在 revision 3 顯示了同筆譯文。**6,370 ms，0 次頁面重載**。起算點是開啟測試閘，含排程及前一筆待譯訊息，不視為上游到訊延遲或一般 SLA。
- P3 加密投影驗證通過；本機備援匯出使用既有釘選發布者驗證與事件索引，成功匯出 revision 4。獨立 P2 SQLite 備份及見證還原演練通過 core verify。還原庫有 3,701 筆原生、6 筆可見歷史、559 筆譯文。
- `accept-live.mjs` 接受產品根目錄、私人 Live 狀態、預先選定單筆原文的私人 JSON、尚不存在的閘門檔。需要既有 Chromium、Playwright 與 Apple 語言資源。啟用閘門前先用既有 `manage.mjs once` 建立初版，再只對候選使用受閘門控制的 Apple wrapper。測試會自行停止服務。驗收後候選設定已恢復直接使用 Apple adapter。

## 歷史與翻譯的呈現決策

第二輪的 **100%** 是指定三份歷史輸入的原始證據保留率。可見投影為 **3,701 原生列加 6 筆補回歷史**，無法由輸入列數推算完整歷史比例。還有未審核、重疊或 Mac 尚未取得的資料。

現行 P2 Legacy History 的公開投影只包含核准的正文、作者、時間及來源摘要。現行 Reader 的歷史分支把譯文設為空，引用也為空。6 筆待顯示譯文和 40 筆有較強證據的人工引用均留在私人證據。

建議交由主控審查一個 **Live／Reader 補充投影**，放在目前的 P2 核心之外。補充資料只含核准的舊歷史譯文及人工引用，逐項綁定穩定 ID、目前正文摘要和來源。沿用既有發布者信任，在發布層為補充投影加密、驗簽並綁定資料集、世代與 Manifest 摘要；Live 與備援發布同一份，離線版與其主快照一同驗證。Reader 顯示「歷史譯文」或「人工核對引用」，保留原生引用優先權。正文或目標變動、補充驗證失敗時，不採用該筆補充。早期候選可先只做唯讀查核工具；需要改動 P2 契約時，另提最小方案審查。本輪沒有加入顯示層變更。

驗收後現行 worker 的韓文待譯條件仍命中 2,090 筆，其中 1,698 筆是 Reader 目前可顯示的原生文字類型。正式補譯先選這類有可見正文的資料，優先新訊息，再分批補歷史。沿用 Apple 裝置端、正文版本配對、重試及在成功後才更新，已有效的舊譯文保留。其他原生類型先依 Reader 顯示規格與來源語義核對，再決定是否排入翻譯。持久限流、待辦統計及新訊息優先可在 Live 排程層實作。

## 常駐、健康與恢復

1. 私人候選保留持久的 0700 根目錄及 0600 設定、憑證。來源授權檔與旁路及簽章分開管理。Mac 必須登入且 KakaoTalk 能同步。
2. 經核准後用既有 `manage.mjs install/start/status` 安裝該候選的獨立 LaunchAgent。啟用前先確認候選暫存讀取已停止、端口可用和日誌目錄可寫。日誌應只記階段、計數、水位；健康查核要求 TLS、認證、`capture=ready`、可信 revision、Reader 和 Manifest。
3. 擷取失敗保留最後可信 revision。先查私有錯誤日誌、原生來源 inode／世代、房間雙 ID 和磁碟；來源更換要走既有新世代核准。程序崩潰由 launchd 重啟，Mac 睡眠期間不擷取。
4. 獨立 SQLite 備份使用 P2 CLI，見證另外保管。本站的簽署備援可用 `backup-export` 產出，保護 Reader、存取及發布者材料。輪替與保留政策正式設定前，先用隔離還原演練核對投影和來源延續。
5. 候選驗收後停在已保存的來源水位。待使用者確認停機期間的新訊息已落到 Mac，先唯讀確認來源增量，再重啟並對照 P2 repository、加密 revision 和 Reader，之後觀察同一則訊息的編輯與收回。未觀察到的變更不算通過。

## 私人 HTTPS 與 iPhone

優先採 Tailscale Serve。需要主控核准 Mac 與 iPhone 加入同一私人 tailnet、允許 HTTPS 憑證及設定只授權指定裝置／人員的存取規則。Mac 端來源仍綁定 loopback。在候選使用預設自簽上游時，Serve 文件提供 `tailscale serve --bg --https=443 https+insecure://localhost:<候選端口>`；僅用於同機 loopback 這一跳，iPhone 到 Serve 使用受信任 HTTPS。若已有受信任的 loopback 憑證，採驗證上游憑證的配置。將核准的 HTTPS origin 設到 `readerOrigin`，沿用 Basic 認證及獨立解鎖資料。需要測 iPhone 已授權、未授權裝置拒絕、SSE／輪詢、真正離線、再次連線及收藏搬移。此輪沒有啟用 Serve 或對外部署。[Tailscale Serve CLI](https://tailscale.com/docs/reference/tailscale-cli/serve)

## 舊收藏的本機匯出

舊原文／韓中對照 HTML 使用 **瀏覽器 origin 的 localStorage**。每個頁面路徑只有一個閱讀書籤，key 是 `kakaotalk-reader:progress:` 加上移除結尾 `index.html` 的路徑，value 是舊文章 ID。網址 Fragment 不參與 key。兩個頁面的來源路徑需分別核對。有資料的原瀏覽器設定檔仍是必要條件。V2 的多筆收藏另用 `kakao-reader-v2-<dataset>-saved`，原站的單值不會自動跨 origin 搬移。

如果沒有舊匯出檔，使用持有收藏的原 Safari／Chromium 設定檔，在舊原文頁與對照頁分別開啟 Web Inspector 的 Console，執行下段。若只保存在 iPhone，可透過 Mac Safari 的 iPhone Web Inspector 連到該分頁。把輸出的 JSON 另存為本機私人檔即可。

```js
(() => {
  const path = location.pathname.replace(/index\.html$/, '');
  const id = localStorage.getItem('kakaotalk-reader:progress:' + path);
  return JSON.stringify({
    origin: location.origin,
    path,
    legacyIds: id && /^m\d+$/.test(id) ? [id] : [],
  });
})();
```

這段只讀當前頁的舊書籤，輸出沒有聊天本文或解鎖連結。正式對照依序用已驗證的正式舊 ID、本機 HTML 舊 ID 及 P2 穩定 ID；以既有 `migrateBookmarks` 的單對單檢查驗證。舊正式快照的解鎖材料經私人檔案的 stdin 提供給既有比較器。未確認的 ID 保留待審。

驗收範圍不含真實停機新到訊、舊列編輯與收回、iPhone 私人 HTTPS 或正式收藏遷移。正式庫、既有 R2-A 與對外站未變更。

### 為 Reader 產生舊收藏遷移檔

有舊頁面的完整解鎖連結、同一 origin 與路徑匯出的收藏 JSON、舊頁面加密 HTML，以及已用於 P2 對照的本機歷史 HTML 後，可在私有目錄執行：

```sh
node r2b-integration/compare_official.mjs "$OLD_ENCRYPTED_HTML" "$LOCAL_HTML" "$IMPORT_JSON" \
  --bookmarks "$BROWSER_EXPORT_JSON" "$DATASET_ID" < "$PRIVATE_OLD_LINK_FILE"
```

`DATASET_ID` 是目的 Reader 網址的 `dataset` 查詢值。輸出以 0600 新檔建立，只包含匯出的舊 ID、唯一核對到的本機別名及資料集識別。比較器驗證舊快照密文與匯出來源，並以相同時間、作者及原文重建唯一映射。原本不帶 `--bookmarks` 的唯讀稽核模式仍可使用。

在目的 Reader 的「書籤 → 我的收藏 → 匯入舊收藏」選擇產物。Reader 只以目前已驗證的 P2 映射解析穩定 ID，保留既有收藏和設定，並回報新增及待核對筆數。已匯入後手動取消的項目在重跑時不會被加回。正式舊連結與原設定檔匯出仍由使用者提供。
