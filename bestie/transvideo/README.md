# BESTie TransVideo — 繁體中文字幕觀看頁
正式位置：`harrylin0312/tool/bestie/transvideo/`
正式網址：https://harrylin0312.github.io/tool/bestie/transvideo/

## 下一位維護者請先讀
1. [AGENTS.md](AGENTS.md)：不可違反的工作規則。
2. [WORKFLOW.md](WORKFLOW.md)：從原片至發布的標準作業流程。
3. [translation_reference.md](translation_reference.md)：姓名、專名、用語與參考資料。
4. 本 README：影片、格式、播放器操作與遷移狀態。

## 現有影片
| 影片 | 選片參數 | 原片 | 字幕 | 段數 | 來源 |
|---|---|---|---|---:|---|
| SBS 電台訪談（2026-11-18） | radio（預設） | https://www.youtube.com/watch?v=lZVbK5Iz-_A | subtitles.json | 727 | 韓語原音辨識、翻譯與校訂；舊紀錄不足以排除部分曾用自動字幕 |
| 《밥묵자》聚餐特輯（2026-11-21） | potluck | https://www.youtube.com/watch?v=prw6wJGJroI | potluck-subtitles.json | 783 | 上傳者英文字幕及時間碼翻譯、局部校訂 |
| 多惠 Vlog（2026-12-03） | dahye | https://www.youtube.com/watch?v=rMsXMwR9M6Q | dahye-vlog-subtitles.json | 592 | Large V3 與一般韓文字幕校訂稿 |
| 海嶺生日驚喜（2026-12-07） | birthday | https://www.youtube.com/watch?v=7ojPSihYep4 | haeryung-birthday-subtitles.json | 566 | Large V3 與一般韓文字幕，[驗收及製作紀錄](production_records/7ojPSihYep4/report.md) |
| 多惠末放 Vlog（2026-12-08） | comeback | https://www.youtube.com/watch?v=nXFUT8RsffY | dahye-comeback-subtitles.json | 510 | Large V3 與一般韓文字幕，[繁中 SRT](dahye-comeback.zh-Hant.srt)及[製作紀錄](production_records/nXFUT8RsffY/report.md) |

前兩部資料原樣保留，不能宣稱已依新版流程驗收。新製作／重製必須遵循 WORKFLOW.md。
原始 YouTube 播放器提供影片，本專案不保存影片本體。

## 結構
- index.html / style.css / app.js：共用頁面、播放器、選片設定。
- player-gestures.js / video-layout.js：手勢與橫屏布局；對應 *.test.cjs 為原有測試。
- subtitles.json / potluck-subtitles.json：既有字幕。
- AGENTS.md / WORKFLOW.md / translation_reference.md：交接規範。
- [製作紀錄](production_records/)：各影片的來源、成本與驗收。
- validate-subtitles.cjs：成品結構與新版來源追溯檢查；不是語意正確性保證。

## 新增影片
在 app.js 設定唯一 episode key、YouTube ID、duration（秒）、language、label、title、edition、subtitles、prefs（唯一 localStorage key）、download、note；更新 episodes Map 及 index.html 兩處選片連結。保留現有 episode key，避免舊連結失效。字幕為 JSON 陣列，物件至少含 start、end（影片絕對秒數）、zh（繁中），以及 ko（韓文）或 en（英文），依 episode.language 選擇。新成品以 ko 為原語。新影片的空窗預設不顯示內容；既有影片仍使用原有的顯示設定。現有播放器相容舊英文對照格式。

## 本機與驗收
從 tool 根目錄執行：
```sh
python3 -m http.server 8765
node --test bestie/transvideo/*.test.cjs
node bestie/transvideo/validate-subtitles.cjs bestie/transvideo/subtitles.json ko
node bestie/transvideo/validate-subtitles.cjs bestie/transvideo/potluck-subtitles.json en
```
瀏覽 http://localhost:8765/bestie/transvideo/ 及 ?episode=potluck。
播放需連線 YouTube；實際檢查兩部影片選片、同步、搜尋、SRT、原文、續播與橫屏。字幕格式測試不等於聽校。

## 播放器
每部影片獨立保存觀看進度、字幕大小／時間微調、雙語顯示、播放速度。點畫面顯示控制列、左右雙擊跳轉 5 秒、橫屏 16:9、全螢幕／全視窗備援、原生畫質設定、逐字稿搜尋、繁中 SRT。空白鍵或 K 播放暫停，左右鍵跳轉，F 切換全螢幕。
因 GitHub Pages 網域相同而沿用原 localStorage key，不主動清除觀看設定。

## 遷移紀錄
來源：harrylin0312/tmp_pages 的 main，固定提交 c759a6bba44cc9c14648142cbeb7ac8ab336f562，bestie/。九個播放器／字幕／測試檔案原樣複製；新文件取代舊工作流程。原始參考文件 translation_reference.md 未出現在遷移時遠端樹，故以 tool/bestie/videos.js 既有成員名稱與使用者確認的規則建立新參考文件，未假稱完整複製本機檔案。原始音訊、未發布中間產物不在遠端，需向原執行環境取得。