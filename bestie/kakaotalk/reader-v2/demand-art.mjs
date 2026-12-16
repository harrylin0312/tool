import {check,encode,decode,sha} from '../snapshot-v2/protocol.mjs';
import {assetCodeMatches,stickerAssetCode,MAX_ASSET,sealAsset,openSealedAsset,boundedBody} from './media-assets.mjs';

const DOMAIN='reader/demand-art/v1';
const algorithm={name:'ECDSA',hash:'SHA-256'};
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const identity=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const revision=x=>typeof x==='string'&&/^[0-9]{1,20}$/.test(x);
const validCode=x=>assetCodeMatches(x,'image/webp');
const scope=(context,key)=>{
  check(identity(context.dataset)&&identity(context.generation)&&
    (key==='catalog'||digest(key)),'Invalid artwork scope');
  return [DOMAIN,context.dataset,context.generation,key];
};

// No filenames, message IDs, asset keys or publisher secrets on the public path.
export async function packArt(context,key,plain){
  const binding=scope(context,key);
  const body=await sealAsset(plain,{secret:context.secret,scope:binding,mime:'image/webp'});
  const signature=await crypto.subtle.sign(algorithm,context.privateKey,encode([...binding,await sha(body)]));
  const bytes=new Uint8Array(64+body.length);
  bytes.set(new Uint8Array(signature));bytes.set(body,64);
  return bytes;
}
export async function unpackArt(context,key,bytes){
  const binding=scope(context,key);
  check(bytes.length>93&&bytes.length<=MAX_ASSET+64,'Invalid artwork length');
  const body=bytes.subarray(64);
  check(await crypto.subtle.verify(algorithm,context.publisher,bytes.subarray(0,64),
    encode([...binding,await sha(body)])),'Invalid artwork signature');
  return openSealedAsset(body,context.secret,binding,'image/webp');
}

export function readIndex(bytes){
  const [serial,items,stickers]=decode(bytes);
  check(Number.isSafeInteger(serial)&&serial>0&&Array.isArray(items)&&items.length<=10000&&
    Array.isArray(stickers)&&stickers.length<=20000,'Invalid artwork catalog');
  const keys=new Map(),mapping=new Map(),unique=new Set();
  for(const [code,key] of items){
    check(validCode(code)&&digest(key)&&!keys.has(code)&&!unique.has(key),'Invalid artwork code');
    keys.set(code,key);unique.add(key);
  }
  for(const [id,version,code] of stickers){
    check(/^message_[0-9a-f]{64}$/.test(id)&&revision(version)&&!mapping.has(id)&&
      stickerAssetCode.test(code)&&keys.has(code),'Invalid sticker mapping');
    mapping.set(id,{version,code});
  }
  return {serial,keys,mapping};
}

