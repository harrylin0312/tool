import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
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
                 'attachment':json.dumps({'thumbnailUrl':ref('test-thumb'),'url':ref('test-original')})})
 root=object_id('10','message','9007199254740993')
 repo.translate(root,'zh-Hant',1,'fixture translated secret')
 print(json.dumps({'root':root,'child':object_id('10','message','9007199254740994'),'media':object_id('10','message','9007199254740996')}))
`,product,repo,witness],{env,encoding:'utf8'}));
    const plan=join(dir,'plan.json');
    writeFileSync(plan,JSON.stringify({repo,witness,port,readerOrigin:'https://127.0.0.1:'+port}),{mode:0o600});
    const manage=(op,...args)=>execFileSync('node',[join(product,'live-v2/manage.mjs'),op,state,...args],
        {encoding:'utf8',env,stdio:['ignore','pipe','pipe']}).trim();
    manage('init',plan);
    for(const [name,patch] of [['publisher/config.json',{p5Proof:true}],['settings.json',{mediaReferences:true}]]){
      const file=join(state,name);
      writeFileSync(file,JSON.stringify({...JSON.parse(readFileSync(file)),...patch}));
    }
    const {dataset}=JSON.parse(readFileSync(join(state,'publisher/config.json')));
    writeFileSync(join(state,'media-approved.json'),JSON.stringify({dataset,ids:[ids.media]}),{mode:0o600});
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
    await context.route('**/*',async route=>{
      if(new URL(route.request().url()).origin!=='https://talk.kakaocdn.net')return route.continue();
      assert.equal(route.request().headers().referer,undefined);
      cdn.push(new URL(route.request().url()).pathname);
      const fixture=new Uint8Array(32*32*3).fill(127);
      const body=execFileSync('ffmpeg',['-v','error','-f','rawvideo','-pixel_format','rgb24','-video_size','32x32',
        '-i','pipe:0','-frames:v','1','-f','image2pipe','-vcodec','png','pipe:1'],{input:fixture});
      await route.fulfill({contentType:'image/png',body});
    });
    const page=await context.newPage();
    await page.goto(manage('url'),{waitUntil:'domcontentloaded'});
    const article=id=>page.locator(`article[id="m-${id}"]`);
    await article(ids.root).waitFor();
    await article(ids.media).getByRole('button',{name:'查看原圖 1'}).waitFor({timeout:8000});
    assert.equal(cdn.includes('/test-original'),false);
    await article(ids.media).getByRole('button',{name:'查看原圖 1'}).click();
    await page.waitForFunction(()=>document.querySelector('dialog[open] img')?.naturalWidth>0,{},{timeout:7000})
      .catch(error=>{console.log(engine.name(),cdn);throw error;});
    assert.ok(cdn.includes('/test-thumb')&&cdn.includes('/test-original'));
    await page.getByRole('button',{name:'關閉'}).click();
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
        quoteHidden:true,searchHidden:true,threadNavigable:true,stableId:true}));
} finally {
    await browser.close();
    if(server&&server.exitCode===null&&server.signalCode===null){
        const stop=once(server,'exit');server.kill();await stop;
    }
    rmSync(dir,{recursive:true,force:true});
}
