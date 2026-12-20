import {check,decode,encode,sha} from '../snapshot-v2/protocol.mjs';

const PURPOSE='kakao-reader/static-media/v1';
export const MAX_ASSET=4*1024*1024;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const raw=value=>Uint8Array.from(value.match(/../g),part=>parseInt(part,16));
const manifestAlgorithm={name:'ECDSA',hash:'SHA-256'};
const signedManifest=(scope,hash)=>encode([PURPOSE,'manifest',scope,hash]);
export const stickerAssetCode=/^[0-9]{7}\.emot_[0-9]{3}$/;
const reactionAssetCode=/^[0-9]{7}_[0-9]{3}$/;
export const assetCodeMatches=(code,mime)=>typeof code==='string'&&(
  (mime==='image/webp'&&stickerAssetCode.test(code))||
  (['image/png','image/webp'].includes(mime)&&reactionAssetCode.test(code)));
const aad=(scope,mime)=>encode([PURPOSE,scope,mime]);

async function assetKey(secret,scope,usage){
  check(digest(secret),'Invalid asset key');
  const root=await crypto.subtle.importKey('raw',raw(secret),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encode(PURPOSE),info:encode(scope)},
    root,{name:'AES-GCM',length:256},false,[usage]);
}

export async function sealAsset(bytes,{secret,scope,mime}){
  check(bytes instanceof Uint8Array&&bytes.length<=MAX_ASSET-29&&['image/png','image/webp'].includes(mime),
    'Invalid asset input');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(scope,mime)},
    await assetKey(secret,scope,'encrypt'),bytes);
  const sealed=new Uint8Array(encrypted.byteLength+13);
  sealed[0]=1;
  sealed.set(iv,1);
  sealed.set(new Uint8Array(encrypted),13);
  return sealed;
}

export async function sealAssetManifest(rows,{scope,privateKey}){
  const manifest=encode(rows);
  const hash=await sha(manifest);
  const signature=await crypto.subtle.sign(manifestAlgorithm,privateKey,signedManifest(scope,hash));
  return {manifest,hash,signature};
}

export async function boundedBody(response,size,exact=true){
  check(response.ok&&response.body,'Asset unavailable');
  const reader=response.body.getReader();
  const bytes=new Uint8Array(size);
  let offset=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      check(value.length<=size-offset,'Asset larger than manifest');
      bytes.set(value,offset);
      offset+=value.length;
    }
  }finally{
    // A tee may defer cancellation until its other consumer finishes.
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  if(!exact)return bytes.subarray(0,offset);
  check(offset===size,'Asset length differs from manifest');
  return bytes;
}

export async function openSealedAsset(bytes,secret,scope,mime){
  check(bytes[0]===1,'Unknown asset version');
  const key=await assetKey(secret,scope,'decrypt');
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(1,13),
    additionalData:aad(scope,mime)},key,bytes.subarray(13)));
}

