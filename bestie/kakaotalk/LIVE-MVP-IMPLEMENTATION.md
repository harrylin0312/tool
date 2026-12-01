# KakaoTalk Reader V2 即時版

產品固定於 `1a57789024b6b97116fb98e490fe865a83054c06`。由 `a226c53` 建立，包含 `76873ce` 日期修正。開發分支為 `dev/kakaotalk-native-v2-live`。本輪驗收使用隔離合成資料。

## 資料流程

1. Mac 上單一服務每 2 秒嘗試擷取。沿用 P2 來源綁定與收據、穩定來源副本、唯讀 SQLCipher、匯入及增量同步。初次匯入與日常同步都核對已授權的聊天室標題、chatId 和 linkId。預設尾端重疊 100 則，每小時做完整對帳。遇到來源暫時不可讀、檔案置換或房間識別不符，保留水位並重試，來源換檔要由操作者明確重新綁定與對帳。
2. 工作程序先提交原文，再把韓文待譯工作交給獨立 Python 程序。由訊息穩定 ID、原文輸入版本和 `zh-Hant` 去重。翻譯可分開退避重試，寫回前檢查當前輸入版本及既有譯文，並透過 `Repository.translate` 再驗證版本。前台保留原文、暱稱、引用，以及既有有效翻譯。
3. P3 以現有發布器產生 Checkpoint 或 Delta，管理唯一的跨世代 revision。原文與譯文可分別形成版本。即時路徑使用 P3 明確觸發模式，事件世代與水位未變便略過。Live adapter 封裝 P4 到達事件索引及獨立簽章，完整讀回驗證後以原子換檔切換 Live head，再發 SSE。私有 staging、P3 pending、Live head 與不可變檔案同時保留供重啟續行。
4. Reader 收到 SSE 後重新抓取 Manifest，驗證簽章、索引、P3 版本鏈及密文完整性再切換。連線中斷、回到前景與瀏覽器重新上線都會補抓。SSE 不可用時每 3 秒檢查，有 SSE 時每 30 秒額外核對。SSE 只送固定的通知字串。未合併的鏈沿用本機已驗證區塊，只下載缺少的區塊。背景、收藏、搜尋、日期、引用、討論串及未讀沿用 P4 Reader。
5. GitHub Pages 備援複製已簽署的 Live 版本位元組，與 Live 共用 revision、generation 和 Reader 快取水位。只有備援採預設 15／30 分鐘及 100 則門檻，從實際 HTTPS 驗證完整版本後才移動備援確認水位。Mac 離線時，同一 Reader origin 可使用已快取的網頁和已驗證密文。設定 Pages 備援後，可在網路可達時查找不低於可信水位的完整備援。

擷取使用 P2 的一致性副本。來源若是多房間共用的加密 SQLite，暫存副本在物理上會含整份主檔及 WAL 密文。Live 只查詢核准房間的內容，並將限定房間寫入旁路。正式授權需涵蓋這個暫存方式。暫存放在 0700 私有服務目錄，正常結束即移除，異常結束由下一次取得擷取鎖的工作清理。

## 啟動與管理

需 Node 24、Python 3.11 以上、OpenSSL。原生路徑另需已核准的 SQLCipher 動態庫。從 `bestie/kakaotalk` 執行，`STATE` 是 Git 外尚不存在的絕對路徑，`PLAN` 是 Git 外的私人 JSON 設定。初始化先使用已建立的 P2 Repository。合成驗收可用 `python3 snapshot-v2/tests/fixture.py "$REPO" initial 5` 建立獨立旁路，設定只需 `repo`，可先試閱及管理服務。

```sh
node live-v2/manage.mjs init "$STATE" "$PLAN"
node live-v2/manage.mjs once "$STATE"
node live-v2/manage.mjs run "$STATE"
```

`once` 執行一輪擷取、發布及最多一項翻譯，首次產生可信起始版；`run` 以前景模式持續運作，按 Control-C 停止。預設服務只監聽 `127.0.0.1:8443`，使用初始化時分開生成的 TLS 憑證和 HTTP Basic 隨機存取密碼。預設自簽 TLS 僅供本機測試，正式使用採 iPhone 信任的憑證。健康路徑是同一 HTTPS origin 的 `/health`，會回傳 revision 及擷取、發布、翻譯狀態。Reader 以外的原生檔、Repository、見證檔與管理命令都留在本機。

