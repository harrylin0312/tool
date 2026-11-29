# KakaoTalk Reader V2｜P4-B 手機驗收修正

固定產品候選為 `30f5e11dcbe15cafac64482e3aefcdea584fffa8`。正式本機儲存庫為 `/Users/linhengyu/Downloads/code/GHProjects/tool`，開發分支為 `dev/kakaotalk-native-v2-p4`。本報告另以文件提交記錄候選。

工程 QA 基準為 `67f02de490d6f4a1030c8329bf24b0fc62765d1f`，開發起點為實機驗收文件 `b20f8ffaaa30404c6def098270e936515ca7d0fe`，實機使用的 Pages 版本為 `babab4e53d00fa30e5469f295089d410f35543e3`。iPhone Safari 已回報日常操作 15／15、50,000 則壓力驗收 7／7。修訂 2 更新完成，閱讀位置維持失敗，未讀計數實機驗收未完成。 [實機驗收準備](P4-B-MOBILE-UAT.md) · [第三輪獨立 QA](P4-B.2-QA-REPORT.md)

## 實作與驗證

| 項目 | 候選結果 |
| --- | --- |
| UAT-01 重新整理及解鎖 | 保留原始 URL Fragment。重新整理與原連結重開使用既有驗證路徑，錯誤金鑰仍拒絕。金鑰只在 URL Fragment 及執行記憶體。測試檢查請求、快取及本機儲存，部署指引說明瀏覽器歷史可能保存完整連結。 |
| UAT-02 首次載入 | 深色聊天區置中呈現兩行指定文字。下載、驗證與解密、準備聊天紀錄由實際處理階段觸發。動畫支援減少動態效果，失敗提供說明與重試。已有可信聊天時，前景仍顯示該聊天。 |
| UAT-03 增量錨點 | 記錄最上方相交訊息的穩定 ID 與相對聊天 viewport 的像素偏移。更新後確保錨點在渲染段中，若原 ID 消失則從原順序向鄰近仍存在的訊息尋找。底部且無待讀時沿用底部跟隨。雙引擎驗證更新、重複刷新及 viewport 改寬後維持在 2 px 內。 |
| UAT-04 畫面穩定 | 已驗證向上補載、向下追加、背景下載暫停及更新失敗時，既有訊息節點持續連接。切資料前須完成既有快照認證與投影驗證。iPhone 原現象尚未重現或確認根因，實機仍待驗收。 |
| UAT-05 閱讀進度與未讀 | 新增按資料集與世代隔離的本機閱讀進度。首次使用置底，重開優先定位到第一則待讀訊息附近。使用者向下閱讀時只消除實際看見的待讀 ID。搜尋、收藏、引用及討論串跳轉本身不改進度。右下角返回最新會確認目前快照全部讀畢。未讀交界有提示。索引區間不足時顯示「未讀數量待確認」。 |
| UAT-06 日期膠囊 | 主聊天依現有亞洲／台北時間分日，日期使用 `YYYY/MM/DD`，置中、半透明、12 px，隨內容捲動。分段的暫時標籤在補載同日歷史時移除。日期膠囊與訊息作者分組分開計算。雙引擎驗證遠距跳轉、跨日與向上、向下跨分段。 |

## UAT-03 與 UAT-04 排查

原增量路徑已保存 ID 與偏移，但段落由先前段首、段尾 ID 推算。原錨點若離開推算後的範圍，或因快照變更而消失，還原會找不到節點而略過。原路徑也只在同步繪製後補一次捲動差值。候選保證錨點納入渲染範圍，於聊天區尺寸改變或字型準備完成時重新核對偏移。驗收夾具同一批更新混合訊息編輯、翻譯高度改變及較早日期補載。實機當時的 Safari 調試資料未收集，iPhone 上引發偏移的實際事件順序仍待確認。

背景刷新與歷史補載路徑未找到主動清空聊天的步驟。原更新協調先插入／移動列、最後才移除失效列，失效列落在游標位置時可能使後續原有節點也被移動。候選先移除本次確定要淘汰的節點，再就地比對列。完整網頁重新整理則建立新文件，會等待重新認證。雙引擎探針在向上追加、延遲區塊請求及失敗更新時持續看得到同一批舊節點。測試未重現使用者所述的整頁消失後再出現。

