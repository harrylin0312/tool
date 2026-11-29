# P4-B 整合與效能驗證

程式候選 `327413201ac2444a7d5ec83800d89a4127b0eb7a`。環境為 macOS 27.0 arm64、Node 24.3.0、Python 3.14.5、SQLCipher 官方 4.12.0、Playwright 1.65.1、Chrome 158.0.8127.37、Playwright WebKit 27.2。資料均為隔離合成資料，瀏覽器解密使用真實 Web Crypto，未使用私人聊天或解鎖金鑰。

| 套件 | 最終結果 |
| --- | --- |
| P2 | 52／52，含兩項使用官方 SQLCipher 的測試 |
| P3 | 21／21，含實際 Chromium |
| P4 Node | 5／5 子測試或測試檔。原 adapter 13 項斷言及原 cache 斷言全執行，另三項涵蓋真正 P2 投影、書籤歧義、同頁去重與新訊息判斷 |
| P4 Chromium | 10／10 群組，真實 IndexedDB、HTTPS CORS、Service Worker、Web Crypto、觸控長按及配額錯誤 |
| P4 Playwright WebKit | 8／8 群組，真實 IndexedDB、HTTPS CORS、Service Worker、Web Crypto。原生配額覆寫及實體長按未在 WebKit 測試 |

兩個 HTTPS Origin 的測試涵蓋同源和跨域讀取、拒絕無 CORS、正確與錯誤金鑰、竄改 Manifest 和 Block、回放、缺檔、損毀或缺失 IndexedDB 區塊、增量、世代切換、併發分頁、關頁中止、快取清除、網路中斷恢復、兩個來源都斷線後重新開啟，以及 Service Worker 安裝失敗與版本更新。已核對測試來源請求無金鑰或 Referer，IndexedDB 只有加密區塊、認證封套及摘要，Cache Storage 只有允許的殼層 URL，localStorage 不包含聊天正文或金鑰。錯誤金鑰未渲染內容。惡意 HTML 字串作純文字，未知類型未顯示原始 payload。

Chromium 以 CDP 套用實際儲存配額，確認 override 生效，等 IndexedDB 既有配額保留期屆滿後才更新。瀏覽器拒絕寫入時保留上一版，復原配額後可前進。Playwright WebKit 無等效配額覆寫，該引擎的真實容量耗盡為 **BLOCKED**。 [Chromium IndexedDB 配額保留實作](https://chromium.googlesource.com/chromium/src/+/1c9524c5d3627044b0cf0a0b679978e82b702279/content/browser/indexed_db/instance/bucket_context.h)

## 效能

Chrome 375 × 812，四個不同合成資料集，各新增一則作為 Delta，單次暖機後量測。時間單位 ms，容量單位 B。首次載入為導覽到已驗證可讀。驗證含區塊讀取及解密驗證。首次渲染為 UI 的程式內量測。搜尋及跳轉含 Playwright 互動和可見性等待。流量計資料 Origin 的實際回應本文，排除標頭、前端和圖片。快取為最新 manifest／區塊有效負載，排除 IndexedDB 內部空間。JS heap 峰值為約 25 ms 的最高取樣，不含瀏覽器整體 RSS、網路程序或 GPU。

| 合成訊息 | 載入 | 驗證 | 渲染 | 增量 | 搜尋 | 跳轉 | JS heap 取樣峰值 | 首次資料下載 | 增量資料下載 | 更新後快取 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 90.7 | 6.1 | 6.7 | 31.3 | 62.2 | 29.7 | 3,867,516 | 2,730 | 1,448 | 3,394 |
| 2,000 | 74.6 | 10.9 | 7.9 | 23.2 | 27.3 | 37.1 | 6,374,844 | 25,369 | 1,588 | 26,037 |
| 10,000 | 112.0 | 21.1 | 8.4 | 55.6 | 31.9 | 34.8 | 16,040,924 | 120,687 | 2,276 | 121,355 |
| 50,000 | 290.4 | 94.0 | 13.5 | 161.3 | 48.3 | 41.3 | 68,436,648 | 596,928 | 6,119 | 597,591 |

50,000 則 240 個訊息列上限及跨段搜尋、跳轉、更新後保留位置均通過。合成資料壓縮率與記憶體取樣不能外推至真實聊天室或實體手機。Safari 實體裝置、整體程序峰值及正式 Pages CORS 標頭仍未驗證。

## 重現

於 `bestie/kakaotalk` 執行。使用官方 SQLCipher 4.12.0 的動態庫與 CLI。macOS 臨時建置依動態庫安裝名稱需要配置 `DYLD_LIBRARY_PATH`。以下 Playwright 安裝指令可在 Git 之外的暫存目錄執行。

```sh
(cd native-v2 && KAKAO_TEST_SQLCIPHER="$SQLCIPHER_LIB" KAKAO_TEST_SQLCIPHER_CLI="$SQLCIPHER_CLI" python3 -m unittest discover -s tests -v)
KAKAO_TEST_CHROME="$CHROME" node --test snapshot-v2/tests/p3.test.mjs
node --test reader-v2/tests/*.test.mjs
# 在暫存目錄執行 npm install --no-save playwright@1.65.1
# 在同處執行 npx playwright install webkit
PLAYWRIGHT_MODULE="$PLAYWRIGHT_DIR/node_modules/playwright/index.mjs" CHROME="$CHROME" node reader-v2/tests/browser.mjs chromium
PLAYWRIGHT_MODULE="$PLAYWRIGHT_DIR/node_modules/playwright/index.mjs" node reader-v2/tests/browser.mjs webkit
PLAYWRIGHT_MODULE="$PLAYWRIGHT_DIR/node_modules/playwright/index.mjs" CHROME="$CHROME" node reader-v2/tests/browser.mjs chromium --benchmark
```

瀏覽器腳本自行產生臨時 TLS 材料與不同 HTTPS 連接埠。需允許本機迴路網路。測試的 TLS 憑證豁免只用於隔離的瀏覽器程序。測試內容由 P3 加密，區塊及金鑰均未提交。
