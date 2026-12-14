import {MAX_HISTORY_ATTACHMENT} from './history-attachment.mjs';
import {MAX_INDEX} from './arrivals.mjs';
import {check, consume, openManifest, freshness, sha, MAX_MANIFEST} from '../snapshot-v2/protocol.mjs';

// A bounded, ciphertext-only offline cache. Each dataset commits one complete record.
// Deliberately no key, decoded projection, plaintext search index or message body in IDB.
const MAX_CACHE = 64 * 1024 * 1024;
const validDataset = s => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s);
const validSecret = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
class CacheConflict extends Error {}
export class CacheAuthenticationError extends Error {}
const isBytes = b => b instanceof Uint8Array;
function descriptors(m) {
  const all = [m.checkpoint, ...m.deltas].flatMap(s => s.blocks);
  check(all.reduce((n,b) => n+b.bytes, 0) <= MAX_CACHE, 'Cache capacity exceeded');
  return all;
}
const boundedEnvelope = bytes => isBytes(bytes) && bytes.length <= MAX_MANIFEST;
const sameBytes = (left,right) => isBytes(left)&&isBytes(right)&&left.length===right.length&&
  left.every((byte,i)=>byte===right[i]);

function boundedBlocks(blocks) {
  check(blocks instanceof Map, 'Invalid block container');
  let size=0;
  for (const [hash,bytes] of blocks) {
    check(typeof hash==='string' && /^[a-f0-9]{64}$/.test(hash) && isBytes(bytes), 'Invalid cached block');
    size += bytes.byteLength;
    check(size <= MAX_CACHE, 'Cache capacity exceeded');
  }
  return blocks;
}

function usableBlocks(record) {
  try{return boundedBlocks(record.blocks);}
  catch{return null;}
}

export class IndexedCipherCache {
  constructor(name='kakao-reader-v2-cipher-cache') { this.name=name; }
  open() {
    return new Promise((resolve,reject)=>{
      const r=indexedDB.open(this.name,1);
      let blocked=false;
      r.onupgradeneeded=()=>r.result.createObjectStore('datasets');
      r.onblocked=()=>{blocked=true;reject(Error('Cache database blocked'));};
      r.onerror=()=>reject(Error('Cache database unavailable'));
      r.onsuccess=()=>{if(blocked){r.result.close();return;}r.result.onversionchange=()=>r.result.close();resolve(r.result);};
    });
  }
  async load(dataset) {
    check(validDataset(dataset),'Invalid dataset');
    const db=await this.open();
    try {
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('datasets','readonly'),r=tx.objectStore('datasets').get(dataset);
        tx.oncomplete=()=>resolve(r.result===undefined?null:r.result??{original:null});
        tx.onabort=()=>reject(Error('Cache read failed'));
        tx.onerror=()=>reject(Error('Cache read failed'));
      });
    } finally {db.close();}
  }
  commit(dataset,expectedDigest,record,expectedEnvelope=null) {
    check(boundedEnvelope(record.envelope),'Invalid Manifest envelope');
    boundedBlocks(record.blocks);
    return this.change(dataset,(stored,store)=>{
      if(stored===undefined ? expectedEnvelope!==null :
        (typeof stored?.digest==='string'?stored.digest:null)!==expectedDigest||
        !sameBytes(stored?.envelope,expectedEnvelope))throw new CacheConflict('Cache changed concurrently');
      store.put(record,dataset);
    });
  }
  selectRecovery(dataset,envelope) {
    return this.change(dataset,(stored,store)=>{
      const current=stored?.envelope;
      // Either the exact failed byte envelope still exists, or the current envelope
      // is structurally incapable of authentication. Select the record inside the transaction.
      if(stored===undefined||(boundedEnvelope(envelope)?!sameBytes(current,envelope):boundedEnvelope(current)))
        throw new CacheConflict('Cache changed concurrently');
      const token=crypto.randomUUID();
      const record=stored&&Object.getPrototypeOf(stored)===Object.prototype?stored:{original:stored};
      store.put({...record,recoveryToken:token},dataset);
      return {token,envelope:boundedEnvelope(current)?current:null};
    });
  }
  discardRecovery(dataset,{token,envelope}) {
    return this.change(dataset,(stored,store)=>{
      const current=stored?.envelope;
      if(stored?.recoveryToken!==token||(envelope?!sameBytes(current,envelope):boundedEnvelope(current)))
        throw new CacheConflict('Cache changed concurrently');
      store.delete(dataset);
    });
  }
  async change(dataset,apply) {
    check(validDataset(dataset),'Invalid dataset');
    const db=await this.open();
    try {
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('datasets','readwrite'),store=tx.objectStore('datasets'),r=store.get(dataset);
        let result,error;
        r.onsuccess=()=>{
          try{result=apply(r.result,store);}
          catch(cause){error=cause;tx.abort();}
        };
        tx.oncomplete=()=>resolve(result);
        tx.onabort=()=>reject(error??Error('Cache commit failed'));
      });
    } finally {db.close();}
  }
}

