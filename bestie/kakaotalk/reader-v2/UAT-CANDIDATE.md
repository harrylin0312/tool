# Reader 前端 UAT 候選

候選以正式 Reader `c08107053536fd913b5d57dc99041bfb383b0b33` 為基準。在獨立分支完成工程驗收。本輪正式 Cloudflare、Funnel、擷取、Live、資料庫及訪客資料維持原狀。此檔所屬提交為候選固定版本。

## 規格與完成矩陣

| 既定項目 | 隔離候選與證據 | 尚待確認 |
| --- | --- | --- |
| UAT-01 解鎖及重新整理 | 保留原 URL Fragment、既有加密快取及可信水位。手機尺寸兩引擎驗證重新整理、錯誤金鑰、離線重開 | iPhone Safari 原生重新整理手勢 |
| UAT-02 首次載入與錯誤復原 | 下載、驗證、準備階段及減少動態效果。背景失敗持續顯示既有可信畫面。損毀快取的過期確認直接提示到設定更新資料後再確認 | WebKit 真實配額耗盡；兩分頁的過期快取確認仍須重新選定 |
| UAT-03/04 捲動、刷新及閱讀位置 | 主聊天室限制同時 720 則 DOM。雙向跨段保留第一則相交訊息的穩定 ID 和像素偏移。重整使用同分頁的資料集定位紀錄。混合新增、補譯、編輯、歷史補載及更新引用不改變當前位置 | 先前 iPhone 整面閃爍、原生下拉刷新、真實手機長時間捲動，須實機重驗 |
| UAT-05 未讀與閱讀 | 驗證可見逐筆已讀、貼底向下手勢、短訊息、跨頁同步、索引覆蓋不足時不報假數字、離線與保存 | WebKit 掛起舊索引的前次偶發徽章延遲仍列裝置觀察 |
| UAT-06 浮動日期及日期跳轉 | 台北日期、分段日期唯一、浮動日期與實際第一則可見訊息一致；同日行內標籤入畫時隱藏重複浮標 | 實體 Safari 觸控捲動與原生刷新後的日期 |
| 搜尋、回覆與 Threads | 標準拼寫與中文暱稱搜尋、穩定 ID 跳轉、跨段回覆、Threads 返回主頁保留像素錨點。原生收回遮蔽與未知引用保留 | 正式資料的既有特殊作者分頁，需要確認原生作者 ID，無法以顯示名推定 |
| 收藏、長按、複製、背景 | 收藏保留，長按、當前暱稱複製、放開防誤點、預設與自訂背景、模糊與亮度。舊收藏走本機匯入，經已驗證的唯一映射、不覆蓋現有收藏 | 舊加密檔的完整解鎖連結、原瀏覽器匯出、正式舊 ID 逐層比對；Safari 實機長按及相簿操作 |
| 歷史譯文與人工引用 | 使用獨立加密簽署附件，先驗證主快照。正文版本、雙端存在、未收回、原生優先及來源標示均屬發布必要條件。私有配對副本核對 6 筆譯文、40 筆引用全部有效，並在手機尺寸 WebKit 試閱兩種標示 | 正式附件需與實際發布版重新核對及驗簽 |
| 未核實類型 | 原規格以媒體占位、保守顯示未知系統事件與不明 Scope。維持原生 ID、原文及作者 | 未驗證的來源語意及裝置使用限制保留原狀 |

回顧基準包括 Reader 原始文件、P4-B [實作](../docs/research/P4-B-IMPLEMENTATION-REPORT.md)、[測試](../docs/research/P4-B-TEST-REPORT.md)、[第三輪 QA](../docs/research/P4-B.2-QA-REPORT.md)、[手機實機紀錄](../docs/research/P4-B-MOBILE-UAT.md)、[UAT QA](../docs/research/P4-B-UAT-QA-REPORT.md) 及 [貼底未讀複驗](../docs/research/P4-B-UAT.1-QA-REPORT.md)。原定合成 Revision 3 公開發布曾暫緩。本候選以隔離版本涵蓋原新增、歷史與更新情境。

## 驗收證據

- 手機 375×812 基礎回歸為 Chromium 12 項、WebKit 10 項。兩引擎的 Mobile UAT 各 4 組，包含穩定位置、引用更新、背景失敗、日期與未讀。其他操作回歸、Chromium 真實配額、兩引擎的目標復原與晚到索引案例均通過。
- 50,000 則兩引擎各跨越 10 次向前與 7 次向後分段。主聊天室最高 720 則 DOM，最大像素偏移 Chromium 0.34、WebKit 0.91。
- 兩引擎 390×844 三 HTTPS 來源驗證包含簽章附件、搜尋、原生引用優先、備援冷開、即時更新、拒絕錯誤金鑰、防倒退及離線密文快取。私有歷史試產使用停用擷取的固定配對副本，Live 與備援附件逐位元相同。原始資料與私密金鑰不在測試紀錄中。
- Node 測試 16 項，並通過隔離 Git／HTTPS 正式備援流程回歸。P2、P3 來源與正式基準無差異。本輪不外推至 Safari 裝置、真實 WebKit 配額或完整效能分布。

## 驗收及部署順序

從候選提交的 `bestie/kakaotalk` 執行下列命令。以既有 Playwright 模組及瀏覽器指定路徑。只使用本機 HTTPS 與合成資料。

```sh
node --test reader-v2/tests/*.test.mjs
for engine in chromium webkit; do
    node reader-v2/tests/browser.mjs "$engine"
    for suite in mobile-uat checks stress targeted; do
        node reader-v2/tests/remediation-browser.mjs "$suite" "$engine"
    done
    (cd public-platform && KAKAO_TEST_HISTORY_ATTACHMENT=1 KAKAO_TEST_BROWSER="$engine" node package-browser.mjs ..)
done
node live-v2/tests/backup-auto.mjs
```

正式部署仍待集中 UAT。先以固定 SHA 為授權測試資料打包隔離站，驗證跨來源、正式同等 CSP、Live／備援附件、關頁重開及回退。核准後重打正式靜態殼層，沿用既有網址、同一簽署 pin、解鎖材料與資料集。保留既有 IndexedDB、收藏、偏好及公開快照。附件以主版本摘要選取，同一版本發布同一密文，缺件時 Reader 回到原顯示。回退可恢復上一個驗證的殼層與禁用附件入口，既有發布的主快照不倒退。Mac 正常登入、Menu Bar 和 App 更新後驗收延後。

備援隔離修復使用專用私有 bare Git 運輸目錄。背景直接從 Downloads 專案執行 Git 已重現逾時。改用私有目錄後，同一 LaunchAgent 的正式 GitHub fetch 和已認證推送 dry-run 通過。隔離備援測試完成故障分類、重啟續接、Git 路徑與 HTTPS 驗簽。正式備援啟用修復前應保留原待發布封套第 996 版，避免重新選取或漏掉已驗證候選。
