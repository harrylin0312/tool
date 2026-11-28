# KakaoTalk Reader V2 P3 快照發布原型

需要 Python 3.11+ 與 Node 22+，使用系統現有相依。命令從本目錄執行。使用已初始化的隔離 P2 旁路資料庫，請以絕對路徑指定 `REPO`、尚未存在的私人 `WORK` 及 `DEST` 目錄、位於私人目錄的測試 `KEY` 路徑。正式服務資料及 Git 工作樹應與這些路徑分開。若旁路資料庫使用外部見證，以 `--witness` 指定既有見證。init 回報公開資料集代號。

```sh
(umask 077 && set -C && node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))" > "$KEY")
python3 cli.py init --work "$WORK" --dest "$DEST" --repo "$REPO"
python3 cli.py status --work "$WORK" < "$KEY"
python3 cli.py checkpoint --work "$WORK" --dry-run < "$KEY"
python3 cli.py checkpoint --work "$WORK" < "$KEY"
python3 cli.py delta --work "$WORK" < "$KEY"
python3 cli.py publish --work "$WORK" --trigger manual < "$KEY"
python3 cli.py verify --work "$WORK" < "$KEY"
python3 cli.py rebuild --work "$WORK" --output "$PRIVATE_EXPORT" < "$KEY"
```

`publish` 預設遵循自動政策。`--trigger manual` 或 `--trigger shutdown` 立即嘗試待更新資料。`checkpoint` 與 `delta` 手動生成對應版本，`delta` 遇到需要新完整基準時安全拒絕，改用 `publish` 會自動切換。無變更時不發布。`status` 顯示最近成功版本及待發布狀態。每個發布命令可使用 `--dry-run` 在記憶體生成並核對版本。`rebuild` 產生 0600 的明文投影，只允許寫出至發布目錄外的新檔。避免存入 Git、共享資料夾或 HTTP 文件根目錄。

以 `init --policy PATH` 讀取 JSON 配置。可用欄位為 `intervalMinutes`、`minimumMinutes`、`messageThreshold`、`blockBytes`、`maxDeltas`、`maxDeltaBytes`。數值均為正整數。自動間隔單位為分鐘，大小門檻為位元組。保留私人 WORK，特別是已驗證版本及待發布狀態。若更新中斷，重跑發布命令。若 P2 已還原，發布器會取消尚未曝光的舊 pending，或保留已曝光 revision，再續發新世代 Checkpoint。若回報恢復未完成，檢查 P2 見證及目的地後重試。請勿手動清除 pending 或覆蓋 Manifest。 [恢復與鎖定規則](../docs/architecture/PUBLISHING-POLICY.md)

## 瀏覽器驗證

將 `verify.html`、`verify.mjs`、`protocol.mjs` 複製到**隔離合成**目的地根目錄。以 loopback HTTP 供應該目錄。從可信的瀏覽器開啟其 `verify.html?dataset=<代號>#<測試金鑰>`，點選驗證。頁面只顯示版本、水位、物件數及故障狀態。如果在頁面未重新整理期間缺少新區塊，仍顯示原已驗證版本。

```sh
node --test tests/p3.test.mjs
KAKAO_TEST_CHROME=/path/to/chrome node --test tests/p3.test.mjs
node tests/benchmark.mjs
```

指定 Chrome 路徑會啟用獨立瀏覽器設定與 loopback 的實際 Web Crypto 測試。P2 測試仍從 [P2 本機操作](../native-v2/README.md) 重跑。 [快照協定](../docs/architecture/SNAPSHOT-PROTOCOL.md) · [加密設計](../docs/architecture/ENCRYPTION-DESIGN.md) · [發布政策](../docs/architecture/PUBLISHING-POLICY.md)
