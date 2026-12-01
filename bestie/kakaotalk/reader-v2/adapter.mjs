/* P4-B projection adapter. Scope and message type interpretation is provisional; see README. */
const RECALLED='這則訊息已收回';

function recallTarget(data){
  if(data.type!=='0'||data.status!=='5'||typeof data.body!=='string')return null;
  try{
    const feed=JSON.parse(data.body);
    if(feed?.feedType!==14||feed.hidden!==true||typeof feed.logId!=='number')return null;
    // Rewrite numeric tokens only, leaving JSON strings (including escaped quotes) untouched.
    const exact=data.body.replace(/"(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/gs,
      token=>token.startsWith('"')?token:JSON.stringify(token));
    return JSON.parse(exact).logId;
  }catch{return null;}
}

export function adapt(p,options={}){
  const fail=m=>{throw Error(m)};
  const check=(v,m)=>{if(!v)fail(m)};
  const native=v=>typeof v==="string"&&/^[1-9]\d{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
  const id=v=>typeof v==="string"&&/^(message|author|thread|legacy)_[a-f0-9]{64}$/.test(v);
  const str=v=>typeof v==="string"?v:"";
  const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const time=v=>{if(typeof v!=="string"||!/^\d{1,12}$/.test(v))return {d:"",time:"",epoch:null};const n=Number(v);if(!Number.isSafeInteger(n)||n>253402300799)return {d:"",time:"",epoch:null};const parts=Object.fromEntries(date.formatToParts(new Date(n*1000)).map(x=>[x.type,x.value]));return {d:parts.year+"-"+parts.month+"-"+parts.day,time:parts.hour+":"+parts.minute,epoch:n}};
  for(const k of ["objects","replies","thread_members","translations","legacy","legacy_assertions"])check(Array.isArray(p[k]),"Missing projection section "+k);
  check(p.event_schema_version==="2","Unsupported projection");
  const objects=new Map(),byNative=new Map(),authors=Object.create(null),messages=[],diagnostics=[];
  for(const o of p.objects){check(id(o.id)&&native(o.native_id)&&["message","author","thread"].includes(o.kind)&&o.id.startsWith(o.kind+"_")&&o.data&&typeof o.data==="object"&&!objects.has(o.id),"Invalid object");const key=o.kind+":"+o.native_id;check(!byNative.has(key),"Duplicate native ID");objects.set(o.id,o);byNative.set(key,o.id);if(o.kind==="author")authors[o.id]={n:str(o.data.name)||"未知用戶",nativeId:o.native_id};}
  const recalled=new Set(),recallFeeds=new Set();
  for(const o of objects.values()){
    if(o.kind!=='message')continue;
    const target=recallTarget(o.data);
    if(native(target)&&BigInt(target)<BigInt(o.native_id)){
      recalled.add(target);recallFeeds.add(o.id);
    }
  }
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
    const type=d.type==="0"?"system":d.type==="1"?"text":"unknown";
    let body=type==="unknown"?"其他訊息":str(d.body),feedType=null;
    if(type==="system"){try{const f=JSON.parse(body);if(Number.isSafeInteger(f?.feedType))feedType=f.feedType}catch{}body="群組系統通知（事件類型尚未驗證）";}
    if(recallFeeds.has(o.id))body='有訊息已收回';
    if(isRecalled)body=RECALLED;
    const main=d.scope!=="2"||!root||root===o.id;
    if(threadNative&&!root)diagnostics.push({id:o.id,issue:"missing-thread-root"});
    if(d.scope==="2"&&!root)diagnostics.push({id:o.id,issue:"unresolved-thread-only"});
    if(o.presence!=="observed")diagnostics.push({id:o.id,issue:"presence-unverified"});
    messages.push({id:o.id,nativeId:o.native_id,a,...time(d.sent_at),o:body,t:!isRecalled&&type==="text"?translations.get(o.id)?.text??"":"",type,feedType,rawType:d.type??null,scope:d.scope??null,presence:o.presence,inputVersion:o.input_version,hasNativeReply:Boolean(r&&(r.target_native||r.preview||r.evidence==='observed')),main,thread:root===o.id?null:root,threadNative:threadNative??null,reply:isRecalled?null:reply,replyPreview:isRecalled?"":targetRecalled?RECALLED:str(r?.preview),replyNative:isRecalled?null:r?.target_native??null,recalled:isRecalled,root:false});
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
