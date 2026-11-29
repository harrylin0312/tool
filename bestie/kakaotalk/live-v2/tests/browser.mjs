import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,readdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createServer} from 'node:net';
import {sha} from '../../snapshot-v2/protocol.mjs';

const kind=process.argv[2]??'chromium';
const playwright=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const here=fileURLToPath(new URL('.',import.meta.url));
const browser=await playwright[kind].launch(kind==='chromium'?{executablePath:process.env.CHROME,args:['--ignore-certificate-errors']}:{} );
const directory=mkdtempSync('/tmp/kakao-live-browser-');
const state=join(directory,'state'),config=join(directory,'config.json'),gate=join(directory,'translation-enabled');
const source=join(directory,'native.sqlite');
const manage=fileURLToPath(new URL('../manage.mjs',import.meta.url));
const worker=fileURLToPath(new URL('../worker.py',import.meta.url));
const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const native=stage=>run('python3',[join(here,'native-fixture.py'),directory,String(stage)]);
const command=(name,...args)=>run('node',[manage,name,state,...args]);
const free=createServer();
await new Promise(resolve=>free.listen(0,'127.0.0.1',resolve));
const port=free.address().port;
await new Promise(resolve=>free.close(resolve));
const origin='https://localhost:'+port;
let child,context,page;
const logs=[],stats={};
async function start(){
  child=spawn('python3',[worker,'serve',state],{stdio:['ignore','pipe','pipe']});
  let carry='';
  child.stdout.on('data',chunk=>{
    carry+=chunk;
    const lines=carry.split('\n');
    carry=lines.pop();
    for(const line of lines)logs.push(JSON.parse(line));
  });
  for(let i=0;i<100;i++){
    if(logs.at(-1)?.stage==='fatal'||child.exitCode!==null)throw Error('Live server failed');
    if(logs.some(row=>row.stage==='listening'))return;
    await delay(50);
  }
  throw Error('Live server did not start');
}
async function stop(){
  if(child?.exitCode===null&&child.signalCode===null){
    const done=once(child,'exit');
    child.kill();
    await done;
  }
}
async function visible(text){
  await page.getByText(text,{exact:true}).waitFor({timeout:12000});
}
async function waitLog(match){
  for(let i=0;i<100;i++){
    const item=logs.find(match);
    if(item)return item;
    await delay(50);
  }
  throw Error('Expected service stage did not occur');
}

