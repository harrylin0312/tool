# Capture Lab Integration｜Mac 擷取 App

整合版名稱為 **KakaoTalk Capture Lab Integration**，bundle ID 為 `local.kakaotalkreader.capturelab.integration`，固定安裝位置為 `~/Library/Application Support/KakaoTalkReaderV2/CaptureLabIntegration/KakaoTalk Capture Lab Integration.app`。舊實驗版使用另一個身分，留作回退。

## 建置與實機狀態

在本目錄以 `sh build.sh` 指定尚不存在的絕對 App 路徑，再以 `codesign --verify --strict` 驗簽。隔離測試預設使用 ad hoc 簽署。正式換版時在 Mac 登入鑰匙圈可用的環境下，以 `KAKAO_CAPTURE_SIGN_IDENTITY` 指定原正式 App 的 Apple Development 憑證，再核對 Team ID、指定要求與來源唯讀探測。App 透過 `/opt/homebrew/bin/python3` 執行既有擷取 worker。可用 `--probe` 唯讀探測、`--once` 單次擷取、`--run` 背景輪詢或 `--menu` 開啟選單模式，各入口接受隔離根目錄。

使用者已親自為目前固定安裝的整合版開啟完全磁碟取用。該版本通過真實背景擷取、程序重啟、P2 配對見證、Apple 翻譯、P3 簽署加密與 Reader 即時更新。登入項目已核對到固定安裝路徑。含登入修正的最終候選已通過建置、驗簽、登入設定檢查和 Live 回歸。正式更新後的來源授權、Menu Bar 實際點擊與正常登入自啟動仍待實機確認。[實機驗收紀錄](INTEGRATION-ACCEPTANCE.md)

## 登入啟動設定與回退

無參數啟動時，整合版只讀取下列目錄內的 `login-profile`。檔案內容是經核准的隔離子目錄名稱，例如 `real-acceptance`。設定檔須由目前使用者持有且權限為 0600。子目錄須保有 0700、`.capture-lab`、`.menu-enabled`、配對的 repository／witness、來源金鑰與擷取設定。路徑及連結會驗證。缺少設定時 App 會停止，沒有合成設定備用選項。

在隔離候選完成備份且已停止所有指向該庫的擷取程序後，可安裝設定：

```sh
capture_base="$HOME/Library/Application Support/KakaoTalkReaderV2/CaptureLabIntegration"
profile=real-acceptance
test -f "$capture_base/$profile/.capture-lab" &&
test -f "$capture_base/$profile/settings.json" &&
(
    set -eu
    umask 077
    touch "$capture_base/$profile/.menu-enabled"
    pending=$(mktemp "$capture_base/.login-profile.XXXXXX")
    trap 'rm -f "$pending"' EXIT
    printf '%s\n' "$profile" > "$pending"
    mv -f "$pending" "$capture_base/login-profile"
)
```

首次安裝或更新請先在暫存位置建置與驗簽，保存固定位置的前一版 App 與完整隔離運行目錄，再安排以同一路徑、同 bundle ID 更新。ad hoc 重建後須重跑同一 App 的 `--probe`，若 macOS 拒絕，由使用者在系統設定核對該 App 的完全磁碟取用。先手動驗證無參數啟動指向預期隔離記錄，再由使用者在原本的登入項目設定核對開關。

## 登入與常駐分工

- **Capture App** 由使用者核准的 SMAppService 登入項目啟動，按 `login-profile` 使用指定隔離庫。App 是該庫唯一的來源擷取者。
- **Live Service** 由既有 LaunchAgent 獨立啟動及恢復，保留 `worker.py serve` 入口與既有 `manage.mjs install/start/status` 管理方式。Live 設定與 App 使用同一組 repository／witness，設 `externalCapture=true`，移除 Live 的 `capture` 設定。翻譯、簽署發布及 SSE 由 Live 負責。[既有 Live 常駐流程](../LIVE-MVP-IMPLEMENTATION.md)
- **部署驗收** 等使用者下次正常登入，再分別核對兩個程序都起來。確認 App 的擷取時間前進、Live 回報 `serviceOnline` 與 `sourceCaptureReady`，並以新訊息核對可信發布版本與 Reader SSE 更新。單獨顯示服務在線不足以確認整條鏈路恢復。

回退時先停整合版與隔離 Live，將 `login-profile` 改名保留以停用新的預設入口，並在 Menu Bar 或系統設定關閉登入項目。恢復已驗證的前一版 App 和原前景擷取入口前，確認新程序已停止。需要回復資料時，一起還原前景方案的 repository 與 witness，並驗證發布狀態。若卸載，再由使用者撤銷該 App 權限。保留舊版的授權與登入設定供需要時復原。

合併範圍限於 Capture App、登入 profile、安裝回退文件，以及 Live 外部擷取者和本機健康資訊。P2、P3、P4 和公開跨來源傳輸另維持各自的審查範圍。
