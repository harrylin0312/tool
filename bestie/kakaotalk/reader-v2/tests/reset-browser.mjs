import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
const [site,engine]=process.argv.slice(2);
const kit=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const published=JSON.parse(await readFile(join(site,'reader-version.json'),'utf8')).version;
const different=published==='a'.repeat(16)?'b'.repeat(16):'a'.repeat(16);
let latest=different;
const server=createServer(async (req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  const type=path.endsWith('.html')?'text/html':path.endsWith('.json')?'application/json':
    /\.m?js$/.test(path)?'text/javascript':path.endsWith('.css')?'text/css':'application/octet-stream';
  try{
    const body=path==='reader-version.json'?JSON.stringify({version:latest}):await readFile(join(site,path));
    res.writeHead(200,{'content-type':type,'cache-control':'no-store'});res.end(body);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await kit[engine].launch(engine==='chromium'?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{});
  const context=await browser.newContext();
  let unregistered=0;
  await context.exposeFunction('reportUnregister',()=>unregistered++);
  await context.addInitScript(()=>{
    if(!globalThis.ServiceWorkerRegistration)return;
    const unregister=ServiceWorkerRegistration.prototype.unregister;
    ServiceWorkerRegistration.prototype.unregister=async function(){
      const result=await unregister.call(this);
      if(result)await window.reportUnregister();
      return result;
    };
  });
  const page=await context.newPage(),peer=await context.newPage();
  await page.goto(url);await peer.goto(url);
  const settings=p=>p.locator('[data-panel=settings]').evaluate(button=>button.click());
  await settings(page);
  await page.waitForFunction(value=>document.querySelector('#latestVersion')?.textContent===value,different);
  assert.equal(await page.locator('#runningVersion').textContent(),published);
  assert.equal(await page.locator('#versionStatus').textContent(),'目前版本與正式版不同');
  latest=published;
  await settings(page);await settings(page);
  await page.waitForFunction(()=>document.querySelector('#versionStatus')?.textContent==='已是最新版本');
  await page.evaluate(async()=>{
    localStorage.setItem('reader-test-pref','old');
    localStorage.setItem('kakao-reader-v2-'+'a'.repeat(32)+'-viewport','old');
    sessionStorage.setItem('reader-test-viewport','old');
    const media=await caches.open('reader-test-media');await media.put('/old-media',new Response('old'));
    for(const name of ['kakao-reader-v2-reading','kakao-reader-v2-cipher-cache','reader-test-background']){
      await new Promise((resolve,reject)=>{
        const request=indexedDB.open(name);
        request.onupgradeneeded=()=>request.result.createObjectStore('old');
        request.onsuccess=()=>{request.result.close();resolve();};
        request.onerror=()=>reject(request.error);
      });
    }
    await navigator.serviceWorker.ready;
  });
  const unconfirmed=await context.newPage();
  await unconfirmed.goto(url+'/reset.html?reset=unconfirmed');
  assert.match(await unconfirmed.locator('#status').textContent(),/請從 Reader 設定/);
  await unconfirmed.close();
  page.once('dialog',dialog=>dialog.dismiss());
  await page.locator('#clearLocalData').evaluate(button=>button.click());
  assert.equal(await page.evaluate(()=>localStorage.getItem('reader-test-pref')),'old');
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#clearLocalData').evaluate(button=>button.click()).catch(error=>{
    if(!error.message.includes('Execution context was destroyed'))throw error;
  });
  await page.waitForURL(/\?reader-reset=/);
  await peer.waitForURL(/\/reset\.html\?hold=/);
  await page.locator('#unlockPanel').waitFor({state:'visible'});
  const result=await page.evaluate(async()=>({
    local:localStorage.length,session:sessionStorage.length,
    db:(await indexedDB.databases()).map(db=>db.name),
    oldCache:(await caches.keys()).includes('reader-test-media'),
    fragment:location.hash,
  }));
  assert.ok(unregistered>0,'the old shell registration was explicitly unregistered');
  assert.deepEqual(result,{local:0,session:0,db:[],oldCache:false,fragment:''});
  console.log(engine+': independent version check, cancel, reset, peer unload, and clean Reader entry passed');
}finally{await browser?.close();server.close();}
