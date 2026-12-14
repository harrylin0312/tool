# KakaoTalk 動態貼圖實際載入觀測

2026-12-14，台灣時間。以使用中的 KakaoTalk for Mac 26.10.0 正常開啟聊天室，跳到兩張既有貼圖所在位置。觀測範圍限原生媒體快取、檔案中繼資料與開啟檔案取樣。前一輪的公開 CDN 位元組與 SHA-256 作為固定對照，本輪沒有重發 CDN 探針。先前靜態與標準解碼測試見 [原生處理管線研究](P6-NATIVE-WEBP-PIPELINE.md)。

## 直接證據

| 本機貼圖位置與對照代碼 | 原生快取建立時間 | 原生素材與既存公開 CDN 檔 |
| --- | --- | --- |
| 12-14 12:11:04，`4448071.emot_003.webp` | 21:06:04.626，正常開啟聊天室後、搜尋定位前 | 382,874 bytes，逐位元組相同，SHA-256 `23046ba358047f96fdceacbb58b38fc2915ba0c99215bc7e9ebb2f8118eda048` |
| 12-02 13:00:48，`4449906.emot_007.webp` | 21:07:45.146，導航至較早貼圖後 | 396,900 bytes，逐位元組相同，SHA-256 `92cd461891e91cbee25d21046d4729bb076bec19aede1f13e2f461cfd58cc41f` |

- 兩張貼圖都在原生聊天室顯示了可見畫面，與各自原生訊息的時間和媒體代碼對應。前者在房間剛開啟時先進快取，顯示與快取有時間差。這支持 App 有預先載入行為。
- 開啟前 CFNetwork 快取索引沒有兩件的精確 request key。21:07:05 的快照新增第一件、21:08:06 的快照已同時有兩件。兩筆 key 均精確對到前次使用的公開 HTTPS 路徑，無 query 或 Fragment。另一層 `Caches/Items` 下各新建一份非標準素材檔，與固定 CDN 對照完全一致。
- HTTP 索引的 `isDataOnFS=1` 指向另一組 `fsCachedData` 檔案，其大小分別為 383,152 和 397,184 bytes，均與上表的素材本體不同。完整素材及其前綴均無法在兩個 HTTP 層檔案中做連續位元組比對。這只表明兩層保存的表示不同，未確認 HTTP 快取表示的格式，也未把它當作貼圖原件或加密證據。
- 21:05:43 至 21:11:54 的 6 分 10 秒窗口，受監看位置新建 7 件同類封裝、24 件 PNG、45 件其他檔案，沒有標準 RIFF/WebP 的新增或變更。其餘 PNG 沒有可驗證的目標貼圖對應。兩款比較用動態 Reaction 沒有精確 request key，因此這輪的直接對應只適用於兩件貼圖。
- `lsof` 做了 314 次開啟檔案取樣，沒有取得兩件目標的瞬間讀取紀錄。此工具是檔案描述符快照。檔案中繼資料輪詢可觀察持續存在的資料，可能漏掉極短存續檔案。Apple `fs_usage` 實際回報需要 root，本輪沒有升高系統權限。 [Apple 檔案活動診斷](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/FileSystem/Articles/FileSystemCalls.html)

## 支持的假設與技術界線

| 假設 | 更新後的判定 |
| --- | --- |
| App 只取得另一份標準 WebP，公開非標準檔沒有進入這兩件的原生媒體流程 | 這次觀測不支持。兩件的公開 URL 都進入原生 HTTP 索引，原生 App 素材層留下完全相同的非標準檔，且在正常聊天室流程中看到兩件的畫面。 |
| 原生流程在顯示前有額外處理，可能使用記憶體圖像或未持久保存的表示 | 得到較強支持。原生 App 可顯示，公開標準解碼器拒絕相同位元組，受監看目錄也沒有對應的標準 WebP 輸出。實際 renderer 輸入、暫態資源和中間步驟仍未取得，無法區分自訂容器、一般轉換或存取保護。觀測未驗證首幀及循環是否完整。 |

