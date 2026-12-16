import {fetchBytes,httpsSource} from './cache.mjs';
import {hex,check} from '../snapshot-v2/protocol.mjs';

let cloudParts=new Map();
export function liveTransport({primary:primaryBase=null,backup=null,eventsMode='sse'}={}){
  const cloudFetch=(url,max,signal)=>{
    const path=new URL(url).pathname.split('/data/').at(-1);
    const present=cloudParts.get(path);
    if(present&&present.length<=max&&!signal?.aborted)return Promise.resolve(present);
    return fetchBytes(url,max,signal);
  };
  const primary=primaryBase?httpsSource(primaryBase,eventsMode==='websocket'?cloudFetch:fetchBytes):
    httpsSource('./data/',(url,max,signal)=>fetchBytes(url,max,signal,'same-origin'));
  const mirror=backup?httpsSource(backup):null;
  const withProof=source=>({...source,async proof(digest){
    const [signature,index]=await Promise.all([source.signature(digest),source.events(digest)]);
    check(signature.length===64,'Invalid signature size');
    return {signature:hex(signature),index};
  }});
  const source=withProof(primary),fallbackSource=mirror?withProof(mirror):null;
  if(eventsMode==='websocket')source.hasPushedBlock=hash=>cloudParts.has('blocks/'+hash);
  else delete source.batch;
  if(fallbackSource)delete fallbackSource.batch;
  return {source,fallback:fallbackSource};
}

export function watchLive(reader,{eventsURL='./versions',eventsMode='sse',reactions=false}={}){
  if(eventsMode==='websocket')return watchCloud(reader,eventsURL,reactions);
  check(eventsMode==='sse','Invalid events mode');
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
    connection.onopen=()=>{polling(30000);refresh();if(reactions)reader.refreshReactions?.();};
    if(reactions)connection.addEventListener('reactions',()=>reader.refreshReactions?.());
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

function watchCloud(reader,eventsURL,reactions){
  const url=new URL(eventsURL,location.href);
  check(url.protocol==='wss:'&&!url.username&&!url.password&&!url.search&&!url.hash,'Invalid cloud event URL');
  let socket,timer,queued,lastDigest,lastRequested,delay=2000;
  const active=()=>navigator.onLine&&!document.hidden;
  const refresh=expectedDigest=>void reader.refresh({offline:!navigator.onLine,expectedDigest});
  function disconnect(){
    clearTimeout(timer);
    clearTimeout(queued);
    queued=null;
    lastDigest=null;
    lastRequested=null;
    cloudParts.clear();
    const prior=socket;
    socket=null;
    prior?.close();
  }
  function connect(){
    if(!active()||socket)return;
    const connection=socket=new WebSocket(url);
    connection.onopen=()=>{delay=2000;};
    connection.onmessage=event=>{
      if(connection!==socket||!active()||typeof event.data!=='string'||event.data.length>100000)return;
      let packet;
      try{packet=JSON.parse(event.data);}catch{return;}
      if(packet?.type==='art-ready'){
        if(/^[a-f0-9]{64}$/.test(packet.key))reader.artReady?.(packet.key);
        return;
      }
      if(packet?.type==='art'){
        if(/^[a-f0-9]{64}$/.test(packet.hash))void reader.refreshArt?.(packet);
        return;
      }
      if(packet?.type==='reactions'){
        if(reactions&&typeof packet.generation==='string'&&/^[a-f0-9]{32}$/.test(packet.generation)&&
          Number.isSafeInteger(packet.sequence)&&packet.sequence>0)reader.refreshReactions?.(packet);
        return;
      }
      if(!/^[a-f0-9]{64}$/.test(packet?.digest)||packet.digest===lastDigest)return;
      const priorDigest=lastDigest;
      lastDigest=packet.digest;
      const nextParts=new Map();
      if(Array.isArray(packet.files))for(const row of packet.files){
        if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||typeof row[1]!=='string')continue;
        if(!/^(?:manifest\.json|blocks\/[a-f0-9]{64}|(?:events|signatures)\/[a-f0-9]{64}\.bin|history-attachments\/[a-f0-9]{64}\.json)$/.test(row[0]))continue;
        try{nextParts.set(row[0],Uint8Array.from(atob(row[1]),char=>char.charCodeAt(0)));}catch{}
      }
      cloudParts=nextParts;
      clearTimeout(queued);
      const complete=priorDigest&&reader.visible?.digest===priorDigest&&nextParts.has('manifest.json')&&nextParts.has('events/'+packet.digest+'.bin')&&
        nextParts.has('signatures/'+packet.digest+'.bin');
      queued=setTimeout(()=>{
        queued=null;
        if(active()&&lastRequested!==packet.digest){
          lastRequested=packet.digest;
          refresh(packet.digest);
        }
      },complete?100+Math.random()*150:300+Math.random()*700);
    };
    connection.onerror=()=>connection.close();
    connection.onclose=()=>{
      if(connection!==socket)return;
      socket=null;
      lastDigest=null;
      cloudParts.clear();
      if(!active())return;
      timer=setTimeout(()=>{refresh();connect();},delay+Math.random()*1000);
      delay=Math.min(120000,delay*2);
    };
  }
  function resume(){
    if(document.hidden){disconnect();return;}
    refresh();
    if(active()){
      clearTimeout(timer);
      connect();
    }else disconnect();
  }
  window.addEventListener('online',resume);
  window.addEventListener('offline',resume);
  document.addEventListener('visibilitychange',resume);
  resume();
}
