/* P4-B projection adapter with explicit native message type mappings. */
const RECALLED='這則訊息已收回';

const NATIVE_TYPES=new Map([
  ['0','system'],['1','text'],['26','text'],['16410','text'],
  ['2','image'],['27','image'],['16386','image'],
  ['3','video'],['16387','video'],
  ['12','sticker'],['20','sticker'],['25','sticker'],['16396','sticker'],['16404','sticker']
]);
const MEDIA_LABELS={image:'圖片',video:'影片',sticker:'貼圖'};
const SYSTEM_NOTICE='群組系統通知（事件類型尚未驗證）';

function systemNotice(body){
  try{
    const feed=JSON.parse(body);
    const code=Number.isSafeInteger(feed?.feedType)?feed.feedType:null;
    const name=member=>typeof member?.nickName==='string'?member.nickName.trim():'';
    if(code===2&&feed.member&&typeof feed.member==='object'&&!Array.isArray(feed.member)){
      return [code,(name(feed.member)||'有成員')+'離開了聊天室'];
    }
    if(code===4&&Array.isArray(feed.members)&&feed.members.length){
      const names=feed.members.map(name);
      return [code,(names.every(Boolean)?names.join('、'):'有成員')+'加入了聊天室'];
    }
    return [code,SYSTEM_NOTICE];
  }catch{return [null,SYSTEM_NOTICE];}
}

function feedTarget(data,restricted=false){
  if(data.type!=='0'||typeof data.body!=='string')return null;
  try{
    const feed=JSON.parse(data.body);
    if(typeof feed?.logId!=='number')return null;
    if(restricted){
      if(![13,25,26].includes(feed.feedType))return null;
    }else if(data.status!=='5'||feed.feedType!==14||feed.hidden!==true)return null;
    // Rewrite numeric tokens only, leaving JSON strings (including escaped quotes) untouched.
    const exact=data.body.replace(/"(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/gs,
      token=>token.startsWith('"')?token:JSON.stringify(token));
    return JSON.parse(exact).logId;
  }catch{return null;}
}

