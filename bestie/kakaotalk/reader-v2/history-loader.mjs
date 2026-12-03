import {openAttachment,MAX_HISTORY_ATTACHMENT} from './history-attachment.mjs';

export function historyAttachmentLoader({spki,secret,source,fallback,storage=globalThis.caches}){
  let publicKey;
  return async ({manifest,digest,arrivalIndex},signal,offline)=>{
    if(arrivalIndex?.proofVersion===2)return signal.aborted?null:arrivalIndex.history;
    const cache=await storage?.open('kakao-reader-history-attachment-v1').catch(()=>null);
    const prefix=new URL('./history-cache/'+manifest.dataset+'/',location.href).href;
    const entry=prefix+digest;
    const decode=bytes=>{
      publicKey??=crypto.subtle.importKey('spki',Uint8Array.from(spki.match(/../g),b=>parseInt(b,16)),
        {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
      return publicKey.then(key=>openAttachment({manifest,digest,secret,publicKey:key},bytes));
    };
    if(!offline)for(const remote of [source,fallback]){
      if(!remote?.historyAttachment||signal.aborted)continue;
      try{
        const bytes=await remote.historyAttachment(digest,signal);
        const body=await decode(bytes);
        if(signal.aborted)return null;
        if(cache)try{
          await cache.put(entry,new Response(bytes));
          const keys=await cache.keys();
          if(signal.aborted)return null;
          await Promise.all(keys.filter(key=>key.url.startsWith(prefix)&&key.url!==entry).map(key=>cache.delete(key)));
        }catch{}
        return body;
      }catch{}
    }
    try{
      const saved=await cache?.match(entry);
      if(!saved||signal.aborted)return null;
      // Only this loader writes this bounded cache, but authenticate every hit.
      const bytes=new Uint8Array(await saved.arrayBuffer());
      return bytes.length<=MAX_HISTORY_ATTACHMENT?await decode(bytes):null;
    }catch{return null;}
  };
}
