# Capture Lab｜專用 Mac 擷取 App 實驗

唯一識別為 KakaoTalk Capture Lab（local.kakaotalkreader.capturelab），本機 Swift arm64 App bundle，使用 ad hoc 簽署。此簽署只供本機可行性驗證，重編後不假定原 TCC 同意沿用。App 本身讀取一個來源位元組，或包裝既有 live-v2/worker.py capture。沒有修改 P2、P3、P4 或 Live 工作者。測試環境 0700、有專用標記、Repo／見證／來源連線材料在同一隔離目錄，包裝器拒絕指向外部的相應路徑。

## 建置與使用

由本目錄使用 sh build.sh 指定不存在的絕對 App 路徑。簽署後可用 codesign --verify --strict 核對。Homebrew Python 路徑依本次固定測試環境設為 /opt/homebrew/bin/python3。可用 --probe、--once 或 --run 指定隔離根目錄。--run 每五秒呼叫原版 worker，原版 capture lock 防止遵循同一鎖的工作程序同時擷取。產生日誌只記成功／失敗類別。隔離 Live 要與這個 App 共用實驗旁路時，Live 設定須移除 capture，讓 App 成為該庫的唯一擷取寫入者。本實驗保留翻譯、發布和對外入口關閉。

## 權限與上線門檻

測試 Mac 為 macOS 27.0。真實來源只在使用者確認後由 LaunchServices 以專用 bundle 啟動，先驗證 --probe 是否觸發正確的跨容器同意，再核對 Python worker 的權限歸屬及 P2 收據。Apple 說明前景的跨 App 容器同意可能隨 App 結束而重設。細分授權自 27.3 起僅適用部分 App。若只出現廣泛整碟授權，先停止；本輪沒有申請該權限，也不修改通用執行環境權限。[Apple 跨容器同意](https://developer.apple.com/videos/play/wwdc2023/10053/) · [Apple 權限控制](https://support.apple.com/en-us/149699)

將來若要登入持久化，先驗證受支援的 SMAppService 與 App 身分，以及使用者的登入項目核准。可去「系統設定 → 一般 → 登入項目與延伸功能」停用。原型只能讀取 SMAppService 狀態；尚未註冊正式登入項目。暫時 launchd bootstrap 的重啟測試只用合成來源。[Apple SMAppService](https://developer.apple.com/documentation/servicemanagement/smappservice)

## 已驗與待驗

- 簽署與 bundle 身分：codesign 核對通過。
- 合成來源：前景、背景輪詢、只匯入指定房間、P2 verify 通過。後續出現一則合成新訊息，仍正常匯入。
- 合成 launchd：使用實驗專用 label 暫載，確認首次擷取、程序 PID 變更後繼續擷取，bootout 後確認工作已卸載。
- 回退：保存已驗證 bef2763、現行設定、依賴版本、來源資料、配對資料庫／見證及簽署發布狀態。另從備份副本以原既有 Live manage once 入口成功擷取並驗證。已停測試程序，已卸載臨時 job，並演練在測試路徑移除獨立簽署 bundle。既有 R3 與正式庫保持原狀。
- 真實來源等待使用者同意前景唯讀探針。真實背景權限、重啟後持續擷取、登入自啟動及實際授權撤銷尚待驗。測試沒有啟用公開入口。三小時以本輪最小實驗為預算上限；涉及權限未核准時停止向真實來源推進，不增加 UI。

## 停止與卸載

直接測試以 SIGTERM 或活動監視器停止該實驗 App。若有實驗 agent，只以自己的 label 做 bootout，確認程序不存在。若日後已註冊登入，先在登入項目關閉；再在「系統設定 → 隱私權與安全性」移除對該專用 App 的授權項目（若存在），並退出 App。把獨立 App 移到垃圾桶前，先保留需要的實驗證據。保留帶見證的舊旁路、設定及金鑰，不搬用這次實驗資料到正式目錄。用原本 Live 的本機前景入口還原服務。撤銷權限要在有授權的前提下，用相同 App 重做唯讀探針確認存取不再有效。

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

首次安裝或更新請先在暫存位置建置與驗簽，保存固定位置的前一版 App 與完整隔離運行目錄，再安排以同一路徑、同 bundle ID 更新。ad hoc 重建後須重跑同一 App 的 `--probe`，若 macOS 拒絕，由使用者在系統設定核對該 App 的完全磁碟取用。先手動驗證無參數啟動指向預期隔離記錄，再由使用者在原本的登入項目設定核對開關。登入只啟動 App 擷取，隔離 Live 依既有 `worker.py serve` 入口及 `externalCapture=true` 設定運行。

回退時先停整合版與隔離 Live，將 `login-profile` 改名保留以停用新的預設入口，並在 Menu Bar 或系統設定關閉登入項目。恢復已驗證的前一版 App 和原前景擷取入口前，確認新程序已停止。需要回復資料時，一起還原前景方案的 repository 與 witness，並驗證發布狀態。若卸載，再由使用者撤銷該 App 權限。保留舊版的授權與登入設定供需要時復原。

合併範圍限於 Capture App、登入 profile、安裝回退文件，以及 Live 外部擷取者和本機健康資訊。P2、P3、P4 和公開跨來源傳輸另維持各自的審查範圍。
