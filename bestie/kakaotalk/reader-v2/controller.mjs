import {projection,check} from '../snapshot-v2/protocol.mjs';
import {adapt} from './adapter.mjs';
import {ReaderSession,IndexedCipherCache,httpsSource,CacheAuthenticationError} from './cache.mjs';

import {openArrivals,unseenArrivals} from './arrivals.mjs';

// UI-neutral controller. No mock fallback, no persistent key, no automatic author-name matching.
export function createReader({dataset,secret,specialAuthorId=null,cache=new IndexedCipherCache(),source=httpsSource(),onState=()=>{}}){
  let visible=null,inFlight=null,cursor=null;
  const options={specialAuthorId},models=new WeakMap();
  const session=new ReaderSession({dataset,secret,cache,source,validate:s=>models.set(s,adapt(projection(s.view),options))});
  async function update(offline){
    onState({phase:'loading',visible});
    try{
      const result=await session.refresh({offline});
      const snapshot=result.snapshot;
      const same=visible?.digest===snapshot.digest;
      const model=same?visible.model:models.get(snapshot);
      const {manifest,digest}=snapshot;
      const watermark=snapshot.view.event_seq;
      visible={model,digest,revision:manifest.revision,generation:manifest.generation,
        watermark,state:result.state,arrivals:[]};
      onState({phase:'ready',visible});
      if(cursor?.generation!==manifest.generation){
        cursor={generation:manifest.generation,watermark};
      }else if(!offline&&source.events&&BigInt(watermark)>BigInt(cursor.watermark)){
        try{
          const index=await openArrivals({dataset,manifest,digest},secret,await source.events(digest));
          const arrivals=unseenArrivals(index,cursor.watermark,model.messages);
          cursor.watermark=watermark;
          if(arrivals.length){
            visible={...visible,arrivals};
            onState({phase:'ready',visible});
          }
        }catch{
          // The chat is already available. Keep the last proven interval for retry.
        }
      }
      return visible;
    }catch(error){
      onState({phase:'error',visible,canRecover:error instanceof CacheAuthenticationError});
      return visible;
    }
  }
  return {markRead(){
    if(visible)cursor={generation:visible.generation,watermark:visible.watermark};
  },discardUnreadableCache:()=>session.discardUnreadableCache(),refresh({offline=false}={}){
    if(!inFlight)inFlight=update(offline).finally(()=>{inFlight=null;});
    return inFlight;
  },get visible(){return visible;}};
}
export function readUnlockLink(){
  const dataset=new URLSearchParams(location.search).get('dataset');
  const secret=location.hash.slice(1);
  // Strip the fragment before any application-initiated network request.
  history.replaceState(null,'',location.pathname+location.search);
  check(typeof dataset==='string'&&/^[a-f0-9]{32}$/.test(dataset)&&/^[a-f0-9]{64}$/.test(secret),'Missing dataset or key');
  return {dataset,secret};
}


export function scheduleRefresh(reader, {interval=60000,maxFailures=5}={}) {
  let timer, failures=0, running=null, stopped=false;
  function refresh(reset=false) {
    if (reset) failures=0;
    if (stopped || running) return running;
    clearTimeout(timer);
    running = reader.refresh({offline:!navigator.onLine}).then(visible=>{
      failures=visible?.state==='network'?0:failures+1;
    }).finally(()=>{
      running=null;
      if(!stopped&&failures<maxFailures&&navigator.onLine&&!document.hidden)
        timer=setTimeout(refresh,Math.min(interval*2**failures,15*60000));
    });
    return running;
  }
  const resume=()=>{if(!document.hidden)refresh(true);};
  window.addEventListener('online',resume);
  document.addEventListener('visibilitychange',resume);
  refresh();
  return ()=>{stopped=true;clearTimeout(timer);window.removeEventListener('online',resume);document.removeEventListener('visibilitychange',resume);};
}