export function demandLibrary(context,{base,fetcher=globalThis.fetch,storage=globalThis.caches,
    resume=false,floor=()=>null,save=()=>{},wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
  const url=new URL(base);
  check(url.protocol==='https:'&&url.pathname==='/'+context.dataset+'/data/'&&
    !url.username&&!url.password&&!url.search&&!url.hash,'Unexpected artwork origin');
  const cache=Promise.resolve().then(()=>storage?.open('reader-demand-art-v1')).catch(()=>null);
  const jobs=new Map(),held=new Map(),cooldown=new Map();
  let catalog,flight,latest,blockedUntil=0,errors=0;
  const waiting=new Map(),completed=new Set();
  function ready(key){
    if(!held.has(key))return;
    const notify=waiting.get(key);
    if(notify)notify();else completed.add(key);
  }
  function pauseFor(key,ms){
    if(completed.delete(key))return Promise.resolve();
    return new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);waiting.delete(key);resolve();};
      const timer=setTimeout(done,ms);
      waiting.set(key,done);
    });
  }
  async function read(response,max){
    if(response.status===200&&!response.headers.has('Content-Length'))return boundedBody(response,max,false);
    const length=Number(response.headers.get('Content-Length'));
    check(response.status===200&&Number.isSafeInteger(length)&&length>93&&length<=max,'Artwork length');
    return boundedBody(response,length);
  }
  async function obtain(key,hash){
    const address=new URL('art/'+(hash?'index':key),url);
    const cacheKey=hash?address.href+'?digest='+hash:address.href;
    const store=await cache;
    const max=hash?2*1024*1024:MAX_ASSET+64;
    const verify=async packet=>{
      if(hash)check(await sha(packet)===hash,'Stale artwork catalog');
      return unpackArt(context,key,packet);
    };
    const existing=await store?.match(cacheKey).catch(()=>null);
    if(existing){
      try{return await verify(await read(existing,max));}
      catch{await store.delete(cacheKey).catch(()=>{});}
    }
    const delays=[0,800,1600,3200,6400,12000];
    let pending=false;
    let retryAt=0;
    for(let i=0;i<delays.length||pending;i++){
      const pause=delays[i]??300000;
      if(!retryAt){
        if(pending)await pauseFor(key,pause);
        else if(pause)await wait(pause);
      }
      while(Date.now()<blockedUntil){
        if(!resume)throw Error('Artwork paused');
        if(!hash&&!held.has(key))throw Error('Unmounted');
        await wait(blockedUntil-Date.now());
      }
      if(!hash&&!held.has(key))throw Error('Unmounted');
      const response=await fetcher(address,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
        cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(response.status===429||response.status===503){
        blockedUntil=Date.now()+Math.min(300000,30000*2**Math.min(errors++,4));
        if(resume){pending=true;retryAt=blockedUntil;continue;}
        throw Error('Artwork throttled');
      }
      if(!hash&&response.status===202){pending=resume;continue;}
      if(response.ok){errors=0;retryAt=0;}
      if(response.status>=500&&pause<3200)continue;
      const bytes=await read(response,max);
      const plain=await verify(bytes);
      await store?.put(cacheKey,new Response(bytes,{headers:{'Content-Length':String(bytes.length)}})).catch(()=>{});
      return plain;
    }
    throw Error('Artwork pending');
  }
  async function refresh(hash){
    check(digest(hash),'Invalid artwork hint');
    latest=hash;
    if(flight)return flight;
    flight=(async()=>{
      let changed=false;
      while(latest&&latest!==catalog?.hash){
        const candidate=latest;
        let index;
        try{index=readIndex(await obtain('catalog',candidate));}
        catch(error){if(candidate!==latest)continue;throw error;}
        if(candidate!==latest)continue;
        const prior=floor();
        for(const saved of [catalog,prior])if(saved)check(index.serial>saved.serial||
          (index.serial===saved.serial&&candidate===saved.hash),'Artwork catalog rollback');
        const old=catalog?.hash??prior?.hash;
        catalog={...index,hash:candidate};
        if(old&&old!==candidate){
          const obsolete=new URL('art/index?digest='+old,url);
          void cache.then(store=>store?.delete(obsolete.href)).catch(()=>{});
        }
        save({serial:index.serial,hash:candidate});
        changed=true;
      }
      return changed;
    })().finally(()=>{flight=null;});
    return flight;
  }
  return {refresh,ready,reconnect(){for(const wake of [...waiting.values()])wake();},has:code=>Boolean(catalog?.keys.has(code)),id:code=>catalog?.keys.get(code),
    sticker(message){
      const item=catalog?.mapping.get(message.id);
      return item&&item.version===(message.assetVersion??message.inputVersion)?item.code:null;
    },
    retain(code){
      const key=catalog?.keys.get(code);
      if(!key||(cooldown.get(key)??0)>Date.now())return null;
      held.set(key,(held.get(key)??0)+1);
      if(!jobs.has(key))jobs.set(key,obtain(key).then(bytes=>new Blob([bytes],{type:'image/webp'}))
        .catch(error=>{if(held.has(key))cooldown.set(key,Date.now()+30000);throw error;}));
      let done=false;
      return {blob:jobs.get(key),release(){
        if(done)return;
        done=true;
        if(held.get(key)>1)held.set(key,held.get(key)-1);
        else{held.delete(key);jobs.delete(key);waiting.get(key)?.();completed.delete(key);}
      }};
    }
  };
}

export const kakaoReactionPngCodes=new Set([
  '1200100_001', '1200100_003', '1200101_004', '1200281_001', '1200281_004', '1200281_005', '1200281_008',
  '1200281_009', '1200281_015', '1200281_016', '1200281_035', '1200281_036', '1200282_001', '1200282_002',
  '1200282_020', '1200282_025', '1200282_026', '1200282_029', '1200282_036', '1200282_037', '1200283_008',
  '1200283_014', '1200283_016', '1200283_025', '1200283_027', '1200283_028', '1200283_029', '1200283_030',
  '1200283_031', '1200283_034', '1200283_036', '1200385_019', '1200389_015', '1200390_031', '1200509_001',
  '1200509_002', '1200509_003', '1200509_004', '1200509_005', '1200509_006', '1200509_007', '1200509_008',
  '1200509_009', '1200509_011', '1200509_012', '1200509_013', '1200509_014', '1200509_016', '1200509_017',
  '1200509_019', '1200509_020', '1200509_021', '1200509_023', '1200509_024', '1200509_025', '1200509_026',
  '1200509_027', '1200509_028', '1200509_029', '1200509_030', '1200509_031', '1200509_032', '1200509_033',
  '1200509_034', '1200509_036', '1200509_037', '1200509_038', '1200509_039', '1200509_055', '1200509_056',
  '1200509_059', '1200509_062', '1200509_065', '1200509_070', '1200509_073', '1200509_076', '1200509_078',
  '1200509_080', '1200509_081', '1200509_082', '1200509_099', '1200509_106', '1200509_107', '1200509_108',
  '1200509_109', '1200509_110', '1200509_111', '1200509_112', '1200509_113', '1200509_114', '1200790_014',
]);
