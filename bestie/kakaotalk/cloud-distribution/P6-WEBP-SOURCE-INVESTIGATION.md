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

## 官方 CDN 替代版本定點檢查

先完成正式照片與影片接入，再對已核對的 2 款 Reaction 與 2 款指定貼圖進行少量無登入的官方 CDN 檔名變體探針。每款僅檢查 `.png`、`.gif` 及 `_x2.webp` 三種變體，以 Range 讀取必要開頭，且保留狀態碼及可辨識格式的彙總。12／12 回 HTTP 404。這排除了本輪四件的這些候選路徑，其他官方顯示路徑與完整素材仍待證據。因尚無可播放的完整來源，未增加正式 WebP 素材，也未變更已上線的 91 款 PNG。

## 結案複核 · HTTP 格式協商

以一件已知 Reaction 與 4449906 第 007 項，各自用 `Accept: image/webp`、`image/png`、`image/gif`，搭配 `Accept-Encoding: identity` 及 `Range: bytes=0-127` 查原官方端點。6／6 回 HTTP 206、`Content-Type: image/webp`，未宣告 `Content-Encoding` 或 `Vary: Accept`。每件三次前段雜湊相同，仍以 `b5 e4 04 1d` 開始。對這兩件，HTTP 傳輸壓縮及改用一般 Accept 格式均無法取得標準容器。此結果未推定封裝本身的用途或算法。

Kakao 原作者指南區分聊天用圖、鍵盤縮圖與代表圖。Kakao 官方歷史宣傳素材說明亦列出獨立的 `title_detail_x3.gif`。這類宣傳圖可以作來源線索，缺乏與本批逐件代碼和原始影格相符的證據時，無法充當聊天室原圖。下次只追查可確認的官方逐件標準檔，或正常取得且具有原始 metadata 的完整匯出，避免再做檔名、標頭協商及前段補造。 [Kakao 素材完成指南](https://emoticonstudio.kakao.com/guide/process/completion) · [Kakao 官方歷史宣傳素材說明，第 9 頁](https://t1.daumcdn.net/kakaoadplus/version5/editor/file-1595384053649#page=9)

正式仍為 91 款已上線的 PNG Reaction。33 款動態 Reaction 和 24 件指定貼圖，本輪新增完整來源、標準解碼及正式啟用各 0 件。第 007 項完整首幀與原始循環、以及 24 件是否代表完整貼圖集，仍待來源證據。

後續以 KakaoTalk 已安裝框架、標準套件資源、現有快取與跨引擎解碼驗證交叉比對。見 [原生處理管線與相容性](P6-NATIVE-WEBP-PIPELINE.md)。
