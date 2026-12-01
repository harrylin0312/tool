import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {releasePlan,upload} from './upload.mjs';

const [cloud,tokenFile,dataset,firstRaw]=process.argv.slice(2);
const first=Number(firstRaw);
assert(Number.isSafeInteger(first)&&first>0);
const token=readFileSync(tokenFile,'utf8').trim();
const origin='https://reader-v3-fixture.pages.dev';
const fallback='https://github-backup-fixture.example';
const product=fileURLToPath(new URL('../',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'reader-v3-browser-'));
const fixture=join(dir,'fixture');
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
let browser;
try{
  execFileSync(process.execPath,[join(product,'public-platform/package-fixture.mjs'),product,fixture,
    origin,cloud,fallback+'/data/'],{env:{...process.env,KAKAO_TEST_CLOUD_DATASET:dataset,
      KAKAO_TEST_FIRST_REVISION:String(first),KAKAO_TEST_HISTORY_ATTACHMENT:'1'}});
  const base=new URL(dataset+'/',cloud+'/');
  async function publish(revision,subdir,fetcher){
    const root=join(fixture,'live-assets',subdir);
    const blobs=new Map(readdirSync(root,{recursive:true,withFileTypes:true}).filter(item=>item.isFile())
      .map(item=>{const file=join(item.parentPath,item.name);return [file.slice(root.length+1),readFileSync(file)];}));
    return upload({base,token,blobs,plan:releasePlan(String(revision),blobs),fetcher});
  }
  async function pageFor(blockCloud){
    const context=await browser.newContext({serviceWorkers:'block'});
    await context.route(origin+'/**',async route=>{
      const path=new URL(route.request().url()).pathname.replace(/\/$/,'/index.html');
      if(!/^\/(reader-v2|snapshot-v2)\/[a-zA-Z0-9/_.-]+$/.test(path)||path.includes('..'))return route.abort();
      await route.fulfill({path:join(fixture,'cloudflare-pages',path)});
    });
    await context.route(fallback+'/data/**',async route=>{
      const path=new URL(route.request().url()).pathname.slice('/data/'.length);
      if(!/^(manifest\.json|(?:blocks|events|signatures|history-attachments)\/[a-f0-9]{64}(?:\.bin|\.json)?)$/.test(path))return route.abort();
      await route.fulfill({path:join(fixture,'github-pages',path),headers:{'Access-Control-Allow-Origin':origin}});
    });
    if(blockCloud){
      await context.route(cloud+'/**',route=>route.abort());
      await context.routeWebSocket(cloud.replace('https:','wss:')+'/**',socket=>socket.close());
    }
    const page=await context.newPage();
    const sockets=[];
    page.on('websocket',socket=>sockets.push(socket));
    await page.goto(readFileSync(join(fixture,'synthetic-unlock.txt'),'utf8').trim());
    return {page,sockets,context};
  }
  const initialMetrics=await publish(first+1,'2');
  await assert.rejects(publish(first+2,'3',async()=>new Response('',{status:429})),/429/);
  let staged=0;
  await assert.rejects(publish(first+2,'3',async(url,options)=>{
    if(url.pathname.includes('/blob/')&&staged++>0)throw new Error('test interrupted after staging one object');
    return fetch(url,options);
  }),/test interrupted/);
  const retained=await fetch(new URL('ingest/status',base),{method:'POST',
    headers:{Authorization:'Bearer '+token},body:'{}'});
  assert.equal((await retained.json()).head.revision,String(first+1));
  browser=await chromium.launch({executablePath:process.env.CHROME});
  const {page,sockets,context}=await pageFor(false);
  await page.getByText('合成平台驗收 revision '+(first+1),{exact:true}).waitFor({timeout:20000});
  await page.getByText('合成歷史譯文 '+(first+1),{exact:false}).waitFor({timeout:20000});
  assert(sockets.some(socket=>socket.url().startsWith(cloud.replace('https:','wss:'))));
  await delay(2750);
  const pushed=once(sockets[0],'framereceived',{signal:AbortSignal.timeout(20000)});
  const recoveredMetrics=await publish(first+2,'3');
  assert(recoveredMetrics.filesUploaded<initialMetrics.filesUploaded);
  await pushed;
  await page.getByText('合成平台驗收 revision '+(first+2),{exact:true}).waitFor({timeout:20000});
  await page.getByText('合成歷史譯文 '+(first+2),{exact:false}).waitFor({timeout:20000});
  await context.setOffline(true);
  await delay(2750);
  await publish(first+3,'4');
  assert.equal(await page.getByText('合成平台驗收 revision '+(first+3),{exact:true}).count(),0);
  await context.setOffline(false);
  await page.getByText('合成平台驗收 revision '+(first+3),{exact:true}).waitFor({timeout:20000});
  await page.getByText('合成歷史譯文 '+(first+3),{exact:false}).waitFor({timeout:20000});
  await context.close();
  const cloudCold=await pageFor(false);
  await cloudCold.page.getByText('合成平台驗收 revision '+(first+3),{exact:true}).waitFor({timeout:20000});
  await cloudCold.context.close();
  const offline=await pageFor(true);
  await offline.page.getByText('合成平台驗收 revision '+first,{exact:true}).waitFor({timeout:20000});
  await offline.context.close();
  console.log(JSON.stringify({publicWebSocket:true,samePage:true,reconnectCatchup:true,cloudColdOpen:true,simulatedGithubColdOpen:true,historyAttachment:true,quota429Injected:true,uploadInterruptedAndResumed:true}));
}finally{
  await browser?.close();
  rmSync(dir,{recursive:true,force:true});
}
