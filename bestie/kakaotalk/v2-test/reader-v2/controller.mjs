import {projection,check} from '../snapshot-v2/protocol.mjs';
import {adapt} from './adapter.mjs';
import {ReaderSession,IndexedCipherCache,httpsSource,CacheAuthenticationError} from './cache.mjs';

import {openArrivals,unseenArrivals} from './arrivals.mjs';

// UI-neutral controller. No mock fallback, no persistent key, no automatic author-name matching.
export function createReader({dataset,secret,specialAuthorId=null,cache=new IndexedCipherCache(),source=httpsSource(),onState=()=>{}}){
  let visible=null,inFlight=null,pending=null,cursor=null;
  let indexJob=null,nextIndex=null;
  const options={specialAuthorId},models=new WeakMap();
  const session=new ReaderSession({dataset,secret,cache,source,validate:s=>models.set(s,adapt(projection(s.view),options))});

  function indexIsCurrent(job){
    const {context,watermark,after,abort}=job;
    return !abort.signal.aborted&&context.dataset===dataset&&visible?.generation===context.manifest.generation&&
      visible.digest===context.digest&&visible.watermark===watermark&&cursor===after;
  }

  function runIndex(){
    if(indexJob||!nextIndex)return;
    const job=indexJob=nextIndex;
    nextIndex=null;
    if(!indexIsCurrent(job)){indexJob=null;return;}
    const {context,watermark,after,abort}=job;
    void (async()=>{
      try{
        const bytes=await source.events(context.digest,abort.signal);
        if(!indexIsCurrent(job))return;
        const index=await openArrivals(context,secret,bytes);
        if(indexJob!==job||!indexIsCurrent(job))return;
        const arrivals=unseenArrivals(index,after.watermark,visible.model.messages);
        cursor={generation:context.manifest.generation,watermark};
        if(arrivals.length){
          visible={...visible,arrivals};
          onState({phase:'arrivals',visible});
        }
      }catch{
        // Keep the last proven interval so a later refresh can retry.
      }finally{
        indexJob=null;
        runIndex();
      }
    })();
  }

  function queueIndex(manifest,digest,watermark,offline){
    if(indexJob&&!indexIsCurrent(indexJob))indexJob.abort.abort();
    nextIndex=null;
    if(offline||!source.events||indexJob&&indexIsCurrent(indexJob)||BigInt(watermark)<=BigInt(cursor.watermark))return;
    nextIndex={context:{dataset,manifest,digest},watermark,after:cursor,abort:new AbortController()};
    runIndex();
  }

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
      if(cursor?.generation!==manifest.generation)cursor={generation:manifest.generation,watermark};
      onState({phase:'ready',visible});
      queueIndex(manifest,digest,watermark,offline);
      return visible;
    }catch(error){
      if(visible)visible={...visible,state:'retained'};
      onState({phase:'error',visible,recovery:error instanceof CacheAuthenticationError?error.recovery:undefined});
      return visible;
    }
  }
  return {markRead(){
    if(!visible||cursor?.watermark===visible.watermark)return;
    cursor={generation:visible.generation,watermark:visible.watermark};
    indexJob?.abort.abort();
    nextIndex=null;
  },discardUnreadableCache:token=>session.discardUnreadableCache(token),refresh({offline=false}={}){
    pending={offline};
    // Calls in the same turn share a request; calls during a request queue one follow-up.
    if(!inFlight)inFlight=Promise.resolve().then(async()=>{
      try{
        while(pending){
          const request=pending;
          pending=null;
          await update(request.offline);
        }
        return visible;
      }finally{inFlight=null;}
    });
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
  let timer, failures=0, running=null, request=null, stopped=false;
  function refresh(reset=false) {
    if (reset) failures=0;
    if (stopped || (running&&!reset)) return running;
    clearTimeout(timer);
    const next=reader.refresh({offline:!navigator.onLine});
    if(next===request)return running;
    request=next;
    running=next.then(visible=>{
      failures=visible?.state==='network'?0:failures+1;
    }).finally(()=>{
      running=null;
      request=null;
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
