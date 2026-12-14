# Reader 動態貼圖與 Reaction 接入候選

## 真實素材本機驗證與發布的界線

已取得 `4448071.emot_003.webp`、`4449906.emot_007.webp`、`1400731.emoji_001.webp`、`1400731.emoji_002.webp` 的原始封裝，四件仍存在於本機研究暫存。前兩件已確認與原生 App 的素材快取逐位元組一致。既有分析定位到前 128 bytes 的轉換與標準 WebP 解碼交接。合成測試已完成，真正的 Kakao 樣本還原及影格核對仍是本專案的工程工作。無須另提供檔案、轉換工具或已還原的 WebP。 [原生觀測與封裝分析](P6-NATIVE-WEBP-OBSERVATION.md)

| 階段 | 所需依據與目前狀態 |
| --- | --- |
| 原始封裝的本機相容性驗證 | 使用現有檔案，在隔離環境轉換並檢查透明度、完整影格、時間與循環。尚無可確認涵蓋**對這批真實素材執行本機解除封裝及暫存輸出**的授權或適用例外。可具體向 Kakao 或能授權該措施的權利方確認，列出素材代碼與「只在本機做相容性驗證、暫存輸出、不上傳、不分發」的範圍。若已有許可，提供原有範圍即可。 |
| 對外託管及 UAT／正式發布 | 後續依實際階段另核對重製、託管、向指定受眾提供及期限。正式的預定受眾為持正式解鎖連結的訪客。發佈授權和 CORS 是後續工作，本機驗證不以取得它們為前提。 |

固定參數的前段加擾本身不足以認定該封裝是法定防盜拷措施。臺灣有還原工程例外；經濟部認定要點第十二點著重合法授權使用電腦程式、程式間相容性，以及必要且不侵權的範圍，規避規定並以電腦程式著作為對象。應分開判斷分析原生程式與解除包裝後取得點陣動畫。現有資料不足以確認該例外涵蓋後者，亦不足以認定本機轉換一定違法。 [著作權法第 80 條之 2](https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=80-2) · [經濟部認定要點第十二點](https://law.moea.gov.tw/LawContent.aspx?id=FL038733)

加密託管涉及站方保存與分發副本，應依實際受眾及傳遞方式核對其授權範圍。智慧財產局函釋對直接嵌入與自行下載上傳有不同判斷。合成測試與目前已部署的原生 PNG 引用不代表取得動態檔案的託管依據。 [智慧財產局對連結與重製的說明](https://www.tipo.gov.tw/tw/copyright/692-15414.html)

## 已完成的接入

- `public-platform/package-media-assets.mjs` 驗證完整 RIFF 邊界、WebP 容器、全影格中繼資料及每個動畫的 RGBA 估算上限，以原標準 WebP 位元組封裝，保留畫質、透明度、影格時間、合成和循環。封裝由既有資料集的 Reader 金鑰加密，沿用發布者 pin 簽署清冊。相同檔案在同一包只加密一次。輸出只有上傳用 `site/` 和獨立 Reader 設定，簽署私鑰及 Reader 金鑰只由本機檔案載入。64 MiB 是單一檔案以全幀 RGBA 儲存的建置上限估算，實際瀏覽器峰值有額外開銷。
- 素材站的 `/objects/*` 設定精確允許該 Reader Origin。同一物件以密文摘要定址，Reader 不帶 Cookie、拒絕重新導向，並於讀取快取與網路時都以清冊大小限制用量。Reader 的 CSP 僅增加配置中的素材 Origin，驗簽及驗證摘要後解密，密文留在 CacheStorage。可視範圍才載入。同時使用相同素材的元素共用 Blob URL，最後一個元素卸載時釋放。 [Cloudflare Pages 自訂標頭](https://developers.cloudflare.com/pages/configuration/headers/)
- 格式檢查由簽署清冊列出的原生代碼決定，支援 `4449906` 和 `4448071` 所用的貼圖編號格式。未列在新清冊的 91 款原生 PNG Reaction 仍走既有直接載入。簽署物件未通過驗證時，已核對的 PNG 可接手；其餘維持圖示／標籤與計數。貼圖動畫使用原有透明版面。

## 發布準備

輸入清單只在本機使用。授權文件可隨私人輸入另存，素材路徑及授權內容不進部署包。以下代碼僅示範欄位形狀，以實際核准的代碼和訊息關聯替換。

```json
{
  "assets": [
    {"code": "4448071.emot_003", "file": "sticker.webp"},
    {"code": "1400731_001", "file": "reaction.webp"}
  ],
  "stickers": {}
}
```

1. 使用既有私人 UAT 的 pin、發布者 PEM、Reader key，執行 `node public-platform/package-media-assets.mjs PLAN TRUST PUBLISHER_PEM READER_KEY NEW_OUTPUT UAT_READER_ORIGIN UAT_ASSET_ORIGIN`。需有 libwebp 的 `webpinfo` 和 `webpmux`。確認輸出的每幀 metadata、loop、記憶體估算與來源相符。
2. 先發布 `NEW_OUTPUT/site` 至既有隔離素材來源，確認從 UAT Reader Origin 可讀取密文。以 `KAKAO_MEDIA_ASSET_CONFIG=NEW_OUTPUT/reader-config.json` 呼叫既有 `package-reader.mjs`，發布到原 UAT Pages。使用真實 UAT 的穩定 ID 關聯貼圖，清冊必須由同一 UAT publisher 簽署。
3. 在真正聊天列驗證貼圖、Reaction、未含在清冊的既有 PNG 及撤回降級。以實體 iPhone Safari 驗收首幀透明、完整幀數、時長、循環和反覆離開視窗後的快取與記憶體。全新載入與重開各核對一次，另驗同步不受素材載入阻塞。正式站以其原 pin 和 key 另做一包，採素材先發布、Reader 清冊後切換。若使用既有素材專案，發布前保留仍受授權且由現行及預定回退清冊引用的密文，避免靜態部署拿掉舊物件。回退時恢復前一份可驗證的 Reader 與素材清冊。撤回授權時移除對應清冊列，並依授權範圍處理已託管副本。已保存於訪客裝置的副本無法由伺服器撤回。

## 目前驗收範圍

隔離 Chromium 與 WebKit 以 390 px 自製透明三幀動畫，驗證跨 Origin 密文、來源限制、簽署、加密快取、同一份素材用於貼圖與 Reaction、實際動畫、透明像素、同時使用共用物件 URL，以及卸載後釋放物件 URL。重掛從密文快取讀取；錯誤金鑰走降級。建置端確認兩個代碼只輸出一個密文物件，三幀各 260 ms，循環四次。96×64×3 幀的完整 RGBA 估算為 73,728 bytes，並非 iPhone Safari 實測峰值。

由 `node reader-v2/tests/media-view-browser.mjs` 可重現素材包、正式包裝腳本設定、動畫與瀏覽器驗收（需現有 Playwright、FFmpeg 及 libwebp）。`node --test reader-v2/tests/*.test.mjs` 可重現簽章、超界快取及其他 Reader 回歸。

這是候選程式的隔離驗收。真實樣本已在本機，待釐清本機轉換依據。公開 UAT 的完整播放、iPhone Safari 峰值與正式發布各依實際授權階段另驗。正式 Reader、素材清冊及後端均維持現況。
