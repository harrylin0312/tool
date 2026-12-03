import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,watch,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {consume,hex} from '../snapshot-v2/protocol.mjs';
import {readReleaseIndex} from '../reader-v2/release-index.mjs';

export const digestOf=bytes=>createHash('sha256').update(bytes).digest('hex');

export function releasePlan(revision,blobs){
  const manifest=blobs.get('manifest.json'),digest=digestOf(manifest);
  return {revision,digest,files:[...blobs].filter(([path])=>path!=='manifest.json')
    .map(([path,bytes])=>[path,digestOf(bytes)])};
}

export function retryAfterMs(value, now=Date.now()){
  if(!value)return 0;
  if(/^\d+$/.test(value))return Number(value)*1000;
  return Math.max(0,Date.parse(value)-now)||0;
}

export async function upload({base,token,plan,blobs,beforeRequest=()=>{},fetcher=fetch}){
  const json=JSON.stringify(plan);
  const data=new Map([...blobs.values()].map(bytes=>[digestOf(bytes),bytes]));
  let requests=0,uploadBytes=0;
  async function send(path,method,body){
    beforeRequest();
    requests++;uploadBytes+=Buffer.byteLength(body);
    const r=await fetcher(new URL('ingest/'+path,base),{method,body,
      headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000),redirect:'error'});
    if(!r.ok){
      const error=Error('Upload '+path.split('/')[0]+' returned '+r.status);
      if(r.status===429||r.status===503)error.retryMs=retryAfterMs(r.headers.get('Retry-After'));
      throw error;
    }
    return r;
  }
  const {missing}=await (await send('missing','POST',json)).json();
  if(!Array.isArray(missing)||missing.some(x=>!data.has(x)))throw Error('Cloud returned unknown missing content');
  for(const hash of missing)await send('blob/'+hash,'PUT',data.get(hash));
  const result=await (await send('commit','POST',json)).json();
  if(result.digest!==plan.digest||result.revision!==plan.revision)throw Error('Invalid cloud commit receipt');
  const status=await (await send('status','POST','{}')).json();
  if(status.head?.digest!==plan.digest||status.head?.revision!==plan.revision)throw Error('Cloud head does not match receipt');
  return {revision:plan.revision,digest:plan.digest,requests,uploadBytes,filesUploaded:missing.length,
    connections:status.connections,storageBytes:status.storageBytes};
}

