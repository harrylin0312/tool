# KakaoTalk Reader V2｜P4-B UAT.1 貼底閱讀修正

2026-11-29（台灣時間）。正式儲存庫為 `/Users/linhengyu/Downloads/code/GHProjects/tool`，開發分支為 `dev/kakaotalk-native-v2-p4`。本輪修正 P4B-UAT-QA-01。 [獨立 QA 報告](P4-B-UAT-QA-REPORT.md)

| 角色 | 提交 |
| --- | --- |
| 固定產品候選 | `eab52bae63e0518679f5aa5dae69c727033c1840` |
| 產品基準 | `30f5e11dcbe15cafac64482e3aefcdea584fffa8` |
| 獨立 QA | `e03c073e41594c7560e1e5bff79e76cabf18bfc4` |

## 修改方式

`ui.mjs` 讓正常向下捲動及貼底手勢共用可見待讀取樣。主聊天已顯示最後一段，且距實際捲動底端至多 1 px 時，受信任的向下滾輪或單指向上拖曳可直接觸發取樣，即使 `scrollTop` 無法再增加。單指拖曳須跨過 10 px 且以垂直位移為主，反向手勢會撤銷向下閱讀意圖。監聽維持 passive，瀏覽器仍負責原生捲動。

取樣沿用原可見門檻，只將符合條件的待讀 ID 交給既有 IndexedDB 合併。貼底、程式化跳轉、背景刷新、排版變化本身不觸發貼底取樣。明確按「返回最新」仍依目前快照水位確認全部讀畢。站殼快取版本遞增，讓已有舊站殼的同一 scope 在之後交付時取得修正模組。 [閱讀介面](../../reader-v2/ui.mjs) · [站殼快取](../../reader-v2/sw.js)

## 驗證結果

從固定候選匯出執行。macOS 27.0 arm64、Node 24.3.0、Chrome 158.0.8127.37、Playwright 1.65.1 WebKit。本機 HTTPS 使用實際 IndexedDB、Web Crypto 與 Service Worker。既有測試保留，原獨立探針逐位元組一致。

| 套件 | Chromium／獨立於引擎 | WebKit |
| --- | --- | --- |
| P4 全部 Node | 10／10，零跳過 | — |
| 原 P4 瀏覽器回歸 | 10／10 | 8／8 |
| P4-B.1 瀏覽器回歸 | 15／15 | 12／12 |
| P4-B.2 targeted | 4／4 | 3／3 |
| P4-B.2 獨立探針 | 四案通過 | 四案通過 |
| Mobile UAT，含貼底回歸 | 4／4 組 | 4／4 組 |
| 原 P4-B Mobile UAT 獨立探針 | 10／10 | 9／9 |
| 50,000 則基本壓力 | 通過 | 通過 |

- 原獨立探針在兩個引擎均確認三則短未讀完整可見，剩餘捲動距離為 0 px。受信任向下滾輪將徽章及 IndexedDB 待讀數由 3 降為 0，重新整理仍為 0。長訊息的受信任滾輪閱讀仍完成 3→2→1→0。搜尋、收藏、引用與討論串跳轉保留略過的待讀。
- 補充回歸在兩個引擎以程式化捲動到聊天底部，驗證背景刷新、向上滾輪及程式化移動皆保留三則待讀。只有最後一則符合可見門檻時，貼底向下滾輪只讀掉這一則。兩個畫面外 ID 留在 IndexedDB，重新整理後仍保留。
- Chromium 另用受信任的觸控拖曳，在三則短訊息貼底時清零。測試核對寫入當下的 `scrollTop` 與手勢開始前一樣，且未開啟長按選單。貼底的有效手勢只寫入一次閱讀紀錄，後續重複手勢沒再寫入，全部讀畢水位也維持原值。 [新增貼底回歸](../../reader-v2/tests/mobile-uat-browser.mjs) · [原獨立探針](p4-b-uat-independent/browser.mjs)

## 範圍與尚存限制

P2 `native-v2/` 與 P3 `snapshot-v2/` 相對凍結提交 `fbea21083d049f0188eff3932bba891562adbbb1` 差異為零。本輪不重跑 P2、P3 或完整效能取樣。產品差異限閱讀介面與站殼快取版號，另新增貼底回歸斷言。正式站、`v2-preview` 與 Pages 部署未變更，P4-C 未開始。

iPhone Safari 實機觸控及原生下拉刷新現象仍待裝置複驗。本機 Chromium 驗證受信任的觸控拖曳，桌面 Playwright WebKit 驗證受信任的滾輪輸入。既有非阻斷事項及其他待驗收項目沿用原獨立 QA 紀錄。 [保留驗收事項](P4-B-UAT-QA-REPORT.md#非阻斷與保留驗收)

## 重現

在固定候選匯出的 `bestie/kakaotalk` 執行，設定 `PLAYWRIGHT_MODULE` 及 `CHROME` 指向本機 Playwright 與 Chromium，並允許本機 HTTPS。

```sh
node --test reader-v2/tests/*.test.mjs
for engine in chromium webkit; do
  node reader-v2/tests/browser.mjs "$engine"
  for suite in checks targeted mobile-uat stress; do
    node reader-v2/tests/remediation-browser.mjs "$suite" "$engine"
  done
  node docs/research/p4-b-2-independent/browser.mjs "$PWD" "$engine"
  node docs/research/p4-b-uat-independent/browser.mjs "$PWD" "$engine"
done
```