候選限制垂直捲動邊界的彈性與串接，保留正常觸控和瀏覽器捲動。Safari 支援捲動邊界 CSS，但 WebKit 仍有 iOS Safari 原生下拉重新整理可超出該設定的紀錄。iPhone QA 需要記錄裝置的 Safari／iOS 版本、是否發生新文件導覽，以及當下是否正在補載或更新，才能判定原現象。 [Safari 捲動邊界](https://webkit.org/blog/13152/webkit-features-in-safari-16-0/) · [WebKit 原生下拉重新整理問題](https://bugs.webkit.org/show_bug.cgi?id=275947)

## 閱讀進度及事件覆蓋

Viewport Anchor 留在分頁記憶體，由訊息 ID、像素偏移及當前渲染段支援。Read Cursor 存在 IndexedDB `kakao-reader-v2-reading` 的 `progress` store，鍵為 `[dataset, generation]`。記錄為 `{version: 1, covered, all, pending}`。兩個 watermark 是十進位事件序號字串，`covered` 為已建立連續基準或經驗證的末端，`all` 是全部確認讀畢的水位，`pending` 為其後仍待讀的 `[序號, 穩定訊息 ID]`。儲存內容只有版本、資料集及世代識別、事件序號、訊息 ID。書籤與背景設定沿用各自原有儲存位置。

- 在快照和對應的 P4 索引認證後，且索引起點不晚於既有 `covered` 時，只加入新覆蓋區間中屬於目前主聊天室的即時建立事件。計數無需比較訊息總數。翻譯、編輯、歷史補載沿用 P4 發布端的分類。重送相同區間不重複加入。過期索引工作取消，較新版本可獨立處理。
- 所有更新以同一 IndexedDB 讀寫交易讀取最新記錄後合併。個別閱讀只移除本頁快照水位內被看見的 ID。顯式回底確認本頁快照水位之前的事件，舊分頁保留其他分頁已寫入的較新待讀。交易完成後透過 BroadcastChannel 通知其他同資料集分頁重新讀取，接收端仍以自己的可信快照篩選。
- 第一次使用或首次進入新世代，以當時驗證完成的快照建立讀畢基準。世代間水位不相通。離線重開由既有服務工作程式與密文快取重建畫面，閱讀進度從 IndexedDB 還原。密文或殼層已遭清除時，離線開啟仍可能失敗。
- 認證索引缺失、無效、覆蓋不足或本機閱讀記錄無法使用時，保留既有可信聊天及仍可用的進度，暫停呈現精確徽章。下一次刷新可重新認證覆蓋充分的索引，或由使用者明確回底重建目前水位基準。失去全部瀏覽器儲存時，下一次成功解鎖依首次使用規則建立基準。
- P4 索引只承諾其與 Manifest 綁定的區間。跨過多個發布且新索引的起點晚於本機水位時，前端無法還原真正缺失的事件。發布端可在仍有完整 P2 事件資料時補發覆蓋充分的受認證索引。未修改 P2／P3 協定。從先前只在分頁保留計數的版本升級時，舊版未讀進度無持久記錄可匯入。

## 測試結果

macOS arm64、Node 24.3.0、實際 Chrome 158.0.8127.37 與 Playwright WebKit 27.2。本機 HTTPS 使用合成資料，瀏覽器執行實際 Web Crypto、IndexedDB、Service Worker。測試只量測基本 50,000 則閱讀回歸。

| 套件 | 結果 |
| --- | --- |
| P2 原測試 | 52／52，含實際 SQLCipher。 |
| P3 原測試 | 21／21，含 Chromium Web Crypto。 |
| P4 Node | 10／10，含原 adapter 13 個子項及本輪兩組閱讀狀態斷言。 |
| 原 P4 Chromium／WebKit | 10／10、8／8。 |
| P4-B.1 Chromium／WebKit | 15／15、12／12。 |
| P4-B.2 targeted Chromium／WebKit | 4／4、3／3。另執行既有 P2 事件來源檢查。 |
| 第三輪既有獨立瀏覽器探針 | Chromium、WebKit 各 4／4。兩引擎手動及 online 更新均在舊索引放行前顯示正確徽章。 |
| 本輪 Mobile UAT Chromium／WebKit | 各 3／3 組，涵蓋六項需求。修訂 1→2 計數 3，逐步降為 2、1，按回底後清零。含另頁關閉期間發布、部分閱讀後離線重開、搜尋與引用跳轉、多分頁、重複更新、覆蓋不足、更新出錯、跨日和分段。 |
| 50,000 則 Chromium／WebKit | 雙引擎通過。初始與遠距跳轉各 240 列，連跨 8 段後各 2,160 列，可回底。 |

從候選的 `bestie/kakaotalk` 執行原 QA 報告中的回歸命令。新增雙引擎入口為 `node reader-v2/tests/remediation-browser.mjs mobile-uat chromium` 及 `node reader-v2/tests/remediation-browser.mjs mobile-uat webkit`。壓力測試同一個 `stress` 入口可分別執行兩個引擎。 [既有重現命令](P4-B.1-REMEDIATION.md) · [Targeted 重現命令](P4-B.2-REMEDIATION.md)

## 修改檔案

- `reader-v2/cache.mjs`、`controller.mjs`、`reading.mjs` 回報載入階段、保留 Fragment、合併進度與已認證事件區間。
- `reader-v2/index.html`、`ui.mjs` 呈現載入與重試、未讀、日期，並保存像素錨點及已存在的 DOM。
- `reader-v2/pack.sh`、`sw.js` 打包閱讀模組與更新殼層清單。
- `reader-v2/tests/browser.mjs`、`tests/remediation-browser.mjs` 更新 Fragment 及發布檔案斷言、加入合成修訂 2 夾具與 WebKit 壓力入口。
- `reader-v2/tests/mobile-uat-browser.mjs`、`tests/reading.test.mjs` 驗證本輪行為。
- `P4-B-DEPLOYMENT-GUIDE.md`、本報告記錄 Fragment 歷史紀錄風險、候選與測試。

## 交付範圍與待驗收

P2／P3 對凍結 SHA `fbea21083d049f0188eff3932bba891562adbbb1` 的 Git 差異為零。產品變更限於候選版 `reader-v2`。正式站、`v2-preview`、`main` 及現行 Pages 部署未修改，P4-C 未開始。

iPhone Safari 實機的 UAT-03／04、手勢閱讀與未讀復原仍待下輪獨立 QA 驗收。200 多次效能取樣、WebKit 實際儲存配額耗盡、正式作者 ID 及正式舊書籤來源維持既有驗收狀態。
