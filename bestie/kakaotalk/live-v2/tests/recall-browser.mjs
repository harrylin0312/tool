import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { get } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';

const [product]=process.argv.slice(2);
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE);
const dir=mkdtempSync(join(tmpdir(),'reader-recall-fixture-'));
const state=join(dir,'state'), repo=join(dir,'repo.sqlite'), witness=join(dir,'witness');
const env={...process.env,PYTHONDONTWRITEBYTECODE:'1'};
const listener=createServer();
await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));
const port=listener.address().port;
await new Promise(resolve=>listener.close(resolve));
const engine=process.env.BROWSER_ENGINE==='webkit'?webkit:chromium;
const browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROME}:{});
let server;
try {
    const ids=JSON.parse(execFileSync('python3',['-B','-c',`
import sys,json
sys.path.insert(0,sys.argv[1]+'/native-v2')
from core.repository import Repository
from core.model import object_id
with Repository(sys.argv[2], initialize=True, witness=sys.argv[3]) as repo:
 with repo.transaction(write=True):
  def put(kind,row): repo.put('10',kind,row,'fixture',False)
  put('author',{'id':'42','name':'Tester'})
  put('message',{'id':'9007199254740993','body':'fixture recalled secret','type':1,'scope':1,'author':'42','sent_at':1795840000})
  put('message',{'id':'9007199254740994','body':'fixture child','type':1,'scope':3,'author':'42','sent_at':1795840001,
                 'thread':'9007199254740993','reply_target':'9007199254740993','reply_preview':'fixture quote secret'})
  put('message',{'id':'9007199254740995','body':'{"feedType":14,"logId":9007199254740993,"hidden":true}',
                 'type':0,'status':5,'scope':1,'sent_at':1795840002})
  put('thread',{'id':'9007199254740993','count':1,'last':'9007199254740994'})
  def ref(path): return "https://talk.kakaocdn.net/"+path+"?credential=synthetic&expires=1900000000&signature=synthetic"
  put('message',{'id':'9007199254740996','body':'','type':2,'scope':1,'author':'42','sent_at':1795840003,
                 'attachment':json.dumps({'thumbnailUrl':ref('test-thumb'),'thumbnailWidth':640,'thumbnailHeight':480,'url':ref('test-original')})})
  put('message',{'id':'9007199254740998','body':'','type':3,'scope':1,'author':'42','sent_at':1795840003,
                 'attachment':json.dumps({'url':ref('test-video'),'d':15})})
 root=object_id('10','message','9007199254740993')
 repo.translate(root,'zh-Hant',1,'fixture translated secret')
 print(json.dumps({'root':root,'child':object_id('10','message','9007199254740994'),'media':object_id('10','message','9007199254740996'),'video':object_id('10','message','9007199254740998')}))
`,product,repo,witness],{env,encoding:'utf8'}));
    const plan=join(dir,'plan.json');
    writeFileSync(plan,JSON.stringify({repo,witness,port,readerOrigin:'https://127.0.0.1:'+port}),{mode:0o600});
    const manage=(op,...args)=>execFileSync('node',[join(product,'live-v2/manage.mjs'),op,state,...args],
        {encoding:'utf8',env,stdio:['ignore','pipe','pipe']}).trim();
    manage('init',plan);
    for(const [name,patch] of [['publisher/config.json',{p5Proof:true}],['settings.json',{mediaReferences:true,managedMediaPolicy:true,mediaPreviewMetadata:true}]]){
      const file=join(state,name);
      writeFileSync(file,JSON.stringify({...JSON.parse(readFileSync(file)),...patch}));
    }
    const {dataset}=JSON.parse(readFileSync(join(state,'publisher/config.json')));
    writeFileSync(join(state,'media-approved.json'),JSON.stringify({dataset,ids:[ids.media,ids.video]}),{mode:0o600});
    manage('once');
    server=spawn('python3',['-B',join(product,'live-v2/worker.py'),'serve',state],{env,stdio:['ignore','pipe','ignore']});
    let running=false;
    server.stdout.on('data',chunk=>{if(chunk.toString().includes('"stage":"listening"'))running=true;});
    for(let i=0;!running;i++){
        if(i===120||server.exitCode!==null)throw Error('Synthetic service unavailable');
        await delay(50);
    }
    const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},httpCredentials:{
        origin:'https://127.0.0.1:'+port,username:'reader',password:readFileSync(join(state,'access.key'),'utf8').trim(),
    }});
    const cdn=[];
    const videoFile=join(dir,'synthetic.mp4');
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=96x64:rate=12',
      '-t','15','-c:v','libx264','-movflags','+faststart',videoFile]);
    const movie=readFileSync(videoFile);
    const syntheticOrigin='https://reader.example';
    const localOrigin='https://127.0.0.1:'+port;
    const localResponse=path=>new Promise((resolve,reject)=>{
      const req=get(localOrigin+path,{rejectUnauthorized:false,headers:{Authorization:'Basic '+Buffer.from(
        'reader:'+readFileSync(join(state,'access.key'),'utf8').trim()).toString('base64')}},res=>{
        const chunks=[];
        res.on('data',chunk=>chunks.push(chunk));
        res.on('end',()=>resolve({status:res.statusCode,headers:{'content-type':res.headers['content-type']??'text/plain'},
          body:Buffer.concat(chunks)}));
      });
      req.on('error',reject);
    });
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.protocol==='blob:')return route.continue();

      if(engine===webkit&&url.origin===syntheticOrigin){
        if(url.pathname.endsWith('/versions'))return route.fulfill({status:404});
        return route.fulfill(await localResponse(url.pathname));
      }
      if(url.origin!=='https://talk.kakaocdn.net')return route.continue();
      assert.equal(route.request().headers().referer,undefined);
      cdn.push(new URL(route.request().url()).pathname);
      if(url.pathname==='/test-video'){
        const range=/^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range??'');
        if(!range)return route.fulfill({contentType:'video/mp4',body:movie,headers:{'accept-ranges':'bytes'}});
        const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),movie.length-1):movie.length-1;
        return route.fulfill({status:206,contentType:'video/mp4',body:movie.subarray(start,end+1),
          headers:{'accept-ranges':'bytes','content-range':'bytes '+start+'-'+end+'/'+movie.length}});
      }
      const fixture=new Uint8Array(32*32*3).fill(127);
      const body=execFileSync('ffmpeg',['-v','error','-f','rawvideo','-pixel_format','rgb24','-video_size','32x32',
        '-i','pipe:0','-frames:v','1','-f','image2pipe','-vcodec','png','pipe:1'],{input:fixture});
      await route.fulfill({contentType:'image/png',body});
    });
    const page=await context.newPage();
    await page.goto(engine===webkit?manage('url').replace(localOrigin,syntheticOrigin):manage('url'),{waitUntil:'domcontentloaded'});
    const article=id=>page.locator(`article[id="m-${id}"]`);
    await article(ids.root).waitFor();
    await article(ids.media).getByRole('button',{name:'開啟圖片 1'}).waitFor({timeout:8000});
    assert.equal(cdn.includes('/test-original'),false);
    assert.equal(cdn.includes('/test-video'),false);
    assert.equal(await article(ids.video).locator('.mediaDuration').textContent(),'0:15');
    const mediaTile=article(ids.media).getByRole('button',{name:'開啟圖片 1'});
    await mediaTile.click({button:'right'});
    await page.getByRole('menuitem',{name:'加入書籤'}).waitFor();
    await page.locator('#shade').dispatchEvent('click');

    await article(ids.video).getByRole('button',{name:'播放影片'}).click();
    const video=await article(ids.video).locator('video').elementHandle();
    await page.waitForFunction(el=>el.currentTime>0.25,video,{timeout:8000});
    const beforeTime=await video.evaluate(el=>el.currentTime);
    await article(ids.media).getByRole('button',{name:'開啟圖片 1'}).click();
    await page.waitForFunction(()=>document.querySelector('dialog[open] img')?.naturalWidth>0,{},{timeout:7000})
      .catch(error=>{console.log(engine.name(),cdn);throw error;});
    assert.ok(cdn.includes('/test-thumb')&&cdn.includes('/test-original'));
    const before=readFileSync(join(state,'live-head.json'));
    const item=await page.locator('dialog[open] img').elementHandle();
    execFileSync('python3',['-B','-c',`
import sys
sys.path.insert(0,sys.argv[1]+'/native-v2')
from core.repository import Repository
with Repository(sys.argv[2],witness=sys.argv[3]) as repo:
 with repo.transaction(write=True):
  repo.put('10','message',{'id':'9007199254740997','body':'next signed revision','type':1,'author':'42','scope':1,'sent_at':1795840004},'fixture',False)
`,product,repo,witness],{env});
    for(let attempt=0;readFileSync(join(state,'live-head.json')).equals(before);attempt++){
      assert.ok(attempt<50,'Live did not publish the next trusted fixture revision');
      await delay(100);
    }
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.getByText('next signed revision',{exact:true}).waitFor({state:'attached',timeout:10000});
    assert.equal(await item.evaluate(image=>image===document.querySelector('dialog[open] img')),true);
    assert.equal(cdn.filter(path=>path==='/test-original').length,1);
    assert.ok(await video.evaluate((el,time)=>el.isConnected&&!el.paused&&el.currentTime>=time,beforeTime));
    await page.getByRole('button',{name:'關閉'}).click();
    const policy=join(state,'media-approved.json'),nextPolicy=policy+'.next';
    writeFileSync(nextPolicy,JSON.stringify({dataset,ids:[ids.media,ids.video],exclude:[ids.video]}),{mode:0o600});
    const beforeRevoke=readFileSync(join(state,'live-head.json'));
    renameSync(nextPolicy,policy);
    for(let attempt=0;readFileSync(join(state,'live-head.json')).equals(beforeRevoke);attempt++){
        assert.ok(attempt<50,'Policy alone did not publish the next trusted fixture revision');
        await delay(100);
    }
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await article(ids.video).locator('video').waitFor({state:'detached',timeout:10000});
    await article(ids.media).getByRole('button',{name:'開啟圖片 1'}).waitFor();
    assert.equal(await video.evaluate(el=>el.paused&&!el.hasAttribute('src')),true);
    assert.equal(await article(ids.root).locator('.original').textContent(),'這則訊息已收回');
    assert.equal(await article(ids.root).locator('.translation').count(),0);
    assert.equal(await article(ids.child).locator('.quoteOriginal').textContent(),'這則訊息已收回');
    assert.equal(await article(ids.child).locator('.quoteTranslation').count(),0);
    await page.locator('[data-panel="search"]').click();
    for(const hidden of ['fixture recalled secret','fixture translated secret','fixture quote secret']){
        await page.locator('#query').fill(hidden);
        await page.getByText('沒有符合的訊息',{exact:true}).waitFor();
    }
    await page.locator('[data-panel="search"]').click();
    await article(ids.root).locator('[data-thread]').click();
    await article(ids.child).locator('.quoteOriginal').waitFor();
    assert.equal(await article(ids.child).locator('.quoteOriginal').textContent(),'這則訊息已收回');
    console.log(JSON.stringify({fixture:true,originalHidden:true,translationHidden:true,
        quoteHidden:true,searchHidden:true,threadNavigable:true,stableId:true,mediaContinuity:true,policyOnlyRevocation:true}));
} finally {
    await browser.close();
    if(server&&server.exitCode===null&&server.signalCode===null){
        const stop=once(server,'exit');server.kill();await stop;
    }
    rmSync(dir,{recursive:true,force:true});
}
