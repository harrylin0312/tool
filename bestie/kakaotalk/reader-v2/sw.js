// Shell only. Never cache snapshot data, navigation queries, keys or arbitrary requests.
const VERSION='p6-reset-keep-unlock-v1';
const ENTRY_SCRIPT='ui.mjs';
const SCOPE=new URL(self.registration.scope);
const CACHE='kakao-reader-shell:'+SCOPE.pathname+':'+VERSION;
const paths=['./','reader-corgi-32.png','reader-corgi-180.png','reader-corgi-192.png',ENTRY_SCRIPT,'appearance.mjs','appearance.css','media-reference.mjs','media-attachment.mjs','media-view.mjs','media-assets.mjs','demand-art.mjs','reaction-proof.mjs','deployment.mjs','controller.mjs','adapter.mjs','history-attachment.mjs','history-loader.mjs','arrivals.mjs','reading.mjs','bookmarks.mjs','cache.mjs','authenticity.mjs','release-index.mjs','publication-proof.mjs','arrival-chain.mjs','live-transport.mjs','live-settings.mjs','../snapshot-v2/protocol.mjs','backgrounds/manifest.json',...Array.from({length:12},(_,i)=>'backgrounds/bg-'+String(i+1).padStart(2,'0')+'-thumb.webp')];
const urls=paths.map(p=>new URL(p,SCOPE).href);
const full=new Set(Array.from({length:12},(_,i)=>new URL('backgrounds/bg-'+String(i+1).padStart(2,'0')+'.webp',SCOPE).href));
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(urls.map(u=>new Request(u,{cache:'reload',credentials:'same-origin',redirect:'error',referrerPolicy:'no-referrer'})));await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('kakao-reader-shell:'+SCOPE.pathname+':')&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
 const req=e.request,u=new URL(req.url);
 if(req.method!=='GET'||u.origin!==SCOPE.origin||u.searchParams.has('reader-reset')||req.cache==='reload')return;
 const entry=SCOPE.href;
 if(req.mode==='navigate'&&(u.pathname===SCOPE.pathname||u.pathname===new URL("index.html",SCOPE).pathname)){
   e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(entry)||Response.error();})());return;
 }
 if(!urls.includes(u.href)&&!full.has(u.href))return;
 e.respondWith((async()=>{const c=await caches.open(CACHE),hit=await c.match(u.href);if(hit)return hit;const res=await fetch(new Request(u.href,{credentials:'same-origin',redirect:'error',referrerPolicy:'no-referrer'}));if(res.ok&&res.type==='basic')await c.put(u.href,res.clone());return res;})());
});
