# KakaoTalk Reader V2 P3.1 第二輪獨立 QA

台灣時間 2026-11-28。分支 `dev/kakaotalk-native-v2-p3`，候選 `0204ae83ff40c9a94e6de319efa6629e7ae95607`，第一輪 QA `75cb2bb02ea69835806db899c2be7449820cd6f0`。

**P3-01 修正有效。建議凍結 P3 快照契約並進入 P4。** 本輪受協調的隔離本機目的地範圍內未發現新阻斷問題。

## 正式回歸

核對第一輪報告、P3.1 修正文件、最新版發布政策、publisher.mjs、p2.py、cli.py 及測試差異。相對第一輪 QA，P2 核心、protocol.mjs 及正式網頁均無差異。

Linux x86_64、Python 3.12.14、Node.js 24.22.3。使用官方 SQLCipher v4.12.0 原始碼建置的 CLI 與共享函式庫，版本查詢回報 4.12.0 community。Chromium 為 HeadlessChrome 158.0.8127.0，以 loopback HTTP 實際執行 Web Crypto。

- P2 `python3 -m unittest discover -s tests -v`，**52／52**，1.190 秒，兩項 SQLCipher 測試實際執行。
- P3 `node --test tests/p3.test.mjs`，**21／21**，7.654 秒，零跳過。原 13 項全保留，新增 8 項，其中一個參數化區塊註冊兩個案例。
- Checkpoint／Delta、加密完整性、世代轉換、版本防倒退及自適應排程均通過。另用實際 Chromium 補測 404、舊 Manifest、損毀區塊與錯誤金鑰。更新失敗保留上一個可見版本，缺塊或損毀排除後才更新。

## P3-01 獨立複驗

使用隔離 P2 Repository 及正式 `Repository.restore`。以目的地 commit 邊界注入失敗，分別在 Manifest 可見前與可見後停下。讀取公開 head 的原始位元組及解密投影，比對當前 P2 完整快照。每次成功恢復皆為新世代 Checkpoint，公開欄位及水位一致。

| 情境 | 預期及實測 |
| --- | --- |
| 有 verified，舊 pending 未曝光 | 舊 Manifest 不應首次公開。實測只進行一次公開換檔，換入當前世代 rev 2，內容不同於舊 pending。 |
| 有 verified，舊 pending 已曝光 | 應保留已曝光 rev 2，並於同次發布接續新世代 rev 3。實測一致。 |
| 已曝光後續發再失敗，且再還原 | 實測命令回報 Generation recovery incomplete，verified 保留已曝光 rev 2。再次還原後重試直接發布最新世代 rev 3，已曝光 revision 未被重用。 |
| 首次發布，無 verified | 舊 pending 若未曝光，當前世代使用 rev 1；已曝光則保留 rev 1，新世代使用 rev 2。兩種情形均通過。 |
| verified 等於 pending | 以當前 head 建立殘留 pending，重試清理 pending，revision 與公開內容保持相同。 |
| P2 不可信或無法讀取 | 缺失及損毀見證均拒絕。檢查公開 head 與 pending 原始位元組，兩者不變。 |
| 目的地 head 不符合 known state | 實測拒絕，恢復為原本 head 後可重試。 |
| status、verify、rebuild、dry-run | 對有 pending 的不同狀態執行並逐位元組核對 head、pending。全部保持原狀。首發尚無公開版時 verify／rebuild 回報無可驗證發布。 |

本機未曝光僅指原子公開 Manifest 從未指向該版本。試驗中該候選的密文區塊已先寫入並可能留存。正式 Pages／CDN 必須另定義曝光與恢復規則。

## 跨程序與鎖生命週期

- **還原先完成。** 用真正 P2 restore 在發布讀取資料之後、受保護的 Manifest 操作之前切換世代。實測舊候選被拒絕，公開 head 不變，pending 保留，重跑成功發布新世代。
- **發布先取得見證鎖。** 用實際 CLI 啟動 Python 換檔子程序，在原子換檔入口以測試掛鉤暫停。此時另一程序呼叫正式 restore 收到見證忙碌，公開 Manifest 尚未變動。
- **Node 異常終止。** 在上述 Python 子程序還在臨界區時，以 SIGKILL 終止已執行 cli.mjs 的 Node。分別從外部對工作區鎖及目的地鎖嘗試獨占，兩者都確認仍被占用，競爭 CLI 同樣被拒絕。解除掛鉤後 Python 完成換檔，後續 CLI 可取得鎖、認領同一 rev 1、清理 pending。外部測試掛鉤未變更候選程式。
- **換檔後、verified 更新前再次還原。** 在 Python 完成換檔返還後立刻執行正式 restore。若此時中斷，下一次發布認領已曝光版本再接續當前世代。若 Node 正常完成，回報的是已曝光的版次，下一輪自動發布會立即以新世代 Checkpoint 前進，不等待 15／30 分鐘。兩種情形都已驗證。發布成功回報的世代表示本次已曝光快照；後續 P2 restore 可使來源再往前。
- **程式核對。** CLI 先取得工作區、再取得目的地鎖並繼承給執行換檔的子程序。子程序在 P2 Repository 受控讀取交易內驗證世代與 head，持見證鎖跨越原子換檔及父目錄同步。在遵守這組鎖的流程中，未發現未保護的公開換檔窗口。

## 後續範圍

非對稱發布簽章、持久化快取、正式 Pages adapter、Safari 實機與低記憶體最佳化留待後續。未用正式金鑰或原始 KakaoTalk 資料，未測真實斷電、非協調操作者直接改寫、可信狀態同時回退或全球 CDN 曝光。
