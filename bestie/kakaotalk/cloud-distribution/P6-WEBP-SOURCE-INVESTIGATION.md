# P6 動態原生貼圖與 Reaction 素材來源

2026-12-14（台灣時間）。本輪核對先前取得的 33 款 Reaction 與指定貼圖集 4449906 的 24 件 WebP 回應。另比對本機保存的第 007 項來源檔與預覽檔。現有 91 款正式 PNG 不屬於此輪重驗。

| 問題、嚴重度 | 核對與結果 |
| --- | --- |
| P6-WEBP-01 · 中 · 直接使用來源回應時瀏覽器無法解碼 | 57／57 件的大小及 SHA-256 均與既有清冊一致。57／57 個原始回應開頭為同一組四個 bytes `b5 e4 04 1d`。前 128 bytes 有 56 個位元組位置在全組固定，而且 57 個前段仍彼此不同。前段不含標準 `RIFF`、`WEBP`、`VP8X`、`ANIM` 或 `ANMF` 標記，57 件第一個可讀 `ANMF` 都落在 offset 128 之後。`webpinfo -summary` 接受 0／57 件。跨兩類素材的固定結構支持同一種前段封裝，實際封裝算法、是否為存取保護及官方解包入口仍未證實。 |
| P6-WEBP-02 · 中 · 第 007 項的完整動畫原件未確認 | 保存的 `sticker-original.webp` 與第 007 項原始回應逐位元組相同，大小均為 396,900 bytes。兩者均含相同 19 個可讀動畫幀；標準本機預覽則是 360×360、透明、19 幀、每幀 90 ms，外層設定 4 次循環。先前 20 幀的觀察仍沒有找到標準原檔佐證。沒有補繪或重壓首幀。 |
| P6-WEBP-03 · 中 · 現有合法本機來源缺完整檔案 | 以 57 個已核對代碼逐一查 macOS KakaoTalk 既有 `Cache.db` 索引，定點查看 App Resources、Emoticon 與 commonResource 三處，命中均為 0。官方搜尋未將 4449906 對應到可驗證的商品頁或全集。Viewer 讀入使用者供應的 PNG／WebP，Animator 由既有 PNG 製作新檔；兩條路徑均無法提供此批的既有原始幀。 [Kakao Viewer](https://emoticonstudio.kakao.com/viewer) · [Kakao Animator](https://emoticonstudio.kakao.com/guide/docs/webp-animator) |

## 重現與處置

1. 對先前保存的輸入，按 `<代碼>_<項次>.webp` 和 `4449906.emot_<項次>.webp` 取 33／24 件，排除人工建立的 `*.preview.webp`、備份別名及 PNG。比較前 128 bytes 的固定位置及區塊標記，逐件執行 `webpinfo -summary` 並以退出碼計數。RIFF 外層、全域循環與個別影格參數各有獨立欄位，故現有後段足以證明有動畫幀，但不足以證明原始循環及首幀。 [RFC 9649](https://www.rfc-editor.org/rfc/rfc9649.html)
2. 用 `cmp` 比對 007 與原件備份別名，再用 `webpmux -info` 核對標準預覽的畫布、透明與時間，保留兩份來源的區別。
3. 只查已知房間使用或指定貼圖集的代碼。快取索引用 `instr(request_key, ?)` 統計命中，對本機素材只比對檔名，不匯出索引內容或私人網址。沿用前輪公開 CDN 回應證據及 [現有清冊](P6-NATIVE-ART-VALIDATION.csv)。

正式沿用通用圖示與計數，貼圖維持標籤。可用的外部顯示來源仍須取得可驗出的完整標準檔、正常匯出或有證據的官方預覽端點，再核對與原生代碼一一對應。24 件是已取得回應的數量，全集仍未確認。原始素材及本機預覽未納入提交。