export async function fetchBytes(url,max,signal,credentials='omit') {
  const timeout=AbortSignal.timeout(15000);
  const response=await fetch(url,{cache:'no-store',credentials,redirect:'error',referrerPolicy:'no-referrer',signal:signal?AbortSignal.any([timeout,signal]):timeout});
  check(response.ok&&response.body,'Snapshot unavailable');
  const r=response.body.getReader(),parts=[];let size=0;
  try {
    for(;;){const {done,value}=await r.read();if(done)break;size+=value.length;check(size<=max,'Response too large');parts.push(value);}
  } finally {await r.cancel();r.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const p of parts){bytes.set(p,offset);offset+=p.length;}
  return bytes;
}
// Deployment-controlled URL only. Never derive the data host from an unlock link.
export function httpsSource(base='./data/',fetcher=fetchBytes,pageURL=location.href) {
  const url=new URL(base,pageURL);
  check(url.protocol==='https:'&&url.pathname.endsWith('/')&&!url.search&&!url.hash&&!url.username&&!url.password,'Invalid snapshot base');
  return {manifest:()=>fetcher(new URL('manifest.json',url),MAX_MANIFEST),
    signature:hash=>{check(/^[a-f0-9]{64}$/.test(hash),'Invalid Manifest digest');return fetcher(new URL('signatures/'+hash+'.bin',url),64);},
    events:(hash,signal)=>{check(/^[a-f0-9]{64}$/.test(hash),'Invalid Manifest digest');return fetcher(new URL('events/'+hash+'.bin',url),MAX_INDEX,signal);},
    historyAttachment:(hash,signal)=>{check(/^[a-f0-9]{64}$/.test(hash),'Invalid Manifest digest');return fetcher(new URL('history-attachments/'+hash+'.json',url),MAX_HISTORY_ATTACHMENT,AbortSignal.any([AbortSignal.timeout(3000),signal]));},
    batch:async(digest,items)=>{
      const hashes=items.map(({hash})=>hash),n=items.reduce((sum,{bytes})=>sum+bytes,0);
      check(/^[a-f0-9]{64}$/.test(digest)&&hashes.length>=2&&hashes.length<=8&&
        hashes.every(hash=>/^[a-f0-9]{64}$/.test(hash))&&n<=1024*1024,'Invalid batch request');
      const body=await fetcher(new URL('batch/'+digest+'/'+hashes.join('-'),url),n);
      check(body.length===n,'Batch size mismatch');
      let start=0;
      return new Map(items.map(({hash,bytes})=>{const part=body.slice(start,start+bytes);start+=bytes;return [hash,part];}));
    },
    block:(hash,length,signal)=>{check(/^[a-f0-9]{64}$/.test(hash),'Invalid hash');return fetcher(new URL('blocks/'+hash,url),length,signal);}};
}
export function sameOriginSource(base='./data/',fetcher=fetchBytes) {
  check(new URL(base,location.href).origin===location.origin,'Invalid snapshot origin');
  return httpsSource(base,fetcher);
}