const native=v=>typeof v==="string"&&/^[1-9]\d{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;

function visibility(objects){
  const recalled=new Set(),recallFeeds=new Set(),restrictedMedia=new Set();
  for(const o of objects){
    if(o.kind!=='message')continue;
    const target=feedTarget(o.data),restricted=feedTarget(o.data,true);
    if(native(restricted)&&BigInt(restricted)<BigInt(o.native_id))restrictedMedia.add(restricted);
    if(native(target)&&BigInt(target)<BigInt(o.native_id)){
      recalled.add(target);recallFeeds.add(o.id);
    }
  }
  return {recalled,recallFeeds,restrictedMedia};
}

// Publisher does not rebuild translated rows, thread trees or formatted dates.
export function artworkMessages(view){
  const candidates=[];
  function* entries(){
    for(const {object} of view.bundles.values()){
      if(object.kind!=='message')continue;
      if(object.presence==='observed')candidates.push(object);
      if(object.data.type==='0')yield object;
    }
  }
  const {recalled,restrictedMedia}=visibility(entries());
  return candidates.filter(o=>!recalled.has(o.native_id)&&!restrictedMedia.has(o.native_id))
    .map(o=>({id:o.id,presence:o.presence,type:NATIVE_TYPES.get(o.data.type),
      inputVersion:o.input_version,assetVersion:o.version}));
}

export function adapt(p,options={}){
  const fail=m=>{throw Error(m)};
  const check=(v,m)=>{if(!v)fail(m)};
  const id=v=>typeof v==="string"&&/^(message|author|thread|legacy)_[a-f0-9]{64}$/.test(v);
  const str=v=>typeof v==="string"?v:"";
  const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const time=v=>{if(typeof v!=="string"||!/^\d{1,12}$/.test(v))return {d:"",time:"",epoch:null};const n=Number(v);if(!Number.isSafeInteger(n)||n>253402300799)return {d:"",time:"",epoch:null};const parts=Object.fromEntries(date.formatToParts(new Date(n*1000)).map(x=>[x.type,x.value]));return {d:parts.year+"-"+parts.month+"-"+parts.day,time:parts.hour+":"+parts.minute,epoch:n}};
  for(const k of ["objects","replies","thread_members","translations","legacy","legacy_assertions"])check(Array.isArray(p[k]),"Missing projection section "+k);
  check(p.event_schema_version==="2","Unsupported projection");
  const objects=new Map(),byNative=new Map(),authors=Object.create(null),messages=[],diagnostics=[];
  for(const o of p.objects){check(id(o.id)&&native(o.native_id)&&["message","author","thread"].includes(o.kind)&&o.id.startsWith(o.kind+"_")&&o.data&&typeof o.data==="object"&&!objects.has(o.id),"Invalid object");const key=o.kind+":"+o.native_id;check(!byNative.has(key),"Duplicate native ID");objects.set(o.id,o);byNative.set(key,o.id);if(o.kind==="author")authors[o.id]={n:str(o.data.name)||"未知用戶",nativeId:o.native_id};}
  const {recalled,recallFeeds,restrictedMedia}=visibility(objects.values());
  const special=options.specialAuthorId??null;
  const opaqueAuthor=id(special)&&special.startsWith("author_");
  if(special!==null)check(opaqueAuthor||native(special),"Invalid configured author ID");
  const specialAuthor=opaqueAuthor?(objects.get(special)?.kind==="author"?special:null):
    special===null?null:byNative.get("author:"+special)??null;
  const translations=new Map(),replies=new Map(),members=new Map();
  for(const t of p.translations){const o=objects.get(t.message);check(o?.kind==="message"&&t.original_version===o.input_version&&typeof t.text==="string","Invalid translation");if(t.locale==="zh-Hant"||t.locale==="zh-TW"){const prior=translations.get(t.message);if(!prior||t.locale==="zh-Hant")translations.set(t.message,t);}}
  for(const r of p.replies){check(objects.get(r.child)?.kind==="message"&&!replies.has(r.child),"Invalid reply");replies.set(r.child,r);}
  for(const r of p.thread_members){check(objects.get(r.message)?.kind==="message"&&native(r.thread_native)&&!members.has(r.message),"Invalid thread membership");members.set(r.message,r.thread_native);}
  for(const o of objects.values()){
    if(o.kind!=="message")continue;
    const d=o.data,a=byNative.get("author:"+d.author)??null,threadNative=members.get(o.id),root=threadNative?byNative.get("message:"+threadNative)??null:null;
    const r=replies.get(o.id),reply=r&&native(r.target_native)?byNative.get("message:"+r.target_native)??null:null;
    const isRecalled=recalled.has(o.native_id), targetRecalled=recalled.has(r?.target_native);
    const mediaRestricted=restrictedMedia.has(o.native_id), targetRestricted=restrictedMedia.has(r?.target_native);
    const type=NATIVE_TYPES.get(d.type)??'unknown';
    let body=type==='text'?str(d.body):MEDIA_LABELS[type]??'其他訊息',feedType=null;
    if(type==='system')[feedType,body]=systemNotice(d.body);
    if(recallFeeds.has(o.id))body='有訊息已收回';
    if(isRecalled)body=RECALLED;
    const main=d.scope!=="2"||!root||root===o.id;
    if(threadNative&&!root)diagnostics.push({id:o.id,issue:"missing-thread-root"});
    if(d.scope==="2"&&!root)diagnostics.push({id:o.id,issue:"unresolved-thread-only"});
    if(o.presence!=="observed")diagnostics.push({id:o.id,issue:"presence-unverified"});
    messages.push({id:o.id,nativeId:o.native_id,a,...time(d.sent_at),o:body,t:!isRecalled&&type==="text"?translations.get(o.id)?.text??"":"",type,feedType,...(type==='sticker'?{assetVersion:o.version}:{}),rawType:d.type??null,scope:d.scope??null,presence:o.presence,inputVersion:o.input_version,hasNativeReply:Boolean(r&&(r.target_native||r.preview||r.evidence==='observed')),main,thread:root===o.id?null:root,threadNative:threadNative??null,reply:isRecalled?null:reply,replyPreview:isRecalled||mediaRestricted?"":targetRecalled?RECALLED:targetRestricted?'原訊息暫不可用':MEDIA_LABELS[NATIVE_TYPES.get(objects.get(reply)?.data.type)]??str(r?.preview),replyNative:isRecalled?null:r?.target_native??null,recalled:isRecalled,mediaRestricted,root:false});
  }
  const roots=new Set(messages.map(m=>m.thread).filter(Boolean));
  for(const m of messages)m.root=roots.has(m.id);
  // P2 already selects visible legacy views. Do not duplicate, infer or suppress them here.
  const legacy=p.legacy.map(l=>{check(typeof l.id==="string"&&l.data&&typeof l.data==="object","Invalid legacy record");return {id:l.id,data:l.data,version:l.version};});
  for(const l of legacy){const d=l.data;check(/^history_[a-f0-9]{64}$/.test(l.id)&&typeof d.body==="string"&&typeof d.author==="string"&&["second","minute","unknown"].includes(d.precision),"Invalid reviewed history");check(d.confidence==='reviewed','Unreviewed historical record');const epoch=d.precision==="unknown"?null:Date.parse(d.timestamp)/1000;check(epoch===null||Number.isSafeInteger(epoch),"Invalid historical time");messages.push({id:l.id,nativeId:null,a:null,legacyAuthor:d.author,...time(epoch===null?null:String(epoch)),o:d.body,t:"",type:"text",historical:true,precision:d.precision,main:true,thread:null,reply:null,root:false});}
  messages.sort((a,b)=>{if(a.epoch===null&&b.epoch!==null)return -1;if(b.epoch===null&&a.epoch!==null)return 1;return (a.epoch??0)-(b.epoch??0)||(a.nativeId&&b.nativeId?(BigInt(a.nativeId)<BigInt(b.nativeId)?-1:BigInt(a.nativeId)>BigInt(b.nativeId)?1:0):a.id.localeCompare(b.id))});
  for(const row of p.legacy_assertions)
    check(typeof row.legacy_id==='string'&&typeof row.source_ref==='string'&&/^[a-f0-9]{64}$/.test(row.source_ref)
      &&objects.get(row.object_id)?.kind==='message','Invalid legacy mapping');
  return {messages,authors,specialAuthor,legacy,mappings:p.legacy_assertions,diagnostics};
}