export async function openAssetLibrary({manifest,signature,publisher,origin,scope,expectedManifest,secret,
    fetcher=globalThis.fetch,storage=globalThis.caches}){
  check(manifest instanceof Uint8Array&&manifest.length<=128*1024&&digest(expectedManifest)&&
    await sha(manifest)===expectedManifest,'Incorrect signed asset manifest digest');
  check(await crypto.subtle.verify(manifestAlgorithm,publisher,signature,signedManifest(scope,expectedManifest)),'Invalid asset manifest signature');
  const value=decode(manifest);
  check(Array.isArray(value)&&value.length<=512,'Invalid asset manifest');
  const base=new URL(origin);
  check(base.protocol==='https:'&&base.href===base.origin+'/','Invalid asset origin');
  const items=new Map(),jobs=new Map(),retained=new Map();
  const cache=await storage?.open('reader-static-media-v1').catch(()=>null);
  for(const row of value){
    check(Array.isArray(row)&&row.length===4,'Invalid asset row');
    const [code,mime,hash,size]=row;
    check(assetCodeMatches(code,mime)&&!items.has(code)&&
      digest(hash)&&Number.isInteger(size)&&size>=29&&size<=MAX_ASSET,'Invalid asset row');
    items.set(code,{mime,hash,size});
  }
  const key=await assetKey(secret,scope,'decrypt');
  async function load({mime,hash,size}){
    const url=new URL('/objects/'+hash,base.href);
    const stored=await cache?.match(url).catch(()=>null);
    let bytes=stored?await boundedBody(stored,size).catch(()=>null):null;
    if(!bytes||await sha(bytes)!==hash){
      const response=await fetcher(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
        signal:AbortSignal.timeout(10000)});
      bytes=await boundedBody(response,size);
      check(await sha(bytes)===hash,'Asset integrity failure');
      await cache?.put(url,new Response(bytes)).catch(()=>{});
    }
    check(bytes[0]===1,'Unknown asset version');
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(1,13),additionalData:aad(scope,mime)},
      key,bytes.subarray(13));
    return new Blob([plain],{type:mime});
  }
  const assetId=asset=>asset.mime+':'+asset.hash+':'+asset.size;
  function get(code){
    const asset=items.get(code);
    if(!asset)return Promise.resolve(null);
    const id=assetId(asset);
    if(retained.has(id))return retained.get(id).blob;
    if(!jobs.has(id))jobs.set(id,load(asset).finally(()=>jobs.delete(id)));
    return jobs.get(id);
  }
  return {has:code=>items.has(code),get,retain(code){
    const asset=items.get(code);
    if(!asset)return null;
    const id=assetId(asset);
    const entry=retained.get(id)??{blob:get(code),users:0};
    retained.set(id,entry);
    entry.users++;
    let released=false;
    return {blob:entry.blob,release(){
      if(released)return;
      released=true;
      if(--entry.users===0)retained.delete(id);
    }};
  }};
}


// The caller mounts only supported, already authorized codes. Unknown artwork keeps its label.
const activeUrls=new WeakMap();
function shareAssetUrl(blob){
  let entry=activeUrls.get(blob);
  if(!entry){
    entry={url:URL.createObjectURL(blob),users:0};
    activeUrls.set(blob,entry);
  }
  entry.users++;
  return {url:entry.url,release(){
    if(--entry.users===0){
      URL.revokeObjectURL(entry.url);
      activeUrls.delete(blob);
    }
  }};
}

export function mountAsset(placeholder,code,library,{allow=()=>false,alt,target=placeholder,onUnavailable=()=>{},
    present=change=>change(),startupTask=()=>()=>{},rootMargin="0px"}={}){
  let lease=null,asset=null,image=null,disconnected=false,settle=()=>{};
  const permitted=()=>!disconnected&&placeholder.isConnected&&allow();
  const unavailable=()=>{if(permitted())onUnavailable();};
  const release=()=>{
    if(image){
      image.onload=null;
      image.onerror=null;
      image.removeAttribute('src');
      image.remove();
      image=null;
    }
    lease?.release();lease=null;
    asset?.release();asset=null;
  };
  const observer=new IntersectionObserver(async entries=>{
    if(!entries.some(entry=>entry.isIntersecting)||!permitted())return;
    observer.disconnect();
    settle=startupTask(target,()=>{disconnected=true;release();settle();});
    try{
      asset=library.retain(code);
      if(!asset){unavailable();settle();return;}
      const blob=await asset.blob;
      if(!permitted()){release();settle();return;}
      image=document.createElement('img');
      image.alt=alt??placeholder.textContent.trim();
      lease=shareAssetUrl(blob);
      image.onload=()=>{
        if(!permitted()){release();settle();return;}
        present(()=>placeholder.replaceChildren(image));
        settle();
      };
      image.onerror=()=>{
        release();
        unavailable();
        settle();
      };
      image.src=lease.url;
    }catch{release();unavailable();settle();}
  },{rootMargin,root:rootMargin==="0px"?null:target.closest("#stream")});
  observer.observe(target);
  const label=placeholder.textContent;
  return ()=>{
    observer.disconnect();
    disconnected=true;
    settle();
    release();
    placeholder.textContent=label;
  };
}
