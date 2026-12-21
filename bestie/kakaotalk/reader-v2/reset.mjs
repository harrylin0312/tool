// This document never starts the Reader, so its own cleanup cannot race a Reader write.
const status=document.querySelector('#status');
const retry=document.querySelector('#retry');
const landing=(credential=null)=>{
  const url=new URL('./',location.href);
  url.searchParams.set('reader-reset',crypto.randomUUID());
  if(credential){
    url.searchParams.set('dataset',credential[1]);
    url.hash=credential[2];
  }
  location.replace(url);
};
function removeDatabase(name){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.deleteDatabase(name);
    const timeout=setTimeout(()=>reject(Error('Database in use')),5000);
    request.onsuccess=()=>{clearTimeout(timeout);resolve();};
    request.onerror=()=>{clearTimeout(timeout);reject(request.error);};
  });
}
async function erase(){
  retry.hidden=true;
  status.textContent='正在清除本機資料…';
  try{
    const token=crypto.randomUUID();
    const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('kakao-reader-reset'):null;
    channel?.postMessage(token);
    localStorage.setItem('kakao-reader-reset',token);
    const names=new Set(['kakao-reader-v2-reading','kakao-reader-v2-cipher-cache']);
    for(const storage of [localStorage,sessionStorage]){
      for(const key of Object.keys(storage)){
        const namespace=key.match(/^kakao-reader-v2-[a-f0-9]{32}(?=-|$)/)?.[0];
        if(namespace)names.add(namespace);
      }
    }
    if(indexedDB.databases)for(const {name} of await indexedDB.databases())if(name)names.add(name);
    const registrations=await navigator.serviceWorker?.getRegistrations()??[];
    await Promise.all(registrations.map(registration=>registration.unregister()));
    await Promise.all([...names].map(removeDatabase));
    if(globalThis.caches)await Promise.all((await caches.keys()).map(key=>caches.delete(key)));
    sessionStorage.clear();
    localStorage.clear();
    channel?.close();
    landing(credential);
  }catch{
    status.textContent='無法完成清除。請關閉其他 Reader 分頁及主畫面中的 Reader，再重試。';
    retry.hidden=false;
  }
}
const params=new URLSearchParams(location.search);
const intent=params.get('reset');
let confirmed=false;
try{
  confirmed=Boolean(intent&&sessionStorage.getItem('kakao-reader-reset-intent')===intent);
  if(confirmed)sessionStorage.removeItem('kakao-reader-reset-intent');
}catch{}
// Only a reset confirmed in this tab may carry credentials back to the Reader.
const credential=confirmed?location.hash.match(/^#([a-f0-9]{32})\.([a-f0-9]{64}(?:\.[a-f0-9]{64})?)$/):null;
if(confirmed){
  retry.onclick=erase;
  void erase();
}else{
  status.textContent=params.has('hold')?'另一個分頁正在重置 Reader。完成後即可回到首頁。':'請從 Reader 設定確認清除本機資料。';
  retry.textContent='回到首頁';
  retry.hidden=false;
  retry.onclick=()=>landing();
}
