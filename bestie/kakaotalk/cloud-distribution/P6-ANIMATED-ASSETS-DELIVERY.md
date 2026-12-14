# Reader 動態貼圖與 Reaction 接入候選

## 真實素材驗證所需條件

| 路徑 | 所需使用依據 | 技術輸入 |
| --- | --- | --- |
| 權利人提供標準動畫 | 素材的權利人或有授權權限的提供者同意 Reader 的本機驗證、加密重製、託管及向指定受眾提供。UAT 和正式受眾以實際允許範圍為準。正式站預計提供給持正式解鎖連結的訪客。 | 一件完整動態貼圖和一件完整動態 Reaction 的標準 WebP，分別附原生代碼。貼圖還要以原生證據對應穩定訊息 ID。兩類可獨立驗收。 |
| 只有 Kakao 封裝檔 | 另確認允許解除封裝／轉換的依據。若屬法律所指技術措施，須核對權利人或有權授權的主體是否允許這項行為，或適用何種法定例外。一般素材呈現授權的範圍，須和解封裝的依據分開判斷。 | 附經允許、可用的轉換方式或標準輸出，以及可對應原始幀、透明度、時間和循環的證據。Reader 素材建置只接受完整的標準 WebP。 |

加密託管會生成站方保存及分發的副本。即使只有持連結者能解密，也應依實際儲存及傳遞方式核對授權範圍。智慧財產局函釋區分原始站直接嵌入與自行下載上傳。前者的判斷不能套用到本站加密託管，免費或曾在聊天室出現也無法單獨證明授權。公開可取得位元組、先前的前段機制研究和合成試驗無法單獨確認技術措施的法律分類或例外適用。 [智慧財產局對連結和重製的說明](https://www.tipo.gov.tw/tw/copyright/692-15414.html) · [嵌入函釋](https://www.tipo.gov.tw/tw/copyright/692-33524.html) · [著作權法第 80 條之 2](https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=80-2) · [認定要點](https://law.moea.gov.tw/LawContent.aspx?id=FL038733)

本次盤點尚無可確認使用及轉換依據的指定完整動畫驗收樣本。具備標準原檔時，流程沒有 Kakao 封裝還原依賴，也不受原 CDN 的 CORS 限制。只有非標準封裝及無法透過 CORS 取得位元組的網址時，兩者各是獨立的技術障礙。 [原生處理與 CORS 證據](P6-NATIVE-WEBP-PIPELINE.md)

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

這是候選程式的隔離驗收。真實樣本、公開 UAT 的完整播放、iPhone Safari 峰值與正式發布仍待有充分使用依據的來源。正式 Reader、素材清冊及後端均維持現況。
