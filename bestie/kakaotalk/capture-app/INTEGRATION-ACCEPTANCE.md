# Capture Lab 整合候選與實機證據

## 舊版 App 實機背景驗收

實驗基準 255012b，舊 App bundle ID 為 local.kakaotalkreader.capturelab。2026-11-30 台灣時間 22:56–22:57，以隔離 LaunchAgent 背景讀取真實 KakaoTalk 來源。強制重啟後 PID 更換並再次回報擷取成功。停止時有 4,082 筆，停機期間來源增加 1 筆，重啟後以原生 ID 核對 1／1，隔離庫共 4,083 筆且重複 ID 為 0。後續三輪週期擷取均成功。已卸載 LaunchAgent、P2 驗證及資料庫／見證回退備份雜湊通過。此段證據只適用於舊版已核准 App 身分。

## 整合候選

整合版 App 身分 local.kakaotalkreader.capturelab.integration，與舊版分開。安裝於私人 Application Support 的 CaptureLabIntegration；目前只有合成來源。不可將舊版權限視為已移轉到這個新簽署 bundle。

App 呼叫既有 P2 capture worker。Live 設定採 externalCapture=true 與同一組隔離 repo／witness，由既有發布者持續讀水位。Live 配置不得同時提供 capture 設定，App 持有專屬鎖，原 P2 擷取也保留自己的鎖與見證。Menu Bar 每五秒讀取 live-state/local-health.json，其欄位由既有 Live 健康模型提供；超過 10 秒未更新時顯示為未確認在線。來源就緒代表可信擷取時間在 30 秒內。備援顯示現行配置狀態，不表示已完成部署。Menu Bar 可暫停、續行、停止並結束，以及由使用者操作登入啟動。背景取得資料的邏輯仍走原 worker。

合成整合用實際 SQLCipher、P2、App 及本機 Live，拒絕同時啟動第二個 App 及雙擷取配置，新增資料後發布 revision 2，兩個原生 ID 各一筆，P2 見證完整性通過。未使用正式旁路、未公開任何 Reader 或資料。

## 安裝、更新與撤銷

1. 在獨立根目錄建置及驗簽 App。先使用合成資料設定 0700 隔離根目錄、配對 repo／witness、settings.json 和 .capture-lab。預設雙擊啟動另需 .menu-enabled。真實資料另行驗收新 App 身分。本機 ad hoc 簽署重建後應重驗權限。不要覆蓋前一版 App 與配對資料。
2. 在 Menu Bar 選「開啟登入啟動」。若出現待核准，選「在系統設定核准登入啟動」或到「系統設定 → 一般 → 登入項目與延伸功能」。先記錄核准狀態，於下一次使用者正常登入後確認 App 自啟動與擷取時間前進，再撤下測試項目。在此之前只能確認按鈕及 SMAppService 狀態查詢，尚不能宣告真實登入已驗證。
3. 更新前先關閉登入啟動，停止 App 和隔離 Live，驗證配對備份與簽署狀態。建置到新目錄，驗簽後用獨立測試配置驗證；不將舊同意假定可移轉。
4. 卸載先在 Menu Bar 關閉登入啟動、停止並結束。到系統設定確認登入項目與 App 自己的資料權限均已關閉，移出實驗 App，保留配對資料及備份供追查。用原已驗證 Live 前景入口對原運行目錄啟動。若測試撤銷，先記錄明確關閉的設定及 App 身分，再用同一版唯讀探針確認實際效果。切換「下載項目」與 KakaoTalk App 容器權限的行為並不等同。撤銷仍待使用者操作及複驗。
5. 不可讓原 Live capture 與新 App 指向同一隔離旁路同時擷取。回退先停止 App，然後用既有前景入口與原設定、Repo／見證配對。必要時走 P2 正式還原流程。發布者密鑰及最後可信快照保留在原運行目錄。

## 最小合併

Capture Lab、單一擷取者配置及本機健康欄位、Menu Bar 與安裝回退文件。無需改 P2、P3、Reader 藉由驗簽讀取的契約或正式資料庫。較早的跨來源公開傳輸實驗可獨立審查，並非 App 整合前置。