async function stage(state,spool,memo){
  const read=name=>readFileSync(join(state,name));
  const config=JSON.parse(read('publisher/config.json')),pin=JSON.parse(read('trust.json'));
  const key=read('reader.key').toString().trim();
  const envelope=read('live-head.json');
  const confirmed=join(spool,'confirmed.json');
  if(existsSync(confirmed)&&JSON.parse(readFileSync(confirmed)).digest===digestOf(envelope))return false;
  const scope=digestOf(JSON.stringify([pin.dataset,pin.spki,key]));
  const previous=memo?.scope===scope?memo.snapshot:null;
  const immutable=previous?memo.blocks:null;
  const blobs=new Map([['manifest.json',envelope]]);
  const add=path=>{
    if(!blobs.has(path))blobs.set(path,immutable?.get(path)??readFileSync(join(config.dest,path)));
    return blobs.get(path);
  };
  const snapshot=await consume(blobs.get('manifest.json'),key,pin.dataset,hash=>add('blocks/'+hash),previous);
  const {manifest,digest}=snapshot;
  const index=add('events/'+digest+'.bin');
  const proof=await readReleaseIndex(pin,key,snapshot,{index,signature:hex(add('signatures/'+digest+'.bin'))},
    hash=>add('blocks/'+hash));
  if(existsSync(confirmed)&&proof.version<(JSON.parse(readFileSync(confirmed)).proofVersion??1))
    throw Error('Publisher proof downgrade');
  const sidecar='history-attachments/'+digest+'.json';
  if(proof.version===1&&existsSync(join(config.dest,sidecar))){
    const {openAttachment}=await import('../reader-v2/history-attachment.mjs');
    const publicKey=await crypto.subtle.importKey('spki',Buffer.from(pin.spki,'hex'),
      {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    await openAttachment({...snapshot,secret:key,publicKey},add(sidecar));
  }
  for(const segment of [manifest.checkpoint,...manifest.deltas])
    for(const {hash} of segment.blocks)add('blocks/'+hash);
  const plan={...releasePlan(manifest.revision,blobs),proofVersion:proof.version};
  const temp=mkdtempSync(join(spool,'.stage-'));
  try{
    for(const [,bytes] of blobs)writeFileSync(join(temp,digestOf(bytes)),bytes,{mode:0o600});
    writeFileSync(join(temp,'plan.json'),JSON.stringify(plan),{mode:0o600});
    renameSync(temp,join(spool,'pending'));
  }finally{rmSync(temp,{recursive:true,force:true});}
  if(memo){
    const entries=[...blobs].filter(([path])=>path.startsWith('blocks/'));
    const reusable=entries.reduce((sum,[,bytes])=>sum+bytes.length,0)<=16*1024*1024;
    memo.scope=scope;
    memo.snapshot=reusable?snapshot:null;
    memo.blocks=reusable?new Map(entries):null;
  }
  return {plan,blobs};
}

export async function uploadOnce(state,spool,origin,tokenFile,{minimumStageMs=0,memo=null}={}){
  const target=new URL(origin);
  if(target.protocol!=='https:'||target.origin!==origin)throw Error('Exact HTTPS origin required');
  const token=readFileSync(tokenFile,'utf8').trim();
  if(token.length<32||token.length>192)throw Error('Invalid local upload token');
  mkdirSync(spool,{mode:0o700,recursive:true});
  const pending=join(spool,'pending'),confirmed=join(spool,'confirmed.json');
  let staged;
  if(!existsSync(pending)){
    if(minimumStageMs&&existsSync(confirmed)){
      const {confirmedAt}=JSON.parse(readFileSync(confirmed));
      const age=Date.now()-confirmedAt;
      if(age>=0&&age<minimumStageMs)return null;
    }
    staged=await stage(state,spool,memo);
    if(!staged)return null;
  }
  const plan=staged?.plan??JSON.parse(readFileSync(join(pending,'plan.json')));
  const load=hash=>{
    if(!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid spool hash');
    const bytes=readFileSync(join(pending,hash));
    if(digestOf(bytes)!==hash)throw Error('Spool integrity mismatch');
    return bytes;
  };
  const blobs=staged?.blobs??new Map([['manifest.json',load(plan.digest)],...plan.files.map(([path,hash])=>[path,load(hash)])]);
  const pin=JSON.parse(readFileSync(join(state,'trust.json')));
  const budgetFile=join(spool,'request-budget.json');
  const beforeRequest=()=>{
    const day=new Date().toISOString().slice(0,10);
    const stored=existsSync(budgetFile)?JSON.parse(readFileSync(budgetFile)):null;
    const count=stored?.day===day?stored.count:0;
    if(count>=15000){
      const error=Error('Publisher daily budget exhausted');
      error.retryMs=Date.parse(day+'T00:00:00Z')+86400000-Date.now();
      throw error;
    }
    writeFileSync(budgetFile+'.tmp',JSON.stringify({day,count:count+1}),{mode:0o600});
    renameSync(budgetFile+'.tmp',budgetFile);
  };
  const result=await upload({base:new URL('/'+pin.dataset+'/',target),token,plan,blobs,beforeRequest});
  const written=join(spool,'confirmed.tmp');
  writeFileSync(written,JSON.stringify({...result,proofVersion:plan.proofVersion??1,confirmedAt:Date.now()}),{mode:0o600});
  renameSync(written,confirmed);
  rmSync(pending,{force:true,recursive:true});
  return result;
}

export function waitForHeadChanges(state,onChange){
  // Watch the directory so atomic renames do not detach the watcher.
  let watcher,timer;
  try{
    watcher=watch(state,(_event,name)=>{
      if(name!==null&&name!=='live-head.json')return;
      clearTimeout(timer);
      timer=setTimeout(onChange,150);
    });
    watcher.on('error',()=>watcher.close());
  }catch(error){
    if(error.code!=='ENOENT'&&error.code!=='EPERM'&&error.code!=='EACCES')throw error;
  }
  return ()=>{clearTimeout(timer);watcher?.close();};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.umask(0o077);
  const [state,spool,origin,tokenFile,mode]=process.argv.slice(2);
  if(!tokenFile||mode&&!['--watch','--event-watch'].includes(mode))throw Error('Usage: upload.mjs STATE PRIVATE_SPOOL HTTPS_ORIGIN PRIVATE_TOKEN_FILE [--watch|--event-watch]');
  const eventDriven=mode==='--event-watch';
  const minimumStageMs=Number(process.env.KAKAO_CLOUD_MIN_STAGE_MS??(eventDriven?8000:0));
  if(!Number.isSafeInteger(minimumStageMs)||minimumStageMs<0||minimumStageMs>60000)throw Error('Invalid publication interval');
  const memo={};
  let backoff=4000,dirty=false,wake=null;
  if(eventDriven)waitForHeadChanges(state,()=>{dirty=true;wake?.();});
  async function reconcile(){
    const confirmed=join(spool,'confirmed.json'),head=join(state,'live-head.json');
    let wait=20000;
    if(existsSync(confirmed)&&existsSync(head)){
      const prior=JSON.parse(readFileSync(confirmed));
      if(prior.digest!==digestOf(readFileSync(head))){
        const remaining=minimumStageMs-(Date.now()-prior.confirmedAt);
        if(remaining<=0||remaining>minimumStageMs)return;
        wait=remaining;
      }
    }
    if(dirty)return;
    await new Promise(resolve=>{
      const timer=setTimeout(finish,wait);
      function finish(){clearTimeout(timer);wake=null;resolve();}
      wake=finish;
    });
  }
  do{
    try{
      dirty=false;
      const result=await uploadOnce(state,spool,origin,tokenFile,{minimumStageMs,memo});
      if(result||!mode)console.log(JSON.stringify(result));
      backoff=4000;
      if(eventDriven)await reconcile();
    }catch(error){
      if(!mode)throw error;
      const retryMs=Math.min(86400000,Math.max(backoff,error.retryMs||0));
      console.warn(JSON.stringify({state:'retry',backoffMs:retryMs}));
      await delay(retryMs);
      backoff=Math.min(120000,backoff*2);
      continue;
    }
    if(mode&&!eventDriven)await delay(backoff);
  }while(mode);
}