async function prefetchBlocks(source,digest,required,blocks,cached){
  if(!source.batch)return;
  let group=[],bytes=0;
  const flush=async()=>{
    if(group.length>=2)try{
      const received=await source.batch(digest,group);
      for(const [hash,part] of received)if(await sha(part)===hash)blocks.set(hash,part);
    }catch{/* An older host can still serve blocks individually. */}
    group=[];bytes=0;
  };
  for(const block of required){
    if(blocks.has(block.hash)||cached?.has(block.hash)||source.hasPushedBlock?.(block.hash))continue;
    if(group.length===8||bytes+block.bytes>1024*1024)await flush();
    if(block.bytes<=1024*1024){group.push(block);bytes+=block.bytes;}
  }
  await flush();
}

export class ReaderSession {
  #secret; #dataset; #cache; #source; #fallback; #authenticate; #primary=false; #current=null; #floor=null; #validate; #unreadable=null; #queue=Promise.resolve(); #pending=new Map();
  constructor({dataset,secret,cache,source,fallback=null,authenticate=null,validate=()=>{}}) {
    check(validDataset(dataset)&&validSecret(secret),'Missing dataset or key');
    this.#dataset=dataset;this.#secret=secret;this.#cache=cache;this.#source=source;this.#validate=validate;this.#authenticate=authenticate;this.#fallback=fallback;
  }
  refresh({offline=false,onStage=()=>{},expectedDigest=null}={}) {
    if(!offline&&expectedDigest&&this.#current?.digest===expectedDigest)
      return Promise.resolve({state:'network',snapshot:this.#current,primary:this.#primary});
    const key=offline?'offline':expectedDigest??'current';
    if(this.#pending.has(key))return this.#pending.get(key);
    const next=this.#queue.then(async()=>{
      try{
        const result=await this.#refresh(offline,onStage,this.#source);
        if(offline||!this.#fallback||result.state==='network')return result;
        return this.#refresh(false,onStage,this.#fallback);
      }catch(error){
        if(offline||!this.#fallback||error instanceof CacheAuthenticationError)throw error;
        return this.#refresh(false,onStage,this.#fallback);
      }
    });
    const tracked=next.finally(()=>this.#pending.delete(key));
    this.#queue=tracked.catch(()=>{});
    this.#pending.set(key,tracked);
    return tracked;
  }
  async discardUnreadableCache(token) {
    check(token&&token===this.#unreadable,'No unreadable cache selected');
    await this.#cache.discardRecovery(this.#dataset,token);
    if(this.#unreadable===token)this.#unreadable=null;
  }
  async #refresh(offline,onStage,source,retry=true) {
    onStage('download');
    let cached=null,cacheBlocks=null,baseline=null,cachedView=null,storedDigest=null;
    this.#unreadable=null;
    try {
      const record=await this.#cache.load(this.#dataset);
      if(record!==null){
        onStage('verify');
        cached=record;
        let manifest,arrivalIndex;
        try {
          check(boundedEnvelope(cached.envelope),'Invalid Manifest envelope');
          manifest=await openManifest(cached.envelope,this.#secret,this.#dataset);
          if(this.#authenticate)arrivalIndex=await this.#authenticate({manifest,digest:await sha(cached.envelope)},cached.proof);
        }
        catch {
          const error=new CacheAuthenticationError('Stored Manifest cannot be authenticated');
          if(this.#cache.selectRecovery){
            this.#unreadable=await this.#cache.selectRecovery(this.#dataset,cached.envelope);
            error.recovery=this.#unreadable;
          }
          throw error;
        }
        const digest=await sha(cached.envelope);
        storedDigest=typeof cached.digest==='string'?cached.digest:null;
        baseline={manifest,digest,proofVersion:arrivalIndex?.proofVersion??1};
        if(this.#floor){
          if(BigInt(manifest.revision)>=BigInt(this.#floor.manifest.revision))
            check(baseline.proofVersion>=(this.#floor.proofVersion??1),'Cached publisher proof downgrade');
          if(BigInt(manifest.revision)>=BigInt(this.#floor.manifest.revision))freshness(this.#floor.manifest,manifest,this.#floor.digest,digest);
          else freshness(manifest,this.#floor.manifest,digest,this.#floor.digest);
        }
        if(!this.#floor||BigInt(manifest.revision)>=BigInt(this.#floor.manifest.revision))this.#floor=baseline;
        // A valid cached manifest remains the rollback floor even if its blocks are missing.
        if(this.#current) {
          const prior=this.#current;
          if(BigInt(baseline.manifest.revision)>=BigInt(prior.manifest.revision))
            freshness(prior.manifest,baseline.manifest,prior.digest,baseline.digest);
          else freshness(baseline.manifest,prior.manifest,baseline.digest,prior.digest);
        }
        try {
          descriptors(manifest);
          cacheBlocks=usableBlocks(cached);
          check(cacheBlocks,'Invalid block container');
          performance.mark('reader-cache-verify-start');
          cachedView=this.#current?.digest===digest?this.#current:await consume(cached.envelope,this.#secret,this.#dataset,async(hash,length)=>{
            const b=cacheBlocks.get(hash);check(isBytes(b)&&b.length===length,'Missing cached block');return b;
          });
          performance.measure('reader-cache-verify','reader-cache-verify-start');
          if(arrivalIndex)cachedView.arrivalIndex=arrivalIndex;
          if(cachedView!==this.#current){
            onStage('prepare');
            await this.#validate(cachedView);
          }
          if(!this.#current||BigInt(cachedView.manifest.revision)>=BigInt(this.#current.manifest.revision))this.#current=cachedView;
        } catch {cachedView=null;}
      }
      if(cachedView&&cached&&storedDigest!==baseline.digest){
        // Reuse exactly the authenticated blocks; a missing/damaged block follows the network repair path.
        const needed=descriptors(baseline.manifest);
        const authenticated=new Map();
        for(const b of needed){
          const bytes=cacheBlocks.get(b.hash);
          if(isBytes(bytes)&&bytes.length===b.bytes&&await sha(bytes)===b.hash)authenticated.set(b.hash,bytes);
        }
        if(authenticated.size===needed.length){
          const repaired={digest:baseline.digest,envelope:cached.envelope,blocks:authenticated,...(this.#authenticate?{proof:cached.proof}:{})};
          await this.#cache.commit(this.#dataset,storedDigest,repaired,cached.envelope);
          cacheBlocks=authenticated;
          storedDigest=baseline.digest;
        }
      }
      if(offline){
        check(this.#current,'No verified offline snapshot');
        return {state:'cache',snapshot:this.#current};
      }
      onStage('download');
      const downloadStarted=performance.now();
      const envelope=await source.manifest();
      let downloaded=performance.now()-downloadStarted;
      onStage('verify');
      check(isBytes(envelope)&&envelope.length<=MAX_MANIFEST,'Invalid manifest response');
      const manifest=await openManifest(envelope,this.#secret,this.#dataset),digest=await sha(envelope);
      if(baseline)freshness(baseline.manifest,manifest,baseline.digest,digest);
      if(this.#floor)freshness(this.#floor.manifest,manifest,this.#floor.digest,digest);
      if(this.#current)freshness(this.#current.manifest,manifest,this.#current.digest,digest);
      if(this.#authenticate&&cachedView?.digest===digest&&storedDigest===digest){
        performance.measure('reader-download',{start:downloadStarted,duration:downloaded});
        this.#primary=source===this.#source;
        return {state:'network',snapshot:cachedView,primary:this.#primary};
      }
      const proofStarted=performance.now();
      const proof=this.#authenticate?await source.proof(digest):undefined;
      if(proof)downloaded+=performance.now()-proofStarted;
      if(proof){
        proof.parts=new Map();
        proof.block=async(hash,length)=>{
          let bytes=proof.parts.get(hash)??cached?.proof?.parts?.get(hash);
          if(!isBytes(bytes)||bytes.length!==length||await sha(bytes)!==hash)bytes=await source.block(hash,length);
          proof.parts.set(hash,bytes);
          return bytes;
        };
        proof.block.prefetch=required=>prefetchBlocks(source,digest,required,proof.parts,cached?.proof?.parts);
      }
      const arrivalIndex=this.#authenticate?await this.#authenticate({manifest,digest},proof):null;
      if(proof)delete proof.block;
      const proofVersion=arrivalIndex?.proofVersion??1;
      check(proofVersion>=Math.max(baseline?.proofVersion??1,this.#floor?.proofVersion??1),
        'Publisher proof downgrade');
      const required=descriptors(manifest),blocks=new Map();
      const sizes=new Map(required.map(({hash,bytes})=>[hash,bytes]));
      if(proofVersion===2)await prefetchBlocks(source,digest,required,blocks,cacheBlocks);
      const total=[...sizes.values()].reduce((sum,bytes)=>sum+bytes,0);
      let loaded=0;
      const report=()=>onStage('download',total?Math.min(99,Math.floor(100*loaded/total)):null);
      // All copied blocks have been authenticated by a complete cached consume.
      if(cachedView)for(const b of required)if(cacheBlocks.has(b.hash)){
        const bytes=cacheBlocks.get(b.hash);
        if(bytes.length===b.bytes&&await sha(bytes)===b.hash)blocks.set(b.hash,bytes);
      }
      loaded=[...blocks.keys()].reduce((sum,hash)=>sum+sizes.get(hash),0);
      report();
      const completeBase=cachedView&&descriptors(cachedView.manifest).every(b=>blocks.has(b.hash));
      performance.mark('reader-verify-start');
      const snapshot=await consume(envelope,this.#secret,this.#dataset,async(hash,length)=>{
        let bytes=blocks.get(hash)??cacheBlocks?.get(hash);
        if(!isBytes(bytes)||bytes.length!==length||await sha(bytes)!==hash){
          const started=performance.now();
          bytes=await source.block(hash,length);
          downloaded+=performance.now()-started;
        }
        check(isBytes(bytes)&&bytes.length===length&&await sha(bytes)===hash,'Block integrity check failed');
        if(!blocks.has(hash)){
          check(await sha(bytes)===hash,'Block integrity check failed');
          loaded+=sizes.get(hash);
          blocks.set(hash,bytes);report();
        }
        return bytes;
      },completeBase?cachedView:null);
      performance.measure('reader-verify','reader-verify-start');
      if(arrivalIndex)snapshot.arrivalIndex=arrivalIndex;
      for(const b of required)check(blocks.has(b.hash),'Incomplete cache candidate');
      onStage('prepare',99);
      if(snapshot!==this.#current)await this.#validate(snapshot);
      if(!completeBase||cachedView.digest!==digest||storedDigest!==digest)
        await this.#cache.commit(this.#dataset,storedDigest,{digest,envelope,blocks,...(this.#authenticate?{proof}:{})},cached?.envelope??null);
      this.#floor={manifest,digest,proofVersion};
      this.#current=snapshot;
      performance.measure('reader-download',{start:downloadStarted,duration:downloaded});
      this.#primary=source===this.#source;
      return {state:'network',snapshot,primary:this.#primary};
    } catch(error) {
      if(retry&&error instanceof CacheConflict)return this.#refresh(offline,onStage,source,false);
      if(error instanceof CacheAuthenticationError)throw error;
      if(this.#current)return {state:'retained',snapshot:this.#current};
      // Never overwrite an unauthenticated baseline or silently display an unverified release.
      throw Error('No verified snapshot available',{cause:error});
    }
  }
}
