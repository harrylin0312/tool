# P6 原生訊息、貼圖與反應調查

2026-12-03，Asia/Taipei。基準程式 `9a3bc5e49ba34207fa4002bff73e3feea4799cb3`。本輪只讀核對正式來源、App 資源及指定樣本，未改程式、運行設定或部署。

## 群組系統通知

正式發布 5194 先前確認 690 筆、Reader 主聊天室 673 筆。這次用正式擷取設定的雙 ID 核對來源，於本機 20:37 複驗同一房間的唯讀 DB/WAL 快照，共 6,834 筆原生列，695 筆 `type=0`。原生 scope 分組為 1：656、2：17、3：22，39 筆有正數 thread ID。依 scope 排除 17 筆所得 678 只是初步計數，Reader 仍依能否解析 thread root 判定主畫面。原生快照與發布 5194 的統計屬於不同截點。

所有 695 筆系統列正文都是具 `feedType` 的參數物件，沒有完整原生通知句子，也沒有無法解析的列。下表的介面文案依已安裝 Mac App 韓文語系資源及既有行為核對。代碼與個別畫面分支未全部在 App 逐筆重演。[App 以外的代碼佐證](https://raw.githubusercontent.com/storycraft/node-kakao/master/src/chat/feed/feed-type.ts)、[KakaoTalk 資料結構研究](https://caislab.kaist.ac.kr/publication/thesis_files/2020/NBMS.pdf#page=28)。

| feedType | 原生筆數 | 正文參數 | App 呈現／繁中還原 |
|---|---:|---|---|
| 4 | 471 | `members[]`，元素 `nickName,userId` | 開放聊天室加入。App 有姓名佔位模板，可依成員組合「某某加入了聊天室」。多人分隔及省略樣式待畫面核對。 |
| 2 | 49 | `member{nickName,userId}` | 離開。App 有姓名佔位模板，可組成「某某離開了聊天室」。 |
| 14 | 127 | `logId,hidden:true` | 收回。現有回歸已驗目標原文、譯文及引用預覽遮蔽。App 有訊息已刪除模板，可用「訊息已收回」。 |
| 13 | 5 | `logId,type` | 早期客戶端的 OpenLink rewrite feed，App 有對應的遮蔽類文案家族。現有參數不足以確認新版本的分支及原因，保留未知。 |
| 25 | 35 | `logId,targetRevision,hidden:true` | 有明確目標列及 revision。未驗證 App 是否顯示通知、取代訊息或僅更新內部狀態。不得按 14 處理。 |
| 26 | 8 | `logId,hidden:false,coverType:"openchat_blind",chatLogInfos[{logId,type}]` | 有 Open Chat 遮蔽相關標記。App 有一般、管理員、參與者遮蔽等不同模板。這組的 `hidden:false` 語義和實際 UI 分支未驗證，避免把它當成已收回或自動解除遮蔽。 |

`type=26` 的訊息列和 `feedType=26` 的系統事件是不同欄位。建議先審核 2／4 的固定繁中模板與原生事件姓名，保留 14 的現有遮蔽行為，其餘三種待確認。人名直接用事件當時留下的顯示名並作文字跳脫，缺名用通用稱呼。避免把整包 JSON 送去翻譯或把未知事件猜成使用者行為。若要驗證 App 分支，可於隔離房觀察受控事件與對應的 row delta。

[原生擷取](../native-v2/core/source.py) 已保存事件正文與 type、scope、revision、status 等欄位，回覆證據走原生附件的白名單投影。P3 加密發布、P4 簽署及 P5 v2 索引分發保留正文與穩定物件識別。[Reader adapter](../reader-v2/adapter.mjs) 目前讀到 `feedType`，一般事件以通用文字呈現，14 另行遮蔽。已知 2、4、14 不缺來源欄位。13、25、26 首要缺口是語義與 App 行為證據，不能靠新增擷取欄位保證。

## Reader 未辨識的原生類型

目前 adapter 只把原生 0 歸為系統、1 歸為文字。下表覆蓋同一快照的其餘 768 列，數量含各 scope 與收回前類型，實際「其他訊息」畫面會受可見性及收回遮蔽影響。高位變體以該列附件與正式來源欄位比對，沒有把所有類型一律去除旗標。[對照類型定義](https://raw.githubusercontent.com/storycraft/node-kakao/master/src/chat/chat-type.ts)。

| 原生 type | 筆數 | 辨識證據及建議 |
|---|---:|---|
| 2／16386 | 107／2 | 有尺寸、原圖及縮圖欄位。顯示「圖片」，不取檔。 |
| 27 | 10 | 有同批圖與縮圖陣列。顯示「圖片」，不取檔。 |
| 3／16387 | 47／6 | 有影片時間、尺寸及影片資料欄位。顯示「影片」，不取檔。 |
| 12／16396 | 28／1 | 貼圖參照有檔名與標籤，此類已驗過靜態 PNG 樣本。顯示「貼圖」。 |
| 20／16404 | 118／1 | 貼圖參照，此類已驗過動態 WebP 樣本。素材實際格式仍以檔頭為準。 |
| 25 | 1 | 帶 `xconVersion` 的貼圖類參照。未驗檔案解碼，不列入素材部署。 |
| 6 | 1 | 貼圖樣式附件，有 `sound` 與縮圖欄位。疑似有聲變體，未驗聲音，不納入首批實作。 |
| 26／16410 | 322／8 | 原生回覆正文及 `src_*` 證據，應按訊息正文及回覆渲染。與 thread 關係可同時存在，不能以 thread 取代引用。 |
| 16385 | 111 | 正文與文字／連結格式附件；高位變體的精確語義待驗。 |
| 16402 | 1 | 檔名、大小和 URL 欄位，文件候選。 |
| 71 | 4 | 結構化 `P/C` 卡片，未通過現行 Mac 樣本的卡片子類型核對。 |

圖片與影片的純文字標籤已可用現有 P2 type 設計。指定貼圖渲染需補擷取最小參照（套號、項次、已驗格式，可選 alt），並保留最新版正文／撤回條件。不要把附件原文、來源 URL、`kid` 或任何授權參數送入發布器。

## 指定貼圖集 4449906

已確認使用者截圖是 `4449906.emot_007.webp`，原生列只有這一個項次，出現 1 次。`name` 是通用貼圖標籤，正式商品名未知。未擴大至其他套。原生貼圖名稱遵循 `<pack>.emot_<三位序號>.<格式>`，已驗證指定檔，不能從序號推定整套全集。已安裝 App 的素材根目錄為 `/Applications/KakaoTalk.app/Contents/Resources/`，原生沙盒根目錄為 `~/Library/Containers/com.kakao.KakaoTalkMac/Data/Library/`，檢查其中 `Application Support/com.kakao.KakaoTalkMac/Emoticon/`、帳號作用範圍的 `commonResource` 及 `Caches/Cache.db`。App 的 `KakaoTalkEmoticons.Bundle/Emoticons-v2.plist` 含資源清單。以上未定位這一套的完整本機目錄或清單，Cache.db 也沒有相符 request key。公開 CDN 單品路徑可取得第 007 項，單套 ZIP 候選回 HTTP 404。[公開路徑格式對照](https://raw.githubusercontent.com/sjh001111/kakao-emoticon-bot/master/util.py)。

| 範圍 | 完整數量 | 已取得 | 缺少 | 位元組 |
|---|---:|---:|---:|---:|
| 4449906 完整套裝 | 未知 | 1 | 未知 | 未知 |
| 快照中此套實際使用 | 1 | 1 | 0 | 396,900 |

實際使用範圍的最小值、中位數、P95、最大值都是 396,900 bytes（樣本 1）。360×360、透明背景、20 幀、每幀 90 ms、每輪 1,800 ms、容器 loop count 4，各幀為無失真 WebP。App/CDN 回傳樣本不是直接可解碼的 RIFF 開頭。本機只還原容器開頭，檔案大小不變，沒有重新編碼幀、縮圖或壓縮原始動畫。原始包裝不可直接當 WebP 載入。還原後實際在 Playwright WebKit 27.2 與 Chrome 158 渲染 360×360，定時取畫面雜湊分別觀察到 3 與 4 種畫面。這是本機引擎樣本，Safari App 與 iPhone 尚未實機確認。[WebP 容器規格](https://developers.google.com/speed/webp/docs/riff_container)、[Safari WebP 支援](https://webkit.org/blog/11340/new-webkit-features-in-safari-14/)。

整套部署成本在權利人清冊取得前只能寫為 N 個檔、總和 ΣS。只部署聊天室實際使用的已驗範圍為 1 個檔、396,900 bytes。敏感內容不打包，未取得發布權利之前保留貼圖標籤。CDN 可讀取、購買或在 KakaoTalk 內使用皆不能證明 Reader 可重新散布。完整套裝應由權利人提供合法可用的素材與發布條款，或採符合條款的 Kakao 官方提供方式，未核准的缺項維持標籤。

## 訊息表情反應

`NTChatLogMeta` 的 `type=2` 以 room/link 與 logId 連接訊息，欄位有 `revision,content,extra,extraRevision,extraState`。其中 `content.rx[]` 的樣本為 `{k,o,c,a}`，`o` 是原生圖案代碼、`c` 是計數、`a` 可有在地化描述。先保留 `k` 做語義檢查。`extra.myRx` 涉及帳號自身狀態，不需要進 Reader。`type=1` 另外有 14 列，未證明是此處的反應資料。

本次彙整 989 筆 reaction 列，984 可配對目前訊息列、5 尚未配對，136 筆 `rx` 空、853 筆非空。全組共有 111 個代碼、1,933 個「訊息／反應代碼」觀察項、現存計數總和 14,556。這是快照目前的計數和，不能推算一生的點擊次數或反應人數。CSV 的計數包含未配對列，實作呈現應只發布可配對的可見列。四款經截圖驗圖的計數如下，CSV 含完整 111 碼頻率。

| 圖案 | 代碼 | 訊息／代碼項 | 快照計數和 | bytes |
|---|---|---:|---:|---:|
| 紅心 | 1200509_029 | 573 | 9,385 | 2,692 |
| 笑臉 | 1200509_001 | 102 | 329 | 5,108 |
| 藍色角色 | 1200283_034 | 59 | 177 | 10,057 |
| 粉紅角色 | 1200283_027 | 67 | 226 | 11,546 |

反應原生素材線索在同一沙盒的 `Caches/Cache.db`／WAL，`cfurl_cache_response.request_key` 透過 `entry_ID` 對應 `cfurl_cache_receiver_data`，大型值可由 `fsCachedData` 外存。已驗本機索引 12 個反應 PNG 路徑，該批 cache payload 有包裝，長度不等於原圖。從無私人參數的 Kakao 公開項目取得標準 PNG 時，以 IHDR、IDAT/IEND 及 `acTL` 辨識。命名為 `<pack>.emoji_<序號>.png`。App bundle 的 `chatroomImgContextReactionitem001.webp` 到 `006.webp` 是另一組介面圖示，與截圖那四款不同。針對 Cache.db 已索引的 12 個代碼各取一次，均驗得 180×180 透明靜態 PNG，合計 67,074 bytes。最小值 2,692、中位數 4,849.5、P95（nearest rank）11,546、最大值 11,546 bytes。四款與截圖完成視覺核對，另八款僅確認容器。其餘代碼的圖案與大小保留空白，未確認是否有其他動態反應。

空及非空 `rx` 同時存在，標示 revision 和額外狀態，不能由單一時間點斷定「取消最後一個反應」必定保留空列，或「改為另一反應」是否在同一 revision 內完成。未操作新增、取消、切換反應，也沒有完整的自然前後變動對照。既有 [來源擷取](../native-v2/core/source.py) 和 [P2 重疊掃描／對帳](../native-v2/core/sync.py) 查訊息本體，未取 `NTChatLogMeta`。因此即使舊訊息本體重掃，反應也無法補齊。

建議以獨立 reaction 增量處理。先確認 revision 是否可作跨列水位，如只在列內遞增，使用每個 room/logId 的 revision 和內容指紋、有限的輪巡窗口及週期完整對帳。相同 revision 卻內容不一致時留待核對；已證明為完整快照的空集合才清除已發布計數。反應投影只需圖案代碼、計數、穩定訊息參照、版本與移除狀態，毋須反應者身分。驗收需覆蓋舊訊息加入、減少與歸零、變更圖案及停機追趕。

## 零付費素材架構與流量

比較只用已驗第 007 項與四款對照反應，合計 **426,303 bytes／5 檔**。未含 TLS、HTTP headers、簽署清冊及部署協定開銷。每物件以 AES-GCM 12 bytes nonce 與 16 bytes tag 估算，五檔共多 140 bytes，未含封套。不同信任或授權範圍的密文須隔離。同一授權範圍內，已生成的同內容密文可按簽署摘要重用。

| 方案 | Mac 與部署 | 訪客冷開／快取 | Worker 與 DO 成本 |
|---|---|---|---|
| 獨立 Pages 靜態庫 | 單套樣本至少上傳一次 426,303 B，素材有異動才獨立發布 | 全看完至多 5 檔，熱快取未淘汰時重訪 0 body bytes | 靜態路由且不過 Functions 為 0 Worker 請求 |
| 現有 Pages 一起發布 | 新前端部署攜素材 manifest，任何前端發布都要處理該組素材。平台是否省略上傳相同內容需實測 | 同上，同 origin 可簡化 CSP 與 CORS | 靜態路由為 0 |
| Worker／DO 按需供應 | 同等素材另有認證上傳及 DO 持久化，若使用現有 P5 DO，會與訊息爭用容量及處理資源 | 5 次無快取素材 GET，按畫面縮小至實際需求 | 假設每檔一次 Worker 與 DO 轉送，冷看全套為 5 Worker、5 DO 請求及所需 SQLite 讀取，2,500 次為 500 位訪客各冷看一輪的該類請求量 |
| 完整部署、按需取得 | Mac 上傳與儲存按全集，成本未知 | 只下載畫面見到的唯一物件。訪客用量不隨全集大小直接成長 | 取決於靜態或動態供應 |
| 全部預載 | 素材更新即影響預載清單 | 已驗五件即 426,303 B，500 個冷訪客合 213,151,500 B，尚未看貼圖也付流量 | 靜態為零 Worker，經動態轉送才計 Worker |
| 可視範圍延遲載入 | 發布成本同一素材集合 | 畫面沒有媒體為 0，只有四反應 29,403 B，只有兔子 396,900 B。持久快取命中時可無下載 | 建議搭配靜態供應，無須將請求送到 P5 Worker |

Cloudflare 的非 Functions Pages 靜態請求免費且無限量，Free 的每站檔數 20,000、單檔 25 MiB。Git 整合 Free 每月 500 builds，若改 Direct Upload 另核對其部署方式限制。以上是平台上限及估算，沒有在本輪實際消耗額度。[Pages Limits](https://developers.cloudflare.com/pages/platform/limits/)、[Pages Pricing](https://developers.cloudflare.com/pages/functions/pricing/)。

待權利與協定審核後，首批建議用獨立 Pages 靜態素材庫，內容定址且採可視範圍載入。素材 ID、密文摘要、格式與長度由簽署清冊綁定，Reader 只向固定允許來源取檔，驗證摘要、解密後才交由瀏覽器播放。已驗密文可以持久快取，重新開啟須按當前簽署清冊確認適用。若同一素材重用已生成的密文，避免每版重加密並保證 nonce 不重複用於新內容。以有界併發、超時及標籤降級處理失敗，原文、譯文與反應計數不等待素材。反應同步走獨立低優先通道，密文以外不傳送私人 URL 或聊天內容。

## 重現方法與證據限制

1. 讀既有 Capture 設定，使用 [capture／NativeSnapshot](../native-v2/core/source.py) 建立權限受限的暫存配對快照，比對 SHA、DB/WAL 穩定性及房間雙 ID。以 `NTChatMessage.chatId` 限定房間後按 `type` 及 `scope` 分組。對 `type=0` 解析正文 JSON，按 `feedType` 及鍵／型別計數，只輸出聚合資料。
2. 以同一房間的附件查找精確套號及項次，保留用量計數，不複製附件原文。用 `webpmux -info` 檢查還原後原始串流，按幀時間欄求和。反應以 PNG signature、IHDR 與 animation control chunk 檢查。
3. 反應透過 `NTChatLogMeta` 按 `chatId` 與 `type=2` 查詢，用 `logId` 核對原生訊息，對 `content.rx[].o/c` 聚合。比較 cache 檔名及公開原圖前先去除查詢參數，不輸出原生 message ID、帳號或參數。
4. 瀏覽器測試使用本機臨時 `img`，分時取元素畫面雜湊，確認動畫換幀，沒有上傳畫面。瀏覽器樣本沒有量測流量。容量百分位以實際取得檔案計算，不把未取得資產補成零。

[去識別素材與使用統計 CSV](P6-MEDIA-INVENTORY.csv)。尚待確認的項目為 13／25／26 的逐型 App 呈現、貼圖套裝正式名稱／全集及散布授權、未驗反應圖案與動態素材、舊訊息 reaction 的前後 revision 行為，以及 Safari App／iPhone 的實際播放。這些限制不妨礙先審查已證實的通知模板與媒體標籤。
