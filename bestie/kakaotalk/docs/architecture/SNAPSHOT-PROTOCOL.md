# V2 加密快照協定 v1

P3 從 P2 的 Repository `changes` 和 `snapshot` 讀取投影。讀取端由世代、水位與快照投影核對一致性。兩次讀取之間若有交易推進水位，重新讀取，連續不一致則安全停止。P2 私有批次指紋及診斷資訊留在本機。傳輸將所有 P2 整數遞迴轉成十進位字串，包含巢狀欄位、原生 ID、時間、版本及水位。發布協定欄位中的版本常數、區塊長度和索引有明確的小整數範圍。

## 檔案

- `manifest.json` 是原子更新的入口。封套為 `{body,mac}`，分別是原始 Manifest JSON 位元組的 Base64 與 HMAC-SHA-256 的十六進位。
- Manifest body 含 protocol、dataset、generation、revision、end、publishedAt、transitions、checkpoint、deltas。revision 為資料集跨世代遞增的十進位字串。
- Checkpoint 與 Delta 皆含隨機區段 ID、種類、generation、start、end，以及有序區塊描述 `{hash,bytes,raw}`。Checkpoint 的 start 固定為 `"0"`。後續每個 Delta 的 start 必須等於上一段 end，end 必須增加。Manifest end 等於最後一段的 end。
- `blocks/<hash>` 為不可變密文，檔名使用密文封包的 SHA-256。解密前確認實際長度和雜湊。區塊內容為獨立 gzip 壓縮後的位元組片段。驗證 GCM 標籤後，以描述的最大輸出長度解壓，再依序拼回區段 JSON。單區塊解壓上限 1 MiB，單區段上限 256 MiB，Manifest 上限 16 MiB。

區段 JSON 使用 P2 批次欄位 mode、schema_version、generation、start、end、replace_legacy_and_mappings、records。每個物件套件以穩定 ID 整組取代，包含回覆、Threads 成員及有效譯文。歷史及書籤映射只有在旗標為真時整組置換，空陣列代表清除。原始來源證據與 App 解鎖材料不在 P2 投影之中。 [P2 一致性契約](EVENT-PROTOCOL.md)

## 客戶端套用與版本

先驗證 Manifest 認證、結構與快取基準，再驗證及重組全部必要區塊。完整成功才替換可見快照及其可信 Manifest。同世代須保持水位前進。同 revision 只有相同封套摘要可視為重試。跨世代須有 HMAC 認證的追加世代清單，原世代祖先必須是相同前綴，第一個新增世代的生效版本必須晚於已驗證版本。切換時以該世代 Checkpoint 重建，水位可重新從零開始。

相同世代且之前已驗證的 Checkpoint／Delta 描述是新鏈的完整前綴時，可從記憶體投影套用後續 Delta，只下載新區塊。鏈重新合併後從新 Checkpoint 重建。缺件、快取倒退、片段錯置或驗證失敗保留上一版。測試頁僅在同一頁面生命週期保留快取。

區塊完整性由長度和密文雜湊檢查。資料集認證由 HMAC 及 GCM 保護。已驗證的本機版本約束新鮮度，首次客戶端仍可能取得過期但有效的完整鏈。 [加密設計](ENCRYPTION-DESIGN.md)
