// A read-write transaction merges progress across tabs, including a tab on an older revision.
export function readingStore(dataset) {
  const database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('kakao-reader-v2-reading',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('progress');
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>db.close();
      resolve(db);
    };
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('Reading store blocked'));
  });
  database.catch(()=>{});
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('kakao-reader-v2-reading-'+dataset):null;
  return {
    listen(callback){if(channel)channel.onmessage=callback;},
    notify(){channel?.postMessage(null);},
    async merge(generation,change,resetInvalid=false){
      const db=await database;
      return new Promise((resolve,reject)=>{
        const tx=db.transaction('progress','readwrite');
        const store=tx.objectStore('progress'),key=[dataset,generation];
        const request=store.get(key);
        let result, prior;
        request.onsuccess=()=>{
          try {
            try{prior=validateProgress(request.result);}
            catch(error){if(!resetInvalid)throw error;prior=null;}
            result=change(prior);
            if(result!==prior)store.put(result,key);
          } catch(error){reject(error);tx.abort();}
        };
        tx.oncomplete=()=>resolve(result);
        tx.onabort=()=>reject(tx.error);
      });
    },
  };
}

const sequence=value=>typeof value==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(value);
const messageId=value=>typeof value==='string'&&/^message_[0-9a-f]{64}$/.test(value);

export function validateProgress(value){
  if(value===undefined)return null;
  if(value?.version!==1||!sequence(value.covered)||!sequence(value.all)||
    BigInt(value.all)>BigInt(value.covered)||!Array.isArray(value.pending)||
    !value.pending.every(row=>Array.isArray(row)&&row.length===2&&sequence(row[0])&&
      BigInt(row[0])>BigInt(value.all)&&BigInt(row[0])<=BigInt(value.covered)&&messageId(row[1]))){
    throw new Error('Invalid reading progress');
  }
  return value;
}

export const baseline=watermark=>({version:1,covered:watermark,all:watermark,pending:[]});

export function extendProgress(progress,index,watermark,eligible){
  const after=BigInt(progress.covered);
  if(BigInt(watermark)<=after||BigInt(index.start)>after)return progress;
  return {...progress,covered:watermark,pending:progress.pending.concat(
    index.events.filter(([seq,id])=>BigInt(seq)>after&&eligible.has(id)))};
}

export function readProgress(progress,watermark,seen=null){
  if(seen){
    const pending=progress.pending.filter(([seq,id])=>BigInt(seq)>BigInt(watermark)||!seen.has(id));
    return pending.length===progress.pending.length?progress:{...progress,pending};
  }
  if(BigInt(watermark)<=BigInt(progress.all))return progress;
  if(BigInt(watermark)>=BigInt(progress.covered))return baseline(watermark);
  return {...progress,all:watermark,pending:progress.pending.filter(([seq])=>BigInt(seq)>BigInt(watermark))};
}
