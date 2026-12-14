# P6 媒體介面對照

WebKit 390×844。照片與影片內容是公開授權的測試素材，聊天室訊息與反應為合成測試。完整 Chromium／WebKit 320、390、430 px 及桌面矩陣隨交付保留於本機預覽。正式 Reader 維持現行版。

| 畫面 | 修改前 | 候選 |
| --- | --- | --- |
| 單圖與相簿 | [修改前](webkit-390-before-chat.png) | [候選](webkit-390-after-chat.png) |
| 全螢幕檢視 | [修改前](webkit-390-before-lightbox.png) | [候選](webkit-390-after-lightbox.png) |
| 影片播放前 | [修改前](webkit-390-before-video-before.png) | [有封面](webkit-390-after-video-before.png) · [無封面](webkit-390-after-video-without-cover.png) |
| 影片播放後 | [修改前](webkit-390-before-video-playing.png) | [候選](webkit-390-after-video-playing.png) |

## 驗收照片來源

- `single.jpg` 使用 Z3lvs 的 Teton Range 照片（CC0）。 [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Teton_Range_across_sagebrush_flats,_Grand_Teton_National_Park.jpg)
- `second.jpg` 使用 Kimberly Finch 的 Jackson Lake 照片（NPS 公開領域），同時作為合成影片的畫面及測試封面。 [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Jackson_Lake.jpg)
- `portrait.jpg` 使用 Jon Sullivan 的 Grand Teton National Park 照片（公開領域）。 [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Grand_teton_national_park.jpg)

三張縮圖以各原圖縮至 180 px 寬並保持長寬比，另存為 `single-thumb.jpg`、`second-thumb.jpg`、`portrait-thumb.jpg`。重現方式見 [工程報告](../../../cloud-distribution/P6-MEDIA-UX-ACCEPTANCE.md)。
