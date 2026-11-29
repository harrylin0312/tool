# KakaoTalk Reader V2｜P4-B UAT.1 針對性獨立 QA

## 判定

**P4B-UAT-QA-01 複驗通過，未發現阻斷問題。** 在 Chromium 與 WebKit，三則短未讀完整位於聊天區、距底端 0 px 時，受信任的向下滾輪將畫面及 IndexedDB 待讀數由 3 清到 0。重新整理仍為 0。Chromium 的受信任觸控拖曳也在聊天區沒有位移時清零。

| 角色 | 固定提交 |
| --- | --- |
| 產品候選 | `eab52bae63e0518679f5aa5dae69c727033c1840` |
| 修正報告 | `1316319` |
| 前次獨立 QA | `e03c073e41594c7560e1e5bff79e76cabf18bfc4` |
| P2／P3 凍結基準 | `fbea21083d049f0188eff3932bba891562adbbb1` |

## 差異與測試

以 Git 匯出的固定候選執行，使用獨立本機 HTTPS、實際 Web Crypto、IndexedDB 與 Service Worker。修正相對前次 QA 的產品差異限閱讀介面和站殼版號。Mobile UAT 新增貼底案例及測試夾具支援。原獨立探針逐位元組一致，修正報告提交只新增文件。P2 `native-v2/`、P3 `snapshot-v2/` 相對凍結基準零差異。 [修正報告](P4-B-UAT.1-REMEDIATION.md) · [前次獨立 QA](P4-B-UAT-QA-REPORT.md)

| 套件 | Node 或 Chromium | WebKit |
| --- | --- | --- |
| P4 全部 Node | 10／10，零跳過 | — |
| 原 Mobile UAT 獨立探針 | 10／10 | 9／9 |
| 最新 Mobile UAT | 4／4 組 | 4／4 組 |

- 兩個引擎的長訊息以受信任滾輪逐步讀完 3→2→1→0，IndexedDB 逐步一致，重新整理和離線重開保留閱讀進度。
- 程式化移動、跳轉、背景刷新、向上滾輪保留待讀。只有最後一則在畫面內時，貼底向下只清除該則，兩則畫面外訊息在 IndexedDB 保留，重整後仍待讀。
- 貼底有效手勢只寫入一次，全部讀畢水位保持原值。Chromium 觸控拖曳未誤開長按選單。

重現時在候選匯出的 `bestie/kakaotalk` 設定 `PLAYWRIGHT_MODULE` 與 `CHROME`。

```sh
node --test reader-v2/tests/*.test.mjs
for engine in chromium webkit; do
  node docs/research/p4-b-uat-independent/browser.mjs "$PWD" "$engine"
  node reader-v2/tests/remediation-browser.mjs mobile-uat "$engine"
done
```

本輪範圍為 P4B-UAT-QA-01。未重跑 P2／P3 全套、其他歷史瀏覽器套件與效能研究。iPhone Safari 實體觸控與原生下拉刷新仍待裝置複驗。WebKit 的受信任輸入驗證使用滾輪。 [原獨立探針](p4-b-uat-independent/browser.mjs) · [最新 Mobile UAT 測試](../../reader-v2/tests/mobile-uat-browser.mjs)

部署交付、公開站驗證狀態與未發布的 Revision 3 見 [手機驗收文件](P4-B-MOBILE-UAT.md)。
