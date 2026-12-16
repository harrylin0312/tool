import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {chmodSync} from 'node:fs';
import {encryptSegment,sealManifest,random,sha} from '../../snapshot-v2/protocol.mjs';
import {sealArrivals} from '../arrivals.mjs';

const kit=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const root=fileURLToPath(new URL('../../',import.meta.url));
const temp=mkdtempSync(join(tmpdir(),'p4b-qa-'));
const site=join(temp,'site');
execFileSync('sh',[join(root,'reader-v2/pack.sh'),site]);
const stagedCount=readdirSync(join(site,'reader-v2/backgrounds')).length;
assert.equal(stagedCount,25);
assert.deepEqual(readFileSync(join(site,'snapshot-v2/protocol.mjs')),readFileSync(join(root,'snapshot-v2/protocol.mjs')));
assert.deepEqual(readdirSync(join(site,'reader-v2')).sort(),['adapter.mjs','appearance.css','appearance.mjs','arrival-chain.mjs','arrivals.mjs','authenticity.mjs','backgrounds','bookmarks.mjs','cache.mjs','controller.mjs','demand-art.mjs','deployment.mjs','history-attachment.mjs','history-loader.mjs','index.html','live-settings.mjs','live-transport.mjs','media-assets.mjs','media-attachment.mjs','media-reference.mjs','media-view.mjs','publication-proof.mjs','reaction-proof.mjs','reader-corgi-180.png','reader-corgi-192.png','reader-corgi-32.png','reading.mjs','release-index.mjs','sw.js','ui.mjs']);
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
  '-addext','subjectAltName=IP:127.0.0.1','-keyout',join(temp,'key'),'-out',join(temp,'cert')],{stdio:'ignore'});
chmodSync(join(temp,'key'),0o600);
const tls={cert:readFileSync(join(temp,'cert')),key:readFileSync(join(temp,'key'))};
function start(handler){
  const server=createServer(tls,handler);
  return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server)));
}
const origin=server=>'https://127.0.0.1:'+server.address().port;
let release,interrupt=false,damage=null,redirect=false,noCors=false,net=0,requests=[];
let offline=false,blockGate=null;
const indexes=new Map();
const indexGates=new Map();
const data=await start(async(req,res)=>{
  const path=new URL(req.url,'https://fixture.invalid').pathname;
  requests.push({url:req.url,origin:req.headers.origin,ref:req.headers.referer});
  if(offline||interrupt){res.destroy();return;}
  if(!noCors)res.setHeader('Access-Control-Allow-Origin','*');
  if(redirect){res.writeHead(302,{Location:'/snapshot/manifest.json?redirected'}).end();return;}
  if(blockGate&&path.includes('/blocks/'))await blockGate;
  const block=path.split('/').at(-1);
  if(path.includes('/events/'))await indexGates.get(block);
  const bytes=path.endsWith('/manifest.json')?release.head:path.includes('/events/')?indexes.get(block):release.blocks.get(block);
  if(!bytes)return res.writeHead(404).end();
  const served=damage===block?Buffer.from(bytes):bytes;
  if(served!==bytes)served[served.length-1]^=1;
  net+=served.length;
  res.end(served);
});
const front=await start((req,res)=>{
  if(offline){res.destroy();return;}
  const path=new URL(req.url,'https://fixture.invalid').pathname;
  if(!/^\/(reader-v2|snapshot-v2)\/[a-zA-Z0-9._/-]*$/.test(path)||path.includes('..'))return res.writeHead(404).end();
  try{
    const file=path.endsWith('/')?path+'index.html':path;
    if(file.endsWith('.mjs')||file.endsWith('.js'))res.setHeader('Content-Type','text/javascript');
    else if(file.endsWith('.css'))res.setHeader('Content-Type','text/css');
    else if(file.endsWith('.png'))res.setHeader('Content-Type','image/png');
    else if(file.endsWith('.webp'))res.setHeader('Content-Type','image/webp');
    else if(file.endsWith('.json'))res.setHeader('Content-Type','application/json');
    else res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end(readFileSync(join(site,file.slice(1))));
  }catch{res.writeHead(404).end();}
});

