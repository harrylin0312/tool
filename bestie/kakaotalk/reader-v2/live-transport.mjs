import {fetchBytes,httpsSource} from './cache.mjs';
import {hex,check} from '../snapshot-v2/protocol.mjs';

export function liveTransport({primary:primaryBase=null,backup=null}={}){
  const primary=primaryBase?httpsSource(primaryBase):
    httpsSource('./data/',(url,max,signal)=>fetchBytes(url,max,signal,'same-origin'));
  const mirror=backup?httpsSource(backup):null;
  const withProof=source=>({...source,async proof(digest){
    const [signature,index]=await Promise.all([source.signature(digest),source.events(digest)]);
    check(signature.length===64,'Invalid signature size');
    return {signature:hex(signature),index};
  }});
  return {source:withProof(primary),fallback:mirror?withProof(mirror):null};
}

export function watchLive(reader,{eventsURL='./versions'}={}){
  const versions=new URL(eventsURL,location.href);
  check(versions.protocol==='https:'&&!versions.username&&!versions.password&&!versions.search&&!versions.hash,
    'Invalid Live event URL');
  let timer,stream;
  const refresh=()=>{if(!document.hidden)void reader.refresh({offline:!navigator.onLine});};
  function polling(interval=3000){
    clearInterval(timer);
    timer=setInterval(()=>{refresh();connect();},interval);
  }
  function connect(){
    if(stream||typeof EventSource!=='function'||!navigator.onLine||document.hidden)return;
    const connection=stream=new EventSource(versions.href);
    connection.onopen=()=>{polling(30000);refresh();};
    connection.onmessage=refresh;
    connection.onerror=()=>{
      if(stream!==connection)return;
      if(connection.readyState===EventSource.CLOSED)stream=null;
      polling();
    };
  }
  function resume(){
    if(document.hidden){
      stream?.close();stream=null;
      clearInterval(timer);
      return;
    }
    refresh();
    connect();
    polling(stream?.readyState===1?30000:3000);
  }
  window.addEventListener('online',resume);
  window.addEventListener('offline',refresh);
  document.addEventListener('visibilitychange',resume);
  resume();
}