公開 Image I/O、libwebp 能讀作者標準 WebP，先前驗證過這些工具無法直接讀本案位元組。原生 `4449906` 貼圖的右鍵選單有 `View more` 和 `Capture Chats`，未提供素材另存或匯出。點開 `View more` 後，這次未取得可核對代碼的官方預覽或匯出頁。官方作者指南、Viewer 與 Animator 仍是處理已持有標準素材的路徑。目前沒有足夠依據把未知前段視作可自行轉換的格式。下一步只在取得官方格式、可核對的正常官方預覽，或合法取得的完整標準素材時重啟該段工作。 [Kakao 作者標準](https://emoticonstudio.kakao.com/guide/process/completion) · [官方 Viewer](https://emoticonstudio.kakao.com/viewer) · [官方 Animator](https://emoticonstudio.kakao.com/guide/docs/webp-animator)

## 重現方式及運行保護

1. 在開啟目標聊天室前建立基線。以每約 220 ms 的中繼資料輪詢監看 KakaoTalk 沙盒的 Caches、WebKit、Emoticon、暫存與 commonResource。排除符號連結、保留相對於觀測範圍的時間與去識別別名。以約每秒一次的 `lsof -nP -p PID -Fftn` 補充一般檔案取樣。
2. 以既有授權來源定點核對兩張圖片的發送時間，在 App 內使用原生搜尋導航至鄰近訊息，再確認貼圖實際可見。第一件先記錄聊天室開啟後的快取，第二件記錄導航前和畫面後的時間戳。
3. 只針對本輪新增或變更的一般檔案，按媒體 magic 和上限 2 MiB 讀取。比對前後 inode、size、mtime 與 ctime，確保雜湊期間未改動，再對固定 CDN 樣本做全檔位元組比對。正常 CFNetwork `Cache.db` 和 WAL 在原檔狀態穩定時複製到私有隔離目錄，僅從副本查 `cfurl_cache_response.request_key`、`cfurl_cache_receiver_data.isDataOnFS` 和外部檔案參照。未解析外部快取的不明區段。
4. 關閉研究開啟的聊天室視窗，恢復原生聊天列表，原 App 程序持續運行。操作走 KakaoTalk 平常的查看流程，App 可自行更新已讀或一般快取。正式程式、簽署、系統權限及資料結構沒有調整。結束後 Capture 仍可擷取，Repository 就緒，本機可信發布 8044。快取副本清除；私人聊天、原生快取副本、螢幕畫面與搜尋內容均不入 Git。

## 原生轉換邊界

本輪只讀取已安裝 macOS KakaoTalk 26.10.0 的 arm64 Mach-O。把 ObjC class list、relative method entry、selector reference 與直接呼叫點交叉對應，限定在收到的貼圖快取、動態圖像初始化與標準 WebP 解碼三段。讀取的是磁碟上的執行檔，沒有附掛、啟動或變更程序。

| 路徑 | 可核對的實作證據 |
| --- | --- |
| 既有貼圖快取到動態圖像 | `DTResourceManager` 的 `cachedEmoticonWithItemName:needAsync:completion:` 路徑先取快取資料，存在呼叫 `decryptData:withKey:` 的分支，再初始化 `KDIAnimatedImage`。這是實際呼叫點，可確認原生貼圖路徑有以金鑰解密的階段。 |
| 動態縮小表情到圖像 | 同一資源管理類別的動態縮小表情快取路徑也在圖像初始化前呼叫 `decryptData:withKey:`。這表明該階段並非只出現在單一貼圖 UI。這次未把某個聊天室 Reaction 代碼對到此分支。 |
| 動態圖像到標準 WebP | `KDIAnimatedImage` 的 WebP 載入方法依輸入資料的 bytes 和 length 呼叫 `WebPDemuxInternal`。後續逐幀路徑呼叫 `WebPDemuxGetFrame` 和 `WebPDemuxNextFrame`。標準 libwebp 位於前處理之後。 |

上一輪的原生顯示及快取證據，加上這次找到的解密呼叫，能將問題定位在 KakaoTalk 的資源處理層，與假設「只要補上標準 RIFF 檔頭」不符。靜態呼叫資訊無法證明兩張指定貼圖各自執行了哪個條件分支、哪些位元組受保護或完整封裝規格。此研究在辨認出以金鑰解密的路徑後結束對該封裝的相容性分析。沒有可公開使用的解碼入口、格式規格或匯出介面可供獨立 PoC。可用的相容性來源是有正式使用依據的標準素材或官方支援的匯出。

評估過的替代路徑有 Apple Instruments 呼叫樹、靜態 Mach-O 歸因、以及使用官方輸入的獨立 PoC。呼叫樹可能補足指定樣本的條件覆蓋，但只能看到取樣呼叫，不能提供資料格式，且正式 App 的簽章未開啟 `get-task-allow`，本輪沒有附掛。靜態方法已回答是否存在解密階段。獨立 PoC 的前提是官方允許的、可驗證的輸入與格式，在取得前沒有進行。 [Apple 呼叫樹](https://developer.apple.com/documentation/xcode/analyzing-cpu-profiles-with-call-tree-views)

重現時可在唯讀副本上用 `otool -arch arm64 -ov` 解析類別及 selector slot，再以 `otool -arch arm64 -v -s __TEXT __objc_stubs` 對應 selector 用於哪個直接呼叫，最後用 `llvm-objdump` 核對上述函式範圍內的呼叫順序。查核範圍停在函式名稱和資料進入階段，未擷取參數、素材或執行期資料。正式 Reader、KakaoTalk 與 Capture 均沿用既有版本。

## 官方取得渠道補查

- 兩件原生訊息的名稱與替代文字均為 Kakao 的通用貼圖標籤，沒有可用於對應官方商店商品的識別資訊。補查 `4448071` 的原生 `View more`，同樣未出現可歸因的詳情頁或匯出選項。以兩個代碼及圖中文字查公開商店，未找到能逐件核對的商品。
- Kakao 作者指南將聊天室動畫、縮圖及商品代表圖列為獨立素材，且動畫的縮圖可以是最後一幀。作者 Viewer 接受既有製作檔做預覽，找不到按已發送訊息或素材代碼匯出完整動畫的功能。即使取得商品頁，也須額外核對逐件一致性、完整幀數與可使用方式，商品縮圖只能作辨識線索。 [官方作者指南](https://emoticonstudio.kakao.com/guide/process/completion) · [Viewer 使用指南](https://emoticonstudio.kakao.com/guide/docs/chat-preview)
- 已核對官方商店連向 [Kakao 貼圖客服一般詢問表單](https://cs.kakao.com/requests?locale=ko&service=94)。表單要求聯絡資訊，未送出詢問。對這兩件，後續取得正式商品與作者對應、官方允許嵌入的完整動畫，或權利人可提供的標準原檔其中之一，才有可驗證的獨立接入條件。

詢問內容可限定為公開素材代碼與唯讀用途，無須提供聊天室、帳號、原生快取或解鎖資料。

> 안녕하세요. 카카오톡 이모티콘 `4449906.emot_007`과 `4448071.emot_003`에 해당하는 공식 상품명과 작가를 확인할 수 있을까요? 기존 메시지를 읽기만 하는 채팅 기록 뷰어에서 해당 이미지를 표시할 수 있도록 공식 공개 애니메이션 미리보기 링크, 지원되는 내보내기 방법 또는 원본 파일 이용 허가 문의 경로가 있는지도 알려 주시면 감사하겠습니다.
