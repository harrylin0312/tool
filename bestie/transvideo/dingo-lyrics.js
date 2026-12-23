// Dingo's chapter starts and the existing transcript anchor these performance notes.
const dingoLyrics = [
 {start:21,end:209.66,zh:'〈戀愛的條件〉｜用反差開玩笑：嘴上說要求不多，卻越列越多，最後發現最在意的是對方能真心珍惜自己。'},
 {start:209.66,end:216.8,zh:'〈戀愛的條件〉｜尾奏'},
 {start:408,end:600.28,zh:'〈Thank U Very Much〉｜用嘲諷的口氣拒絕不忠的前任，最後把分手唱成重獲自由。'},
 {start:855,end:1050,zh:'〈Zzang Christmas〉｜一邊抱怨分手後的冬天，一邊想用羽絨外套哄對方回來，連外套的款式也能拌嘴。'},
 {start:1063.2,end:1265.64,zh:'〈戀愛的條件〉安可｜再次唱起理想對象的條件，最後落在希望被真心珍惜。'}
];
// Dingo's encore chapter starts before the previous song ends in the transcript.
function lyricAt(time) {
 return dingoLyrics.find(cue => cue.start <= time && time < cue.end);
}
if (typeof module !== 'undefined') module.exports = {dingoLyrics, lyricAt};
