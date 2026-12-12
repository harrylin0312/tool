import {check,decode,encode,sha} from '../snapshot-v2/protocol.mjs';

const PURPOSE='kakao-reader/static-media/v1';
const MAX_ASSET=4*1024*1024;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const raw=value=>Uint8Array.from(value.match(/../g),part=>parseInt(part,16));
const manifestAlgorithm={name:'ECDSA',hash:'SHA-256'};
const signedManifest=(scope,hash)=>encode([PURPOSE,'manifest',scope,hash]);
const codePattern=/^(?:4449906\.emot_[0-9]{3}|[0-9]{7}_[0-9]{3})$/;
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

export async function openAssetLibrary({manifest,signature,publisher,origin,scope,expectedManifest,secret,
    fetcher=globalThis.fetch,storage=globalThis.caches}){
  check(manifest instanceof Uint8Array&&manifest.length<=128*1024&&digest(expectedManifest)&&
    await sha(manifest)===expectedManifest,'Incorrect signed asset manifest digest');
  check(await crypto.subtle.verify(manifestAlgorithm,publisher,signature,signedManifest(scope,expectedManifest)),'Invalid asset manifest signature');
  const value=decode(manifest);
  check(Array.isArray(value)&&value.length<=512,'Invalid asset manifest');
  const base=new URL(origin);
  check(base.protocol==='https:'&&base.href===base.origin+'/','Invalid asset origin');
  const items=new Map(),jobs=new Map();
  const cache=await storage?.open('reader-static-media-v1').catch(()=>null);
  for(const row of value){
    check(Array.isArray(row)&&row.length===4,'Invalid asset row');
    const [code,mime,hash,size]=row;
    check(codePattern.test(code)&&!items.has(code)&&
      (mime==='image/webp'||(mime==='image/png'&&!code.startsWith('4449906.emot_')))&&
      digest(hash)&&Number.isInteger(size)&&size>=29&&size<=MAX_ASSET,'Invalid asset row');
    items.set(code,{mime,hash,size});
  }
  const key=await assetKey(secret,scope,'decrypt');
  async function load({mime,hash,size}){
    const url=new URL('/objects/'+hash,base.href);
    // A fixed-length stream bounds memory even if Content-Length is absent.
    const stored=await cache?.match(url).catch(()=>null);
    let bytes=stored?new Uint8Array(await stored.arrayBuffer()):null;
    if(bytes?.length!==size||await sha(bytes)!==hash){
      const response=await fetcher(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
        signal:AbortSignal.timeout(10000)});
      check(response.ok&&response.body,'Asset unavailable');
      const reader=response.body.getReader();
      bytes=new Uint8Array(size);
      let offset=0;
      try{
        while(true){
          const {done,value}=await reader.read();
          if(done)break;
          check(value.length<=size-offset,'Asset larger than manifest');
          bytes.set(value,offset);
          offset+=value.length;
        }
      }finally{await reader.cancel().catch(()=>{});}
      check(offset===size&&await sha(bytes)===hash,'Asset integrity failure');
      await cache?.put(url,new Response(bytes)).catch(()=>{});
    }
    check(bytes[0]===1,'Unknown asset version');
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(1,13),additionalData:aad(scope,mime)},
      key,bytes.subarray(13));
    return new Blob([plain],{type:mime});
  }
  return {get(code){
    const asset=items.get(code);
    if(!asset)return Promise.resolve(null);
    const key=asset.mime+':'+asset.hash;
    if(!jobs.has(key))jobs.set(key,load(asset).finally(()=>jobs.delete(key)));
    return jobs.get(key);
  }};
}


// The caller mounts only supported, already authorized codes. Unknown artwork keeps its label.
export function mountAsset(placeholder,code,library,{allow=()=>false}={}){
  let blobUrl=null,disconnected=false;
  const observer=new IntersectionObserver(async entries=>{
    if(!entries.some(entry=>entry.isIntersecting)||!allow())return;
    observer.disconnect();
    try{
      const blob=await library.get(code);
      if(!blob||disconnected||!placeholder.isConnected||!allow())return;
      const image=document.createElement('img');
      image.alt=placeholder.textContent.trim();
      blobUrl=URL.createObjectURL(blob);
      image.hidden=true;
      image.onload=()=>{
        if(disconnected||!allow())return;
        image.hidden=false;
        placeholder.replaceChildren(image);
      };
      image.onerror=()=>{
        if(blobUrl)URL.revokeObjectURL(blobUrl);
        blobUrl=null;
        image.remove();
      };
      placeholder.append(image);
      image.src=blobUrl;
    }catch{}
  });
  observer.observe(placeholder);
  const label=placeholder.textContent;
  return ()=>{
    observer.disconnect();
    disconnected=true;
    if(blobUrl)URL.revokeObjectURL(blobUrl);
    placeholder.textContent=label;
  };
}
