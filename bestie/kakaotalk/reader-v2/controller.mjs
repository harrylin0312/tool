import {projection,check} from '../snapshot-v2/protocol.mjs';
import {adapt} from './adapter.mjs';
import {ReaderSession,IndexedCipherCache,httpsSource} from './cache.mjs';

// UI-neutral controller. No mock fallback, no persistent key, no automatic author-name matching.
export function createReader({dataset,secret,specialAuthorId=null,cache=new IndexedCipherCache(),source=httpsSource(),onState=()=>{}}){
  let visible=null,queue=Promise.resolve();
  const options={specialAuthorId};
  const session=new ReaderSession({dataset,secret,cache,source,validate:s=>adapt(projection(s.view),options)});
  async function update(offline){
    onState({phase:'loading',visible});
    try{
      const result=await session.refresh({offline});
      const snapshot=result.snapshot;
      const model=adapt(projection(snapshot.view),options);
      const previous=visible;
      const oldIds=new Set(previous?.model.messages.map(m=>m.id)??[]);
      // Count only genuinely new main-chat records after the previous chronological tail.
      // Historical imports and generation resets must not masquerade as live arrivals.
      const tail=previous?.model.messages.filter(m=>m.main&&!m.historical&&m.epoch!==null).at(-1);
      const arrivals=previous&&tail&&previous.generation===snapshot.manifest.generation
        ?model.messages.filter(m=>m.main&&!m.historical&&m.epoch!==null&&!oldIds.has(m.id)&&
          (m.epoch>tail.epoch||(m.epoch===tail.epoch&&BigInt(m.nativeId)>BigInt(tail.nativeId)))).map(m=>m.id):[];
      visible={model,revision:snapshot.manifest.revision,generation:snapshot.manifest.generation,watermark:snapshot.view.event_seq,state:result.state,arrivals};
      onState({phase:'ready',visible});
      return visible;
    }catch{
      onState({phase:'error',visible});
      return visible;
    }
  }
  return {refresh({offline=false}={}){const next=queue.then(()=>update(offline));queue=next.catch(()=>{});return next;},get visible(){return visible;}};
}
export function readUnlockLink(){
  const dataset=new URLSearchParams(location.search).get('dataset');
  const secret=location.hash.slice(1);
  // Strip the fragment before any application-initiated network request.
  history.replaceState(null,'',location.pathname+location.search);
  check(typeof dataset==='string'&&/^[a-f0-9]{32}$/.test(dataset)&&/^[a-f0-9]{64}$/.test(secret),'Missing dataset or key');
  return {dataset,secret};
}
