# R2-B.1 授權輸出介面

此獨立程序將操作者提供的房間限定、append-only NDJSON 包裝為 [R2-B 契約](../r2a/SOURCE-CONTRACT.md) 的 `describe`、`snapshot`、`changes`、`reconcile`。兩種輸入均為**已觀察資料的局部介面**，`formalReady` 為 false。下游目前不能用這些回覆執行正式 P2 匯入或把未出現的訊息判為收回。

## 本機操作

需要 Python 3.11 以上及 Git 固定版本。啟動時提供一份權限受限的本機 JSON 設定及已建立的 NDJSON 檔案：

```sh
python3 source.py "$PRIVATE_CONFIG" "$AUTHORIZED_NDJSON"
```

設定範例僅使用合成 ID：

```json
{"format":"stream","generation":"fixture-v1","room":{"chatId":"42","linkId":null,"kind":"open","name":"Fixture"}}
```

stdin 接受每行一個請求，例如 `{"op":"describe"}` 或 `{"op":"snapshot","limit":100}`。每行回覆一個結果或 `{"error":"recovery_required"}` 等錯誤碼。完整快照結束後，把 `resumeCursor` 作為 `changes.after`；每批成功處理後才前移至 `nextCursor`。分頁續頁同時傳回 `snapshotToken` 與 `pageCursor`。呼叫 `reconcile` 時可加 `fromId` 及 `throughId`（兩端包含），續頁須保留同一範圍。結果只代表 journal 所觀察到的記錄。

| 能力 | 現有交接串流 | 包裝層與前提 |
| --- | --- | --- |
| 房間身分 | `rooms` 有 `chatId`、名稱、分類；事件有 `chatId`，名稱可能缺 | 來源端先唯一核對房間，包裝層拒絕不同房間。經核對的 `linkId` 可透過設定補入，現有輸出無法自行證明其身分。 |
| 狀態與正文 | 字串訊息／作者 ID、UTC 時間、正文、分類、刪除標記、部分引用 | 保留 ID 精度及原始內容。文字類型和刪除標記用來源欄位保存，原生數值缺項為 null。 |
| 歷史與補讀 | 上游函式接受 after，但交接包裝啟動時取最新位置，且無歷史輸出 | 提供持久 journal 的固定視圖、分頁、重啟續讀與接續增量。不得把上游未輸入 journal 的區間視為已覆蓋，也不能用 journal 游標當上游游標。 |
| Threads／scope／revision | 缺少 | `format=normalized` 可從操作者的授權匯出接收實際原生欄位和 Threads 行。沿用串流時標為缺少；不從引用推定 Threads。 |
| 舊編輯與收回 | 新 ID 查詢不足以觀察舊列上的狀態改變 | normalized 格式接受來源明確提供的更正事件。局部對帳僅投影 journal 中的資料；完整更正仍需來源端的變更日誌或有覆蓋界線的重新匯出。 |

normalized 每列使用契約中的事件形狀，加同房間 `chatId` 與 `linkId`，例如 `{"eventId":"fixture-1","kind":"author.upsert","id":"9","chatId":"42","linkId":"43","data":{"id":"9","name":null}}`。拒絕不符房間、非字串 ID 或相同事件 ID 的衝突。同一代 journal 只可以附加完整 JSON 列。游標綁定已驗證的事件前綴；換檔、截斷或更換世代後，如果前綴不存在即回報需要復原。程式略過寫入中的最後一行，每次最多驗證 64 MiB 的匯出，超過時停止並回報 `journal_capacity`。以受控匯出及監測容量作為本階段運行前提。

## 契約驗證與剩餘決策

`python3 -m unittest -v` 執行去識別測試。測試涵蓋房間拒收、64 位元字串 ID、快照歷史銜接、分頁隔離、重送、程序重啟後游標重播、Threads／引用、編輯／收回、有界對帳及過期游標。Threads 與更正測試驗證的是**包裝層接收及保留來源明確提供的值**。沒有重跑 R2-A 或連接原生庫。

正式 R2-B 仍需操作者交付可核對房間的 linkId、可持久保存與續接的來源游標、固定歷史視圖、原生 scope／Threads 和舊列更正覆蓋證據。可行替代為使用經授權的固定視圖與有界定期重查，並在遠端／來源中斷時保留最後可信狀態。完整歷史及可靠對帳皆缺時，只可延續隔離展示。