const dataset=random(16),secret=random(32),generation=random(16);
const id=(k,n)=>k+'_'+n.toString(16).padStart(64,'0');
const legacySource='ab'.repeat(32);
const malicious='<svg onload="window.qaXss=true"><a href="javascript:window.qaXss=true">測試</a></svg>';
writeFileSync(join(site,'reader-v2/deployment.mjs'),`export const DATA_BASE = "${origin(data)}/snapshot/";
export const REVIEWED_AVATARS={};
export const SPECIAL_AUTHOR_IDS={"${dataset}":"${id('author',501)}"};
export const LEGACY_BOOKMARK_SOURCES={"${dataset}":{sourceRef:"${legacySource}",storageKey:"qa-legacy"}};
`);
const ko=['오늘 가족이랑 공원에 다녀왔어요.','저녁에 시간이 되면 같이 이야기해요.','좋아요 ❤️','어제 알려 준 이야기를 다시 읽었어요. ','정말 고마워요. 다음 주에 또 봐요!'];
const zh=['今天和家人一起去了公園。','晚上有空的話一起聊。','好呀 ❤️','我重新讀了你昨天分享的故事。','謝謝你，我們下週見！'];
const epoch=1795651200;
function message(n,count) {
  const m=id('message',n);
  const varied=createHash('sha256').update('p4-b-synthetic-'+n).digest('hex');
  const original=n===1?'唯一舊段 QA '+malicious:
    ko[n%5].repeat(1+(n%13===0?16:n%4))+(n%3===0?' '+varied:'');
  const translation=zh[n%5].repeat(1+n%5)+(n%9===0?' '+varied.slice(0,20):'');
  const author=501+n%16;
  const member=n>2&&n%23===0;
  const parent=n===2?null:n>2&&n%5===0?String(n-1):null;
  return {section:'object',value:{object:{id:m,native_id:String(n),kind:'message',input_version:'1',version:'1',presence:'observed',
    data:{type:'1',scope:member?'2':'1',author:String(author),sent_at:String(epoch+Math.floor(n/3)*163),body:original}},
    reply:parent?{child:m,target_native:parent,preview:'인용 / 引文 '+varied.slice(0,10),evidence:'native'}:null,
    thread_member:member?{message:m,thread_native:'2'}:null,
    translations:n%4===0||n===count?[]:[{message:m,original_version:'1',locale:'zh-Hant',text:translation}]}};
}
async function fixture(count,{mobile=false,compact=false,reading=0}={}){
  const blocks=new Map();
  const store=(h,b)=>blocks.set(h,b);
  const records=Array.from({length:16},(_,n)=>({section:'object',value:{
    object:{id:id('author',501+n),native_id:String(501+n),kind:'author',input_version:'1',version:'1',presence:'observed',
      data:{name:n<2?'同名作者':'합성 작성자 '+(n+1)}},reply:null,thread_member:null,translations:[]}}));
  for(let n=1;n<=count;n++)records.push(message(n,count));
  records.push({section:'legacy',value:{id:id('history',1),version:'1',data:{body:'審核過的早期歷史',author:'歷史來源',
    timestamp:'2026-10-21T02:12:00+00:00',precision:'minute',confidence:'reviewed'}}});
  for(const [legacy_id,n] of [['only',1],['ambiguous',2],['ambiguous',3]])
    records.push({section:'mapping',value:{source_ref:legacySource,legacy_id,object_id:id('message',n)}});
  const batch={schema_version:'2',mode:'snapshot',generation,start:'0',end:'101',replace_legacy_and_mappings:true,records};
  const checkpoint=await encryptSegment(batch,dataset,secret,524288,store);
  let manifest={protocol:1,dataset,generation,revision:'1',end:'101',
    publishedAt:new Date().toISOString(),transitions:[{generation,revision:'1'}],checkpoint,deltas:[]};
  const heads=[await sealManifest(manifest,secret)];
  const versions=[manifest];
  for(let i=1;i<=(reading?2:mobile?1:3);i++){
    const revisions=mobile?[1,2,3].map(offset=>{
      const record=message(count+offset,count);
      record.value.object.data.sent_at=String(epoch+Math.floor(count/3)*163+offset*86400);
      record.value.object.data.body=('UAT-NEW-'+offset+' ').repeat(compact?1:180);
      if(offset===1)record.value.object.data.author='501';
      if(offset===3)record.value.reply={child:record.value.object.id,target_native:String(count+1),preview:'引用第一則',evidence:'native'};
      return record;
    }):[message(count+i,count)];
    if(reading){
      const first=i===1?1:reading+1;
      const last=i===1?reading:reading+1;
      revisions.splice(0,revisions.length);
      for(let j=first;j<=last;j++){
        const record=message(count+j,count);
        record.value.object.data.scope='1';
        record.value.thread_member=null;
        record.value.reply=j===last&&j!==1?{child:record.value.object.id,target_native:String(count+1),preview:'閱讀回歸引用',evidence:'native'}:null;
        record.value.object.data.body='READING-QA-'+j+' 唯一測試記號';
        record.value.object.data.sent_at=String(epoch+count*500+j*120);
        record.value.translations=[];
        if(reading>3&&j===1)record.value.object.data.type='2';
        revisions.push(record);
      }
    }
    if(mobile){
      const edited=message(count-80,count);
      edited.value.object.version='2';
      edited.value.object.input_version='2';
      edited.value.object.data.body='UAT-EDIT '+edited.value.object.data.body.repeat(3);
      edited.value.translations=[{message:edited.value.object.id,original_version:'2',locale:'zh-Hant',text:'更新後翻譯'}];
      const backfill=message(count+4,count);
      backfill.value.object.data.body='UAT-BACKFILL';
      backfill.value.object.data.sent_at=String(epoch+1000);
      const translated=message(count-94,count);
      translated.value.translations=[{message:translated.value.object.id,original_version:'1',locale:'zh-Hant',text:'UAT-TRANSLATION '.repeat(60)}];
      const requoted=message(count-77,count);
      requoted.value.object.version='2';
      requoted.value.reply={child:requoted.value.object.id,target_native:String(count-82),
        preview:'UAT-REVISED-QUOTE',evidence:'native'};
      const nearAnchor=message(count-81,count);
      nearAnchor.value.translations=[{message:nearAnchor.value.object.id,original_version:'1',locale:'zh-Hant',text:'UAT-NEAR-ANCHOR '.repeat(60)}];
      revisions.push(edited,backfill,translated,requoted,nearAnchor);
    }
    const delta=await encryptSegment({...batch,mode:'delta',start:manifest.end,end:String(reading?101+reading+i-1:mobile?110:101+i),
      replace_legacy_and_mappings:false,records:revisions},dataset,secret,524288,store);
    manifest={...manifest,revision:String(i+1),end:delta.end,deltas:[...manifest.deltas,delta]};
    heads.push(await sealManifest(manifest,secret));
    versions.push(manifest);
  }
  return {blocks,heads,versions,head:heads.at(-1),tail:manifest.deltas.at(-1).blocks[0].hash};
}
const url=extra=>origin(front)+'/reader-v2/?dataset='+dataset+(extra?'&qa='+extra:'')+'#'+secret;
const ready=(page,revision=4)=>page.waitForFunction(n=>['已驗證版本 '+n,'離線／保留版本 '+n].includes(document.querySelector('#status')?.textContent),String(revision),{timeout:12000});
const state=(page,s)=>page.waitForFunction(v=>{
  const text=document.querySelector('#status')?.textContent;
  return /^保留版本 \d+$/.test(v)?text==='離線／'+v:text?.includes(v);
},s,{timeout:10000});
const renew=page=>page.evaluate(()=>dispatchEvent(new Event('online')));
const tick=ms=>new Promise(r=>setTimeout(r,ms));
const nows=()=>performance.now();
const cacheRecord=(page,alter)=>page.evaluate(async({dataset,alter})=>new Promise((resolve,reject)=>{
  const op=indexedDB.open('kakao-reader-v2-cipher-cache');
  op.onerror=()=>reject(op.error);
  op.onsuccess=()=>{
    const db=op.result,tx=db.transaction('datasets',alter?'readwrite':'readonly'),store=tx.objectStore('datasets'),get=store.get(dataset);
    let result;
    get.onsuccess=()=>{
      const r=get.result;
      if(alter==='digest-block'){r.digest='0'.repeat(64);r.blocks.clear();store.put(r,dataset);}
      if(alter==='envelope'){r.envelope[0]^=1;store.put(r,dataset);}
      if(alter==='digest'){r.digest='0'.repeat(64);store.put(r,dataset);}
      if(alter==='delete')store.delete(dataset);
      result=r?{digest:r.digest,bytes:r.envelope.length+[...r.blocks.values()].reduce((n,b)=>n+b.length,0)}:null;
    };
    tx.oncomplete=()=>{db.close();resolve(result);};
    tx.onabort=()=>{db.close();reject(tx.error);};
  };
}),{dataset,alter});
const suite=process.argv[2]??'checks';
const type=process.argv[3]??'chromium';
const browser=await kit[type].launch(type==='chromium'?{
  executablePath:process.env.CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--ignore-certificate-errors']
}:{});
const options={ignoreHTTPSErrors:true,viewport:{width:375,height:812},reducedMotion:'reduce'};
const report=(id,status,evidence)=>{
  console.log(JSON.stringify({id,status,evidence}));
  if(status==='FAIL')process.exitCode=1;
};
function aggregate(samples){
  const a=samples.filter(Number.isFinite).sort((x,y)=>x-y);
  if(!a.length)return null;
  const rounded=n=>Math.round(n*100)/100;
  return {n:a.length,median:rounded((a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2),
    p95:rounded(a[Math.ceil(a.length*.95)-1]),max:rounded(a.at(-1))};
}

try{
  if(suite==='stress'){
    release=await fixture(50000);
    const ctx=await browser.newContext(options);
    const page=await ctx.newPage();
    await page.goto(url('stress'));await ready(page,4);
    const initial=await page.locator('#stream [id^="m-"]').count();
    await page.locator('[data-panel=search]').click();
    await page.locator('#query').fill('唯一舊段 QA');
    const t=nows();await page.locator('#results .content').click();
    await page.locator('#m-'+id('message',1)).waitFor();
    const duration=nows()-t;
    let heap=null;
    if(type==='chromium'){
      const cdp=await ctx.newCDPSession(page);
      await cdp.send('Performance.enable');
      heap=(await cdp.send('Performance.getMetrics')).metrics.find(m=>m.name==='JSHeapUsedSize')?.value;
    }
    const dom=await page.locator('#stream').evaluate(e=>e.querySelectorAll('*').length);
    const messages=await page.locator('#stream [id^="m-"]').count();
    assert.ok(messages<=480);
    const pane=page.locator('#stream');
    // Continue across both boundaries, even when the DOM window stops growing.
    let peak=messages,maxDrift=0;
    for(const forward of [true,false]){
      for(let i=0;i<(forward?10:7);i++){
        const edge=forward?'lastElementChild':'firstElementChild';
        const previous=await pane.evaluate((el,edge)=>el[edge].id,edge);
        const mark=await pane.evaluate((el,forward)=>{
          el.scrollTop=forward?el.scrollHeight:0;
          const paneTop=el.getBoundingClientRect().top;
          const row=[...el.querySelectorAll('[id^="m-"]')].find(node=>node.getBoundingClientRect().bottom>paneTop);
          return {id:row.id,top:row.getBoundingClientRect().top-paneTop};
        },forward);
        await page.waitForFunction(({edge,previous})=>document.querySelector('#stream')[edge].id!==previous,
          {edge,previous});
        peak=Math.max(peak,await pane.locator('[id^="m-"]').count());
        const after=await pane.evaluate((el,id)=>document.getElementById(id).getBoundingClientRect().top-
          el.getBoundingClientRect().top,mark.id);
        maxDrift=Math.max(maxDrift,Math.abs(mark.top-after));
      }
    }
    assert.ok(peak<=720);
    assert.ok(maxDrift<=2);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('#latest').click();
    const lastId='m-'+id('message',50003);
    await page.waitForFunction(id=>{
      const pane=document.querySelector('#stream'),last=document.getElementById(id);
      return last&&last.getBoundingClientRect().bottom<=pane.getBoundingClientRect().bottom&&
        pane.scrollHeight-pane.scrollTop-pane.clientHeight<=1;
    },lastId);
    await page.locator('#latest').waitFor({state:'hidden'});
    report('STRESS','PASS',{initial,messages,peak,maxDrift,dom,duration,heap});
    await ctx.close();
  }else if(suite==='reading'){
    const {runReading}=await import('./reading-browser.mjs');
    await runReading({browser,options,type,fixture,url,ready,renew,id,dataset,secret,indexes,report,
      setRelease:value=>{release=value;},setBlockGate:value=>{blockGate=value;}});
  }else if(suite==='mobile-uat'){
    const {runMobileUat}=await import('./mobile-uat-browser.mjs');
    await runMobileUat({browser,options,type,fixture,url,ready,state,renew,id,dataset,secret,indexes,report,requests,
      setRelease:value=>{release=value;},setInterrupted:value=>{interrupt=value;},
      setBlockGate:value=>{blockGate=value;},setOffline:value=>{offline=value;}});
  }else if(suite==='targeted'){
    const {runTargeted}=await import('./targeted-browser.mjs');
    await runTargeted({browser,options,type,fixture,url,ready,state,renew,tick,id,dataset,secret,generation,
      indexes,indexGates,report,frontOrigin:origin(front),setRelease:value=>{release=value;},
      setInterrupted:value=>{interrupt=value;},setBlockGate:value=>{blockGate=value;}});
  }else if(suite==='perf'){
    const system=await browser.newBrowserCDPSession();
    async function rss(){
      const p=(await system.send('SystemInfo.getProcessInfo')).processInfo.map(x=>x.id);
      return execFileSync('ps',['-o','rss=','-p',p.join(',')],{encoding:'utf8'}).trim().split(/\s+/).reduce((sum,v)=>sum+Number(v),0)*1024;
    }
    for(const count of [239,240,241,750,2000,10000,50000]){
      release=await fixture(count);
      const groups={cold:[],warm:[],offline:[]};
      const scroll=[],step=[],increment=[],search=[];
      for(let sample=0;sample<10;sample++){
        const ctx=await browser.newContext(options);
        try{
          release.head=release.heads[2];
          for(const mode of Object.keys(groups)){
            offline=mode==='offline';
            const page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
            await cdp.send('Performance.enable');
            let alive=true,busy=false;
            const heapSamples=[];
            const browserRss=[await rss()];
            async function heap(){
              const used=(await cdp.send('Performance.getMetrics')).metrics.find(m=>m.name==='JSHeapUsedSize');
              if(used)heapSamples.push(used.value);
            }
            const interval=setInterval(async()=>{if(alive&&!busy){
              busy=true;try{await heap()}catch{}finally{busy=false}
            }},20);
            const before=net,t=nows();
            const response=await page.goto(url(mode+sample));await ready(page,mode==='offline'?4:3);
            const elapsed=nows()-t;
            if(mode==='offline')assert.ok(response.fromServiceWorker());
            if(mode==='cold')await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),null,{timeout:12000});
            alive=false;clearInterval(interval);
            await heap();browserRss.push(await rss());
            const timing=await page.evaluate(()=>({
              render:performance.getEntriesByName('reader-render')[0].duration,
              verify:(performance.getEntriesByName('reader-verify').at(-1)?.duration??0)+
                (performance.getEntriesByName('reader-cache-verify').at(-1)?.duration??0),
              dom:document.querySelector('#stream').childElementCount}));
            const {render,verify,dom}=timing;
            groups[mode].push({elapsed,render,verify,dom,heap:Math.max(...heapSamples),rss:Math.max(...browserRss),
              network:net-before,cache:(await cacheRecord(page)).bytes,
              storage:(await page.evaluate(()=>navigator.storage.estimate())).usage});
            if(mode==='warm'){
              const start=nows();
              for(let i=0;i<8;i++) await page.locator('#stream').evaluate(el=>el.scrollBy(0,-600));
              await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
              scroll.push(nows()-start);
              const pane=page.locator('#stream');
              const countBefore=await pane.locator('[id^="m-"]').count();
              if(countBefore===240){
                const measured=nows();
                await pane.evaluate(el=>el.scrollTop=0);
                if(count>241){
                  await page.waitForFunction(n=>document.querySelectorAll('#stream [id^="m-"]').length>n,countBefore);
                  step.push(nows()-measured);
                }
              }
              const tSearch=nows();
              await page.locator('[data-panel=search]').click();
              const target=id('message',Math.max(1,count-400));
              await page.locator('#query').fill(count<500?'唯一舊段 QA':ko[Math.max(1,count-400)%5].trim());
              // Search covers the full model. The generated older row is used when it is on the first results page.
              const result=page.locator('#results [data-jump="'+target+'"].content');
              if(await result.count())await result.click();else await page.locator('#results .content').first().click();
              search.push(nows()-tSearch);
              release.head=release.heads[3];
              const tIncrement=nows();
              await renew(page);await ready(page,4);
              increment.push(nows()-tIncrement);
            }
            await page.close();
          }
        }finally{offline=false;await ctx.close();}
      }
      const summary=Object.fromEntries(Object.entries(groups).map(([mode,rows])=>[mode,
        Object.fromEntries(Object.keys(rows[0]).map(k=>[k,aggregate(rows.map(r=>r[k]))]))]));
      console.log(JSON.stringify({count,summary,scroll:aggregate(scroll),prepend:aggregate(step),increment:aggregate(increment),search:aggregate(search)}));
    }
  }else{
    release=await fixture(750);
    const ctx=await browser.newContext(options);
    ctx.setDefaultTimeout(12000);
    await ctx.addInitScript(()=>localStorage.setItem('qa-legacy','["only","ambiguous"]'));
    const page=await ctx.newPage();
    await page.goto(url('primary'));await ready(page);
    await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    assert.ok(requests.some(r=>r.origin===origin(front))&&requests.every(r=>!r.ref&&!r.url.includes(secret)));
    assert.equal(await page.evaluate(()=>location.hash),'#'+secret);
    report('PACK-CORS','PASS',{frontend:origin(front)!==origin(data),assets:stagedCount});
    await page.locator('[data-panel=bookmark]').click();

    assert.equal(await page.locator('#panelBody .content').count(),1);
    await page.locator('#panelBody .content').click();
    assert.equal(await page.locator('#m-'+id('message',1)).count(),1);
    assert.equal(await page.locator('#stream svg[onload]').count(),0);
    assert.equal(await page.evaluate(()=>window.qaXss??false),false);
    report('IDENTITY-XSS','PASS','ambiguity rejected; authenticated markup is plain text');
    await page.locator('[data-panel=bookmark]').click();
    await page.locator('[data-tab=yudi]').click();
    // Authors 501 and 502 share a display name, but only 501 may populate the configured tab.
    const identity=await page.locator('#panelBody .content').evaluateAll(nodes=>nodes.map(n=>n.dataset.jump));
    assert.ok(identity.length&&identity.every(s=>Number(BigInt('0x'+s.split('_')[1])%16n)===0));
    assert.equal(await page.locator('#panelBody [data-save]').count(),0);
    const ordinary=id('message',1);
    const color=await page.locator('#m-'+ordinary+' .avatar').first().evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.notEqual(color,'rgb(119, 119, 119)');
    const [r,g,b]=color.match(/\d+/g).map(value=>{
      const c=Number(value)/255;
      return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
    });
    assert.ok(1.05/(0.2126*r+0.7152*g+0.0722*b+0.05)>=4.5);
    await page.locator('[data-tab=manual]').click();
    assert.equal(await page.locator('#panelBody .result .avatar').first().evaluate(el=>getComputedStyle(el).backgroundColor),color);
    await page.locator('[data-panel=search]').click();
    await page.locator('#query').fill('唯一舊段 QA');
    assert.equal(await page.locator('#results .result .avatar').first().evaluate(el=>getComputedStyle(el).backgroundColor),color);
    await page.reload();await ready(page);
    assert.equal(await page.locator('#m-'+ordinary+' .avatar').first().evaluate(el=>getComputedStyle(el).backgroundColor),color);
    await page.locator('[data-panel=bookmark]').click();
    await page.locator('[data-tab=yudi]').click();
    assert.ok(await page.locator('#panelBody .avatar img').count());
    report('STABLE-AUTHOR','PASS','同名作者分流、圖片保留、一般頭像跨聊天室、搜尋、收藏與重整一致');
    await page.locator('#panelClose').click();
    await page.locator('[data-panel=search]').click();
    await page.locator('#query').fill('唯一舊段 QA');
    await page.locator('#results .content').click();
    const anchor=page.locator('#m-'+id('message',1));
    assert.ok(await anchor.isVisible());
    const before=(await anchor.boundingBox()).y;
    const rootColor=await page.locator('#m-'+id('message',2)+' .avatar').first().evaluate(el=>getComputedStyle(el).backgroundColor);
    await page.locator('[data-thread="'+id('message',2)+'"]').click();
    await page.locator('#m-'+id('message',23)).waitFor();
    assert.equal(await page.locator('#thread-root .avatar').first().evaluate(el=>getComputedStyle(el).backgroundColor),rootColor);
    await page.locator('#backThread').click();
    assert.ok(Math.abs((await anchor.boundingBox()).y-before)<=2);
    report('THREAD-BACK','PASS','跨段搜尋、Threads 返回保留錨點在 2px 內');
    const day=await anchor.getAttribute('id');
    await page.locator('[data-panel=calendar]').click();
    const calendarDay=await page.locator('#day').inputValue();
    assert.ok(calendarDay);
    const found=await page.evaluate(({day,calendarDay})=>{
      const el=document.getElementById(day);
      return el&&Array.from(document.querySelectorAll('.day')).some(x=>x.textContent.includes(calendarDay.replaceAll('-',' / ')));
    },{day,calendarDay});
    // Use the date on the oldest loaded segment, even if the initial calendar opens to the newest month.
    const oldDate=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Taipei'}).format(new Date(epoch*1000));
    await page.locator('#day').fill(oldDate);
    await page.locator('#datego').click();
    assert.ok(await anchor.isVisible());
    report('CALENDAR','PASS',{calendarDay,initialCalendarDayInSegment:Boolean(found)});
    await page.locator('[data-panel=settings]').click();
    assert.equal(await page.locator('.preset-grid > :first-child').getAttribute('id'),'custombg');
    await page.locator('[data-preset="bg-12"]').click();
    assert.match(await page.locator('#wall').evaluate(e=>e.style.backgroundImage),/bg-12\.webp/);
    await page.locator('#blur').fill('7');
    assert.equal(await page.locator('#wall').evaluate(e=>e.style.filter),'blur(7px)');
    await page.locator('#panelClose').click();
    report('BACKGROUND','PASS','自訂第一格、預設套用、模糊滑桿');
    if(type==='chromium'){
      await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin:origin(front)});
      await anchor.locator('[data-message]').press('Enter');
      await page.locator('[data-menu="both"]').click();
      const copied=await page.evaluate(()=>navigator.clipboard.readText());
      assert.ok(copied.startsWith('唯一舊段 QA')&&copied.includes('晚上有空的話'));
      report('CLIPBOARD','PASS','以真實剪貼簿讀回原文及譯文');
    }
    const late=await browser.newContext(options);
    const moving=await late.newPage();
    release.head=release.heads[2];
    await moving.goto(url('moving'));await ready(moving,3);
    await moving.locator('[data-panel=search]').click();
    await moving.locator('#query').fill('唯一舊段 QA');
    await moving.locator('#results .content').click();
    const tracked=moving.locator('#m-'+id('message',1));
    const y=(await tracked.boundingBox()).y;
    release.head=release.heads[3];
    await renew(moving);await ready(moving,4);
    const drift=Math.abs((await tracked.boundingBox()).y-y);
    assert.ok(drift<=2);
    assert.equal(await moving.locator('#latest span').count(),0);
    report('LIVE-ANCHOR','PASS',{drift,observedNewCountLabel:false});
    await late.close();
    const scrolling=await ctx.newPage();
    await scrolling.goto(url('continuous'));await ready(scrolling);
    const firstTail=scrolling.locator('#stream [id^="m-"]').first();
    const firstId=await firstTail.getAttribute('id');
    const stable=scrolling.locator('#'+firstId);
    const expected=await stable.evaluate(node=>{
      document.querySelector('#stream').scrollTop=40;
      window.qaStable=node;
      return node.getBoundingClientRect().top;
    });
    await scrolling.waitForFunction(id=>document.querySelector('#stream [id^="m-"]')?.id!==id,firstId);
    assert.ok(await stable.evaluate(node=>node===window.qaStable));
    assert.ok(Math.abs((await stable.boundingBox()).y-expected)<=2);
    await scrolling.locator('#stream').evaluate(el=>el.scrollTop=el.scrollHeight);
    await scrolling.locator('#latest').waitFor({state:'hidden'});
    assert.equal(await scrolling.locator('[data-stream-page]').count(),0);
    const keyboardPane=scrolling.locator('#stream');
    const bottomTop=await keyboardPane.evaluate(e=>e.scrollTop);
    await keyboardPane.focus();await keyboardPane.press('PageUp');
    await scrolling.waitForFunction(y=>document.querySelector('#stream').scrollTop<y-10,bottomTop);
    const priorRows=await keyboardPane.locator('[id^="m-"]').count();
    await scrolling.bringToFront();
    await keyboardPane.evaluate(e=>e.scrollTop=260);
    await scrolling.mouse.move(170,240);await scrolling.mouse.wheel(0,-800);
    await scrolling.waitForFunction(n=>document.querySelectorAll('#stream [id^="m-"]').length>n,priorRows);
    await tick(450);
    await keyboardPane.evaluate(e=>e.scrollTop=e.scrollHeight-e.clientHeight-260);
    await tick(150);
    for(let turn=0;turn<4&&!await scrolling.locator('#latest').isHidden();turn++){
      await scrolling.mouse.wheel(0,800);
      await tick(175);
    }
    await scrolling.locator('#latest').waitFor({state:'hidden'});
    report('CONTINUOUS-SCROLL','PASS','自動追加、DOM 與像素錨點保留、可自然捲回底部');
    await scrolling.close();
    redirect=true;await renew(page);await state(page,'保留版本 4');redirect=false;
    noCors=true;await renew(page);await state(page,'保留版本 4');noCors=false;
    damage=release.tail;
    // A fresh context must not display an authenticated Manifest whose block is invalid.
    const cold=await browser.newContext(options);
    const wrong=await cold.newPage();await wrong.goto(url('badblock'));await state(wrong,'無法驗證');
    assert.equal(await wrong.locator('#stream .msg').count(),0);damage=null;
    await cold.close();
    const newest=release.head;
    release.head=release.heads[0];await renew(page);await state(page,'保留版本 4');release.head=newest;
    report('REDIRECT-CORS-GCM-REPLAY','PASS','拒絕重新導向、跨域無 CORS、新會話損毀密文，以及已驗證版本回放');
    await cacheRecord(page,'digest');
    release.head=release.heads[0];
    const repairers=await Promise.all([ctx.newPage(),ctx.newPage()]);
    await Promise.all(repairers.map((p,i)=>p.goto(url('digest'+i)).then(()=>state(p,'保留版本 4'))));
    assert.equal((await cacheRecord(repairers[0])).digest,await sha(newest));
    release.head=newest;
    await cacheRecord(page,'envelope');
    const corrupt=await ctx.newPage();await corrupt.goto(url('bad-envelope'));
    await state(corrupt,'點此恢復');
    assert.equal(await corrupt.locator('#stream .msg').count(),0);
    corrupt.once('dialog',d=>d.dismiss());
    await corrupt.locator('#status').click();
    await state(corrupt,'點此恢復');
    corrupt.once('dialog',d=>d.accept());
    await corrupt.locator('#status').click();await ready(corrupt);
    await Promise.all([...repairers,corrupt].map(p=>p.close()));
    await cacheRecord(page,'digest-block');
    let releaseGate;
    blockGate=new Promise(resolve=>{releaseGate=resolve;});
    const halted=await ctx.newPage(),beforeHalt=requests.length;
    await halted.goto(url('repair-close'));
    for(let i=0;i<120&&!requests.slice(beforeHalt).some(r=>r.url.includes('/blocks/'));i++)await tick(30);
    assert.ok(requests.slice(beforeHalt).some(r=>r.url.includes('/blocks/')));
    await halted.close();
    releaseGate();blockGate=null;
    const refilled=await ctx.newPage();await refilled.goto(url('repair-network'));await ready(refilled);
    assert.equal((await cacheRecord(refilled)).digest,await sha(newest));await refilled.close();
    report('CACHE-METADATA-RECOVERY','PASS','舊遠端未降低水位，多分頁原子修復，封套損毀需明確確認');
    const racing=await browser.newContext(options);
    release.head=release.heads[1];
    const tabs=await Promise.all(Array.from({length:3},()=>racing.newPage()));
    await Promise.all(tabs.map((tab,n)=>tab.goto(url('race'+n)).then(()=>ready(tab,2))));
    release.head=release.heads[3];
    await Promise.all(tabs.map(renew));
    await Promise.all(tabs.map(tab=>ready(tab,4)));
    const digest=await sha(release.head);
    assert.equal((await cacheRecord(tabs[0])).digest,digest);
    release.head=release.heads[2];
    const reopened=await racing.newPage();await reopened.goto(url('replay-separate-tab'));
    await state(reopened,'保留版本 4');
    assert.equal((await cacheRecord(reopened)).digest,digest);
    assert.ok(!(await reopened.evaluate(()=>JSON.stringify(localStorage))).includes(secret));
    release.head=release.heads[3];
    await racing.close();
    report('MULTI-TAB-ATOMIC','PASS','三個分頁並行提交後 IDB 保持同一封套摘要，重開分頁拒絕回退');
    const arriving=await browser.newContext(options);
    const arrivalPage=await arriving.newPage();
    release.head=release.heads[0];
    await arrivalPage.goto(url('arrivals'));await ready(arrivalPage,1);
    await arrivalPage.locator('[data-panel=search]').click();
    await arrivalPage.locator('#query').fill('唯一舊段 QA');
    await arrivalPage.locator('#results .content').click();
    release.head=release.heads[3];
    const digestForIndex=await sha(release.head),context={dataset,digest:digestForIndex,manifest:release.versions.at(-1)};
    const encrypted=await sealArrivals(context,secret,{version:1,start:'101',
      events:[['102',id('message',751)],['104',id('message',753)]]});
    const invalid=Uint8Array.from(encrypted);invalid[invalid.length-1]^=1;
    indexes.set(digestForIndex+'.bin',invalid);
    const receivedInvalid=arrivalPage.waitForResponse(r=>r.url().endsWith('/'+digestForIndex+'.bin'));
    await renew(arrivalPage);await ready(arrivalPage,4);
    await receivedInvalid;
    assert.equal(await arrivalPage.locator('#latest span').count(),0);
    indexes.set(digestForIndex+'.bin',encrypted);
    const badge=arrivalPage.locator('#latest span').getByText('2 則新訊息',{exact:true});
    for(let attempt=0;attempt<8&&!await badge.isVisible();attempt++){
      // Retry the optional index once the previous validation settles.
      await tick(175);
      await renew(arrivalPage);
    }
    await badge.waitFor({timeout:5000});
    await renew(arrivalPage);await ready(arrivalPage,4);
    assert.equal(await arrivalPage.locator('#latest span').innerText(),'2 則新訊息');
    await arrivalPage.locator('#latest').click();
    await arrivalPage.locator('#latest').waitFor({state:'hidden'});
    await arriving.close();
    report('ARRIVALS','PASS','實際瀏覽器跳版、索引竄改不報數、晚到後只累加一次，回底清除');
    // Record runtime scheduling with real network; only accelerate the browser clock.
    if(type==='chromium'){
      const timed=await ctx.newPage();
      timed.setDefaultTimeout(8000);
      await timed.clock.install();
      await timed.goto(url('timer'));await ready(timed);
      interrupt=true;
      let logical=0;
      timed.on('request',r=>{if(r.url().endsWith('/snapshot/manifest.json'))logical++});
      const start=logical;
      await timed.evaluate(()=>{for(let i=0;i<12;i++)dispatchEvent(new Event('online'));});
      await state(timed,'保留版本');
      assert.equal(logical-start,1);
      for(const lapse of [120000,240000,480000,900000]){
        await timed.clock.fastForward(lapse);await tick(180);await state(timed,'保留版本');
      }
      const after=logical;
      await timed.clock.fastForward(1800000);await tick(150);
      assert.equal(after-start,5);assert.equal(logical,after);
      interrupt=false;await renew(timed);await ready(timed);
      report('AUTO-RETRY','PASS','12 個通知合併成一請求，5 次失敗停止，online 恢復');
      await timed.close();
      const limited=await ctx.newPage();await limited.goto(url('quota-repair'));await ready(limited);
      await cacheRecord(limited,'digest');
      const cdp=await ctx.newCDPSession(limited);
      await cdp.send('Storage.overrideQuotaForOrigin',{origin:origin(front),quotaSize:1});
      assert.equal((await cdp.send('Storage.getUsageAndQuota',{origin:origin(front)})).overrideActive,true);
      await tick(31000);
      await renew(limited);await state(limited,'保留版本 4');
      assert.equal((await cacheRecord(limited)).digest,'0'.repeat(64));
      await cdp.send('Storage.overrideQuotaForOrigin',{origin:origin(front)});
      await renew(limited);await limited.waitForFunction(()=>document.querySelector('#status').textContent==='已驗證版本 4');
      assert.equal((await cacheRecord(limited)).digest,await sha(newest));
      report('REPAIR-QUOTA','PASS','真實配額拒絕不清除舊資料，恢復配額後完成 CAS');
      await limited.close();
    }
    await ctx.close();
  }
}finally{
  await browser.close();data.close();front.close();rmSync(temp,{recursive:true,force:true});
}
