# R2-B 來源交付契約 v1

這份規格供已獲授權的本機資料來源操作者實作。交付物是房間限定的資料與游標；帳號快取、資料庫解鎖材料與聊天內容均留在本機。下游負責 P2 信任與接收交易，不要求來源產生或模擬 P2 原生擷取收據。

## 操作與批次

來源提供本機程序介面。請求與回覆用 UTF-8 JSON 或 NDJSON，每個請求只回覆一個 envelope。stdout 僅供資料協定；stderr 僅記錄不含正文、識別碼和憑證的錯誤類別。來源應提供：

| 操作 | 輸入 | 回覆 |
| --- | --- | --- |
| `describe` | 已核准的聊天室設定 | `contractVersion=1`、`generation`、`room`、`capabilities`；標題須唯一匹配，回傳 `chatId`、`linkId`、`kind="open"`、`name`。 |
| `snapshot` | `limit` 1–500；續頁帶 `snapshotToken` 和 `pageCursor` | 固定視圖的訊息、作者、Threads；`snapshotToken`、`pageCursor`、`hasMore`、`resumeCursor`。固定視圖內不得混入較新的版本；`resumeCursor` 在所有頁一致，供完整提交後銜接 `changes`。 |
| `changes` | 必填之前成功提交的 `after`；`limit` 1–500，等待最多 5 秒 | `after`、`nextCursor`、`hasMore`、`events`。僅列 `after` 之後的有序事件；空批亦回傳游標。游標過期或不屬於當前世代時回傳需復原的錯誤，不自行跳到最新。 |
| `reconcile`（若無可靠變更日誌） | 固定視圖和續頁規則同 `snapshot` | 可完整覆蓋指定時間／ID 範圍的當前列及覆蓋界線。若只能重查近期，必須回報可覆蓋的範圍。 |

資料 envelope 帶 `contractVersion`、`generation` 及一致的 `room.chatId`、`room.linkId`。所有 ID 以十進位字串表示，保留 64 位元精度。游標是來源定義的不透明字串，不能用 DOM 順序、時間或訊息 ID 自行替代。重播同游標應回傳同順序及穩定的事件 ID，可重送邊界資料，不能漏事件。來源更換或已發布的游標語義改變時，須明確宣布新世代。下游持久化最後成功的游標，與資料一起原子提交。

## 欄位

- **訊息**　`id`（logId）、`chatId`、`messageIndex`（msgId，可空）、`authorId`（可空）、`sentAt`（UTC epoch 整數秒）、`body`（可空）、`type`、`status`、`scope`、`revision`、`subtype`、`contentFlag`、`threadId`（可空）。原生數值原樣交付；不得以文字分類或 0 補入缺失值。
- **引用**　`reply` 可空。存在時交付 `targetMessageId`（未知可空）、`preview`（可空）及 `evidence`（對應附件已解析、無法解析，或來源未提供）。保留同房間目標，歧義不猜配。
- **作者**　`id` 及該房間可核對的 `name`（可空）。**討論串**　`id`、`lastLogId`（可空）、`updatedAt`（UTC epoch 整數秒，可空）及 `count`（整數，可空）。訊息成員關係取實際 `threadId`。
- **變更**　每個事件帶穩定 `eventId`、`kind`（`message.upsert`、`message.recall`、`author.upsert` 或 `thread.upsert`）、目標 ID 及當前資料。編輯使用相同訊息 ID，提供已觀察的 revision／新正文。收回提供已觀察的狀態與可用證據。查不到一列只代表該次未見。
- **缺欄**　`capabilities` 至少列出房間綁定、可重播游標、原生 scope、Threads、歷史快照、編輯／收回及對帳的支援範圍。原生欄位不可確認時，以 null 和 schema 層缺口說明區別「確知無值」與「來源未提供」。缺 `linkId`、scope／Threads 語義或可靠重播時，保持展示模式；不以猜測資料寫入正式投影。

來源先提供去識別契約夾具，須含：超過 JS 安全整數的字串 ID、不同房間拒收、跨批引用、Threads 成員、斷線重播、重送、編輯、收回及過期游標。正式驗收只用核准房間與本機資料。
