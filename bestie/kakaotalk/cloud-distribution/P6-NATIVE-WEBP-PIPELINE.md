# KakaoTalk 原生動態素材處理管線

2026-12-14，台灣時間。從 macOS KakaoTalk 26.10.0 的已安裝套件與既有媒體快取出發，測兩個貼圖集及兩件動態 Reaction。研究使用唯讀中繼資料與私有隔離程序。正式 App、原生聊天資料庫、Capture、Live、Reader 素材及同步配置均沿用原樣。

後續實際載入已對兩張貼圖取得原生快取與公開 CDN 位元組完全相同的證據。此頁保留初次研究的判斷。見 [實際載入觀測](P6-NATIVE-WEBP-OBSERVATION.md)。

## 結果

KakaoTalk 主執行檔直接連結 libwebp 與 macOS Image I/O，能從匯入符號確認有 WebP 解碼及逐幀 demux 能力。App 隨附的 39 件 `.webp` 全部有標準 RIFF/WebP 檔頭，抽樣三件可由公開解碼器開啟。四個聊天用 CDN 樣本卻有相同非標準開頭，標準解碼器全數拒絕。這兩組結果把問題縮小到素材取得或送進標準解碼器之前，仍無法確定 App 對指定貼圖究竟讀了另一份素材，或經過中間處理。

### 官方 CDN 與本機證據

