import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

export async function exerciseReaderAnimations(browser,fixture){
  const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block'});
  const front='https://reader.example',assets='https://assets.example',live='https://live.example';
  const stickerId='m-message_'+'9'.repeat(64);
  const reactionId='m-message_'+'4'.repeat(64);
  const assetConfig=JSON.parse(readFileSync(join(fixture,'static-assets/reader-config.json'),'utf8'));
  const rows=JSON.parse(Buffer.from(assetConfig.manifest).toString('utf8'));
  const stickerHash=rows.find(([code])=>code==='4448071.emot_003')[2];
  let releaseSticker,assetRequests=0,revision=1,socket;
  const mediaRequests=[];
  const gate=new Promise(resolve=>{releaseSticker=resolve;});
  const readFile=(path)=>readFileSync(join(fixture,path));
  const reactionPacket=()=>JSON.parse(readFile('reaction-ingest/'+revision+'.json'));
  let stickerRequested;
  const requestSeen=new Promise(resolve=>{stickerRequested=resolve;});
  await context.routeWebSocket(live.replace('https:','wss:')+'/**',route=>{socket=route;});
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.protocol==='blob:')return route.continue();
    if(url.origin===front&&/^\/(?:reader-v2|snapshot-v2)\/[a-z0-9./_-]*$/i.test(url.pathname)){
      const path=url.pathname.replace(/\/$/,'/index.html');
      const mime=/\.m?js$/.test(path)?'text/javascript':path.endsWith('.css')?'text/css':
        path.endsWith('.webp')?'image/webp':path.endsWith('.png')?'image/png':'text/html';
      try{return await route.fulfill({body:readFile('cloudflare-pages'+path),contentType:mime});}
      catch{return route.fulfill({status:404});}
    }
    if(url.origin===assets&&/^\/objects\/[a-f0-9]{64}$/.test(url.pathname)){
      assetRequests++;
      if(url.pathname.endsWith(stickerHash)){stickerRequested();await gate;}
      return route.fulfill({body:readFile('static-assets/site'+url.pathname),contentType:'application/octet-stream',
        headers:{'access-control-allow-origin':front}});
    }
    if(url.origin==='https://talk.kakaocdn.net'){
      mediaRequests.push(url.pathname);
      assert.ok(!url.pathname.endsWith('/movie'),'opening only loads posters');
      const slow=url.pathname.endsWith("/entry-photo-29");
      await delay(slow?5500:900);
      if(slow)return route.abort().catch(()=>{});
      return route.fulfill({contentType:'image/png',body:Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVQImWNgAAIAAAUAAdiqhZ0AAAAASUVORK5CYII=','base64')});
    }
    if(url.origin===live){
      const reaction=url.pathname.match(/\/reactions\/(latest|\d+)$/);
      const path=url.pathname.split('/data/')[1];
      const headers={'access-control-allow-origin':front};
      if(reaction){
        const packet=reactionPacket();
        const base=Number(reaction[1]);
        return route.fulfill({body:Buffer.from(base===revision-1&&packet.delta?packet.delta:packet.checkpoint,'base64'),headers});
      }
      if(path&&/^(manifest\.json|(?:blocks|events|signatures)\/[a-f0-9]{64}(?:\.bin)?)$/.test(path)){
        const source=revision===1?'github-pages':'live-assets/'+revision;
        try{return await route.fulfill({body:readFile(source+'/'+path),headers});}
        catch{return route.fulfill({status:404,headers});}
      }
    }
    return route.abort();
  });
  try{
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    await page.addInitScript(()=>{
      window.assetTrace=[];
      window.progressTrace=[];
      document.addEventListener('DOMContentLoaded',()=>{
        new MutationObserver(()=>{
          const bar=document.querySelector('#loadBar'),fill=document.querySelector('#loadFill');
          window.progressTrace.push([Number(bar.getAttribute('aria-valuenow')),
            Math.round(Number(fill.style.transform.match(/[0-9.]+/)?.[0])*100)]);
        }).observe(document.querySelector('#loadBar'),{attributes:true,attributeFilter:['aria-valuenow']});
      });
      for(const operation of ['createObjectURL','revokeObjectURL']){
        const original=URL[operation];
        URL[operation]=function(argument){
          window.assetTrace.push({operation,bytes:argument.size??null});
          return original.call(this,argument);
        };
      }
      window.addEventListener('error',event=>{
        if(event.target instanceof HTMLImageElement&&event.target.src.startsWith('blob:'))
          window.assetTrace.push({error:'blob image'});
      },true);
      window.addEventListener('securitypolicyviolation',event=>window.assetTrace.push({policy:event.violatedDirective}));
      const fetchAsset=window.fetch;
      window.fetch=async function(url,...args){
        if(!String(url).startsWith('https://assets.example/'))return fetchAsset.call(this,url,...args);
        const start=performance.now();
        try{
          const response=await fetchAsset.call(this,url,...args);
          window.assetTrace.push({status:response.status,ms:Math.round(performance.now()-start)});
          return response;
        }catch(error){
          window.assetTrace.push({error:error.name,ms:Math.round(performance.now()-start)});
          throw error;
        }
      };
    });
    await page.goto(readFile('synthetic-unlock.txt').toString('utf8').trim());
    const ready=version=>page.waitForFunction(version=>document.querySelector('#status').textContent==='已驗證版本 '+version,version);
    const sticker=page.locator('#'+stickerId);
    const reaction=page.locator('#'+reactionId+' .reactionChip');
    await ready(1);
    await sticker.scrollIntoViewIfNeeded();
    let timeout;
    await Promise.race([requestSeen,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Reader did not request the visible sticker')),6000);})])
      .finally(()=>clearTimeout(timeout));
    assert.equal(await sticker.locator('.nativeAssets img').count(),0);
    await page.waitForFunction(()=>document.querySelector('#loadBar').getAttribute('aria-valuenow')>20);
    assert.equal(await page.locator('#firstLoad').isVisible(),true,'delayed visible media keeps the overlay up');
    assert.notEqual(await page.locator('#loadPercent').textContent(),'100%');
    revision=2;
    if(socket)socket.send(JSON.stringify({digest:reactionPacket().anchor}));
    else await page.evaluate(()=>dispatchEvent(new Event('online')));
    await ready(2);
    await sticker.scrollIntoViewIfNeeded();
    const capture=()=>page.locator('#stream').evaluate(stream=>{
      const top=stream.getBoundingClientRect().top;
      const row=[...stream.querySelectorAll('.msg')].find(row=>row.getBoundingClientRect().bottom>top+2);
      return {id:row?.id,offset:row?.getBoundingClientRect().top-top,
        tail:Math.abs(stream.scrollHeight-stream.scrollTop-stream.clientHeight)<=1};
    });
    const before=await capture();
    releaseSticker();
    await sticker.locator('.nativeAssets img').waitFor().catch(async error=>{
      console.error('Visible sticker did not mount', {assetRequests,trace:await page.evaluate(()=>window.assetTrace),state:await capture(),
        slot:await sticker.locator('.nativeAssets').evaluate(slot=>({children:slot.childElementCount,
          identity:slot.dataset.renderedAssets,rect:slot.parentElement.getBoundingClientRect().toJSON()}))});
      throw error;
    });
    await page.locator('#firstLoad').waitFor({state:'hidden'});
    assert.equal(await page.locator('#loadPercent').textContent(),'100%');
    const albumRequests=new Set(mediaRequests.filter(path=>path.includes('/entry-photo-')));
    assert.ok(albumRequests.size>=6&&albumRequests.size<30,'startup album request count: '+albumRequests.size);
    assert.ok(albumRequests.has('/p6-fixture/entry-photo-29'),'the nearby timed-out image was requested');
    await page.getByText('暫時無法載入',{exact:true}).first().waitFor();
    const progress=await page.evaluate(()=>window.progressTrace);
    assert.ok(new Set(progress.filter(([n])=>n>20&&n<100).map(([n])=>n)).size>=12,'real stage targets animate through intermediate percentages');
    assert.ok(progress.every(([n,fill],i)=>Math.abs(n-fill)<=1&&(!i||n>=progress[i-1][0])));
    console.log('Startup: '+albumRequests.size+'/30 album images requested, delayed album bounded, progress synchronized');
    const after=await capture();
    if(before.tail)assert.equal(after.tail,true);
    else{
      assert.equal(after.id,before.id);
      assert.ok(Math.abs(after.offset-before.offset)<=2);
    }
    await page.locator('#'+reactionId).scrollIntoViewIfNeeded();
    await reaction.locator('img').waitFor();
    const oldReaction=await reaction.locator('img').getAttribute('src');
    assert.ok(socket,'Reader opened the isolated live socket');
    socket.send(JSON.stringify({type:'reactions',generation:reactionPacket().generation,sequence:revision}));
    await page.waitForFunction(id=>document.querySelector('#'+id+' .reactionChip')?.textContent==='2',reactionId);
    assert.equal(await reaction.locator('img').getAttribute('src'),oldReaction);
    assert.ok(assetRequests>=1&&assetRequests<=2,'visible rows only download their distinct objects once');
    console.log('Reader UI: signed sticker and reaction, stable reading position, and verified live update during the pending download passed');
    const baseline=await page.locator('#stream').evaluate(stream=>{
      const tile=stream.querySelector('#m-message_'+'7'.repeat(64));
      stream.scrollTop+=tile.getBoundingClientRect().top-stream.getBoundingClientRect().top+24;
      return {id:tile.id,offset:tile.getBoundingClientRect().top-stream.getBoundingClientRect().top};
    });
    assert.ok(Math.abs(baseline.offset+24)<2);
    await page.close();
    const reopened=await context.newPage();
    const requestsBefore=mediaRequests.length;
    await reopened.goto(readFile('synthetic-unlock.txt').toString('utf8').trim());
    await reopened.waitForFunction(()=>document.querySelector('#loadStage').textContent==='載入附近媒體');
    assert.equal(await reopened.locator('#firstLoad').isVisible(),true);
    const restored=await reopened.locator('#firstLoad').evaluate(async overlay=>{
      await new Promise(resolve=>new MutationObserver((_,observer)=>{
        if(overlay.hidden||overlay.classList.contains('is-revealing')){observer.disconnect();resolve();}
      }).observe(overlay,{attributes:true}));
      const stream=document.querySelector('#stream'),top=stream.getBoundingClientRect().top;
      const row=Array.from(stream.querySelectorAll('.msg[id]')).find(row=>row.getBoundingClientRect().bottom>top);
      return {id:row.id,offset:row.getBoundingClientRect().top-top};
    });
    assert.ok(mediaRequests.length>requestsBefore,'restored viewport requested nearby media');
    assert.equal(restored.id,baseline.id);
    assert.ok(Math.abs(restored.offset-baseline.offset)<3,JSON.stringify({baseline,restored}));
    console.log('Slow-media reopen: same album message and '+baseline.offset+' → '+restored.offset+' px at reveal');
  }finally{
    releaseSticker();
    await context.close();
  }
}

// Opt-in. The harness serves only a disposable, signed fixture and blocks external requests.
export async function exerciseLocalAnimations(page,config,requests){
  await page.evaluate(async data=>{
    const {openAssetLibrary,mountAsset}=await import('/media-assets.mjs');
    const publisher=await crypto.subtle.importKey('spki',Uint8Array.from(data.spki),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    const library=await openAssetLibrary({...data,publisher,manifest:Uint8Array.from(data.manifest),signature:Uint8Array.from(data.signature)});
    const main=document.querySelector('main');
    const above=document.createElement('div'),grid=document.createElement('section');
    above.style.height='2000px';
    grid.id='samples';
    grid.style.cssText='display:grid;grid-template-columns:repeat(2,120px);gap:10px';
    main.replaceChildren(above,grid);
    const mounted=new Map();
    window.mountSample=(code,index)=>{
      const node=document.createElement('div');
      node.id='asset-'+index;
      node.style.cssText='width:120px;height:120px;display:grid;place-items:center';
      grid.append(node);
      mounted.set(index,{node,dispose:mountAsset(node,code,library,{allow:()=>node.isConnected,alt:code})});
    };
    window.disposeSample=index=>{
      const {node,dispose}=mounted.get(index);
      dispose();node.remove();mounted.delete(index);
    };
    data.codes.forEach(window.mountSample);
  },config);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(requests.length,0,'offscreen assets must not download');
  await page.locator('#samples').scrollIntoViewIfNeeded();
  const images=config.codes.map((_,index)=>page.locator('#asset-'+index+' img'));
  await Promise.all(images.map((image,index)=>page.waitForFunction(({index,width})=>{
    const image=document.querySelector('#asset-'+index+' img');
    return image?.naturalWidth===width&&image.naturalHeight===width;
  },{index,width:config.width[index]})));
  const firstPlayback=Date.now();
  const screenshot=async image=>createHash('sha256').update(await image.screenshot({animations:'allow'})).digest('hex');
  const collect=()=>Promise.all(images.map(screenshot));
  const seen=config.codes.map(()=>new Set());
  for(let index=0;index<6;index++){
    (await collect()).forEach((signature,index)=>seen[index].add(signature));
    await delay(170);
  }
  assert.ok(seen.every(frames=>frames.size>1),'all four images must animate in the browser');
  const alpha=await page.locator('#samples img').evaluateAll(images=>images.map(image=>{
    const canvas=document.createElement('canvas');
    canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    const context=canvas.getContext('2d');
    context.drawImage(image,0,0);
    const bytes=context.getImageData(0,0,canvas.width,canvas.height).data;
    let transparent=false,visible=false;
    for(let i=3;i<bytes.length;i+=4){
      transparent||=bytes[i]===0;
      visible||=bytes[i]>0;
    }
    return transparent&&visible;
  }));
  assert.deepEqual(alpha,[true,true,true,true]);
  assert.equal(requests.length,4,'one encrypted download per distinct object');
  // Capture a stable terminal frame at several different phases after four cycles.
  await delay(Math.max(0,10_500-(Date.now()-firstPlayback)));
  const terminal=await collect();
  for(const duration of [151,527,803]){
    await delay(duration);
    assert.deepEqual(await collect(),terminal,'finite animations must come to rest');
  }

  const originalUrl=await images[0].getAttribute('src');
  await page.evaluate(alias=>window.mountSample(alias,4),config.alias);
  const aliasImage=page.locator('#asset-4 img');
  await aliasImage.waitFor();
  assert.equal(await aliasImage.getAttribute('src'),originalUrl,'sequential mounts share the active Blob');
  assert.equal(requests.length,4);
  await page.evaluate(()=>window.disposeSample(0));
  assert.equal(await aliasImage.evaluate(image=>image.naturalWidth),config.width[0]);
  assert.equal(await page.evaluate(async url=>(await fetch(url)).ok,originalUrl),true);
  const urls=await Promise.all(images.slice(1).map(image=>image.getAttribute('src')));
  await page.evaluate(()=>{for(const index of [1,2,3,4])window.disposeSample(index);});
  const revoked=await page.evaluate(async urls=>Promise.all(urls.map(async url=>{
    try{await fetch(url);return false;}catch{return true;}
  })),[originalUrl,...urls]);
  assert.deepEqual(revoked,[true,true,true,true]);
  const stored=await page.evaluate(async()=>{
    const cache=await caches.open('reader-static-media-v1');
    const objects=(await cache.keys()).filter(request=>new URL(request.url).pathname.startsWith('/objects/'));
    return Promise.all(objects.map(async request=>{
      const bytes=await (await cache.match(request)).arrayBuffer();
      const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))]
        .map(byte=>byte.toString(16).padStart(2,'0')).join('');
      return new Uint8Array(bytes)[0]===1&&request.url.endsWith('/'+digest);
    }));
  });
  assert.deepEqual(stored,[true,true,true,true]);
  await page.evaluate(code=>window.mountSample(code,0),config.codes[0]);
  await images[0].waitFor();
  assert.notEqual(await images[0].getAttribute('src'),originalUrl);
  assert.equal(requests.length,4,'remount uses encrypted cache without a network request');
  await page.evaluate(()=>window.disposeSample(0));
}