try{
  native('init');
  writeFileSync(config,JSON.stringify({repo:join(directory,'repo.sqlite'),port,captureSeconds:0.45,
    capture:{database:source,generation:'synthetic',room:'fixture room',expectedChatId:'10',expectedLinkId:'20',
      keyFile:join(directory,'source.key'),sqlcipher:process.env.KAKAO_TEST_SQLCIPHER},
    translator:['python3',join(here,'translation-fixture.py'),gate]}));
  command('init',config);
  const initial=command('once');
  assert.match(initial,/"revision":"1"/);
  const url=command('url').trim();
  const credentials={username:'reader', password:readFileSync(join(state,'access.key'),'utf8').trim()};
  context=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:credentials});
  await start();
  const unauth=await browser.newContext({ignoreHTTPSErrors:true});
  assert.equal((await unauth.request.get(origin+'/health')).status(),401);
  await unauth.close();
  assert.throws(()=>command('once'));
  assert.equal((await context.request.get(origin+'/health')).status(),200);
  assert.equal((await context.request.get(origin+'/reader-v2/data/repo.sqlite')).status(),404);
  page=await context.newPage();
  const blocks=[];
  page.on('request',req=>{if(req.url().includes('/data/blocks/'))blocks.push(req.url());});
  let started=performance.now();
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await visible('fixture initial');
  stats.initial=Math.round(performance.now()-started);
  assert.equal(await page.getByText('fixture decoy',{exact:true}).count(),0);
  assert.equal(blocks.length,1);

  started=performance.now();native(2);
  await visible('안녕하세요 fixture 2');
  stats.original=Math.round(performance.now()-started);
  await waitLog(row=>row.translation==='retry');
  assert.equal(await page.getByText('您好 fixture 2',{exact:true}).count(),0);
  assert.equal(blocks.length,2,'Only missing Delta is downloaded');

  started=performance.now();writeFileSync(gate,'');
  await visible('您好 fixture 2');
  stats.translationAfterAdapterAvailable=Math.round(performance.now()-started);
  assert.equal(await page.getByText('您好 fixture 2',{exact:true}).count(),1);

  native(3);
  await visible('您好 fixture 3');
  assert.equal(await page.getByText('您好 fixture 3',{exact:true}).count(),1);
  assert.equal(await page.getByText('您好 fixture 2',{exact:true}).count(),1);

  await context.setOffline(true);
  native(4); native(5);
  await waitLog(row=>row.translation==='written'&&logs.filter(r=>r.translation==='written').length>=4);
  await context.setOffline(false);
  await visible('您好 fixture 4');await visible('您好 fixture 5');
  assert.equal(await page.getByText('您好 fixture 5',{exact:true}).count(),1);

  await stop();
  const beforeRestart=logs.splice(0);
  await start();
  const health=async()=>await (await context.request.get(origin+'/health')).json();
  const restarted=await health();
  assert.ok(BigInt(restarted.revision)>1n);
  assert.equal(await page.getByText('您好 fixture 5',{exact:true}).count(),1);

  // Take the reader offline before committing a candidate, then remove its index.
  await context.setOffline(true);
  native(6);
  await waitLog(row=>row.translation==='written');
  await waitLog(row=>row.revision&&BigInt(row.revision)>=BigInt(restarted.revision)+2n);
  const candidate=await (await context.request.get(origin+'/reader-v2/data/manifest.json')).body();
  const path=join(state,'encrypted','events',await sha(candidate)+'.bin');
  renameSync(path,path+'.held');
  const indexURL='/data/events/'+await sha(candidate)+'.bin';
  const attempted=page.waitForResponse(response=>response.url().endsWith(indexURL)&&response.status()===404);
  await context.setOffline(false);
  await attempted;
  assert.equal(await page.getByText('안녕하세요 fixture 6',{exact:true}).count(),0);
  assert.equal(await page.getByText('您好 fixture 5',{exact:true}).count(),1);
  renameSync(path+'.held',path);
  await context.setOffline(true);await delay(250);await context.setOffline(false);
  await visible('您好 fixture 6');
  stats.reader=await page.evaluate(()=>Object.fromEntries(['reader-download','reader-verify','reader-update','reader-render']
    .map(name=>[name,performance.getEntriesByName(name).map(item=>Math.round(item.duration))])));
  const backupPath=join(directory,'github-staging');
  assert.match(command('backup-export',backupPath),/"exported"/);
  assert.deepEqual(readFileSync(join(backupPath,'manifest.json')),readFileSync(join(state,'live-head.json')));
  assert.deepEqual(readdirSync(backupPath).sort(),['blocks','events','manifest.json','signatures']);

  if(kind==='chromium'){
    await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),null,{timeout:12000});
    await context.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await visible('您好 fixture 6');
  }
  await context.setOffline(false);

  const pollPage=await context.newPage();
  await pollPage.addInitScript(()=>{window.EventSource=undefined;});
  await pollPage.goto(url,{waitUntil:'domcontentloaded'});
  await pollPage.getByText('fixture initial',{exact:true}).waitFor();
  started=performance.now();
  native(7);
  await pollPage.getByText('您好 fixture 7',{exact:true}).waitFor({timeout:12000});
  stats.pollingTranslation=Math.round(performance.now()-started);
  await pollPage.close();

  // Source replacement cannot silently rebind or import even if the database bytes match.
  const original=source+'.original';
  const bytes=readFileSync(source);
  renameSync(source,original);
  writeFileSync(source,bytes);
  await waitLog(row=>row.stage==='capture'&&row.state==='retry');
  assert.equal(await page.getByText('您好 fixture 6',{exact:true}).count(),1);
  console.log(JSON.stringify({kind,stats,stages:[...beforeRestart,...logs].filter(row=>row.stage!=='listening')}));
} finally {
  await stop();
  await context?.close();
  await browser.close();
  rmSync(directory,{recursive:true,force:true});
}