```sh
node live-v2/manage.mjs url "$STATE"
node live-v2/manage.mjs sync "$STATE"
```

`url` 會產生可開啟的完整網址。預設入口為 `https://localhost:8443/reader-v2/`。正式網址由設定中的 `readerOrigin` 帶入私人 HTTPS 主機名稱。完整網址含解鎖材料，應按密碼管理。首次開啟時的 HTTP Basic 使用者為 `reader`，密碼放在獨立的 `access.key`，可用裝置密碼管理工具保存。`sync` 請現有程序儘快擷取，服務停止時用 `once` 單輪執行。

取得常駐授權後，依序操作下列命令。初始化和前景試跑完成後，關閉前景程序再啟動 LaunchAgent。

```sh
node live-v2/manage.mjs install "$STATE"
node live-v2/manage.mjs start "$STATE"
node live-v2/manage.mjs status "$STATE"
node live-v2/manage.mjs restart "$STATE"
node live-v2/manage.mjs stop "$STATE"
tail -n 30 "$STATE/service.log"
```

`install` 產生使用者的 LaunchAgent plist，`start` 載入並執行。程序意外退出時由 launchd 重啟，Mac 睡眠期間不執行，喚醒後下一輪依原游標與重疊區補抓。日誌包括階段、毫秒、計數、revision、水位及狀態類別。遇到 `capture: retry` 可在本機檢查 P2 status、檔案存取權及綁定身分。啟動失敗時另查看 `service.error.log`。

### 正式來源及本機翻譯設定

取得正式來源授權後，在 P2 使用 `bind-source` 綁定經確認的檔案及來源世代。設定如下，路徑一律用私有絕對路徑。正式來源解鎖檔與既有旁路見證檔分開管理。已有可信旁路可沿用其資料和翻譯。[P2 來源操作](native-v2/README.md)

```json
{
  "repo": "/private/path/chat.sqlite",
  "witness": "/private/path/chat.witness",
  "captureSeconds": 2,
  "port": 8443,
  "capture": {
    "database": "/private/path/native.sqlite",
    "room": "<已核准的聊天室名稱>",
    "expectedChatId": "<已核准的十進位 chatId>",
    "expectedLinkId": "<已核准的十進位 linkId>",
    "generation": "local-1",
    "sqlcipher": "/private/path/libsqlcipher.dylib",
    "keyFile": "/private/path/native.key",
    "overlap": 100,
    "reconcileSeconds": 3600
  },
  "translator": ["/private/path/apple-translate"]
}
```

