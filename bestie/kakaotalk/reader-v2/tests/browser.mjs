import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:https';
import {createServer as createHttpServer} from 'node:http';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {random,encryptSegment,sealManifest,sha} from '../../snapshot-v2/protocol.mjs';

const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const tmp=mkdtempSync(join(tmpdir(),'p4-b-browser-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN=localhost',
  '-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-days','1','-keyout',join(tmp,'key'),'-out',join(tmp,'cert')],{stdio:'ignore'});
const tls={key:readFileSync(join(tmp,'key')),cert:readFileSync(join(tmp,'cert'))};
const origins=async handler=>{const server=createServer(tls,handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));return [server,'https://127.0.0.1:'+server.address().port]};
const id=(kind,n)=>kind+'_'+n.toString(16).padStart(64,'0');
const message=(n,body,type='1',scope='1',author='42')=>({section:'object',value:{
  object:{id:id('message',n),kind:'message',native_id:String(n),version:'1',input_version:'1',presence:'observed',
    data:{author,type,scope,body,sent_at:String(1795840000+n)}},reply:null,thread_member:null,translations:[]}});
const sourceRef='a'.repeat(64);
const payload='<img src="https://invalid.example/test" onerror="window.injected=true">';
let dataset,secret,generation,manifest,blocks,head,removed,damaged,allowCors=true,network=true,transfer=0,received=[];
let swVersion='',failInstall=false,gate=null;
async function reset(count){
  dataset=random(16);secret=random(32);generation=random(16);blocks=new Map();removed=null;damaged=null;transfer=0;
  allowCors=true;network=true;failInstall=false;swVersion='';received=[];
  const author={section:'object',value:{object:{kind:'author',id:id('author',42),native_id:'42',data:{name:payload}},
    reply:null,thread_member:null,translations:[]}};
  const child=message(3,'thread-child','1','2');
  child.value.thread_member={message:id('message',3),thread_native:'2'};
  child.value.reply={child:id('message',3),target_native:'2',preview:'引用原文'};
  const root=message(2,'root');
  const nicknameText='給yudi和YUDIDIDI、YUDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDI，yudidix、yudi123、id-yudi-42、YUDI@例子.測試、id-yudi@example.test、yudi.example、https://example.test/yudi';
  root.value.translations=[{message:id('message',2),original_version:'1',locale:'zh-Hant',text:nicknameText}];
  child.value.translations=[{message:id('message',3),original_version:'1',locale:'zh-Hant',text:'看 yudidi'}];
  const records=[author,message(1,'marker-old '+payload),root,child,message(4,'RAW_UNSAFE','999'),
    message(5,'{"feedType":9}','0'),
    {section:'legacy',value:{id:id('history',1),version:'1',data:{body:'reviewed history',author:'legacy',precision:'unknown',timestamp:null,confidence:'reviewed'}}},
    {section:'mapping',value:{source_ref:sourceRef,legacy_id:'previous-1',object_id:id('message',1)}},
    {section:'mapping',value:{source_ref:'0b418c51f8f75174621121c662bfd2a7bd083fd18a26f70d36b2dc8464c6cd83',
      legacy_id:'m7',object_id:id('message',7)}},
    ...Array.from({length:count-5},(_,i)=>message(i+6,'sample message '+i))];
  const batch={mode:'snapshot',schema_version:'2',generation,start:'0',end:'1',replace_legacy_and_mappings:true,records};
  const checkpoint=await encryptSegment(batch,dataset,secret,2**19,(h,b)=>blocks.set(h,b));
  manifest={protocol:1,dataset,generation,revision:'1',end:'1',publishedAt:new Date().toISOString(),
    transitions:[{generation,revision:'1'}],checkpoint,deltas:[]};
  head=await sealManifest(manifest,secret);
}
async function update({switchGeneration=false}={}){
  let mode='delta',start=manifest.end,end=String(BigInt(start)+1n);
  const revision=String(BigInt(manifest.revision)+1n);
  if(switchGeneration){generation=random(16);mode='snapshot';start='0';end='0';}
  const batch={mode,schema_version:'2',generation,start,end,replace_legacy_and_mappings:switchGeneration,records:[message(999999,'release-'+revision)]};
  const segment=await encryptSegment(batch,dataset,secret,2**19,(h,b)=>blocks.set(h,b));
  manifest={...manifest,revision,generation,end,
    ...(switchGeneration?{checkpoint:segment,deltas:[],transitions:[...manifest.transitions,{generation,revision}]}:{deltas:[...manifest.deltas,segment]})};
  head=await sealManifest(manifest,secret);
  return segment.blocks[0].hash;
}
const dataRequest=async(req,res)=>{
  received.push({url:req.url,referer:req.headers.referer,origin:req.headers.origin});
  if(allowCors)res.setHeader('Access-Control-Allow-Origin','*');
  if(!network){res.destroy();return;}
  const h=req.url.split('/').at(-1);
  if(gate&&h!=='manifest.json')await gate;
  let result=h==='manifest.json'?head:blocks.get(h);
  if(!result||h===removed)return res.writeHead(404).end();
  if(damaged===h){result=Uint8Array.from(result);result[result.length-1]^=1;}
  transfer+=result.length;
  res.end(result);
};
const [data,dataURL]=await origins(dataRequest);
let sameOrigin=false,shellOffline=false;
const serveShell=(req,res)=>{
  if(shellOffline){res.destroy();return;}
  const path=new URL(req.url,'https://localhost').pathname;
  if(path.startsWith('/data/'))return dataRequest(req,res);
  if(path.endsWith('/deployment.mjs')){
    res.setHeader('Content-Type','text/javascript');
    return res.end(`export const DATA_BASE=${JSON.stringify(sameOrigin?'./../../data/':dataURL+'/')};
    export const QA_SHELL_BUILD=${JSON.stringify(swVersion||'original')};
    export const SPECIAL_AUTHOR_IDS={ '${dataset}':'42' };
    export const LEGACY_BOOKMARK_SOURCES={'${dataset}':{sourceRef:'${sourceRef}',storageKey:'prior-fixture'}};`);
  }
  if(path==='/reader-v2/'||path==='/reader-v2/index.html'){
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(readFileSync(join(root,'reader-v2/index.html')));
  }
  if(failInstall&&path.endsWith('bg-12-thumb.webp'))return res.writeHead(404).end();
  if(!/^\/(reader-v2|snapshot-v2)\/[a-z0-9./-]+$/.test(path)||path.includes('..'))return res.writeHead(404).end();
  try{
    const bytes=readFileSync(join(root,path.slice(1)));
    res.setHeader('Content-Type',path.endsWith('.webp')?'image/webp':path.endsWith('.json')?'application/json':'text/javascript');
    if(path.endsWith('/ui.mjs')&&swVersion)
      return res.end(bytes.toString()+"\nimport {QA_SHELL_BUILD} from './deployment.mjs';document.documentElement.dataset.qaBuild=QA_SHELL_BUILD;");
    res.end(path.endsWith('/sw.js')?Buffer.from(bytes.toString().replace(/const VERSION='([^']+)'/,(_,version)=>"const VERSION='"+version+swVersion+"'")):bytes);
  }catch{res.writeHead(404).end();}
};
const [shell,shellURL]=await origins(serveShell);
const loopback=createHttpServer(serveShell);
await new Promise(r=>loopback.listen(0,'127.0.0.1',r));
const loopbackURL='http://127.0.0.1:'+loopback.address().port;
const url=(key=secret)=>shellURL+'/reader-v2/?dataset='+dataset+'#'+key;
const waitRevision=(page,revision)=>page.waitForFunction(n=>['已驗證版本 '+n,'離線／保留版本 '+n].includes(document.querySelector('#status')?.textContent),String(revision),{timeout:15000});
const refresh=page=>page.evaluate(()=>dispatchEvent(new Event('online')));
const cacheOp=(page,action)=>page.evaluate(async({dataset,action})=>{
  return new Promise((resolve,reject)=>{
    const r=indexedDB.open('kakao-reader-v2-cipher-cache');
    r.onerror=()=>reject(r.error);
    r.onsuccess=()=>{
      const db=r.result,t=db.transaction('datasets','readwrite'),s=t.objectStore('datasets'),g=s.get(dataset);
      let answer;
      g.onsuccess=()=>{
        const record=g.result;
        if(action==='remove'){s.delete(dataset);return;}
        if(action==='block'){record.blocks.delete(record.blocks.keys().next().value);s.put(record,dataset);return;}
        if(action==='corrupt'){record.blocks.values().next().value[0]^=1;s.put(record,dataset);return;}
        answer={keys:Object.keys(record),bytes:[...record.blocks.values()].reduce((n,b)=>n+b.length,record.envelope.length),
          digest:record.digest,hashes:[...record.blocks.keys()],raw:[...record.blocks.values()].some(b=>new TextDecoder().decode(b).includes('marker-old'))};
      };
      t.oncomplete=()=>{db.close();resolve(answer)};
      t.onabort=()=>{db.close();reject(t.error)};
    };
  });
},{dataset,action});
const type=process.argv[2]??'chromium';
const engine=type==='webkit'?webkit:chromium;
let browser;
const failures=[];
const execute=async (name,fn)=>{try{await fn();console.log('PASS',type,name);}catch(error){failures.push(name);console.log('FAIL',type,name,String(error).replace(/#[a-f0-9]{64}/g,'#[redacted]'));}};
try{
  browser=await engine.launch(type==='chromium'?{executablePath:process.env.CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--ignore-certificate-errors']}:{});
  console.log('ENGINE',type,browser.version());
  if(process.argv.includes('--benchmark')){
    for(const count of [100,2000,10000,50000]){
      await reset(count);
      const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:375,height:812}});
      const page=await ctx.newPage();
      let cdp;
      if(type==='chromium'){cdp=await ctx.newCDPSession(page);await cdp.send('Performance.enable');}
      const heap=async()=>cdp?(await cdp.send('Performance.getMetrics')).metrics.find(m=>m.name==='JSHeapUsedSize').value:null;
      const samples=[];
      let sample;
      const sampler=setInterval(()=>{if(!sample)sample=heap().then(v=>samples.push(v)).catch(()=>{}).finally(()=>{sample=null;});},25);
      const t=performance.now();
      await page.goto(url());await waitRevision(page,1);
      const load=performance.now()-t;
      samples.push(await heap());
      const firstBytes=transfer,firstCache=(await cacheOp(page,'inspect')).bytes;
      const measures=await page.evaluate(()=>Object.fromEntries(['reader-verify','reader-render'].map(n=>[n,performance.getEntriesByName(n)[0].duration])));
      assert.ok(await page.locator('#stream [id^="m-"]').count()<=240);
      const searchStart=performance.now();
      await page.locator('[data-panel=search]').click();
      await page.locator('#query').fill('marker-old');
      const result=page.locator('#results [data-jump]').first();
      await result.waitFor();
      const search=performance.now()-searchStart,jumpStart=performance.now();
      await result.click();await page.locator('#m-'+id('message',1)).waitFor();
      const jump=performance.now()-jumpStart;
      await update();
      const incStart=performance.now();
      await refresh(page);await waitRevision(page,2);
      samples.push(await heap());
      assert.ok(await page.locator('#m-'+id('message',1)).count());
      clearInterval(sampler);
      await sample;
      console.log(JSON.stringify({count,load,...measures,increment:performance.now()-incStart,search,jump,
        firstBytes,deltaBytes:transfer-firstBytes,firstCache,latestCache:(await cacheOp(page,'inspect')).bytes,
        sampledHeapPeak:type==='chromium'?Math.max(...samples):null}));
      await ctx.close();
    }
  } else {
    await reset(100);
    const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:375,height:812},hasTouch:true});
    await ctx.addInitScript(()=>{
      localStorage.setItem('prior-fixture','["previous-1"]');
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.testClipboard=text;}}});
    });
    ctx.setDefaultTimeout(10000);
    const page=await ctx.newPage();
    await execute('cross-origin CORS, correct key, encrypted cache, XSS and legacy mapping',async()=>{
      await page.goto(url());await waitRevision(page,1);
      assert.equal(await page.evaluate(()=>location.hash),'#'+secret);
      assert.ok(received.some(r=>r.origin===shellURL));
      assert.ok(!JSON.stringify(received).includes(secret));
      assert.ok(received.every(r=>!r.referer));
      assert.equal(await page.evaluate(()=>Boolean(window.injected)),false);
      assert.equal(await page.locator('img[src*="invalid.example"]').count(),0);
      assert.ok(!(await page.locator('#stream').innerText()).includes('RAW_UNSAFE'));
      const record=await cacheOp(page,'inspect');assert.equal(record.raw,false);
      assert.deepEqual(record.keys.sort(),['blocks','digest','envelope']);
      const persistent=await page.evaluate(async()=>{
        const keys=await caches.keys(),urls=[];
        for(const name of keys)for(const req of await (await caches.open(name)).keys())urls.push(req.url);
        return {local:JSON.stringify(localStorage),urls};
      });
      assert.ok(!JSON.stringify(persistent).includes(secret)&&!persistent.local.includes('marker-old'));
      assert.ok(persistent.urls.every(u=>!u.includes('/blocks/')&&!u.includes('?')));
      await page.locator('[data-panel=bookmark]').click();
      await page.locator('#panelBody [data-jump="'+id('message',1)+'"]').first().waitFor();
      await page.locator('#panelClose').click();
      await page.locator('[data-thread="'+id('message',2)+'"]').click();
      await page.locator('#m-'+id('message',3)).waitFor();
      await page.locator('.quote[data-jump="'+id('message',2)+'"]').click();
      await page.locator('#m-'+id('message',2)).waitFor();
      await page.locator('#backThread').click();
    });
    await execute('localized nickname display, search, bookmarks and persistent toggle',async()=>{
      const root=page.locator('#m-'+id('message',2));
      const standard='給yudi和YUDIDIDI、YUDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDIDI，yudidix、yudi123、id-yudi-42、YUDI@例子.測試、id-yudi@example.test、yudi.example、https://example.test/yudi';
      const localized='給雨滴和雨滴滴滴、雨滴滴滴滴滴滴滴滴滴滴滴滴滴滴滴滴滴滴滴滴，yudidix、yudi123、id-yudi-42、YUDI@例子.測試、id-yudi@example.test、yudi.example、https://example.test/yudi';
      assert.equal(await root.locator('.translation').textContent(),localized);
      assert.equal(await root.locator('.original').textContent(),'root');
      assert.ok((await root.locator('[data-message]').getAttribute('aria-label')).startsWith(payload));
      await root.locator('[data-message]').press('Enter');
      await page.locator('[data-menu=translated]').click();
      assert.equal(await page.evaluate(()=>window.testClipboard),localized);
      await page.locator('[data-thread="'+id('message',2)+'"]').click();
      const child=page.locator('#m-'+id('message',3));
      assert.equal(await child.locator('.translation').textContent(),'看 雨滴滴');
      assert.equal(await child.locator('.quoteTranslation').textContent(),localized);
      await page.locator('[data-panel=settings]').click();
      const urlBefore=page.url();
      await page.locator('#chineseNicknames').uncheck();
      assert.equal(page.url(),urlBefore);
      assert.equal(await child.locator('.quoteTranslation').textContent(),standard);
      assert.equal(await child.locator('.translation').textContent(),'看 yudidi');
      await page.locator('#panelClose').click();
      await page.locator('#backThread').click();
      await root.locator('[data-message]').press('Enter');
      await page.locator('[data-menu=translated]').click();
      assert.equal(await page.evaluate(()=>window.testClipboard),standard);
      await root.locator('[data-message]').press('Enter');
      await page.locator('[data-menu=save]').click();
      await page.locator('[data-panel=bookmark]').click();
      assert.equal(await page.locator('#panelBody [data-jump="'+id('message',2)+'"] .sub').textContent(),standard);
      await page.locator('[data-panel=search]').click();
      for(const term of ['yudididi','雨滴滴滴']){
        await page.locator('#query').fill(term);
        assert.equal(await page.locator('#results [data-jump="'+id('message',2)+'"] .sub').textContent(),standard);
      }
      await page.reload();
      await waitRevision(page,1);
      assert.equal(await root.locator('.translation').textContent(),standard);
      await page.locator('[data-panel=settings]').click();
      await page.locator('#chineseNicknames').check();
      await page.locator('#panelClose').click();
      assert.equal(await root.locator('.translation').textContent(),localized);
    });
    await execute('reviewed browser export merges prior bookmarks and preserves explicit removals',async()=>{
      await page.locator('[data-panel=bookmark]').click();
      const packet={version:1,dataset,origin:'https://old.example.test',path:'/chat/',legacyIds:['m77','m99'],
        pairs:[['m77','m7']]};
      const select=source=>page.locator('#legacyBookmarkFile').setInputFiles({
        name:'bookmarks.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(source)),
      });
      const imported=page.locator('#panelBody .result [data-jump="'+id('message',7)+'"]').first();
      await select({...packet,dataset:'0'.repeat(32)});
      await page.getByText('無法辨識這個聊天室的舊收藏遷移檔',{exact:true}).waitFor();
      assert.equal(await imported.count(),0);
      await select(packet);
      await imported.waitFor();
      await page.getByText('新增 1 筆收藏，1 筆待核對',{exact:true}).waitFor();
      await page.locator('#panelBody [data-jump="'+id('message',1)+'"]').first().waitFor();
      await page.locator('#panelBody [data-save="'+id('message',7)+'"]').click();
      assert.equal(await imported.count(),0);
      await page.reload();
      await waitRevision(page,1);
      await page.locator('[data-panel=bookmark]').click();
      await select(packet);
      await page.getByText('新增 0 筆收藏，1 筆待核對',{exact:true}).waitFor();
      assert.equal(await imported.count(),0);
      await page.locator('#panelClose').click();
    });
    if(type==='chromium')await execute('mobile touch hold release preserves menu and saves bookmark',async()=>{
      const cdp=await ctx.newCDPSession(page);
      const coords=await page.evaluate(id=>{
        const bubble=document.querySelector('#m-'+id+' [data-message]');
        bubble.scrollIntoView({block:'center',behavior:'instant'});
        const box=bubble.getBoundingClientRect();
        return {x:box.x+box.width/2,y:box.y+box.height/2};
      },id('message',6));
      await page.waitForTimeout(200);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[coords]});
      await page.locator('#menu').waitFor({state:'visible'});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      assert.ok(await page.locator('#menu').isVisible());
      await page.locator('[data-menu=save]').tap();
      await page.locator('[data-panel=bookmark]').click();
      await page.locator('#panelBody [data-jump="'+id('message',6)+'"]').first().waitFor();
      await page.locator('#panelClose').click();
    });
    await execute('wrong key, altered manifest, altered block, missing block, rollback and recovery',async()=>{
      const bad=await ctx.newPage();await bad.goto(url(random(32)));
      await bad.waitForFunction(()=>document.querySelector('#status').textContent.includes('無法驗證'));
      assert.equal(await bad.locator('#stream .msg').count(),0);await bad.close();
      const old=head;const block=await update();const latest=head;
      head=Uint8Array.from(latest);head[head.length-6]^=1;
      await refresh(page);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保留版本 1'));
      head=latest;damaged=block;await refresh(page);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保留版本 1'));
      damaged=null;removed=block;await refresh(page);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保留版本 1'));
      removed=null;await refresh(page);await waitRevision(page,2);
      head=old;await refresh(page);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保留版本 2'));
      head=latest;
    });
    await execute('missing and corrupted IndexedDB block repairs',async()=>{
      for(const action of ['block','corrupt']){
        await cacheOp(page,action);
        const repaired=await ctx.newPage();await repaired.goto(url());await waitRevision(repaired,2);
        const rebuilt=await cacheOp(repaired,'inspect');
        const descriptors=[manifest.checkpoint,...manifest.deltas].flatMap(s=>s.blocks);
        assert.deepEqual(rebuilt.hashes.sort(),descriptors.map(b=>b.hash).sort());
        assert.equal(rebuilt.bytes,head.length+descriptors.reduce((sum,b)=>sum+b.bytes,0));
        assert.equal(rebuilt.digest,await sha(head));
        const valid=await repaired.evaluate(async expected=>new Promise((resolve,reject)=>{
          const open=indexedDB.open('kakao-reader-v2-cipher-cache');
          open.onerror=()=>reject(open.error);
          open.onsuccess=()=>{
            const db=open.result,r=db.transaction('datasets').objectStore('datasets').get(expected.dataset);
            r.onsuccess=async()=>{
              db.close();
              const hashes=await Promise.all([...r.result.blocks.values()].map(async bytes=>
                [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('')));
              resolve(hashes.sort().join()===expected.hashes.join());
            };
          };
        }),{dataset,hashes:rebuilt.hashes});
        assert.ok(valid);await repaired.close();
      }
    });
    await execute('network interruption, recovery and multi-tab update with generation change',async()=>{
      network=false;await refresh(page);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保留版本 2'));
      network=true;await update({switchGeneration:true});
      const tab=await ctx.newPage();
      await Promise.all([tab.goto(url()),refresh(page)]);
      await Promise.all([waitRevision(tab,3),waitRevision(page,3)]);
      assert.equal(await page.locator('#stream .msg').count(),1);await tab.close();
    });
    await execute('close during update then reopen and rebuild cleared storage',async()=>{
      await update();
      let unblock;gate=new Promise(r=>{unblock=r;});
      const closing=await ctx.newPage();const before=received.length;
      await closing.goto(url());
      for(let i=0;i<100&&received.length<=before+1;i++)await new Promise(r=>setTimeout(r,25));
      assert.ok(received.length>before+1);
      await closing.close();unblock();gate=null;
      const opened=await ctx.newPage();await opened.goto(url());await waitRevision(opened,4);
      await cacheOp(opened,'remove');await opened.close();
      const rebuilt=await ctx.newPage();await rebuilt.goto(url());await waitRevision(rebuilt,4);await rebuilt.close();
    });
    await execute('Service Worker and full offline reopen with ciphertext IndexedDB',async()=>{
      await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),null,{timeout:15000});
      const off=await ctx.newPage();
      shellOffline=true;network=false;
      try{
        const response=await off.goto(url().replace('#','&offline=1#'));
        assert.ok(response.fromServiceWorker());
        await waitRevision(off,4);
        assert.ok((await off.locator('#status').innerText()).includes('保留版本'));
      }finally{shellOffline=false;network=true;await off.close();}
    });
    await ctx.close();
    await execute('Service Worker failed install and subsequent version update',async()=>{
      const c=await browser.newContext({ignoreHTTPSErrors:true});
      const p=await c.newPage();
      const localURL=url().replace(shellURL,loopbackURL);
      failInstall=true;await p.goto(localURL);await waitRevision(p,4);
      await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return !r||!r.active;});
      failInstall=false;await p.goto(localURL.replace('#','&retry=1#'));await waitRevision(p,4);
      await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),null,{timeout:15000});
      swVersion='-updated';
      await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update()});
      await p.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
      assert.equal(await p.locator('html').getAttribute('data-qa-build'),null);
      await p.close();
      const newer=await c.newPage();await newer.goto(localURL);await waitRevision(newer,4);
      await newer.waitForFunction(async()=> (await caches.keys()).some(k=>k.endsWith('-updated')));
      assert.equal(await newer.locator('html').getAttribute('data-qa-build'),'-updated');
      await c.close();
    });
    await execute('same-origin static data and CORS denied fails closed',async()=>{
      const c=await browser.newContext({ignoreHTTPSErrors:true});
      const p=await c.newPage();allowCors=false;await p.goto(url());
      await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('無法驗證'));
      sameOrigin=true;
      const separate=await browser.newContext({ignoreHTTPSErrors:true});
      const q=await separate.newPage();await q.goto(url());await waitRevision(q,4);
      await separate.close();await c.close();sameOrigin=false;allowCors=true;
    });
    if(type==='chromium')await execute('actual IndexedDB quota error retains previous release',async()=>{
      const c=await browser.newContext({ignoreHTTPSErrors:true});const p=await c.newPage();
      await p.goto(url());await waitRevision(p,4);
      const cdp=await c.newCDPSession(p);
      await cdp.send('Storage.overrideQuotaForOrigin',{origin:shellURL,quotaSize:1});
      const override=await cdp.send('Storage.getUsageAndQuota',{origin:shellURL});
      assert.equal(override.overrideActive,true);
      // Chromium may reserve room for existing IndexedDB transactions for up to 30 seconds.
      await new Promise(r=>setTimeout(r,31000));
      await update();await refresh(p);
      await p.waitForFunction(()=>!document.querySelector('#status').textContent.includes('正在驗證'));
      assert.ok((await p.locator('#status').innerText()).includes('保留版本 4'));

      await cdp.send('Storage.overrideQuotaForOrigin',{origin:shellURL});
      await refresh(p);await waitRevision(p,5);await c.close();
    });
  }
  if(failures.length)process.exitCode=1;
} finally {
  await browser?.close();
  data.close();shell.close();loopback.close();
  rmSync(tmp,{recursive:true,force:true});
}
