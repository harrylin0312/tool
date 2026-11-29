import {projection,check} from '../snapshot-v2/protocol.mjs';
import {adapt} from './adapter.mjs';
import {ReaderSession,IndexedCipherCache,httpsSource} from './cache.mjs';

// UI-neutral controller. No mock fallback, no persistent key, no automatic author-name matching.
export function createReader({dataset,secret,specialAuthorId=null,cache=new IndexedCipherCache(),source=httpsSource(),onState=()=>{}}){
  let visible=null,inFlight=null;
  const options={specialAuthorId},models=new WeakMap();
  const session=new ReaderSession({dataset,secret,cache,source,validate:s=>models.set(s,adapt(projection(s.view),options))});
  async function update(offline){
    onState({phase:'loading',visible});
    try{
      const result=await session.refresh({offline});
      const snapshot=result.snapshot;
      const same=visible?.digest===snapshot.digest;
      const model=same?visible.model:models.get(snapshot);
      // P2's historical flag lives in Event Log, outside the frozen P3 projection.
      // A newly visible native ID alone does not prove a newly received message.
      visible={model,digest:snapshot.digest,revision:snapshot.manifest.revision,generation:snapshot.manifest.generation,
        watermark:snapshot.view.event_seq,state:result.state,arrivals:[]};
      onState({phase:'ready',visible});
      return visible;
    }catch{
      onState({phase:'error',visible});
      return visible;
    }
  }
  return {refresh({offline=false}={}){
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