使用同一既有公開物件名，各做一次一般 HTTPS GET。四件均為 HTTP 200、宣告 `image/webp`，未宣告 Content-Encoding，前四個 bytes 皆為 `b5 e4 04 1d`。沿 RFC 區塊規則檢視現有尾段，只計錄有界、可順序走訪至檔尾的 ANMF 及內層 VP8L 宣告，沒有重打包、補幀或解碼任何未知段。尾段可讀幀數不足以判定完整原始幀數及循環。 [RFC 9649](https://www.rfc-editor.org/rfc/rfc9649.html)

| 公開素材代碼 | CDN bytes | SHA-256 | 第一個 ANMF offset | 可辨識尾段框數 |
| --- | ---: | --- | ---: | ---: |
| `4449906.emot_007` | 396,900 | `92cd461891e91cbee25d21046d4729bb076bec19aede1f13e2f461cfd58cc41f` | 19,750 | 19 |
| `4448071.emot_003` | 382,874 | `23046ba358047f96fdceacbb58b38fc2915ba0c99215bc7e9ebb2f8118eda048` | 12,452 | 23 |
| `1400731.emoji_001` | 165,974 | `e8085717c4ff181300b7f2f7acb4695f06311773c3e7b98e6b57806494b64dc7` | 8,416 | 17 |
| `1400731.emoji_002` | 206,216 | `5386d0c98a8645a7af99e84030b225573f61cc15395ee66d66c07c304d5a5f67` | 11,714 | 17 |

- 4449906 和兩款 Reaction 與先前的公開 CDN 副本逐位元組相同。4448071 是這次補齊的第一份完整公開 HTTP 回應。此處的封裝相似性同時涵蓋兩個貼圖集及 Reaction。
- 原生套件資源、App Cache、WebKit 檔案、Emoticon 及帳號 commonResource 分別檢查 833、30、2、1、39 個一般檔案的名稱與大小；排除 DB、WAL 和符號連結。未找到四個目標的檔名、大小或可比較 SHA。另在穩定私有副本上讀取 CFNetwork Cache 的 25 筆 receiver 資料和 request key，四件代碼、相同大小的 BLOB 和 SHA 命中均為 0。
- 本機未取得可歸因於 App 實際處理的目標原件，無法給出原生取得檔與 CDN 位元組是否相同。單次快取快照也無法排除記憶體暫存、平台特定傳輸或未保留的資產。前一輪的第 007 項「原件」備份已證實是同一份 CDN 回應，無法充當原生下載證據。 [先前來源鑑識](P6-WEBP-SOURCE-INVESTIGATION.md)

### 框架與正常解碼

以 `otool -L` 和 arm64 `nm -u` 檢查匯入。主程式連結 `libwebp.framework`，套件標示 1.3.2。可見 `WebPDecode`、`WebPDemuxGetFrame`、`WebPDemuxNextFrame`，也有 Image I/O 的 `CGImageSourceCreateWithData`、`CGImageSourceCreateImageAtIndex` 及 WebP 影格時間、循環屬性。套件另附 SDWebImage 5.19.7；公開 SDWebImageWebPCoder 也使用 libwebp。這些匯入與套件證據未綁定哪個框架處理 4449906、4448071 或 Reaction，無法推出 app 專用的入口及中間步驟。 [Apple Image I/O](https://developer.apple.com/documentation/imageio) · [Google libwebp API](https://developers.google.com/speed/webp/docs/api) · [SDWebImage 公開 WebP coder](https://github.com/SDWebImage/SDWebImageWebPCoder)

| 樣本 | 容量 | Image I/O | 瀏覽器 |
| --- | ---: | --- | --- |
| App `typing_spinner` | 102,932 bytes | 168×108，17 幀 | 兩引擎可解碼，ImageDecoder 貼圖軌 17 幀 |
| App `chatroomImgContextReactionitem002` | 35,584 bytes | 60×60，32 幀 | 兩引擎可解碼，32 幀 |
| App `emoticon_workthrough_04` | 828,340 bytes | 600×520，126 幀 | 兩引擎可解碼，126 幀 |
| 4 件聊天用 CDN 回應 | 1,151,964 bytes 合計 | 0／4 有可解碼首幀 | libwebp `webpinfo`、Chromium 158、WebKit 27.2 的 `img.decode()` 和 ImageDecoder 均無法解碼 |

對照檔只驗證解碼工具，與聊天 Reaction 素材代碼沒有對應關係。測試只碰一般公開解碼 API，未呼叫 App 的私人入口。

### 假設及後續決策

| 假設 | 證據與處置 |
| --- | --- |
| 標準 WebP，只是 MIME、HTTP 壓縮或協商造成失敗 | 以相同本機位元組直接交給多個標準解碼器仍失敗。此前標頭協商已排除，不再做。 |
| 不完整下載或可用標準格式的簡單檔頭修補 | 已有重複完整 HTTP 回應的 SHA 穩定，四件皆有一致的固定開頭及結構化尾段，且未見 RIFF、VP8X 或全域 ANIM。單純補 RIFF 無法證明首幀、畫布和循環。暫未實作重建。 |
| Kakao 特有容器、一般轉換或受保護封裝 | 前段差異、相同 magic、尾段有完整可辨識的幀結構，共同支持素材交付格式具有結構。尚缺官方規格、正式匯出或能觀察到的公開前處理證據。無法將它定性為單純改碼，也無法定性為加密或存取保護。 |
| 官方合法輸入 | 官方完成指南定義作者交付的標準 WebP。Viewer 預覽已持有的檔案，Animator 從既有素材製作輸出，兩者未提供這批商品檔的匯出／轉換介面。官方商店有商品預覽，但目前沒有可核對指定兩套與 Reaction 代碼逐件相符、可完整播放的公開來源。Kakao 公開 API 文件也未找到對應匯出或解碼端點。下一步以對應得到原始代碼的官方公開預覽，或作者／權利人提供的標準檔為主。 [Kakao 完成指南](https://emoticonstudio.kakao.com/guide/process/completion) · [Viewer](https://emoticonstudio.kakao.com/viewer) · [Animator](https://emoticonstudio.kakao.com/guide/docs/webp-animator) · [官方商店](https://e.kakao.com/) · [官方 API](https://developers.kakao.com/docs/en/rest-api/getting-started) |

### 瀏覽器可行性

- 以正式 Reader Origin、無憑證、無 Referer 查詢，四件 CDN 回應都沒有 `Access-Control-Allow-Origin`。對 4448071 和一件 Reaction，在 Chromium 和 WebKit 的正常跨來源 `fetch` 均拒絕。隔離頁的位元組已在同來源可讀時仍解碼失敗。頁面因而有兩個獨立門檻。可直接嵌入的標準圖片可走原生 `<img>`，但不會賦予腳本讀取密文或非標準資料的能力。現階段維持既有 PNG 直載、貼圖標籤和 Reaction 降級。 [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
- 若取得官方規格證明可做相容性轉換，且取得可合法讀取的位元組，優先以 JavaScript 做有界容器處理並交給瀏覽器原生 WebP 解碼。只有需要公開標準 codec 的備援時才評估以 Worker 執行 libwebp WASM，再限制尺寸、幀數和並行。WASM 無法解除 CORS，也無法替代缺失的格式規格。 [WebAssembly](https://webassembly.org/) · [libwebp API](https://developers.google.com/speed/webp/docs/api)
- 測量僅是本機瀏覽器第一次 `img.decode()` 時間。三個標準對照，Chromium 約 0.3–2 ms，WebKit 約 4–6 ms，重複測量波動受快取和動畫排程影響。這些數字不能當作播放、CPU、電池或手機 Safari 的基準。兩個引擎可解碼標準 WebP 對照，指定動態素材無可測的播放表現。
- 以 RGBA 8-bit 的單一畫布估算，360×360 一幀 518,400 bytes；若一次保存 20 個完整畫布，約 9.89 MiB。180×180 的 20 幀約 2.47 MiB，另有解碼器、合成與輸入記憶體。實際設計應少量逐幀緩存、將可視區外停播、以既有簽署清冊按需載入。57 件的公開輸入合計約 11.67 MiB，這是整批下載估算，日常應只抓可見且首次使用的項目。尚無來源可合法接入，因此本輪未建立新代理、WASM 套件或資源庫。

## 可重現步驟

1. 在原生 App 外以 `otool -L /Applications/KakaoTalk.app/Contents/MacOS/KakaoTalk` 及 `nm -u -arch arm64` 篩選 `ImageIO`、`CGImageSource` 和 `WebP`。從 Framework 的 `Resources/Info.plist` 讀版本。對三個已知對照在同一公開 Image I/O 程序執行 `CGImageSourceGetCount` 和 `CGImageSourceCreateImageAtIndex(..., 0, ...)`。
2. 從 `item.kakaocdn.net/dw/` 按表中四個精確代碼取 `.webp`，各檔限定 2 MiB，輸出 `shasum -a 256`、`wc -c`、`webpinfo -summary` 及第一個 ANMF offset。與前次公開樣本做 `cmp`。從第一個 ANMF 按 little-endian 長度與偶數 padding 檢視連續區塊，只有長度在界內、內層已知的幀列入統計。
3. 在既有 App 的 Resources、媒體快取、Emoticon 和 commonResource 先以精確代碼、檔案大小篩選一般檔案，才對命中的檔案讀 SHA-256。在隔離快取副本上查 `cfurl_cache_response.request_key` 及 `cfurl_cache_receiver_data.receiver_data` 大小，複製前後檢查原快取 inode、大小與 mtime。報告輸出去識別數字。
4. 用隔離 Chromium、WebKit 的合成空白頁固定 Origin，標準檔和四件樣本以同來源 Blob 測 `img.decode()` 和 ImageDecoder。CDN 另用無憑證的標準 `fetch` 測 CORS，保持瀏覽器檢查有效。實驗資料只留私有暫存，不納入 Git。
