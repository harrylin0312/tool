import {applyHistoryAttachment} from './history-attachment.mjs';
import {projection,check} from '../snapshot-v2/protocol.mjs';
import {adapt} from './adapter.mjs';
import {ReaderSession,IndexedCipherCache,httpsSource,CacheAuthenticationError} from './cache.mjs';

import {baseline,extendProgress,readProgress} from './reading.mjs';
import {openArrivals,unseenArrivals} from './arrivals.mjs';

// UI-neutral controller. No mock fallback, no persistent key, no automatic author-name matching.
export function createReader({dataset,secret,specialAuthorId=null,cache=new IndexedCipherCache(),source=httpsSource(),fallback=null,authenticate=null,loadHistoryAttachment=null,reading=null,onState=()=>{}}){
  let visible=null,inFlight=null,pending=null,cursor=null;
  let indexJob=null,nextIndex=null,progress=null,readQueue=Promise.resolve(),progressValid=true;
  let eligible=new Map(),historyJob=null,mediaJob=null;
  function fetchHistory(snapshot,offline){
    if(!authenticate||!loadHistoryAttachment||(historyJob?.digest===snapshot.digest&&(historyJob.body||historyJob.offline===offline&&performance.now()<historyJob.retryAt)))return;
    historyJob?.abort.abort();
    const job=historyJob={digest:snapshot.digest,offline,retryAt:performance.now()+30000,abort:new AbortController()};
    void (async()=>{
      try{
        const attachment=await loadHistoryAttachment(snapshot,job.abort.signal,offline);
        if(!attachment||job.abort.signal.aborted||visible?.digest!==job.digest){
          return;
        }
        job.body=true;
        const model=await applyHistoryAttachment(visible.model,attachment);
        if(!job.abort.signal.aborted&&visible?.digest===job.digest&&model!==visible.model){
          visible={...visible,model};
          onState({phase:'ready',visible});
        }
      }catch{}
    })();
  }
  function refreshMedia(snapshot,primary){
    const load=primary?snapshot.arrivalIndex?.loadMedia:null;
    if(!load||!source.block){
      mediaJob?.abort.abort();
      mediaJob=null;
      onState({phase:'media',digest:snapshot.digest,media:null});
      return;
    }
    if(mediaJob?.digest===snapshot.digest)return;
    mediaJob?.abort.abort();
    const job=mediaJob={digest:snapshot.digest,abort:new AbortController()};
    const signal=AbortSignal.any([job.abort.signal,AbortSignal.timeout(3000)]);
    void load((hash,length)=>source.block(hash,length,signal)).then(media=>{
      if(mediaJob===job&&visible?.digest===job.digest)onState({phase:'media',digest:job.digest,media});
    }).catch(()=>{
      if(mediaJob!==job||visible?.digest!==job.digest)return;
      mediaJob=null;
      onState({phase:'media',digest:job.digest,media:null});
    });
  }
  function unreadState(){
    if(!reading||!visible)return {};
    const limit=BigInt(visible.watermark);
    return {readPosition:progress?.position,unread:(progress?.pending??[]).filter(([seq,id])=>BigInt(seq)<=limit&&eligible.has(id)).map(([,id])=>id).sort((a,b)=>eligible.get(a)-eligible.get(b)),
      unreadUnknown:!progressValid||!progress||BigInt(progress.covered)<limit};
  }
  function updateProgress(snapshot,change,notify=false,resetInvalid=false){
    const task=readQueue.then(async()=>{
      const {generation,watermark}=snapshot;
      let changed=false;
      const apply=prior=>{
        const next=change(prior??baseline(watermark));
        changed=next!==prior;
        return next;
      };
      const fallback=visible?.generation===generation?progress:null;
      let next,valid=true;
      try{next=await reading.merge(generation,apply,resetInvalid);}
      catch{next=apply(fallback);valid=false;}
      if(visible?.generation===generation){progress=next;progressValid=valid;}
      if(changed&&valid&&notify)reading.notify();
    });
    readQueue=task.catch(()=>{});
    return task;
  }
  function publishProgress(){
    visible={...visible,...unreadState()};
    onState({phase:'arrivals',visible});
  }
  reading?.listen(async()=>{
    if(!visible)return;
    await updateProgress(visible,current=>current);
    publishProgress();
  });
  const options={specialAuthorId},models=new WeakMap();
  const session=new ReaderSession({dataset,secret,cache,source,fallback,authenticate,validate:s=>models.set(s,adapt(projection(s.view),options))});

  function indexIsCurrent(job){
    const {context,watermark,after,abort,arrivalIndex}=job;
    return !abort.signal.aborted&&context.dataset===dataset&&visible?.generation===context.manifest.generation&&
      visible.digest===context.digest&&visible.watermark===watermark&&(reading||cursor===after);
  }

  function runIndex(){
    if(indexJob||!nextIndex)return;
    const job=indexJob=nextIndex;
    nextIndex=null;
    if(!indexIsCurrent(job)){indexJob=null;return;}
    const {context,watermark,after,abort,arrivalIndex}=job;
    void (async()=>{
      try{
        const index=arrivalIndex??await openArrivals(context,secret,await source.events(context.digest,abort.signal));
        if(indexJob!==job||!indexIsCurrent(job))return;
        if(reading){
          const indexedMessages=eligible;
          await updateProgress(visible,current=>extendProgress(current,index,watermark,indexedMessages),true);
          publishProgress();
          return;
        }
        const arrivals=unseenArrivals(index,after.watermark,visible.model.messages);
        cursor={generation:context.manifest.generation,watermark};
        if(arrivals.length){
          visible={...visible,arrivals};
          onState({phase:'arrivals',visible});
        }
      }catch{
        // Keep the last proven interval so a later refresh can retry.
      }finally{
        if(indexJob===job){indexJob=null;runIndex();}
      }
    })();
  }

  function queueIndex(manifest,digest,watermark,offline,arrivalIndex){
    if(indexJob&&!indexIsCurrent(indexJob)){
      indexJob.abort.abort();
      indexJob=null;
    }
    nextIndex=null;
    if((offline&&!arrivalIndex)||!source.events||indexJob&&indexIsCurrent(indexJob)||BigInt(watermark)<=BigInt((reading?progress?.covered:cursor.watermark)??watermark))return;
    nextIndex={context:{dataset,manifest,digest},watermark,after:cursor,abort:new AbortController(),arrivalIndex};
    runIndex();
  }

  async function update(offline,expectedDigest){
    const started=performance.now();
    onState({phase:'loading',visible,stage:'download'});
    try{
      const result=await session.refresh({offline,expectedDigest,onStage:(stage,percent)=>onState({phase:'loading',visible,stage,percent})});
      const snapshot=result.snapshot;
      const same=visible?.digest===snapshot.digest;
      const model=same?visible.model:models.get(snapshot);
      const {manifest,digest}=snapshot;
      const watermark=snapshot.view.event_seq;
      if(reading&&!same){
        eligible=new Map(model.messages.filter(m=>m.main&&!m.historical).map((m,i)=>[m.id,i]));
        if(visible?.generation!==manifest.generation)progress=null;
      }
      visible={model,digest,revision:manifest.revision,generation:manifest.generation,
        watermark,primary:!offline&&result.primary===true,state:result.state,arrivals:[]};
      if(cursor?.generation!==manifest.generation)cursor={generation:manifest.generation,watermark};
      if(reading){
        await updateProgress(visible,current=>current);
        visible={...visible,...unreadState()};
      }
      onState({phase:'ready',visible});
      if(!same)performance.measure('reader-update',{start:started,end:performance.now()});
      queueIndex(manifest,digest,watermark,offline,snapshot.arrivalIndex);
      fetchHistory(snapshot,offline);
      refreshMedia(snapshot,!offline&&result.primary===true);
      return visible;
    }catch(error){
      mediaJob?.abort.abort();
      mediaJob=null;
      if(visible)visible={...visible,state:'retained'};
      onState({phase:'error',visible,recovery:error instanceof CacheAuthenticationError?error.recovery:undefined});
      return visible;
    }
  }
  return {markRead(ids=null,digest=visible?.digest,{through=false,position}={}){
    if(reading){
      if(!visible||visible.digest!==digest)return;
      const seen=ids===null?null:new Set(ids);
      const snapshot=visible;
      if(!seen){indexJob?.abort.abort();indexJob=null;nextIndex=null;}
      return updateProgress(snapshot,current=>{
        if(!seen||!through)return readProgress(current,snapshot.watermark,seen);
        let boundary=current.all;
        for(const [seq,id] of current.pending){
          if(seen.has(id)&&BigInt(seq)<=BigInt(snapshot.watermark)&&BigInt(seq)>BigInt(boundary))boundary=seq;
        }
        const next=readProgress(current,boundary);
        return next!==current&&/^message_[a-f0-9]{64}$/.test(position??'')?{...next,position}:next;
      },true,!seen).then(publishProgress);
    }
    if(!visible||cursor?.watermark===visible.watermark)return;
    cursor={generation:visible.generation,watermark:visible.watermark};
    indexJob?.abort.abort();
    nextIndex=null;
  },discardUnreadableCache:token=>session.discardUnreadableCache(token),refresh({offline=false,expectedDigest=null}={}){
    if(!offline&&expectedDigest===visible?.digest)return Promise.resolve(visible);
    if(!pending||offline||expectedDigest||!pending.expectedDigest)pending={offline,expectedDigest};
    // Calls in the same turn share a request; calls during a request queue one follow-up.
    if(!inFlight)inFlight=Promise.resolve().then(async()=>{
      try{
        while(pending){
          const request=pending;
          pending=null;
          await update(request.offline,request.expectedDigest);
        }
        return visible;
      }finally{inFlight=null;}
    });
    return inFlight;
  },get visible(){return visible;}};
}
export function readUnlockLink(url=location){
  const dataset=new URLSearchParams(url.search).get('dataset');
  const [secret,publisherPin,...extra]=url.hash.slice(1).split('.');
  check(!extra.length&&(publisherPin===undefined||/^[a-f0-9]{64}$/.test(publisherPin)),'Invalid publisher pin');
  check(typeof dataset==='string'&&/^[a-f0-9]{32}$/.test(dataset)&&/^[a-f0-9]{64}$/.test(secret),'Missing dataset or key');
  return {dataset,secret,...(publisherPin?{publisherPin}:{})};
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
