# KakaoTalk Reader V3 長期維護手冊

適用於已上線的 P6 正式環境及獨立 UAT。最新部署基準見 [HANDOFF](../HANDOFF.md)，本輪量測及驗收見 [最終驗收報告](FINAL-ACCEPTANCE.md)。

## 例行檢查

| 頻率或觸發條件 | 檢查與處理 |
| --- | --- |
| 收到停更回報、Mac 喚醒後 | 依序核對官方 KakaoTalk 正在收訊、Capture 最後成功及來源游標、Repository 寫入與見證、待譯／退避、Live 可信 head、兩座 Worker 各自的上傳收據，以及正式 Reader 當前接受版。`local-health.json` 可辨認來源過期、寫鎖或翻譯失敗。只檢查 HTTP 200 無法確認進度。若沒有自然交易，版本不前進屬正常。 |
| 每週一次，或有磁碟告警 | 記錄 Mac 可用空間、主要狀態目錄大小、持久 pending 的年齡。用 `df -h "$HOME"` 與 `du -sh` 檢查實際路徑，避免把父目錄與子目錄重複加總。依下方容量規則處理。 |
| 每週一次，或備援讀回異常 | 用既有正式及 UAT pin 分別驗簽讀回 GitHub Pages 的正文、事件索引及必要附件；正式另查 Reaction。記下正文版、P2 水位、Reaction 獨立序列與確認時間。比對以相同 release digest 為準。 |
| 每月一次，或接近 70% | 檢查 Cloudflare Dashboard 的帳號 Workers、DO、SQLite 讀寫、儲存各現值，分別記錄正式、UAT 各自的 `ingest/status` 容量及距警戒餘裕。另記 GitHub Pages 站檔案體積與趨勢。 |
| 憑證到期前 | Apple Development 現行憑證 2027-03-17 到期。提前用相同 Team ID、Bundle ID 與指定要求簽隔離候選，驗簽並實際開啟授權來源。保留原 App 回退，只有 TCC 實際拒絕才請使用者操作。詳見 [Capture App 手冊](../capture-app/README.md)。 |

## Cloudflare 與區塊回收

- Free 運行上限分開計算。Workers 每日 100,000 請求、一般 Worker 每請求 10 ms CPU。Durable Objects 每日 100,000 請求及 13,000 GB-s，SQLite 每日讀取 500 萬列、寫入 10 萬列，帳號總儲存 5 GB。產品通用的單一 SQLite DO 大小上限為 10 GB，Free 帳號仍受整體 5 GB 額度約束。SQLite 刪除計寫入，附件請求與實際傳輸的 bytes 是不同量。Workers 與 DO 保留免費方案與既有休眠 WebSocket。 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) · [DO 計費](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [DO 限制](https://developers.cloudflare.com/durable-objects/platform/limits/)
- 正式與 UAT 的本地 uploader 分別保留 UTC 每日 15,000 請求硬限及 12,000 的 Reaction 保護。以帳號各項 70% 作獨立警戒，帳號數據不可得時記未知。到警戒先查請求來源和重試原因，保留現有合併與退避，必要時優先暫緩 UAT 或低優先 Reaction 使用量。限額回覆時保留 pending，Reader 使用已驗證的快取或可接受的加密備援，等待額度恢復。
- 各 DO 自訂容量警戒同為 70%。正式上限 800 MiB；UAT 512 MiB。容量成長或假日補抓可能推近門檻時，先核對待上傳清單、工作程序退避與上傳收據，區分正常成長與堆積。單次請求後的磁碟指標不可代替趨勢。
- 需要回收時，先確認當前 head 及回退所需可信版本可讀，GitHub Pages 也可從冷狀態完整驗簽。從已授權的操作環境使用同資料集的現行 ingest 認證，先呼叫 `POST /<dataset>/ingest/status`；再以同一端點前綴呼叫 `POST /<dataset>/ingest/gc`。讓現有上傳先完成持久化與 head 提交，避免回收與已知上傳中斷重疊。認證由既有私有配置讀入，避免放入命令歷史、日誌或報告。
- 記錄 `before`／`storageBytes`、刪除的 releases／paths／blobs、當前與保留回退版的讀回結果。GC 保留最新兩個 releases、保留期內 releases 及仍被引用的密文，或先前 48 小時內建立的孤塊。Reaction 存於獨立表。SQLite 頁面可能先供後續寫入重用，`databaseSize` 短期未降時以實際刪除筆數及後續成長趨勢判斷。避免手工 SQL 刪除、VACUUM、重設 DO 或重新初始化見證。 [SQLite Storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)
- GitHub Pages 站應維持在 1 GB 以下，傳輸每月 100 GB 為軟性上限。監看含其他專案在內的實際站大小；可用 `git ls-tree -rl origin/main | awk '$2 == "blob" { count++; bytes += $4 } END { print count, bytes }'` 作一致的 Git 檔案趨勢代理。若持續接近限制，先確認實際建置規模及歷史可信版本的全部依賴，再安排獨立保留方案。禁止靠重寫歷史刪掉回退資料。 [GitHub Pages 限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## 磁碟與備援事件處理

1. Mac 可用 15 GiB 以下提高追蹤頻率，10 GiB 以下先暫停新測試及重建工作，5 GiB 以下優先排除非正式產物或外部磁碟擴容。這是維運警戒，實際還需看 SQLite、WAL 與正常匯出峰值。
2. 先清除具明確來源且可重建的測試瀏覽器 profile、瀏覽器測試下載及部署測試暫存。確認目標不由活躍程序持有，逐個檢查。保護原生 DB/WAL、正式 Repository 與見證、私有樣本、`backup-pending`、spool、簽章密文、授權固定版 App 及回退 runtime。無法判定用途時保留。
3. 備援落後持續超過兩個正常備援週期且有已確認新版本時，查 `backup-pending`、`backup-confirmed.json` 與備援日誌的 `step`。部署失敗先排查 Git 狀態與 Pages 可用性，HTTPS 確認失敗先用相同 pin 完整讀回，正文已可讀而 Reaction 未確認時看 `reaction-confirm`／`degraded` 及下一次已讀回的 Reaction 序列。按既有退避讓程序自行追趕，保留原 pending。 [正式操作手冊](../public-platform/PRODUCTION.md)
4. 任一備援的版本低於 Reader 已接受的版本時，維持其防倒退要求。回退前端以相同 pin、資料集及可接受的協定版本選擇既有 Pages 部署；Funnel 作回退時也先核對 Origin 及可讀版本。備援回退只以留存的原 LaunchAgent plist 指回已驗收的舊 runtime，循 `launchctl bootout`／`bootstrap` 重載該單一角色；保持同一目錄、鎖、確認水位及 pending，再讀回驗簽。不要用舊 Git 備援覆蓋較新版本。
5. 遇到 Repository 與見證不一致，先保留現場、交易檔與見證。依[交易復原手冊](../native-v2/WITNESS-RECOVERY.md)核對成立條件；無充分證明時保留 fail-closed 並告警。KakaoTalk 未執行時沿用既有 watchdog 的受控重開。Mac 實體離線期間雲端繼續供應最後可信密文，Mac 恢復後以既有來源追趕。