Apple 裝置端翻譯已在這台 Mac 確認韓文與繁體中文語言資源可用。先將 adapter 編譯到 Git 外，下列 `--status` 應回傳 `installed`。參數陣列也可指定其他已審核的本機命令，介面為 stdin 單則正文、stdout 譯文。LM Studio 已安裝，測試當時沒有本機伺服器運行。附帶的 `local-model.py` 只呼叫 `127.0.0.1:1234`，需另選本機模型並驗證其品質、延遲及不外送內容。正式推薦先試驗 Apple adapter。[Apple TranslationSession](https://developer.apple.com/documentation/translation/translationsession)

```sh
swiftc -parse-as-library live-v2/AppleTranslate.swift -o /private/path/apple-translate
/private/path/apple-translate --status
```

Apple adapter 把「정유지」譯為「鄭有智」，有明確稱呼的「유지 언니」「유지님」等譯為「有智」，通用詞義交給原翻譯引擎。韓文 `유` 加任意正數個 `디`，以及相應的羅馬拼寫，均儲存為 `yu` 加同次數的 `di`。Reader 的「使用中文暱稱」預設開啟，在本機以相同重複次數顯示「雨滴」「雨滴滴」等暱稱，並以目前顯示內容複製。這項設定保存在訪客裝置。以 `node live-v2/tests/terminology.mjs /private/path/apple-translate` 驗證已編譯的 Apple adapter。四句合成語料足以驗證韓文到繁體中文可運作，口語、人名歧義及專案語境仍須以授權樣本檢查。外部翻譯得另行批准。

### iPhone 與備援操作

若已有受管私人 HTTPS，優先沿用其固定主機名稱與裝置存取規則，將已驗證的 loopback HTTPS 接為上游。設定 `readerOrigin`，並可在初始化時用 `tlsKey` 和 `tlsCertificate` 指定 TLS 憑證材料。iPhone 第一次使用可信渠道收到完整連結和獨立服務密碼，日常從同一網址開啟。

- **Tailscale Serve** 適合 Mac 與 iPhone 都加入私人 tailnet 的情況。可使用 tailnet DNS 名稱及 HTTPS，限制可讀裝置，並核對反向代理與上游 TLS。此路徑選用私人 Serve。[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)
- **Cloudflare Tunnel 搭配 Access** 可提供固定網域與身分規則，瀏覽器可依 Access 工作階段存取。需配置上游驗證、確認 SSE 可持續且不緩衝，並考量代理終止 TLS、外部供應商與登入到期。這台 Mac 有 `cloudflared` 執行檔，尚未建立 Tunnel。[Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) · [HTTPS 上游](https://developers.cloudflare.com/tunnel/troubleshooting/https-origins/)

核准備援後，設定 `backupURL` 為已允許 Reader origin 跨來源讀取的固定 HTTPS 資料目錄，且以斜線結尾。以下作業應由同一操作者依序執行，完成當前版本讀回後才選下一次備援。相同版本在兩個目的地使用完全相同的封套、索引、簽章及區塊。

```sh
node live-v2/manage.mjs backup-export "$STATE" "$NEW_STAGING_DIR"
# 取得正式發布授權後才把候選目錄以單一限定路徑部署。
node live-v2/manage.mjs backup-confirm "$STATE" "$APPROVED_BACKUP_URL"
```

備援目錄輸出僅有 `manifest.json`、`blocks/`、`events/`、`signatures/`。操作者須讓已發布且仍可能被快取的不可變路徑保留可取用。GitHub Pages 單獨上線不會恢復從未成功載入過的私人網頁外殼，離線啟動依賴曾在同一 origin 安裝的 Service Worker。資料已在本機驗證時，過舊的備援版本不會降低水位。

## 認證、故障與限制

- P4-C 使用 ECDSA P-256／SHA-256，Node 以標準加密函式庫輸出固定 64 bytes IEEE P1363 簽章，瀏覽器以 Web Crypto 驗證。簽署 UTF-8 JSON 陣列，包含固定用途、簽章規格版本、dataset、generation、revision、事件水位、原始 P3 Manifest 封套的 SHA-256 及事件索引密文的 SHA-256。P3 區塊的描述及 SHA-256 受該封套約束。
- 初始化把第一份完整版本的摘要、世代、revision、水位、世代鏈及公鑰寫入 `trust.json`。管理端產生的解鎖連結含此設定的獨立指紋，Reader 比對後才使用 SPKI 公鑰。須從可信渠道發送連結。P3 解鎖材料與信任指紋都在 fragment。私鑰、讀者解鎖金鑰、服務密碼、TLS 私鑰及 GitHub 部署憑證分開存放。備援不需要持有發布私鑰。
- 已驗證的快取約束 revision 及世代鏈；不同世代要有正確祖先及 Checkpoint。首次訪問或儲存被清除後，下界回到可信連結所包含的起始版本。伺服器仍可隱藏較新版本或重播起始版本以後的有效舊版。Reader 程式與 Service Worker 本身必須由可信 origin 交付，能替換執行程式碼的一方也能讀取 fragment 或已解密資料。公開 Pages 的加密快照仍會暴露發布時間、水位、大小等中繼資料，密文可能保存在 Git 歷史或 CDN。
- Live 的完整索引沿用 P4 8 MiB 上限，瀏覽器快取沿用 P4 64 MiB 密文上限。P3 週期性合併為新 Checkpoint，合併時 Reader 需下載新 Checkpoint。Live 保留已發出的不可變區塊，未啟用清理。正式長期運行前需量測實際資料規模並監看用量。初版採穩定複製，實際 App 持續寫入時的成功率取決於來源檔案與 WAL 活躍情形。

## 驗收結果

- 原生合成 SQLCipher 來源到 Reader 的完整流程在 Chromium 及 Playwright WebKit 通過。包含排除未授權房間、拒絕並行服務、初版自動載入、翻譯失敗不擋原文、補譯在同一則上更新、第二批不重複、離線期間兩則補抓、程序重啟、索引暫缺保留畫面、SSE 禁用後輪詢、自動更新只下載缺的 Delta，以及來源換檔後停止擷取。Chromium 另外驗證 Service Worker 離線重開。
- Live 驗證測試證實只有 Reader 金鑰無法偽造發布簽章，並涵蓋錯誤資料集、錯誤發布者、Manifest／索引／區塊竄改、缺件、過舊備援、跨世代分叉、正確世代轉換、快取重開及發布中斷恢復。套件共 36 項通過。P2 含實際 SQLCipher 的 52 項全數通過。現有 Chromium Reader 的 10 項功能回歸通過，包含手機收藏手勢、跨來源、離線快取、版本回退與 IndexedDB 修復。
- 使用 loopback HTTPS 模擬 Pages，已核對備援快照逐位元組相符、HTTPS 回讀驗證、同版本略過及最短發布間隔。Apple 裝置端翻譯的四則合成樣本用時 0.72 至 3.28 秒，另以 SQLCipher → P2 → Apple 翻譯 → 簽署版本的單輪測試驗證「有智」譯文寫回同一則，翻譯工作 2.20 秒，簽署版本的事件水位與 P2 一致。
- 原生 Safari 27.0 開啟本機合成檔，通過實際 P3 區塊解密與重建、P-256 簽章及索引驗證，且拒絕竄改索引。原生 WebDriver 未啟用。完整即時驗收使用 Playwright WebKit，原生 Safari 私人 HTTPS 與 iPhone 裝置仍待驗收。

| 階段 | Chromium | WebKit |
| --- | ---: | ---: |
| 開啟至第一版可見 | 214 ms | 525 ms |
| 原生 SQLCipher 提交至原文可見 | 966 ms | 949 ms |
| 測試翻譯 adapter 恢復至譯文可見，包含退避 | 3,304 ms | 2,805 ms |
| 停用 SSE 時提交至譯文可見 | 3,408 ms | 2,930 ms |
| 擷取一致副本 | 2–11 ms | 2–6 ms |
| P2 同步及提交 | 18–34 ms | 18–49 ms |
| 成功測試翻譯工作 | 728–776 ms | 736–762 ms |
| P3 加密、認證及原子曝光，含水位檢查 | 232–497 ms | 202–454 ms |
| SSE 寫入服務端佇列 | <1 ms | <1 ms |
| Reader 下載封套、認證材料及缺少的區塊 | 5–26 ms | 4–40 ms |
| Reader 驗證及重建 | 2–6 ms | 3–18 ms |
| Reader 聊天畫面更新 | 1–4 ms | 0–7 ms |

上述是單次固定產品驗收的合成資料量測，擷取間隔設為 0.45 秒。另用約 2,500 則合成訊息測得初始 Checkpoint 約 405 ms，下一次小 Delta 發布約 337 ms。保留原 P3 發布器，閒置時以輕量 P2 水位檢查略過。正式原文 5 秒與譯文 15 秒仍是工程目標，需在實際 App、私人 HTTPS、iPhone 及翻譯引擎一起運行時測量。

重現時設定 `KAKAO_TEST_SQLCIPHER`、`KAKAO_TEST_SQLCIPHER_CLI`、`PLAYWRIGHT_MODULE`、`CHROME`，必要時為測試 SQLCipher 動態庫設定 `DYLD_LIBRARY_PATH`。以下測試只需本機測試資料及 loopback HTTPS。

```sh
KAKAO_TEST_CHROME="$CHROME" node --test live-v2/tests/*.test.mjs reader-v2/tests/*.test.mjs snapshot-v2/tests/p3.test.mjs
(cd native-v2 && python3 -m unittest discover -s tests)
node live-v2/tests/browser.mjs chromium
node live-v2/tests/browser.mjs webkit
node reader-v2/tests/browser.mjs chromium
```

## 真實資料接入

仍待使用者確認及批准指定房間和來源檔讀取、LaunchAgent 安裝、私人 HTTPS 入口與權限，以及首次正式發布。接入順序為確認 App/房間身分與旁路來源綁定，先在 Mac 用核准的測試訊息驗證原文及翻譯，依授權裝上常駐與私人 HTTPS，以 iPhone Safari 從新連線讀取，再驗收兩批真實新訊息、斷線補抓、App 重開、Mac 睡眠喚醒及錯誤保留。GitHub 備援須另確認目的地、密文中繼資料可見性與部署授權。合成資料、正式私人資料與任何部署憑證均未推送。
