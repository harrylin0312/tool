# BESTie TransVideo 繁體中文字幕

[正式觀看頁](https://harrylin0312.github.io/tool/bestie/transvideo/) · [任務入口](AGENTS.md) · [執行判斷樹](WORKFLOW.md#任務判斷樹) · [翻譯參考](translation_reference.md) · [製作紀錄](production_records/)

影片由 YouTube 播放。本目錄保存共用播放器、可公開字幕及製作紀錄。以下是現有內容，歷史片的來源與驗收範圍不同。新任務依 WORKFLOW 執行。

[單片問題判斷樹](WORKFLOW.md#單片判斷樹) · 每列的紀錄包含該片待查項。共用播放器規格統一放在本頁。

## 現有影片
| 影片 | 選片參數 | 原片 | 字幕 | 段數 | 來源 |
|---|---|---|---|---:|---|
| SBS 電台訪談（2026-11-18） | [radio](https://harrylin0312.github.io/tool/bestie/transvideo/?episode=radio)（預設） | https://www.youtube.com/watch?v=lZVbK5Iz-_A | subtitles.json | 727 | 韓語原音辨識、翻譯與校訂；舊紀錄不足以排除部分曾用自動字幕，[單片紀錄](production_records/lZVbK5Iz-_A/report.md) |
| 《밥묵자》聚餐特輯（2026-11-21） | [potluck](https://harrylin0312.github.io/tool/bestie/transvideo/?episode=potluck) | https://www.youtube.com/watch?v=prw6wJGJroI | potluck-subtitles.json | 783 | 上傳者英文字幕及時間碼翻譯、局部校訂，[單片紀錄](production_records/prw6wJGJroI/report.md) |
| 多惠 Vlog（2026-12-03） | [dahye](https://harrylin0312.github.io/tool/bestie/transvideo/?episode=dahye) | https://www.youtube.com/watch?v=rMsXMwR9M6Q | dahye-vlog-subtitles.json | 592 | Large V3 與一般韓文字幕校訂稿，[單片紀錄](production_records/rMsXMwR9M6Q/report.md) |
| 海嶺生日驚喜（2026-12-07） | [birthday](https://harrylin0312.github.io/tool/bestie/transvideo/?episode=birthday) | https://www.youtube.com/watch?v=7ojPSihYep4 | haeryung-birthday-subtitles.json | 566 | Large V3 與一般韓文字幕，[驗收及製作紀錄](production_records/7ojPSihYep4/report.md) |
| 多惠末放 Vlog（2026-12-08） | [comeback](https://harrylin0312.github.io/tool/bestie/transvideo/?episode=comeback) | https://www.youtube.com/watch?v=nXFUT8RsffY | dahye-comeback-subtitles.json | 709 | Large V3 與一般韓文字幕，[繁中 SRT](dahye-comeback.zh-Hant.srt)及[製作紀錄](production_records/nXFUT8RsffY/report.md) |
| Dingo Live | [dingo](https://harrylin0312.github.io/tool/bestie/transvideo/?episode=dingo) | https://www.youtube.com/watch?v=FSBOeO6vKmI | dingo-dialogue.json | 215 | 對話段數，演唱另有獨立選項，[單片紀錄](production_records/FSBOeO6vKmI/report.md) |
| 東鎮經紀人生日 | [manager-birthday](https://harrylin0312.github.io/tool/bestie/transvideo/?episode=manager-birthday) | https://www.youtube.com/watch?v=rF4PD-9Frrg | dongjin-birthday-subtitles.json | 481 | 僅一般韓文軌，[製作紀錄](production_records/rF4PD-9Frrg/report.md) |
| 首場粉絲見面會 | [fanmeeting](https://harrylin0312.github.io/tool/bestie/transvideo/?episode=fanmeeting) | https://www.youtube.com/watch?v=0_nHhvQgZPs | bestie-first-fanmeeting-subtitles.json | 622 | Large V3 與一般韓文軌，[繁中 SRT](bestie-first-fanmeeting.zh-Hant.srt)，[製作紀錄](production_records/0_nHhvQgZPs/report.md) |

## 觀看操作

點畫面切換控制列，左右雙擊跳轉 5 秒。可搜尋逐字稿、點句跳轉、下載繁中 SRT。每片獨立保存進度與顯示偏好。自訂控制下空白鍵或 K 播放／暫停，左右鍵跳轉，F 切換全螢幕。

手機直式頁內觀看，轉橫自動滿版。觸控平板直橫皆可手動切換。滿版時從右下退出，YouTube 畫質設定另有「返回自訂控制」。詳見[全螢幕判斷樹](#全螢幕判斷樹)。

## 新增影片

1. [app.js](app.js) 新增設定並登錄 episodes Map。使用唯一 key、YouTube id、duration（秒）、language、label、title、edition、subtitles、獨立 prefs、download 和符合實際來源的 note。保留舊 key 與觀看設定。未指定或無效 key 回到 radio。
2. [index.html](index.html) 頁首和播放器設定面板兩處同步加上相同 data-episode 與連結。更新變動資源的快取版本。本表同步新增原片、段數與紀錄。
3. 新片 JSON 使用 start、end、ko、zh、sourceIds。potluck 沿用 en。勿複製早期影片的 legacyGapHint。播放器可直接從字幕產生 SRT，不代表每片都有獨立公開 SRT 檔。
4. [workflow.py](workflow.py) 負責切批、獨立校訂與組裝。[validate-subtitles.cjs](validate-subtitles.cjs) 檢查結構和來源對應。播放手勢見 [player-gestures.js](player-gestures.js)，尺寸計算見 [video-layout.js](video-layout.js)，版面見 [style.css](style.css)。指令與驗收集中在 [WORKFLOW](WORKFLOW.md)。

## 全螢幕判斷樹

依 [app.js](app.js) 的 isPhone、portraitInline、syncOrientation 及全螢幕按鈕。方向取視窗，裝置分類另看主指標與螢幕短邊。

```text
頁面初始化或方向／媒體條件改變
├─ 主指標粗且螢幕短邊 ≤600 CSS px → 手機
│  ├─ 直式 → 退出滿版，隱藏入口
│  └─ 初載橫式或剛轉橫 → 自動頁內滿版，手動退出後不立即重進
├─ 主指標粗且短邊 >600 → 平板，兩方向都保留當前狀態，手動切換
└─ 其他 → 窄視窗（寬 ≤600）直式限頁內，其餘手動切換
手動切換
├─ 已滿版 → 右下角退出，恢復頁內捲動
├─ 限頁內 → 不進入
├─ 粗指標或窄視窗 → CSS theater 頁內滿版
└─ 其他 → 瀏覽器全螢幕，失敗時退回 theater
```

## 改動全螢幕、尺寸或控制列時

| 測試路徑 | 判定 |
|---|---|
| 平板直式進入 → 橫 → 直，橫式進入 → 直 → 橫 | 各方向都要另做一次中途退出。返回逐字稿、可捲動、可再進入 |
| 平板頁面先捲到底再進入，左右橫向互換、分割視窗縮放、瀏覽器工具列展收 | 畫面不下移、不裁切，進度和字幕同步，按鍵在可視安全區 |
| 播放中等控制列消失、暫停、開設定、YouTube 畫質模式下各轉向 | 每種狀態實際點右下退出，不能只看按鈕存在。畫質模式另驗返回自訂控制 |
| 手機直 → 橫 → 手動退出 → 直 → 橫，另測橫向初載 | 直式無入口，轉橫自動滿版，手動退出不反彈 |
| 桌面一般與窄視窗，瀏覽器允許及拒絕全螢幕 | 驗證原生與備援、退出鍵、Esc、焦點和進度 |

記下每條路徑的裝置與結果，實機、模擬、未測分列。無法重現就記錄已試條件。Node 測試不涵蓋實機轉向或 YouTube 播放。

## 遷移紀錄
來源：harrylin0312/tmp_pages 的 main，固定提交 c759a6bba44cc9c14648142cbeb7ac8ab336f562，bestie/。九個播放器／字幕／測試檔案原樣複製；新文件取代舊工作流程。原始參考文件 translation_reference.md 未出現在遷移時遠端樹，故以 tool/bestie/videos.js 既有成員名稱與使用者確認的規則建立新參考文件，未假稱完整複製本機檔案。原始音訊、未發布中間產物不在遠端，需向原執行環境取得。
