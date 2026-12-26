import {demandLibrary,kakaoReactionPngCodes} from './demand-art.mjs';
import {openReactions,MAX_REACTION_PACKET} from './reaction-proof.mjs';
import {openAssetLibrary,mountAsset} from './media-assets.mjs';
import {defaults as appearanceDefaults,readAppearance,solidSample,createWallpaperSampler,palette,mountAppearanceSettings} from './appearance.mjs';
import {mountMedia} from './media-view.mjs';
import {mediaItemsFor} from './media-reference.mjs';
import {historyAttachmentLoader} from './history-loader.mjs';
import liveSettings from './live-settings.mjs';
import {trustFingerprint} from './authenticity.mjs';
import {liveTransport,watchLive} from './live-transport.mjs';
import {readReleaseIndex} from './release-index.mjs';
import {createReader,readUnlockLink,scheduleRefresh} from './controller.mjs';
import {readingStore} from './reading.mjs';
import {MAX_BOOKMARK_IMPORT_BYTES,migrateBookmarks,resolveBookmarkImport} from './bookmarks.mjs';
import {httpsSource,fetchBytes} from './cache.mjs';
import {DATA_BASE,SPECIAL_AUTHOR_IDS,LEGACY_BOOKMARK_SOURCES,REVIEWED_AVATARS} from './deployment.mjs';
'use strict';
const RUNNING_VERSION='development';
function leaveForReset(hold=false){
  const url=new URL('./reset.html',location.href);
  const token=crypto.randomUUID();
  if(!hold){
    let credential;
    try{credential=readUnlockLink();}catch{}
    if(credential){
      // The reset document receives credentials in the fragment, just like the Reader.
      url.hash=[credential.dataset,credential.secret,credential.publisherPin].filter(Boolean).join('.');
    }
    try{sessionStorage.setItem('kakao-reader-reset-intent',token);}
    catch{toast('瀏覽器儲存不可用，無法安全啟動重置');return;}
  }
  url.searchParams.set(hold?'hold':'reset',token);
  location.replace(url);
}
const resetChannel=typeof BroadcastChannel==='function'?new BroadcastChannel('kakao-reader-reset'):null;
resetChannel?.addEventListener('message',()=>leaveForReset(true));
window.addEventListener('storage',event=>{
  if(event.key==='kakao-reader-reset'&&event.newValue)leaveForReset(true);
});
async function showReaderVersion(latest,status){
  try{
    const url=new URL('./reader-version.json',location.href);
    url.searchParams.set('_',crypto.randomUUID());
    const response=await fetch(url,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw Error('Version unavailable');
    const {version}=await response.json();
    if(typeof version!=='string'||!/^[a-f0-9]{16}$/.test(version))throw Error('Invalid version');
    latest.textContent=version;
    status.textContent=RUNNING_VERSION===version?'已是最新版本':'目前版本與正式版不同';
  }catch{
    latest.textContent='無法取得';
    status.textContent='無法確認是否為最新版本';
  }
}
const $=s=>document.querySelector(s),stream=$('#stream'),panel=$('#panel'),pb=$('#panelBody'),latest=$('#latest'),unreadJump=$('#unreadJump');
const currentDate=$('#currentDate');
for(const [id,{image}] of Object.entries(REVIEWED_AVATARS)){
  $('#app').style.setProperty('--avatar-'+id,"url('"+image+"')");
}
const icons={search:'<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',bookmark:'<path d="M6 3h12v18l-6-4-6 4z"/>',saved:'<path d="M6 3h12v18l-6-4-6 4z" fill="currentColor"/><path d="m9 10 2 2 4-4" stroke="#333"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 10h18"/>',settings:'<path d="m9 3-1 3-3 1-2 4 2 2 0 4 4 2 3-1 3 1 4-2v-4l2-2-2-4-3-1-1-3z"/><circle cx="12" cy="11" r="3"/>',down:'<path d="M12 4v15m-6-6 6 6 6-6"/>',right:'<path d="m9 5 7 7-7 7"/>',left:'<path d="m15 5-7 7 7 7"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',reply:'<path d="M5 3v8a5 5 0 0 0 5 5h9m-5-5 5 5-5 5"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="2"/><path d="m3 18 6-6 4 4 3-3 5 5"/>',sticker:'<circle cx="12" cy="12" r="9"/><path d="M8 14q4 4 8 0M8 9h.1M16 9h.1"/>',video:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 8 6 4-6 4z"/>',mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',file:'<path d="M5 3h9l5 5v13H5zM14 3v5h5"/>'};
const icon=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${icons[n]||icons.file}</svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const specialAvatar="data:image/webp;base64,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";
let threadCounts=new Map(),authors=Object.create(null),messages=[],messageIndex=new Map(),specialAuthor=null,reader=null,readerStatus='請使用完整解鎖連結';
const find=id=>messageIndex.get(String(id));
let mediaRecords=null,mediaDigest=null;
let startup=null,entryTarget=0,entryShown=0,entryFrame=0;
const startupFrozen=new Set();
const startupMargin=200;
function nearby(node){
  const box=node.getBoundingClientRect(),viewport=stream.getBoundingClientRect();
  return box.bottom>=viewport.top-startupMargin&&box.top<=viewport.bottom+startupMargin;
}
function progressTo(value){
  entryTarget=Math.max(entryTarget,value);
  if(value===100||matchMedia('(prefers-reduced-motion: reduce)').matches){
    cancelAnimationFrame(entryFrame);entryFrame=0;
    paintEntryProgress(entryTarget);return;
  }
  if(entryFrame)return;
  const step=()=>{
    entryFrame=0;
    paintEntryProgress(Math.min(entryTarget,entryShown+Math.max(0.35,(entryTarget-entryShown)*0.14)));
    if(entryShown<entryTarget)entryFrame=requestAnimationFrame(step);
  };
  entryFrame=requestAnimationFrame(step);
}
function paintEntryProgress(value){
  entryShown=value;
  $('#loadPercent').textContent=Math.floor(value)+'%';
  $('#loadFill').style.transform='scaleX('+value/100+')';
  $('#loadBar').setAttribute('aria-valuenow',String(Math.floor(value)));
}
function startupTask(target,cancel){
  const batch=startup;
  if(!batch||!nearby(target))return ()=>{};
  batch.total++;
  const done=()=>{
    if(batch.tasks.delete(cancel))batch.completed++;
  };
  batch.tasks.add(cancel);
  return done;
}
function startupResolved(name){startup?.prerequisites.delete(name);}
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
async function finishFirstScreen(loadingScreen,resumeMark){
  const batch=startup;
  const tail=!resumeMark&&!view&&atTrueBottom(),original=resumeMark??anchor();
  const deadline=performance.now()+4200;
  let quiet=0,lastLayout;
  $('#loadStage').textContent='載入附近媒體';
  progressTo(76);
  do{
    await nextFrame();
    if(!batch)break;
    const pending=batch.tasks.size+batch.prerequisites.size;
    const layout=[stream.scrollHeight,...Array.from(stream.children).filter(nearby).map(row=>row.offsetHeight)].join(",");
    quiet=!pending&&layout===lastLayout?quiet+1:0;
    if(layout!==lastLayout){
      if(tail)stream.scrollTop=stream.scrollHeight;
      else restoreAnchor(original);
    }
    lastLayout=layout;
    progressTo(78+Math.floor(17*batch.completed/Math.max(1,batch.total+pending)));
  }while(quiet<3&&performance.now()<deadline);
  if(batch&&(batch.tasks.size||batch.prerequisites.size)){
    for(const row of stream.querySelectorAll('[id^="m-"]'))if(nearby(row))startupFrozen.add(row.id.slice(2));
    for(const cancel of [...batch.tasks])cancel();
  }
  startup=null;
  cancelJump();
  if(tail)stream.scrollTop=stream.scrollHeight;
  else restoreAnchor(original);
  trackLayout();
  updateLatest();
  progressTo(100);
  $('#loadStage').textContent='聊天室已就緒';
  firstScreenReady=true;
  scheduleReading();
  requestAnimationFrame(()=>{
    loadingScreen.classList.add('is-revealing');
    setTimeout(()=>{loadingScreen.hidden=true;},220);
  });
}
const mountedMedia=new Map();
function syncMedia(){
  const valid=message=>message?.inputVersion!=null&&!message.recalled&&!message.mediaRestricted&&message.presence==='observed';
  for(const [node,mounted] of mountedMedia){
    const message=find(node.dataset.nativeMedia);
    const changed=mediaDigest===currentDigest&&JSON.stringify(mediaRecords?.get(message?.id))!==mounted.reference;
    if(!mediaRecords||!node.isConnected||!valid(message)||message.inputVersion!==mounted.version||message.type!==mounted.kind||changed){
      mounted.dispose();mountedMedia.delete(node);
    }
  }
  if(!mediaRecords||mediaDigest!==currentDigest||!navigator.onLine)return;
  for(const node of stream.querySelectorAll('[data-native-media]')){
    const message=find(node.dataset.nativeMedia);
    if(!valid(message)||mountedMedia.has(node)||startupFrozen.has(message.id))continue;
    const items=mediaItemsFor(message,mediaRecords,{verifiedOnline:true});
    if(!items)continue;
    const reference=JSON.stringify(mediaRecords.get(message.id)),version=message.inputVersion;
    const dispose=mountMedia(node,message.type,items,{startupTask,rootMargin:startup?startupMargin+'px':'0px',allow:()=>
      navigator.onLine&&Boolean(mediaRecords)&&mediaDigest===currentDigest&&valid(find(message.id))});
    mountedMedia.set(node,{dispose,reference,version,kind:message.type});
  }
}
function clearMedia(){
  mediaRecords=null;mediaDigest=null;syncMedia();
}
window.addEventListener('offline',clearMedia);
new MutationObserver(()=>syncMedia()).observe(stream,{childList:true});
let reactionRows=new Map(),assetLibrary=null,stickerCodes=Object.create(null);
let dynamicArt=null;
const libraryFor=code=>assetLibrary?.has(code)?assetLibrary:dynamicArt?.has(code)?dynamicArt:null;
function mountKakaoReaction(artwork,code){
  const image=document.createElement('img');
  image.alt='';
  image.referrerPolicy='no-referrer';
  let settle=()=>{};
  const observer=new IntersectionObserver(entries=>{
    if(!entries.some(entry=>entry.isIntersecting))return;
    observer.disconnect();
    settle=startupTask(artwork,()=>{image.onload=null;image.onerror=null;image.removeAttribute('src');settle();});
    image.src='https://item.kakaocdn.net/dw/'+code.replace('_','.emoji_')+'.png';
  },{rootMargin:startup?startupMargin+'px':'0px',root:startup?stream:null});
  image.onload=()=>{artwork.replaceChildren(image);settle();};
  image.onerror=()=>settle();
  observer.observe(artwork);
  return ()=>{
    observer.disconnect();
    settle();
    image.onload=null;
    image.removeAttribute('src');
  };
}
const mountedAssets=new Map();
function presentSticker(change){
  const mark=anchor(),keepTail=!view&&atTrueBottom();
  change();
  if(keepTail)stream.scrollTop=stream.scrollHeight;
  else restoreAnchor(mark);
  trackLayout();
  updateLatest();
}
function setReactionCount(chip,count){
  const label=String(count);
  if(chip.lastChild.data===label)return;
  chip.lastChild.data=label;
  chip.setAttribute('aria-label','表情反應，'+label+' 個');
}
function syncAssets(){
  for(const [node,mounted] of mountedAssets){
    if(!node.isConnected){mounted();mountedAssets.delete(node);}
  }
  for(const node of stream.querySelectorAll('[data-native-assets]')){
    const message=find(node.dataset.nativeAssets);
    const valid=message&&!message.recalled&&!message.mediaRestricted&&message.presence==='observed';
    if(valid&&startupFrozen.has(message.id))continue;
    const isReactionRow=node.classList.contains('reactionRow');
    const sticker=valid&&!isReactionRow&&message.type==='sticker'?(stickerCodes[message.id]??dynamicArt?.sticker(message)):null;
    const counts=valid&&isReactionRow?reactionRows.get(message.id)??[]:[];
    const identity=JSON.stringify([sticker,dynamicArt?.id(sticker),counts.map(([code])=>[code,dynamicArt?.id(code)]),Boolean(assetLibrary)]);
    if(node.dataset.renderedAssets===identity){
      counts.forEach(([,count],index)=>setReactionCount(node.children[index],count));
      continue;
    }
    mountedAssets.get(node)?.();
    node.dataset.renderedAssets=identity;
    node.replaceChildren();
    const cleanups=[];
    if(libraryFor(sticker)){
      const artwork=document.createElement('span');
      node.append(artwork);
      cleanups.push(mountAsset(artwork,sticker,libraryFor(sticker),{alt:'貼圖',target:node.parentElement,startupTask,rootMargin:startup?startupMargin+'px':'0px',
        allow:()=>node.isConnected,present:presentSticker}));
    }
    for(const [code,count] of counts){
      const chip=document.createElement('span');
      chip.className='reactionChip';
      chip.setAttribute('role','img');
      const artwork=document.createElement('span');
      artwork.className='reactionArtwork';
      artwork.setAttribute('aria-hidden','true');
      chip.append(artwork,document.createTextNode(''));
      setReactionCount(chip,count);
      node.append(chip);
      const hasNativePng=kakaoReactionPngCodes.has(code);
      if(libraryFor(code)){
        let fallback=null;
        cleanups.push(mountAsset(artwork,code,libraryFor(code),{startupTask,rootMargin:startup?startupMargin+'px':'0px',allow:()=>node.isConnected,onUnavailable:()=>{
          if(hasNativePng)fallback=mountKakaoReaction(artwork,code);
        }}),()=>fallback?.());
      }else if(hasNativePng)cleanups.push(mountKakaoReaction(artwork,code));
    }
    mountedAssets.set(node,()=>{for(const clean of cleanups)clean();});
  }
}
new MutationObserver(syncAssets).observe(stream,{childList:true});
const labels={image:'圖片',sticker:'貼圖',video:'影片',mic:'語音訊息',file:'檔案',unknown:'其他訊息'};
const sort=(a,b)=>(a.d+a.time).localeCompare(b.d+b.time)||((a.epoch??0)-(b.epoch??0))||(a.nativeId&&b.nativeId?(BigInt(a.nativeId)<BigInt(b.nativeId)?-1:BigInt(a.nativeId)>BigInt(b.nativeId)?1:0):a.id.localeCompare(b.id));const name=m=>m.legacyAuthor??authors[m.a]?.n??'未知用戶';function avatarColor(id){
  if(!id)return '#555';
  let hash=2166136261;
  for(const char of id)hash=Math.imul(hash^char.charCodeAt(0),16777619);
  hash=(hash^(hash>>>16))>>>0;
  return `hsl(${hash%360} ${42+((hash>>>9)%15)}% ${26+((hash>>>17)%5)}%)`;
}
function avatar(m){
  const profile=REVIEWED_AVATARS[m.a];
  if(profile)return `<div class="avatar avatar-profile" data-crown="${profile.crown}" aria-hidden="true" style="--profile-image:var(--avatar-${m.a})"><span class="profile-crown"></span></div>`;
  const author=authors[m.a];
  return `<div class="avatar" style="background:${author?.image?author.c||'#555':avatarColor(m.a)}" aria-hidden="true">${author?.image?`<img src="${author.image}" alt="" draggable="false">`:esc(Array.from(name(m))[0]??'')}</div>`;
}
const presets=[{"id":"bg-01","full":"backgrounds/bg-01.webp","thumb":"backgrounds/bg-01-thumb.webp"},{"id":"bg-02","full":"backgrounds/bg-02.webp","thumb":"backgrounds/bg-02-thumb.webp"},{"id":"bg-03","full":"backgrounds/bg-03.webp","thumb":"backgrounds/bg-03-thumb.webp"},{"id":"bg-04","full":"backgrounds/bg-04.webp","thumb":"backgrounds/bg-04-thumb.webp"},{"id":"bg-05","full":"backgrounds/bg-05.webp","thumb":"backgrounds/bg-05-thumb.webp"},{"id":"bg-06","full":"backgrounds/bg-06.webp","thumb":"backgrounds/bg-06-thumb.webp"},{"id":"bg-07","full":"backgrounds/bg-07.webp","thumb":"backgrounds/bg-07-thumb.webp"},{"id":"bg-08","full":"backgrounds/bg-08.webp","thumb":"backgrounds/bg-08-thumb.webp"},{"id":"bg-09","full":"backgrounds/bg-09.webp","thumb":"backgrounds/bg-09-thumb.webp"},{"id":"bg-10","full":"backgrounds/bg-10.webp","thumb":"backgrounds/bg-10-thumb.webp"},{"id":"bg-11","full":"backgrounds/bg-11.webp","thumb":"backgrounds/bg-11-thumb.webp"},{"id":"bg-12","full":"backgrounds/bg-12.webp","thumb":"backgrounds/bg-12-thumb.webp"}];
window.addEventListener('hashchange',()=>location.reload());
let unlock=null;try{unlock=readUnlockLink()}catch{};const datasetKey=unlock?.dataset??'locked';
const namespace='kakao-reader-v2-'+datasetKey;function load(k,f){try{return JSON.parse(localStorage.getItem(namespace+k))??f}catch{return f}}function save(k,v){try{localStorage.setItem(namespace+k,JSON.stringify(v));return true}catch{return false}}let saved=new Set(Array.isArray(load('-saved',[]))?load('-saved',[]):[]),prefs=Object.assign({color:'#161616',custom:false,preset:null,brightness:100,blur:0},load('-prefs',{}));let view=null,active='',tab='manual',query='',person=null,ctx=null,press=null,timer=null,toastTimer=null,selectedDay='2026-11-28',month='2026-11';let bgUrl=null;
let chineseNicknames=load('-chinese-nicknames',true)!==false;
const textSizes=new Map([['small',.9],['normal',1],['large',1.18]]);
const storedTextSize=load('-text-size','normal');
let textSize=textSizes.has(storedTextSize)?storedTextSize:'normal';
function applyTextSize(){
  $('#app').style.setProperty('--reader-type-scale',textSizes.get(textSize));
}
const systemAppearance=matchMedia('(prefers-color-scheme: dark)');
const sampleWallpaper=createWallpaperSampler();
let wallpaperSample=solidSample(prefs.color),wallpaperKey;
let appearanceControls=null,effectiveAppearance;
let appearance=loadAppearance();
function previousWallpaperSettings(previous){
  const bounded=(value,min,max,fallback)=>Number.isFinite(value)?Math.min(max,Math.max(min,Math.round(value))):fallback;
  return {shade:100-bounded(previous.brightness,20,100,100),wallpaperBlur:bounded(previous.blur,0,20,0)};
}
function loadAppearance(){
  try{return readAppearance(load('-appearance',null));}catch{
    return {...appearanceDefaults,...previousWallpaperSettings(prefs)};
  }
}
function applyAppearance(){
  const {tone,tokens,effective}=palette(wallpaperSample,appearance,systemAppearance.matches);
  const app=$('#app');
  app.dataset.appearance=tone;
  app.style.colorScheme=tone;
  for(const [name,value] of Object.entries(tokens))app.style.setProperty('--reader-'+name,value);
  $('#wall').style.filter=appearance.wallpaperBlur?`blur(${appearance.wallpaperBlur}px)`:'none';
  effectiveAppearance=effective;
  appearanceControls?.update(appearance,effective);
}
function changeAppearance(next){
  appearance=next;
  applyAppearance();
  const savedAppearance=save('-appearance',appearance);
  const brightness=100-appearance.shade,blur=appearance.wallpaperBlur;
  if(prefs.brightness!==brightness||prefs.blur!==blur){
    prefs.brightness=brightness;prefs.blur=blur;
    save('-prefs',prefs);
  }
  if(!savedAppearance)toast('本機儲存不可用，外觀僅本次有效');
}
systemAppearance.addEventListener('change',applyAppearance);
const localizedTranslation=text=>text.replace(
  /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"']+|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"']*)?|(?<![\p{Script=Latin}\p{M}\p{N}_])(?<![\p{Script=Latin}\p{M}\p{N}_]-)(yu(?:di)+)(?![\p{Script=Latin}\p{M}\p{N}_])(?!-[\p{Script=Latin}\p{M}\p{N}_])/giu,
  (matched,nickname)=>nickname?'雨'+'滴'.repeat(nickname.length/2-1):matched);
const displayedTranslation=text=>chineseNicknames?localizedTranslation(text):text;
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
function toast(t){clearTimeout(toastTimer);$('#toast').textContent=t;$('#toast').hidden=false;toastTimer=setTimeout(()=>$('#toast').hidden=true,2200)}
function renderMessage(m,cont=false){if(m.type==='system')return `<div class="system" id="m-${m.id}">${esc(m.o)}</div>`;const threadReply=!m.recalled&&!m.hasNativeReply&&m.thread?find(m.thread):null;const q=threadReply||(m.reply?find(m.reply):null);const quote=q?`<div class="quoteWrap"><button class="quote" data-jump="${q.id}" aria-label="跳轉至被回覆訊息"><div class="quoteTitle">${threadReply?'給 '+esc(name(q))+' 的留言':'↳ '+esc(m.replySource||'回覆')+' '+esc(name(q))}</div><div class="quoteOriginal">${esc(q.mediaRestricted?'原訊息暫不可用':m.replyPreview||q.o||labels[q.type]||'其他訊息')}</div>${q.t&&!q.recalled&&!q.mediaRestricted?`<div class="quoteTranslation">${q.translationSource?`<span class="muted">${esc(q.translationSource)} · </span>`:''}${esc(displayedTranslation(q.t))}</div>`:''}</button></div>`:'';const missingQuote=!q&&(m.replyNative||m.replyPreview)?`<div class="quoteWrap"><div class="quote"><div class="quoteTitle">↳ 原訊息暫不可用</div><div class="quoteOriginal">${esc(m.replyPreview||'')}</div></div></div>`:'';const content=m.recalled?`<div class="original muted">${esc(m.o)}</div>`:m.type==='text'?`<div class="original">${esc(m.o)}</div>${m.t?.trim()?`<div class="translation">${m.translationSource?`<span class="muted">${esc(m.translationSource)} · </span>`:''}${esc(displayedTranslation(m.t))}</div>`:''}`:`<div class="media${m.type==='sticker'?' stickerLabel':''}">${icon(labels[m.type]?m.type:'file')} ${esc(labels[m.type]||labels.unknown)}</div>${m.type==='image'||m.type==='video'?`<div class="nativeMedia" data-native-media="${m.id}"></div>`:''}`;const count=threadCounts.get(m.id)||0;return `<article class="msg${cont?' cont':''}" id="m-${m.id}">${cont?'<div class="avatarSpacer"></div>':avatar(m)}<div class="body">${cont?'':`<div class="author">${esc(name(m))}${m.historical?' <span class="muted">· 歷史紀錄</span>':''}</div>`}<div class="line"><div class="bubble${m.type==='sticker'&&!m.recalled&&!quote&&!missingQuote?' standaloneSticker':''}" data-message="${m.id}" tabindex="0" aria-label="${esc(name(m))} 的訊息，長按或按 Enter 開啟操作">${quote}${missingQuote}${content}<div class="nativeAssets" data-native-assets="${m.id}"></div></div><span class="time">${saved.has(m.id)?icon('saved'):''}${m.time}</span></div>${count&&!view?`<button class="thread" data-thread="${m.id}" aria-label="開啟討論串，${count} 則回覆">${icon('reply')} ${count}</button>`:''}<div class="reactionRow" data-native-assets="${m.id}"></div></div></article>`}
const CHUNK=240, WINDOW_ROWS=3*CHUNK;
const HISTORY_BATCH=48;
let firstRow=0,lastRow=0,rows=[],rowPositions=new Map(),mainAnchor=null,currentDigest=null,currentGeneration=null;
let unread=new Set(),unreadUnknown=false,divider=null;
let lastScroll=0,layoutAnchor=null,readingTimer=0,readingFrame=0;
let firstScreenReady=false,openingMarker,openingMarkerNode,staticAssetsPending=false;
let queuedRead=new Set(),queuedPosition=null,writingRead=false;
const submittedRead=new Set();

function stopReading(){
  cancelAnimationFrame(readingFrame);
  readingFrame=0;
  lastScroll=stream.scrollTop;
}
function scheduleReading(){
  if(!firstScreenReady||readingFrame)return;
  readingFrame=requestAnimationFrame(()=>{readingFrame=0;advanceReading();});
}
function trackLayout(){
  layoutAnchor=anchor();
  lastScroll=stream.scrollTop;
  scheduleReading();
  const date=view?null:find(layoutAnchor?.id)?.d;
  const inline=date?stream.querySelector(`.day[data-date="${date}"]`)?.getBoundingClientRect():null;
  const viewport=stream.getBoundingClientRect();
  currentDate.hidden=!date||Boolean(inline&&inline.bottom>viewport.top+1&&inline.top<viewport.bottom);
  if(!currentDate.hidden){
    const label=formatDate(date);
    if(currentDate.textContent!==label)currentDate.textContent=label;
  }
}
let width=stream.clientWidth,height=stream.clientHeight;
new ResizeObserver(()=>{
  if(width===stream.clientWidth&&height===stream.clientHeight)return;
  width=stream.clientWidth;height=stream.clientHeight;
  // If native scrolling has already moved past the saved offset, keep the newer position.
  if(Math.abs(stream.scrollTop-lastScroll)<2)restoreAnchor(layoutAnchor);
  trackLayout();
}).observe(stream);
document.fonts?.ready.then(()=>{
  if(Math.abs(stream.scrollTop-lastScroll)<2)restoreAnchor(layoutAnchor);
  trackLayout();
});
let viewportSave=0;
const viewportKey=namespace+'-viewport';
function rememberViewport(){
  if(!firstScreenReady)return;
  const mark=anchor();
  if(!mark)return;
  const data={mark,thread:view,main:mainAnchor?.mark??null,tail:!view&&atTrueBottom()};
  save('-viewport',data);
  try{sessionStorage.setItem(viewportKey,JSON.stringify(data));}catch{}
}
function queueViewportSave(){
  if(firstScreenReady&&!viewportSave)viewportSave=setTimeout(()=>{viewportSave=0;rememberViewport();},250);
}
function previousViewport(){
  let tab;
  try{tab=JSON.parse(sessionStorage.getItem(viewportKey));}catch{}
  const valid=mark=>mark&&/^(message|history)_[a-f0-9]{64}$/.test(mark.id)&&
    Number.isFinite(mark.offset)&&Math.abs(mark.offset)<=1e6;
  for(const data of [tab,load('-viewport',null)]){
    if(typeof data?.tail==='boolean'&&valid(data.mark)){
      return {mark:data.mark,tail:data.tail,thread:typeof data.thread==='string'?data.thread:null,main:valid(data.main)?data.main:null};
    }
  }
  return null;
}
window.addEventListener('pagehide',rememberViewport);
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden')rememberViewport();
  scheduleReading();
});
const signatures=new WeakMap();
function refreshRows(){
  rows=messages.filter(m=>view?m.thread===view&&m.id!==view:m.main);
  rowPositions=new Map(rows.map((m,i)=>[m.id,i]));
}
function anchor(){
  const top=stream.getBoundingClientRect().top;
  const nodes=stream.children;
  let lo=0,hi=nodes.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(nodes[mid].getBoundingClientRect().bottom<=top)lo=mid+1;else hi=mid;
  }
  for(let i=lo;i<nodes.length;i++){
    const node=nodes[i];
    if(node.id.startsWith('m-'))return {id:node.id.slice(2),offset:node.getBoundingClientRect().top-top};
  }
  return null;
}
function restoreAnchor(mark){
  if(!mark?.id)return;
  const el=document.getElementById('m-'+mark.id);
  if(el){
    const delta=el.getBoundingClientRect().top-stream.getBoundingClientRect().top-mark.offset;
    if(Math.abs(delta)>=0.5)stream.scrollTop+=delta;
  }
}
const formatDate=date=>date.replaceAll('-','/');
function* entries(start,end,head=true){
  for(let i=start;i<end;i++){
    const m=rows[i],prev=rows[i-1];
    if(!view&&((head&&i===start)||m.d!==prev?.d)){
      const date=m.d?formatDate(m.d):'時間未知';
      yield ['day-'+m.id,`<div class="day" id="day-${m.id}" data-anchor="${m.id}" data-date="${m.d}">${date}</div>`];
    }
    const cont=prev&&prev.type!=='system'&&m.type!=='system'&&m.a!==null&&m.d!==''&&prev.a===m.a&&prev.d===m.d&&prev.time===m.time;
    yield ['m-'+m.id,renderMessage(m,cont)];
  }
}
function nodeFor(html){
  const template=document.createElement('template');
  template.innerHTML=html;
  const node=template.content.firstElementChild;
  signatures.set(node,html);
  return node;
}
function paint(){
  const desired=[...entries(firstRow,lastRow)];
  if(view&&find(view))desired.unshift(
    ['thread-root',`<div class="threadRoot" id="thread-root">${renderMessage(find(view))}</div>`],
    ['thread-label',`<div class="threadLabel" id="thread-label">${rows.length} 則討論串回覆</div>`]);
  const keys=new Set(desired.map(([key])=>key));
  const existing=new Map();
  for(const el of [...stream.children]){
    if(keys.has(el.id))existing.set(el.id,el);
    else el.remove();
  }
  let cursor=stream.firstElementChild;
  function put(key,html){
    const old=existing.get(key);
    const node=signatures.get(old)===html?old:nodeFor(html);
    if(old&&old!==node){
      if(cursor===old)cursor=old.nextElementSibling;
      old.remove();
    }
    if(node!==cursor)stream.insertBefore(node,cursor);
    cursor=node.nextElementSibling;
  }
  for(const [key,html] of desired)put(key,html);
  syncDivider();
  watchJump();
}
function loadEarlier(start,mark=anchor()){
  if(start>=firstRow)return;
  const oldStart=firstRow;
  if(!view&&lastRow-start>WINDOW_ROWS){
    firstRow=start;
    lastRow=start+WINDOW_ROWS;
    paint();
    restoreAnchor(mark);
    return;
  }
  const prefix=document.createDocumentFragment();
  for(const [,html] of entries(start,oldStart))prefix.append(nodeFor(html));
  const oldHead=rows[oldStart];
  if(!view&&rows[oldStart-1]?.d===oldHead?.d)
    document.getElementById('day-'+oldHead.id)?.remove();
  firstRow=start;
  const after=view?document.getElementById('thread-label')?.nextSibling:stream.firstChild;
  stream.insertBefore(prefix,after??null);
  syncDivider();
  restoreAnchor(mark);
}
function loadLater(){
  const end=Math.min(rows.length,lastRow+CHUNK);
  if(!view&&end-firstRow>WINDOW_ROWS){
    const mark=anchor();
    lastRow=end;
    firstRow=end-WINDOW_ROWS;
    paint();
    restoreAnchor(mark);
    return;
  }
  const suffix=document.createDocumentFragment();
  for(const [,html] of entries(lastRow,end,false))suffix.append(nodeFor(html));
  stream.append(suffix);lastRow=end;syncDivider();
}
function resetView(target=null,tail=null){
  refreshRows();
  const index=target?rows.findIndex(m=>m.id===target):-1;
  const end=tail?rows.findIndex(m=>m.id===tail):-1;
  firstRow=view?0:index<0?Math.max(0,rows.length-CHUNK):Math.max(0,index-Math.floor(CHUNK/2));
  lastRow=view||index<0?rows.length:Math.min(rows.length,Math.max(firstRow+CHUNK,end+1));
  if(end>=index&&index>=0)firstRow=index;
  paint();
}
function nearEnd(){return stream.scrollHeight-stream.scrollTop-stream.clientHeight<=36}
function atBottom(){return lastRow===rows.length&&nearEnd()}
function atTrueBottom(){
  return lastRow===rows.length&&stream.scrollHeight-stream.clientHeight-stream.scrollTop<=1&&
    readingViewportBottom()>=stream.getBoundingClientRect().bottom-1;
}
function readingViewportBottom(){
  const visual=window.visualViewport;
  return Math.min(stream.getBoundingClientRect().bottom,visual?visual.offsetTop+visual.height:Infinity);
}
function syncDivider(){
  const id=!view&&unread.values().next().value;
  const next=id?document.getElementById('m-'+id):null;
  if(next!==divider){
    divider?.classList.remove('unread-start');
    divider=next;
    divider?.classList.add('unread-start');
  }
  const marker=!view&&openingMarker?document.getElementById('m-'+openingMarker):null;
  if(marker!==openingMarkerNode){
    openingMarkerNode?.classList.remove('opening-read');
    openingMarkerNode=marker;
    marker?.classList.add('opening-read');
  }
}
function updateLatest(){
  latest.hidden=Boolean(view)||atTrueBottom();
  unreadJump.hidden=Boolean(view)||!unread.size;
  const first=unread.values().next().value;
  const boundary=first&&document.getElementById('m-'+first);
  const up=boundary?boundary.getBoundingClientRect().top<stream.getBoundingClientRect().top:
    first&&rowPositions.get(first)<firstRow;
  const direction=up?'up':'down';
  const count=String(unread.size);
  if(unreadJump.dataset.count!==count||unreadJump.dataset.direction!==direction){
    unreadJump.dataset.count=count;
    unreadJump.dataset.direction=direction;
    unreadJump.innerHTML=icon('down')+`<span>${count} 則未讀</span>`;
  }
  $('#unreadStatus').hidden=Boolean(view)||!unreadUnknown;
}
let jumpTarget=null;
const jumpObserver=new ResizeObserver(()=>{
  if(!jumpTarget||view)return;
  const row=document.getElementById('m-'+jumpTarget.id);
  if(!row)return;
  if(jumpTarget.tail)stream.scrollTo({top:stream.scrollHeight,behavior:'instant'});
  else restoreAnchor(jumpTarget);
  trackLayout();
  updateLatest();
});
function watchJump(){
  jumpObserver.disconnect();
  if(!jumpTarget)return;
  jumpObserver.observe(stream);
  for(const el of stream.children)jumpObserver.observe(el,{box:"border-box"});
}
function cancelJump(){
  if(!jumpTarget)return;
  jumpTarget=null;
  jumpObserver.disconnect();
}
function goBottom(){
  stopReading();
  if(!view&&lastRow<rows.length)resetView();
  // Replacing a virtual window changes its scroll extent. Finish the jump
  // synchronously so intermediate scroll events cannot expand another window.
  stream.scrollTo({top:stream.scrollHeight,behavior:'instant'});
  trackLayout();
  updateLatest();
}
function stopScrollMotion(){
  stopReading();
  const top=stream.scrollTop;
  const oldOverflow=stream.style.overflowY;
  // Detach the native scroll layer during one synchronous layout, then reposition.
  stream.style.overflowY='hidden';
  stream.scrollTo({top,behavior:'instant'});
  void stream.offsetHeight;
  stream.style.overflowY=oldOverflow;
  stream.scrollTo({top,behavior:'instant'});
}
function placeUnread(){
  const first=unread.values().next().value;
  if(!first)return;
  resetView(first);
  const mark={id:first,offset:Math.min(100,stream.clientHeight/4)};
  restoreAnchor(mark);
  stopReading();
  trackLayout();
  updateLatest();
  return mark;
}
function showProgress(visible){
  if(openingMarker===undefined){
    if(visible.readPosition)openingMarker=visible.readPosition;
    else if(!visible.unreadUnknown){
      const at=visible.unread.length?rowPositions.get(visible.unread[0]):rows.length;
      if(!view&&at!==undefined)openingMarker=rows[at-1]?.id??null;
    }
  }
  unread=new Set(visible.unread.filter(id=>!queuedRead.has(id)&&!submittedRead.has(id)));
  unreadUnknown=visible.unreadUnknown;
  if(queuedRead.size&&!readingTimer&&!writingRead)readingTimer=setTimeout(flushReading,250);
  const mark=anchor(),tail=!view&&atTrueBottom();
  syncDivider();
  if(tail)stream.scrollTop=stream.scrollHeight;
  else restoreAnchor(mark);
  trackLayout();
  updateLatest();
}
function thread(id){
  cancelJump();
  if(!find(id))return;
  stopReading();
  if(!view)mainAnchor={mark:anchor(),start:rows[firstRow]?.id,end:rows[lastRow-1]?.id};
  closePanel();view=String(id);$('#backThread').hidden=false;$('#title').textContent='討論串';
  $('#status').textContent=`${threadCounts.get(view)??0} 則回覆`;resetView();stream.scrollTop=0;trackLayout();updateLatest();
}
function returnMain(){
  cancelJump();
  stopReading();
  view=null;$('#backThread').hidden=true;$('#title').textContent='안 고독한 유지방';
  $('#status').textContent=readerStatus;resetView(mainAnchor?.start??mainAnchor?.mark?.id,mainAnchor?.end);
  restoreAnchor(mainAnchor?.mark);trackLayout();updateLatest();
}
const jumpHighlights=new WeakMap();
function jump(id){
  cancelJump();
  const m=find(id);
  if(!m)return;
  stopReading();
  closeMenu();closePanel();
  if(m.thread&&!m.main&&view!==m.thread)thread(m.thread);
  else if(m.main&&view&&m.id!==view&&m.thread!==view)returnMain();
  if(!document.getElementById('m-'+m.id)){
    const index=rows.findIndex(row=>row.id===m.id);
    if(index>=0){
      if(index<firstRow&&firstRow-index<=CHUNK)loadEarlier(Math.max(0,index-12),null);
      else resetView(m.id);
    }
  }
  const el=document.getElementById('m-'+m.id);
  if(el){
    stopScrollMotion();
    el.scrollIntoView({block:'center',behavior:'instant'});
    trackLayout();
    el.classList.remove('flash');
    const highlight=el.querySelector('.bubble')??el;
    const previous=jumpHighlights.get(highlight);
    previous?.cancel();
    el.classList.add('flash');
    if(reducedMotion.matches){
      const timer=setTimeout(()=>el.classList.remove('flash'),650);
      jumpHighlights.set(highlight,{cancel:()=>clearTimeout(timer)});
    }else{
      const style=getComputedStyle(highlight);
      const animation=highlight.animate([
        {outlineColor:style.outlineColor,boxShadow:style.boxShadow},
        {outlineColor:'transparent',boxShadow:'none'}
      ],{duration:650,easing:'ease-out'});
      animation.onfinish=()=>el.classList.remove('flash');
      jumpHighlights.set(highlight,animation);
    }
  }
}
function toggle(id){
  saved.has(id)?saved.delete(id):saved.add(id);
  const ok=save('-saved',[...saved]),mark=anchor();
  paint();restoreAnchor(mark);trackLayout();
  if(active==='bookmark')bookmarks();
  toast(ok?(saved.has(id)?'已加入書籤':'已取消收藏'):'本機儲存不可用，僅本次有效');
}
function result(m,canSave=false){return `<div class="result">${avatar(m)}<button class="content" data-jump="${m.id}"><div class="meta"><b>${esc(name(m))}</b><span>${m.d.slice(5)} ${m.time}</span></div>${esc(m.o||labels[m.type]||'其他訊息')}${m.t?`<div class="sub">${m.translationSource?`<span class="muted">${esc(m.translationSource)} · </span>`:''}${esc(displayedTranslation(m.t))}</div>`:''}</button>${canSave?`<button class="save ${saved.has(m.id)?'on':''}" data-save="${m.id}" aria-label="${saved.has(m.id)?'取消收藏':'收藏'}">${icon(saved.has(m.id)?'saved':'bookmark')}</button>`:''}<button class="arrow" data-jump="${m.id}" aria-label="跳轉至訊息">${icon('right')}</button></div>`}
function clearAppearanceControls(){
  appearanceControls?.finishDrag();
  appearanceControls=null;
  panel.classList.remove('appearanceControlsPanel');
}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let panelMotion;
function showPanel(visible){
  const wasHidden=panel.hidden;
  if(!visible&&wasHidden)return;
  const opacity=wasHidden?'0':getComputedStyle(panel).opacity;
  const transform=wasHidden?'translateY(8px)':getComputedStyle(panel).transform;
  panelMotion?.cancel();
  panel.inert=!visible;
  if(reducedMotion.matches){panel.hidden=!visible;return;}
  panel.hidden=false;
  const animation=panel.animate([
    {opacity,transform},
    {opacity:visible?1:0,transform:visible?'none':'translateY(8px)'}
  ],{duration:visible?160:110,easing:'ease-out'});
  panelMotion=animation;
  animation.onfinish=()=>{
    if(panelMotion!==animation)return;
    panel.hidden=!visible;
    panelMotion=null;
  };
}
function closePanel(){
  const returnFocus=panel.contains(document.activeElement);
  const previousPanel=active;
  active='';
  clearAppearanceControls();
  if(returnFocus&&previousPanel)document.querySelector('[data-panel="'+previousPanel+'"]')?.focus({preventScroll:true});
  showPanel(false);
  document.querySelectorAll('[data-panel]').forEach(button=>button.setAttribute('aria-pressed','false'));
}
function openPanel(p){stopReading();resultLimit=120;closeMenu();active=p;clearAppearanceControls();showPanel(true);document.querySelectorAll('[data-panel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.panel===p)));$('#panelBack').hidden=true;$('#panelTitle').textContent={search:'搜尋',bookmark:'書籤',calendar:'日期跳轉',settings:'設定'}[p];if(p==='search'){person=null;pb.innerHTML=`<input class="field" id="query" type="search" aria-label="搜尋用戶或訊息" placeholder="搜尋用戶或訊息" value="${esc(query)}"><div id="results"></div>`;searchResults();$('#query').addEventListener('input',e=>{query=e.target.value;resultLimit=120;searchResults()})}else if(p==='bookmark')bookmarks();else if(p==='calendar')calendar();else settings()}
let resultLimit=120;
function moreRows(count){return count>resultLimit?'<button class="action" data-more-results>顯示更多</button>':''}
function searchResults(){const q=query.trim().normalize('NFKC').toLocaleLowerCase();const match=s=>String(s).normalize('NFKC').toLocaleLowerCase().includes(q);const people=q?Object.entries(authors).filter(([id,a])=>match(a.n)):[];const rows=messages.filter(m=>m.type!=='system'&&(person?m.a===person:q&&(match(m.o)||match(m.t)||match(localizedTranslation(m.t))))).sort(sort).reverse();$('#panelBack').hidden=!person;$('#panelTitle').textContent=person?authors[person].n:'搜尋';$('#query').hidden=!!person;$('#results').innerHTML=(!person&&people.length?`<div class="section">用戶 · ${people.length}</div>`+people.map(([id,a])=>`<div class="result">${avatar({a:id})}<button class="content" data-person="${id}">${esc(a.n)}<div class="sub">查看所有發言</div></button><button class="arrow" data-person="${id}" aria-label="查看發言">${icon('right')}</button></div>`).join(''):'')+`<div class="section">${person?'所有發言':'訊息'} · ${rows.length}</div>`+(rows.length?rows.slice(0,resultLimit).map(m=>result(m)).join('')+moreRows(rows.length):`<div class="empty">${q?'沒有符合的訊息':'輸入人名或原文／翻譯關鍵字'}</div>`)}
function bookmarks(){let day='';const rows=messages.filter(m=>m.type!=='system'&&(tab==='manual'?saved.has(m.id):specialAuthor!==null&&m.a===specialAuthor)).sort(sort).reverse();pb.innerHTML=`<div class="tabbar"><button data-tab="manual" class="${tab==='manual'?'on':''}">我的收藏</button><button data-tab="yudi" class="${tab==='yudi'?'on':''}">유디❤️</button></div>`+(tab==='manual'?'<button type="button" class="action" id="chooseLegacyBookmarks">匯入舊收藏</button><input id="legacyBookmarkFile" type="file" accept=".json,application/json" hidden>':'')+(rows.length?rows.slice(0,resultLimit).map(m=>{let h='';if(day!==m.d){day=m.d;h=`<div class="section">${day.replaceAll('-',' / ')}</div>`}return h+result(m,tab==='manual')}).join('')+moreRows(rows.length):`<div class="empty">${tab==='manual'?'目前沒有收藏':specialAuthor?'目前沒有可見發言':'尚未設定已核對的作者 ID'}</div>`)}
function addMigratedBookmarks(ids){
  const storedMarkers=load('-migrated',[]);
  const marker=new Set(Array.isArray(storedMarkers)?storedMarkers:[]);
  const pending=ids.filter(id=>!marker.has(id));
  const storedBookmarks=load('-saved',[...saved]);
  const existing=new Set(Array.isArray(storedBookmarks)?storedBookmarks:saved);
  const added=pending.filter(id=>!existing.has(id)).length;
  if(pending.length){
    const next=new Set([...existing,...pending]);
    if(!save('-saved',[...next]))throw Error('本機儲存不可用，請重新匯入');
    saved=next;
    if(!save('-migrated',[...new Set([...marker,...pending])]))throw Error('已儲存收藏，但無法記錄匯入進度');
  }
  return added;
}
let legacyBookmarkMappings=[];
async function importLegacyBookmarks(file){
  if(file.size>MAX_BOOKMARK_IMPORT_BYTES)throw Error('舊收藏遷移檔過大');
  const data=JSON.parse(await file.text());
  const {matched,unresolved}=resolveBookmarkImport(data,datasetKey,legacyBookmarkMappings,messages);
  const count=addMigratedBookmarks(matched);
  const mark=anchor();
  paint();
  restoreAnchor(mark);
  if(active==='bookmark')bookmarks();
  toast(`新增 ${count} 筆收藏，${unresolved} 筆待核對`);
}
function calendar(){const [y,m]=month.split('-').map(Number);const first=new Date(y,m-1,1).getDay(),days=new Date(y,m,0).getDate();const has=new Set(messages.filter(x=>x.main&&x.d).map(x=>x.d));pb.innerHTML=`<div class="monthNav"><button data-month="-1" aria-label="上個月">${icon('left')}</button><b>${y} 年 ${m} 月</b><button data-month="1" aria-label="下個月">${icon('right')}</button></div><div class="dayGrid">${['日','一','二','三','四','五','六'].map(s=>`<span class="muted">${s}</span>`).join('')}${'<span></span>'.repeat(first)}${Array.from({length:days},(_,i)=>{const d=month+'-'+String(i+1).padStart(2,'0');return `<button data-day="${d}" ${has.has(d)?'':'disabled'} class="${has.has(d)?'has':''} ${d===selectedDay?'selected':''}">${i+1}</button>`}).join('')}</div><div class="note">有底色的日期包含聊天記錄。</div><label class="section" for="day">日期</label><input class="field" type="date" id="day" value="${selectedDay}"><div class="section">時間（選填）</div><input class="field" type="time" id="time"><button class="action primary" id="datego">跳轉</button><div class="note">定位到指定日期，當下或之後的第一則訊息。</div>`;$('#day').onchange=e=>{if(e.target.value){selectedDay=e.target.value;month=selectedDay.slice(0,7);calendar()}}}
const oldReaderHost='reader-live-7d2c.pages.dev',newReaderHost='yujikakaotalk.pages.dev';
function settings(){appearanceControls?.finishDrag();panel.classList.add('appearanceControlsPanel');const previous=pb.querySelector('.appearanceSettings');const advanced=previous?.querySelector('.appearanceAdvanced')?.open;const scrollTop=previous?pb.scrollTop:0;pb.innerHTML=`
  <div class="settingsGroup settingsBasics"><label class="setting">色調模式 <select class="field appearanceSelect" id="appearanceTone" name="tone"><option value="auto">自動</option><option value="light">淺色</option><option value="dark">深色</option></select></label><label class="setting">文字大小 <select class="field appearanceSelect" id="readerTextSize"><option value="small">小</option><option value="normal">標準</option><option value="large">大</option></select></label><label class="setting">使用中文暱稱 <input id="chineseNicknames" type="checkbox" ${chineseNicknames?"checked":""}></label></div>
  <section class="settingsGroup" aria-labelledby="wallpaperHeading"><h2 id="wallpaperHeading" class="settingsHeading">聊天室背景</h2><div class="settingsCaption">純色</div><div class="swatches">${['#161616','#354d5d','#4b3e4b','#3e4239'].map(c=>`<button data-bg="${c}" class="${!prefs.custom&&!prefs.preset&&prefs.color===c?'on':''}" style="background:${c}" aria-label="背景 ${c}"></button>`).join('')}</div><div class="settingsCaption">背景圖片</div><div class="preset-grid"><button type="button" id="custombg" class="custom-tile ${prefs.custom?'on':''}" aria-pressed="${Boolean(prefs.custom)}" aria-label="選擇自訂背景圖片"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 7v10M7 12h10"/></svg><span>自訂圖片</span>${prefs.custom?'<span class="tick">✓</span>':''}</button>${presets.map((p,i)=>`<button data-preset="${p.id}" class="${!prefs.custom&&prefs.preset===p.id?'on':''}" aria-pressed="${!prefs.custom&&prefs.preset===p.id}" aria-label="背景圖片 ${i+1}"><img src="${p.thumb}" alt="背景 ${i+1}" loading="lazy" decoding="async">${!prefs.custom&&prefs.preset===p.id?'<span class="tick">✓</span>':''}</button>`).join('')}</div><input type="file" id="wallfile" accept="image/jpeg,image/png,image/webp,image/gif" hidden><button class="action" id="resetbg">恢復預設背景</button></section>
  <section class="appearanceSettings settingsGroup" id="appearanceSettings"></section>
  <section class="settingsGroup" aria-labelledby="connectionHeading"><h2 id="connectionHeading" class="settingsHeading">連線與資料</h2><div class="setting"><span>資料來源</span><span class="muted">P3 加密快照</span></div><div class="setting"><span>P3 快照</span><span class="muted">${esc(readerStatus)}</span></div><div class="note">密文快取保存在本機，解密金鑰只保留於網址片段及頁面記憶體。瀏覽器可能將完整網址保留在歷史紀錄。</div><button class="action" id="refreshData">更新資料</button><div class="setting"><span>目前版本</span><span class="muted" id="runningVersion">${RUNNING_VERSION}</span></div><div class="setting"><span>最新正式版本</span><span class="muted" id="latestVersion">查詢中…</span></div><div class="note" id="versionStatus" role="status"></div><button class="action" id="clearLocalData" type="button">清除所有本機資料</button><div class="note">重新開啟網頁需要解鎖連結。</div>${location.hostname===oldReaderHost?'<button class="action" id="openNewReader">前往新版網址</button>':''}</section>`;
  void showReaderVersion($('#latestVersion'),$('#versionStatus'));
  $('#clearLocalData').onclick=()=>{
    if(window.confirm('要清除所有 Reader 本機資料嗎？收藏、已讀進度、觀看位置、外觀設定和離線快取都會刪除。會保留目前的解鎖資訊，完成後自動返回 Reader。'))leaveForReset();
  };
  const textSizeField=$('#readerTextSize');
  textSizeField.value=textSize;
  textSizeField.onchange=()=>{
    const mark=anchor();
    textSize=textSizeField.value;
    applyTextSize();
    restoreAnchor(mark);
    if(!save('-text-size',textSize))toast('本機儲存不可用，文字大小僅本次有效');
  };
  appearanceControls=mountAppearanceSettings($('#appearanceSettings'),{
    options:appearance,toneField:$('#appearanceTone'),advanced,
    onChange:changeAppearance,onCopy:copy,
  });
  appearanceControls.update(appearance,effectiveAppearance);
  pb.scrollTop=scrollTop;
}
function applyBg(){
  const preset=presets.find(item=>item.id===prefs.preset);
  const url=prefs.custom?bgUrl:preset?.full;
  const wall=$('#wall');
  wall.style.backgroundColor=prefs.color;
  wall.style.backgroundImage=url?`url("${url}")`:'none';
  const key=JSON.stringify([url??null,prefs.color]);
  if(key===wallpaperKey)return;
  wallpaperKey=key;
  if(!url){wallpaperSample=solidSample(prefs.color);applyAppearance();return;}
  void sampleWallpaper(url,prefs.color).then(sample=>{
    if(wallpaperKey!==key)return;
    wallpaperSample=sample;
    applyAppearance();
  });
}
function db(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(namespace,1);
    request.onupgradeneeded=()=>request.result.createObjectStore('settings');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('背景設定儲存區被占用'));
  });
}
async function imageStore(mode,blob){
  const value=mode==='put'?{type:blob.type,bytes:await blob.arrayBuffer()}:null;
  const database=await db();
  try{
    const result=await new Promise((resolve,reject)=>{
      const transaction=database.transaction('settings',mode==='get'?'readonly':'readwrite');
      const store=transaction.objectStore('settings');
      const request=mode==='get'?store.get('background'):mode==='put'?store.put(value,'background'):store.delete('background');
      transaction.oncomplete=()=>resolve(request.result);
      transaction.onerror=()=>reject(transaction.error);
      transaction.onabort=()=>reject(transaction.error);
    });
    return mode==='get'&&result?.bytes instanceof ArrayBuffer?new Blob([result.bytes],{type:result.type}):result;
  }finally{database.close();}
}
function setBlob(blob){if(bgUrl)URL.revokeObjectURL(bgUrl);bgUrl=blob?URL.createObjectURL(blob):null;applyBg()}
async function processImage(f){if(f.size>20*1024*1024||!['image/jpeg','image/png','image/webp','image/gif'].includes(f.type))throw Error('請選擇 20 MB 以下的 JPEG、PNG、WebP 或 GIF');let bmp=await createImageBitmap(f);try{const scale=Math.min(1,1920/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(bmp.width*scale));c.height=Math.max(1,Math.round(bmp.height*scale));c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);const blob=await new Promise(r=>c.toBlob(r,'image/webp',.85));if(!blob)throw Error('圖片轉換失敗');return blob}finally{bmp.close()}}
function closeMenu(){
  ctx=null;
  $('#menu').hidden=true;
  $('#shade').hidden=true;
}
function showMenu(id,x,y){
  const message=find(id);
  if(!message)return;
  ctx=id;
  const menu=$('#menu');
  const bookmark=saved.has(id);
  menu.innerHTML=`<button role="menuitem" data-menu="save">${icon(bookmark?'saved':'bookmark')}${bookmark?'取消收藏':'加入書籤'}</button>`;
  if(message.type==='text'){
    menu.insertAdjacentHTML('beforeend',['原文','翻譯','雙語'].map((label,index)=>
      `<button role="menuitem" data-menu="${['original','translated','both'][index]}">${icon('copy')}複製${label}</button>`
    ).join(''));
  }
  menu.hidden=false;
  $('#shade').hidden=false;
  const viewport=$('.viewport').getBoundingClientRect();
  const width=menu.offsetWidth,height=menu.offsetHeight;
  const left=Math.max(8,Math.min(x-viewport.left,viewport.width-width-8));
  const top=Math.max(8,Math.min(y-viewport.top,viewport.height-height-8));
  menu.style.left=left+'px';
  menu.style.top=top+'px';
  if(!reducedMotion.matches){
    menu.getAnimations().forEach(animation=>animation.cancel());
    const originX=Math.min(width,Math.max(0,x-viewport.left-left));
    const originY=Math.min(height,Math.max(0,y-viewport.top-top));
    menu.style.transformOrigin=`${originX}px ${originY}px`;
    menu.animate([{opacity:0,transform:'scale(.97)'},{opacity:1,transform:'none'}],{duration:120,easing:'ease-out'});
  }
}
function cancelPress(){clearTimeout(timer);timer=null;press=null}
let holdPointer=null,suppressRelease=0;
document.addEventListener('pointerdown',()=>{suppressRelease=0},{capture:true});
document.addEventListener('pointerup',e=>{if(holdPointer===e.pointerId){holdPointer=null;suppressRelease=performance.now()+400}},{capture:true});
document.addEventListener('pointercancel',e=>{if(holdPointer===e.pointerId)holdPointer=null},{capture:true});
document.addEventListener('click',e=>{if(suppressRelease>performance.now()&&(e.detail!==0||e.pointerType==='touch')){suppressRelease=0;e.preventDefault();e.stopImmediatePropagation()}},{capture:true});
stream.addEventListener('pointerdown' ,e=>{const b=e.target.closest('[data-message]');if(!b||e.target.closest('dialog,button:not([data-media-trigger])')||!e.isPrimary||e.button!==0){cancelPress();return}cancelPress();press={x:e.clientX,y:e.clientY,id:b.dataset.message,pointer:e.pointerId};timer=setTimeout(()=>{if(press){holdPointer=press.pointer;showMenu(press.id,press.x,press.y);cancelPress()}},500)});stream.addEventListener('pointermove',e=>{if(press&&e.pointerId===press.pointer&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)cancelPress()});['pointerup','pointercancel','pointerleave'].forEach(n=>stream.addEventListener(n,cancelPress));
function flushReading(){
  clearTimeout(readingTimer);
  readingTimer=0;
  if(writingRead||!queuedRead.size||reader?.visible?.digest!==currentDigest)return;
  const ids=[...queuedRead],position=queuedPosition;
  queuedRead.clear();
  for(const id of ids)submittedRead.add(id);
  writingRead=true;
  Promise.resolve(reader.markRead(ids,currentDigest,{through:true,position})).catch(()=>{}).finally(()=>{
    writingRead=false;
    for(const id of ids)submittedRead.delete(id);
    if(reader.visible?.digest===currentDigest)showProgress(reader.visible);
    if(queuedRead.size&&!readingTimer)readingTimer=setTimeout(flushReading,250);
  });
}
function submitRead(ids,position){
  if(!ids.length)return;
  for(const id of ids){queuedRead.add(id);unread.delete(id);}
  queuedPosition=position?.startsWith('message_')?position:ids.at(-1);
  const mark=anchor();
  syncDivider();
  restoreAnchor(mark);
  updateLatest();
  if(!readingTimer)readingTimer=setTimeout(flushReading,250);
}
window.addEventListener('pagehide',flushReading);
function advanceReading(){
  if(!firstScreenReady||!reader||!currentDigest||unreadUnknown||view||active||ctx||document.hidden||document.querySelector('dialog[open]'))return;
  if(atTrueBottom()&&unread.size){
    submitRead([...unread],rows.at(-1)?.id);
    return;
  }
  if(!unread.size)return;
  const bottom=readingViewportBottom(),nodes=stream.children;
  let low=0,high=nodes.length;
  while(low<high){
    const mid=(low+high)>>1;
    if(nodes[mid].getBoundingClientRect().bottom<=bottom+0.5)low=mid+1;else high=mid;
  }
  let through=-1;
  for(let i=low-1;i>=0;i--){
    const id=nodes[i].id;
    if(id.startsWith('m-')){through=rowPositions.get(id.slice(2));break;}
  }
  if(through<0)return;
  const seen=[];
  for(const id of unread){
    const position=rowPositions.get(id);
    if(position===undefined||position>through)break;
    if(!submittedRead.has(id))seen.push(id);
  }
  if(seen.length)submitRead(seen,rows[through]?.id);
}
stream.addEventListener('scroll',()=>{
  if(!firstScreenReady)return;
  cancelPress();
  if(!view){
    if(firstRow>0&&stream.scrollTop<Math.max(120,stream.clientHeight*.75))loadEarlier(Math.max(0,firstRow-HISTORY_BATCH));
    else if(lastRow<rows.length&&stream.scrollHeight-stream.scrollTop-stream.clientHeight<stream.clientHeight*2)loadLater();
  }
  trackLayout();updateLatest();queueViewportSave();
},{passive:true});stream.addEventListener('contextmenu',e=>{const b=e.target.closest('[data-message]');if(b&&!e.target.closest('dialog,button:not([data-media-trigger])')){e.preventDefault();cancelPress();showMenu(b.dataset.message,e.clientX,e.clientY)}});stream.addEventListener('keydown',e=>{const b=e.target.closest('[data-message]');if(b&&e.target===b&&['Enter',' ','ContextMenu'].includes(e.key)){e.preventDefault();const r=b.getBoundingClientRect();showMenu(b.dataset.message,r.left,r.bottom)}});
async function copy(t){try{await navigator.clipboard.writeText(t);toast('已複製')}catch{const a=document.createElement('textarea');a.value=t;a.style.position='fixed';a.style.opacity='0';document.body.append(a);a.select();let ok=false;try{ok=document.execCommand('copy')}catch{}a.remove();toast(ok?'已複製':'此瀏覽器不允許剪貼簿操作')}}
for(const b of document.querySelectorAll('[data-panel]')){b.innerHTML=icon(b.dataset.panel);b.setAttribute('aria-pressed','false');b.onclick=()=>active===b.dataset.panel?closePanel():openPanel(b.dataset.panel)}$('#backThread').innerHTML=icon('left');$('#backThread').onclick=returnMain;$('#panelClose').innerHTML=icon('close');$('#panelClose').onclick=closePanel;$('#panelBack').innerHTML=icon('left');$('#panelBack').onclick=()=>{person=null;searchResults()};$('#shade').onclick=closeMenu;
for(const type of ['pointerdown','touchstart','wheel','keydown']){
  stream.addEventListener(type,event=>{if(event.isTrusted){cancelJump();if(startupFrozen.size){startupFrozen.clear();syncMedia();syncAssets();}}},{capture:true,passive:true});
}
for(const button of [unreadJump,latest]){
  button.addEventListener('pointerdown',event=>{
    if(event.isPrimary&&event.button===0){cancelJump();stopScrollMotion();}
  });
}
latest.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 7 7 7-7M5 12l7 7 7-7"/></svg>';
function clickJump(toTail){
  cancelJump();
  stopScrollMotion();
  if(toTail){
    goBottom();
    if(rows.length)jumpTarget={id:rows.at(-1).id,tail:true};
  }else jumpTarget=placeUnread()??null;
  watchJump();
  rememberViewport();
}
unreadJump.onclick=()=>clickJump(false);
latest.onclick=()=>clickJump(true);
$('#retryLoad').onclick=()=>reader?.refresh({offline:!navigator.onLine});
$('#app').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;if('moreResults' in d){resultLimit+=120;if(active==='search')searchResults();else bookmarks();return}if(d.jump){jump(d.jump);return}if(d.thread){thread(d.thread);return}if(d.save){toggle(d.save);return}if(d.person){person=d.person;searchResults();return}if(d.tab){tab=d.tab;bookmarks();return}if(d.menu){const id=ctx,m=find(id),a=d.menu;closeMenu();if(!m)return;if(a==='save')toggle(id);else copy(a==='original'?m.o:a==='translated'?displayedTranslation(m.t):m.o+'\n'+displayedTranslation(m.t));return}if(d.day){selectedDay=d.day;calendar();return}if(d.month){const [y,m]=month.split('-').map(Number),dt=new Date(y,m-1+Number(d.month),1);month=dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0');calendar();return}if(b.id==='datego'){const day=$('#day').value,t=$('#time').value||'00:00',m=messages.filter(m=>m.main&&m.d===day&&m.time>=t).sort(sort)[0];m?jump(m.id):toast('該日期與時間沒有後續訊息');return}if(b.id==='chooseLegacyBookmarks'){$('#legacyBookmarkFile').click();return}if(b.id==='custombg'){$('#wallfile').click();return}if(d.preset&&presets.some(p=>p.id===d.preset)){prefs.preset=d.preset;prefs.custom=false;save('-prefs',prefs);applyBg();settings();return}if(d.bg){prefs.color=d.bg;prefs.custom=false;prefs.preset=null;save('-prefs',prefs);applyBg();settings();return}if(b.id==='resetbg'){prefs={...prefs,color:'#161616',custom:false,preset:null};changeAppearance({...appearance,shade:appearanceDefaults.shade,wallpaperBlur:appearanceDefaults.wallpaperBlur});save('-prefs',prefs);setBlob(null);imageStore('delete').catch(()=>{});settings();return}if(b.id==='refreshData'){closePanel();reader?.refresh();return}});
$('#app').addEventListener('click',e=>{
  if(e.target.id==='openNewReader'&&currentGeneration){
    const target=new URL('https://'+newReaderHost+'/');
    target.searchParams.set('dataset',datasetKey);
    target.hash=location.hash;
    location.assign(target);
  }
});
$('#app').addEventListener('change',async e=>{if(e.target.id==='legacyBookmarkFile'&&e.target.files[0]){
  const file=e.target.files[0];
  e.target.value='';
  try{await importLegacyBookmarks(file)}catch(error){toast(error instanceof SyntaxError?'無法讀取舊收藏遷移檔':error.message)}
  return;
}if(e.target.id==='chineseNicknames'){
  chineseNicknames=e.target.checked;
  if(!save('-chinese-nicknames',chineseNicknames))toast('本機儲存不可用，設定僅本次有效');
  const mark=anchor();
  paint();
  restoreAnchor(mark);
  return;
}if(e.target.id==='wallfile'&&e.target.files[0]){try{const blob=await processImage(e.target.files[0]);prefs.custom=true;prefs.preset=null;setBlob(blob);try{await imageStore('put',blob);if(!save('-prefs',prefs))throw Error();toast('背景已儲存在此裝置')}catch{toast('本機儲存不可用，背景僅本次有效')}if(active==='settings')settings()}catch(err){toast(err.message||'圖片讀取失敗')}}});document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(ctx)closeMenu();else if(active)closePanel();else if(view)returnMain()}});
applyTextSize();applyAppearance();applyBg();if(prefs.custom)imageStore('get').then(blob=>{if(blob)setBlob(blob);else{prefs.custom=false;applyBg()}}).catch(()=>{prefs.custom=false;applyBg()});resetView();goBottom();
$('#status').addEventListener('keydown',e=>{
  if($('#status').dataset.recover==='yes'&&(e.key==='Enter'||e.key===' ')){e.preventDefault();$('#status').click();}
});
let cacheRecovery;
$('#status').addEventListener('click',async()=>{
  if(!reader||$('#status').dataset.recover!=='yes')return;
  const token=cacheRecovery;
  if(!confirm('確認使用正確的解鎖連結後，才清除無法驗證的本機資料。清除後會失去這份本機版本下界，首次重新連線可能收到已認證的舊版本。確定繼續？'))return;
  try{await reader.discardUnreadableCache(token);await reader.refresh();}
  catch{toast('快取已更動，請到設定更新資料後再次確認')}
});
function applyReaderState({phase,visible,recovery,stage,percent,media,digest}){
  if(phase==='media'){
    if(digest===currentDigest){mediaRecords=media;mediaDigest=digest;syncMedia();startupResolved('media');}
    return;
  }
  if(phase==='ready'&&visible?.generation!==currentGeneration)reactionRows=new Map();
  if(phase==='error'||(phase==='ready'&&(visible?.generation!==currentGeneration||!visible.primary)))clearMedia();
  if(phase==='arrivals'){
    if(currentDigest===visible.digest)showProgress(visible);
    return;
  }
  const loadingScreen=$('#firstLoad'),failed=phase==='error'&&!visible;
  if(!firstScreenReady){
    loadingScreen.hidden=false;
    $('#unlockPanel').hidden=true;
    const phaseValue=stage==='prepare'?74:stage==='verify'?14:Number.isFinite(percent)?8+Math.floor(percent*0.62):4;
    if(phase==='loading'&&!startup)progressTo(phaseValue);
    $('#loadHeading').textContent=failed?'無法載入聊天紀錄':'正在載入歷史訊息…';
    $('#loadPercent').hidden=failed;
    $('#loadBar').hidden=failed;
    $('#loadStage').textContent=failed?'請確認解鎖連結及網路後重試':
      startup?'載入附近媒體':stage==='prepare'?'準備首屏':stage==='verify'?'驗證資料':'讀取聊天資料';
    $('#loadStage').hidden=false;
    $('#retryLoad').hidden=!failed;
  }
  cacheRecovery=recovery;
  const canRecover=Boolean(recovery);
  const status=$('#status');
  status.dataset.recover=canRecover?'yes':'no';
  if(canRecover){status.setAttribute('role','button');status.tabIndex=0;}
  else{status.removeAttribute('role');status.removeAttribute('tabindex');}
  readerStatus=phase==='loading'?'正在驗證資料…':phase==='error'?(canRecover?'無法驗證資料 · 點此恢復':'無法驗證資料'):visible.state==='network'?'已驗證版本 '+visible.revision:'離線／保留版本 '+visible.revision;
  if(!view)$('#status').textContent=readerStatus;
  if(phase!=='ready'||!visible)return;
  const switched=currentGeneration!==visible.generation;
  if(switched){queuedRead.clear();submittedRead.clear();}
  if(currentDigest===visible.digest&&messages===visible.model.messages){showProgress(visible);return}
  const first=currentDigest===null;
  if(first)startup={tasks:new Set(),prerequisites:new Set(['media',
    ...(navigator.onLine&&reader.refreshReactions?['reactions']:[]),...(navigator.onLine&&reader.refreshArt?['art']:[]),
    ...(staticAssetsPending?['static']:[])]),total:0,completed:0};
  currentDigest=visible.digest;
  currentGeneration=visible.generation;
  if(switched){
    dynamicArt=null;
    void reader?.refreshArt?.();
    void reader?.refreshReactions?.();
  }
  performance.mark('reader-render-start');
  const bottom=atBottom()&&!view&&!unread.size;
  const prior=anchor(),previousRows=rows,loaded=rows[firstRow]?.id,loadedEnd=rows[lastRow-1]?.id,hasTail=lastRow===rows.length;
  messages=visible.model.messages;authors=visible.model.authors;specialAuthor=visible.model.specialAuthor;
  if(specialAuthor&&authors[specialAuthor])authors[specialAuthor]={...authors[specialAuthor],image:specialAvatar,c:'#ad828f'};
  legacyBookmarkMappings=visible.model.mappings;
  const migration=LEGACY_BOOKMARK_SOURCES[datasetKey];

  if(migration)try{
    const moved=migrateBookmarks(JSON.parse(localStorage.getItem(migration.storageKey)??'[]'),visible.model.mappings,migration.sourceRef,messages);
    addMigratedBookmarks(moved);
  }catch{}
  messageIndex=new Map(messages.map(m=>[m.id,m]));syncMedia();syncAssets();threadCounts=new Map();
  for(const m of messages)if(m.thread)threadCounts.set(m.thread,(threadCounts.get(m.thread)||0)+1);
  if(view&&!find(view)){view=null;$('#backThread').hidden=true;$('#title').textContent='안 고독한 유지방';$('#status').textContent=readerStatus;}
  const resume=first?previousViewport():null;
  if(resume?.thread&&find(resume.thread)&&find(resume.mark.id)?.thread===resume.thread){
    view=resume.thread;
    mainAnchor=resume.main?{mark:resume.main}:null;
    $('#backThread').hidden=false;
    $('#title').textContent='討論串';
    $('#status').textContent=`${threadCounts.get(view)??0} 則回覆`;
  }
  if(first){const last=messages.filter(m=>m.main&&m.d).at(-1);if(last){selectedDay=last.d;month=last.d.slice(0,7);}}
  refreshRows();
  const preserved=loaded?rows.findIndex(m=>m.id===loaded):-1;
  let mark=prior;
  const positions=rowPositions;
  const resumeMark=resume&&positions.has(resume.mark.id)?resume.mark:null;
  if(mark&&!positions.has(mark.id)){
    const index=previousRows.findIndex(m=>m.id===mark.id);
    for(let distance=1;index>=0&&distance<previousRows.length;distance++){
      const nearest=[previousRows[index+distance],previousRows[index-distance]].find(m=>positions.has(m?.id));
      if(nearest){mark={...mark,id:nearest.id};break;}
    }
  }
  const anchorIndex=positions.get(mark?.id)??-1;
  unread=new Set(visible.unread);
  unreadUnknown=visible.unreadUnknown;
  if(first||switched)stopReading();
  if(first||(switched&&preserved<0&&anchorIndex<0)){
    if(resumeMark){
      resetView(resumeMark.id);
      restoreAnchor(resumeMark);
    }else{
      if(!view&&unread.size)placeUnread();
      else{resetView();if(!view)goBottom();}
    }
  }else{
    firstRow=view?0:preserved>=0?preserved:Math.max(0,anchorIndex<0?rows.length-CHUNK:anchorIndex-12);
    const preservedEnd=loadedEnd?rows.findIndex(m=>m.id===loadedEnd):-1;
    lastRow=view||hasTail?rows.length:Math.min(rows.length,Math.max(firstRow+1,preservedEnd<0?firstRow+CHUNK:preservedEnd+1));
    if(anchorIndex>=0){
      firstRow=Math.min(firstRow,anchorIndex);
      lastRow=Math.max(lastRow,anchorIndex+1);
    }
    if(!view&&lastRow-firstRow>WINDOW_ROWS){
      if(bottom)firstRow=lastRow-WINDOW_ROWS;
      else{
        firstRow=Math.max(firstRow,anchorIndex-CHUNK);
        lastRow=Math.min(lastRow,firstRow+WINDOW_ROWS);
      }
    }
    paint();
    if(bottom)goBottom();else restoreAnchor(mark);
  }
  if(active==='bookmark')bookmarks();else if(active==='calendar')calendar();else if(active==='search'){if(person&&!authors[person])person=null;searchResults();}
  showProgress(visible);
  performance.measure('reader-render','reader-render-start');
  if(first)void finishFirstScreen(loadingScreen,resumeMark);
}
const configuredPin=liveSettings?.pin;
async function matchesPublisher(link){
  return !(link?.publisherPin||configuredPin)||Boolean(link?.publisherPin&&configuredPin&&
    configuredPin.dataset===link.dataset&&await trustFingerprint(configuredPin)===link.publisherPin);
}
function showUnlock(message){
  $('#status').textContent=message;
  $('#loadHeading').textContent=message;
  $('#firstLoad').hidden=false;
  $('#loadPercent').hidden=true;
  $('#loadBar').hidden=true;
  $('#loadStage').hidden=true;
  $('#unlockPanel').hidden=false;
}
$('#unlockPanel').addEventListener('submit',async event=>{
  event.preventDefault();
  const input=$('#unlockLink');
  try{
    const supplied=new URL(input.value.trim());
    const sameSite=supplied.origin===location.origin;
    const previousFormal=location.hostname==='yujikakaotalk.pages.dev'&&supplied.origin==='https://reader-live-7d2c.pages.dev';
    if((!sameSite&&!previousFormal)||supplied.username||supplied.password)throw Error('來源不符');
    const link=readUnlockLink(supplied);
    if(!await matchesPublisher(link))throw Error('發布者驗證不符');
    const target=new URL(location.pathname,location.origin);
    target.searchParams.set('dataset',link.dataset);
    target.hash=supplied.hash;
    input.value='';
    location.replace(target.href);
  }catch{showUnlock('解鎖連結不完整或發布者驗證不符');}
});
let validPin=false;
if(unlock){
  $('#status').textContent='正在驗證解鎖連結…';
  try{validPin=await matchesPublisher(unlock);}catch{}
}
if(unlock&&validPin){
  // Artist ID must be supplied by a reviewed dataset configuration, not a display-name guess.
  const {dataset,secret}=unlock;
  const pin=configuredPin;
  const transport=pin?liveTransport(liveSettings):{source:httpsSource(DATA_BASE)};
  const authenticate=pin?async (snapshot,proof)=>{
    const {index,version,history,loadMedia}=await readReleaseIndex(pin,secret,snapshot,proof,
      proof.block??(hash=>proof.parts?.get(hash)),{readMedia:false});
    return {...index,proofVersion:version,history,loadMedia};
  }:null;
  const loadHistoryAttachment=pin&&liveSettings.historyAttachments===true?
    historyAttachmentLoader({spki:pin.spki,secret,...transport}):null;
  reader=createReader({...unlock,...transport,authenticate,loadHistoryAttachment,reading:readingStore(dataset),
    specialAuthorId:SPECIAL_AUTHOR_IDS[dataset]??null,onState:applyReaderState});
  if(pin&&liveSettings.reactions===true){
    let sequence=0,generation=null,pending=false,again=false;
    const importKey=()=>crypto.subtle.importKey('spki',Uint8Array.from(pin.spki.match(/../g),part=>parseInt(part,16)),
      {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    reader.refreshReactions=async(hint)=>{
      if(!currentGeneration||!navigator.onLine)return;
      if(hint&&(hint.generation!==currentGeneration||hint.generation===generation&&hint.sequence<=sequence))return;
      if(pending){again=true;return;}
      pending=true;
      const selected=currentGeneration;
      if(selected!==generation){generation=selected;sequence=0;}
      try{
        const cloud=liveSettings.eventsMode==='websocket';
        const base=new URL(liveSettings.primary??'./data/',location.href);
        const name=cloud?'reactions/'+(sequence||'latest'):'reactions.bin'+(sequence?'?after='+sequence:'');
        const verify=async(address,expectedBase,credentials='omit')=>{
          const packet=await fetchBytes(address,MAX_REACTION_PACKET,AbortSignal.timeout(5000),credentials);
          return openReactions({dataset,generation:selected,secret,publicKey:await importKey(),expectedBase,
            after:Math.max(sequence,(load('-reaction-floor-'+selected,0)||0)-1)},packet);
        };
        let value;
        try{value=await verify(new URL(name,base),sequence,base.origin===location.origin?'same-origin':'omit');}
        catch{
          if(!liveSettings.backup||!cloud)throw Error('Reaction unavailable');
          value=await verify(new URL('reactions.bin',liveSettings.backup),0);
        }
        if(currentGeneration!==selected)return;
        sequence=value.sequence;
        save('-reaction-floor-'+selected,sequence);
        if(value.base){
          for(const [id,,counts] of value.changes){
            if(counts.length)reactionRows.set(id,counts);
            else reactionRows.delete(id);
          }
        }else reactionRows=new Map(value.current.map(([id,,counts])=>[id,counts]));
        syncAssets();
      }catch{}
      finally{startupResolved('reactions');pending=false;if(again){again=false;void reader.refreshReactions();}}
    };
  }
  if(pin&&liveSettings.demandArt===true&&liveSettings.eventsMode==='websocket'){
    let hint;
    const publisher=crypto.subtle.importKey('spki',Uint8Array.from(pin.spki.match(/../g),part=>parseInt(part,16)),
      {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    reader.artReady=key=>dynamicArt?.ready(key);
    reader.refreshArt=async packet=>{
      if(packet)dynamicArt?.reconnect();
      try{
        if(packet)hint=packet;
        const generation=currentGeneration;
        if(!generation||!hint)return;
        const key='-art-floor-'+generation;
        const verifying=await publisher;
        if(currentGeneration!==generation)return;
        dynamicArt??=demandLibrary({dataset,generation,secret,publisher:verifying},{
          base:liveSettings.primary,resume:true,floor:()=>load(key,null),save:value=>save(key,value)});
        const library=dynamicArt;
        if(await library.refresh(hint.hash)&&dynamicArt===library)syncAssets();
      }catch{/* Missing or untrusted artwork never blocks text. */}
      finally{if(hint&&currentGeneration)startupResolved('art');}
    };
  }
  if(pin&&liveSettings.mediaAssets){
    staticAssetsPending=true;
    const {origin,manifest,signature,expectedManifest,stickers}=liveSettings.mediaAssets;
    void (async()=>{
      try{
        if(!Array.isArray(manifest)||manifest.length>128*1024||!Array.isArray(signature)||signature.length!==64)return;
        const publisher=await crypto.subtle.importKey('spki',Uint8Array.from(pin.spki.match(/../g),part=>parseInt(part,16)),
          {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
        assetLibrary=await openAssetLibrary({origin,manifest:Uint8Array.from(manifest),signature:Uint8Array.from(signature),
          expectedManifest,publisher,scope:dataset,secret});
        stickerCodes=stickers??Object.create(null);syncAssets();
      }catch{}finally{staticAssetsPending=false;startupResolved('static');}
    })();
  }
  unlock=null;
  if(pin)watchLive(reader,liveSettings);
  else scheduleRefresh(reader);
}else{
  showUnlock(unlock?'發布者驗證設定與解鎖連結不符':
    (location.hash||location.search?'解鎖連結不完整':'請使用完整解鎖連結'));
}
if('serviceWorker' in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
