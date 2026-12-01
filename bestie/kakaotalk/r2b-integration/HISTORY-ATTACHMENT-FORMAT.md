# 歷史補充附件 v1

此規格只定義可選附件。P2、P3 封套、P4 既有發布者簽署與 Reader 驗證順序維持原契約。隔離程式及測試使用合成資料，待另行接入公開白名單、發布與 Reader。

- 檔案路徑預定為 `/data/history-attachments/<manifest-envelope-sha256>.json`，Live 與備援以相同位元組供應。讀取時先完成主快照的既有驗證，再依精確摘要請求。404、不可解密、錯誤簽署或不符版本時維持既有顯示。禁止用其他主版本的附件補缺。
- 固定 JSON 陣列，以 UTF-8 編碼、無多餘空白。關聯 `scope` 為 `[dataset, generation, revision, end, manifestDigest]`。兩個 ID 是 16 位元組小寫十六進位，revision 與 end 是與主 Manifest 相同的規範十進位字串，摘要是 32 位元組小寫十六進位，來自主封套原始位元組。外層為 `[1, scope, nonceHex, ciphertextHex, signatureHex]`，上限 512 KiB。
- 以 32 位元組 Reader secret 為 HKDF-SHA-256 IKM，dataset 解成 16 位元組 salt，UTF-8 info 固定為 `kakao-reader/history-attachment/v1/aes-gcm`，衍生專用 AES-256-GCM 金鑰。每次密封使用獨立的 96-bit 隨機 nonce 及 128-bit tag。AAD 是 UTF-8(JSON(`["kakao-reader/history-attachment/aad",1,scope]`))。相同版本一旦發行，即保留同一份附件位元組。若審核集合改變，應隨下一個主發布版本提供。
- 使用與主快照可信 pin 相同的 P-256 發布者公鑰。ECDSA-SHA-256 簽署 UTF-8(JSON(`["kakao-reader/history-attachment/publisher",1,scope,nonceHex,ciphertextSha256]`))，簽章使用 64 位元組 IEEE P1363。驗簽先於解密。附件與原 P3 分用金鑰用途、簽署 domain 及 AAD。
- 明文為 `[translations,references]`。譯文每筆 `[historyId,historyVersion,bodySha256,zhHantText]`，人工引用每筆 `[fromMessageId,toMessageId,fromInputVersion,toInputVersion,source]`，來源固定 `manual-review`。兩表最多各 128 筆。同表 ID 唯一，按第一欄排序。譯文須符合歷史版本和原文 SHA-256。人工關係須符合兩端正文版本，且兩端均可見、未收回。已有原生引用時無條件優先（即使目標暫不可見）。Reader 輸出明示歷史譯文及人工核對引用，附件禁止攜帶原文、作者、引用預覽或帳號資訊。
- 快取以正式資料集與主封套 SHA-256 組合鍵保存密文。候選套用前重新檢查當前已驗證版本。這可拒絕跨版重播；刻意略過附件只會回到既有資料呈現。上線前核對接入、UI、收回與離線快取。

隔離審查以 ECMAScript `JSON.stringify` 的陣列輸出為唯一規範編碼。接收端拒絕 BOM、多餘空白及其他非規範表示，也以合成金鑰確認其他簽署用途的有效簽章無法通過附件驗證。隔離測試共 5 項；正式發布、快取及 Reader 整合留待審查。

## 隔離 UAT 接入方式

在專用 Live 私有狀態設定 `historyAttachments: true`，並經人工核對後建立同目錄的 0600 檔 `history-approved.json`。包含 `dataset`、`translations` 與 `references`。後兩欄使用上面的固定陣列格式，排序且去重；資料集必須等於當前發布資料集。Live 在發布新主封套前再次以可信投影核對資料及版本，只密封有效項目。審核檔不提交，無合法項目時不發附件。已發布的舊主版本不補寫附件。

獨立前端打包時加入 `--history-attachments`。只在具有效發布 pin 的 Reader 啟用。主快照先顯示，附件獨立完成驗簽及套用，缺件時到備援讀取，最後查找相符的本機密文快取。當前主版本已變更便取消舊請求並丟棄結果。不持久保存明文或解鎖金鑰。每資料集保留最近成功驗證的一份附件密文。備援匯出及 HTTPS 確認會核對該附件與主版本相符。

隔離測試命令如下。三來源測試在手機尺寸 Chromium 與 WebKit 使用獨立靜態、Live、備援服務，包含搜尋、原生引用優先、備援冷開、即時更新及離線重新整理。

```sh
node --test reader-v2/tests/history-attachment.test.mjs
node live-v2/tests/backup-auto.mjs
(cd public-platform && KAKAO_TEST_HISTORY_ATTACHMENT=1 KAKAO_TEST_BROWSER=webkit node package-browser.mjs ..)
```

正式站尚未啟用。實際歷史譯文和人工引用須沿用現有私下審核檔，以當前版本重新核對並在隔離候選試閱，之後才准備正式網頁及對應運行配置。
