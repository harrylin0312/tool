import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:https';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';

const dir=mkdtempSync(join(tmpdir(),'kakao-package-test-'));
const out=join(dir,'fixture'),selector=join(dir,'revision');
const cert=join(dir,'cert.pem'),key=join(dir,'key.pem');
execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1',
    '-nodes','-days','1','-subj','/CN=localhost','-keyout',key,'-out',cert],{stdio:'ignore'});
const tls={cert:readFileSync(cert),key:readFileSync(key)};
const servers=[];
async function listen(handler){
    const server=createServer(tls,handler);
    servers.push(server);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    return 'https://localhost:'+server.address().port;
}
let front,live,backup,browser,processLive;
const render=(res,base,path,headers)=>{
    try{const bytes=readFileSync(join(base,path));res.writeHead(200,headers).end(bytes);}
    catch{res.writeHead(404).end();}
};
try{
    const held=await listen((req,res)=>res.writeHead(503).end());
    const heldServer=servers.pop();
    await new Promise(resolve=>heldServer.close(resolve));
    live=held;
    backup=await listen((req,res)=>{
        if(!/^\/data\/(?:manifest\.json|blocks\/[a-f0-9]{64}|history-attachments\/[a-f0-9]{64}\.json|(?:events|signatures)\/[a-f0-9]{64}\.bin)$/.test(req.url)){
            res.writeHead(404).end();return;
        }
        render(res,join(out,'github-pages'),req.url.slice(6),{'Access-Control-Allow-Origin':'*'});
    });
    front=await listen((req,res)=>{
        let url=new URL(req.url,'https://localhost').pathname;
        if(url.endsWith('/'))url+='index.html';
        if(!/^\/(?:reader-v2|snapshot-v2)\/[\w./-]+$/.test(url)||url.includes('..')){res.writeHead(404).end();return;}
        const type=url.endsWith('.html')?'text/html':/\.m?js$/.test(url)?'text/javascript':url.endsWith('.webp')?'image/webp':'application/json';
        render(res,join(out,'cloudflare-pages'),url.slice(1),{'Content-Type':type,'Referrer-Policy':'no-referrer'});
    });
    const product=resolve(process.argv[2]);
    execFileSync('node',['package-fixture.mjs',product,out,front,live,backup+'/data/']);
    writeFileSync(selector,'offline\n');
    processLive=spawn('node',['fixture-live.mjs',join(out,'live-assets'),selector,front,new URL(live).port,cert,key],
        {stdio:['ignore','pipe','inherit']});
    await once(processLive.stdout,'data');
    const engine=process.env.KAKAO_TEST_BROWSER??'chromium';
    const browsers=await import(process.env.PLAYWRIGHT_MODULE);
    browser=await browsers[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME}:{});
    const withHistory=process.env.KAKAO_TEST_HISTORY_ATTACHMENT==='1';
    const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},hasTouch:true});
    const page=await context.newPage();
    let loads=0,sseResponses=0;
    page.on('response',r=>{if(r.url()===live+'/versions'&&r.status()===200)sseResponses++;});
    page.on('framenavigated',f=>{if(f===page.mainFrame())loads++});
    const url=readFileSync(join(out,'synthetic-unlock.txt'),'utf8').trim();
    await page.goto(url,{waitUntil:'domcontentloaded'});
    const show=n=>page.getByText('合成平台驗收 revision '+n,{exact:true}).waitFor({timeout:12000});
    await show(1);
    if(withHistory){
        await page.getByText('合成歷史譯文 1',{exact:false}).waitFor({timeout:12000});
        await page.getByText('人工核對引用',{exact:false}).waitFor({timeout:12000});
        await page.locator('[data-panel=search]').click();
        await page.locator('#query').fill('合成歷史譯文 1');
        await page.locator('#results').getByText('合成歷史譯文 1',{exact:false}).first().waitFor();
        await page.locator('#panelClose').click();
    }
    writeFileSync(selector,'2\n');
    await show(2);
    if(withHistory)await page.getByText('合成歷史譯文 2',{exact:false}).waitFor({timeout:12000});
    for(let i=0;sseResponses===0&&i<40;i++)await delay(100);
    assert(sseResponses>0,'Cross-origin EventSource did not open');
    const idleMs=Number(process.env.KAKAO_TEST_IDLE_MS||'0');
    assert(Number.isSafeInteger(idleMs)&&idleMs>=0);
    if(idleMs)await delay(idleMs);
    writeFileSync(selector,'3\n');
    await page.getByText('合成平台驗收 revision 3',{exact:true}).waitFor({timeout:2500});
    if(withHistory){
        await page.getByText('合成歷史譯文 3',{exact:false}).waitFor({timeout:12000});
        await page.getByText('原生引用',{exact:true}).waitFor({timeout:12000});
        assert.equal(await page.getByText('人工核對引用',{exact:false}).count(),0);
    }
    writeFileSync(selector,'offline\n');
    await delay(3500);
    await show(3);
    assert.equal(loads,1);
    if(withHistory){
        await page.reload();
        await show(3);
        await page.getByText('合成歷史譯文 3',{exact:false}).waitFor({timeout:12000});
        const privateCache=await page.evaluate(async()=>{const cache=await caches.open('kakao-reader-history-attachment-v1');
          const entries=await cache.keys();
          if(entries.length!==1)return null;
          return (await cache.match(entries[0])).text();
        });
        assert(privateCache&&!privateCache.includes('合成歷史譯文'));
    }
    const badContext=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},hasTouch:true});
    const bad=new URL(url);
    bad.hash=randomBytes(32).toString('hex')+'.'+bad.hash.split('.').at(-1);
    const badPage=await badContext.newPage();
    await badPage.goto(bad.href);
    await badPage.waitForFunction(()=>document.querySelector('#status')?.textContent!=='等待解鎖',null,{timeout:8000});
    assert.equal(await badPage.getByText('合成平台驗收 revision 1',{exact:true}).count(),0);
    const probes=await Promise.all(['/health','/settings.json','/source.key','/repo.sqlite','/reader-v2/'].map(async path=>
        (await context.request.get(live+path,{headers:{Origin:front}})).status()));
    assert(probes.every(status=>status===404));
    const denied=await context.request.get(live+'/data/manifest.json',{headers:{Origin:'https://other.invalid'}});
    assert.equal(denied.status(),403);
    console.log(JSON.stringify({actualPackagedReader:true,threeLocalHTTPSOrigins:true,coldBackup:true,
        reconnectAndUpdate:true,stablePage:true,noRollback:true,wrongKeyRejected:true,crossOriginSSE:true,idleMs,
        routeAllowlist:true,wrongOriginDenied:true,engine,historyAttachment:withHistory}));
}finally{
    await browser?.close();
    if(processLive&&processLive.exitCode===null){
        const stopped=once(processLive,'exit');processLive.kill();await stopped;
    }
    for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    rmSync(dir,{recursive:true,force:true});
}
