import {readFileSync, appendFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
const privateRoot=join(homedir(),'Library/Application Support/KakaoTalkReaderV2');
const {chromium}=await import(pathToFileURL(join(privateRoot,'dependencies/playwright-1.65.1/node_modules/playwright/index.mjs')));
const lane=process.argv[2];
if(!['real','smoke'].includes(lane))throw Error('Expected real or smoke');
const root=resolve(process.env.KAKAO_R2A_ROOT??join(privateRoot,'r2a'),lane)+'/';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--ignore-certificate-errors']});
try {
  const context=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:{username:'reader',
    password:readFileSync(root+'state/access.key','utf8').trim()}});
  const page=await context.newPage();
  const seen=new Map();
  await page.exposeFunction('observeDemo', events=>{
    for(const {id,translated,at} of events){
      if(seen.get(id)===true)continue;
      if(!seen.has(id)){
        appendFileSync(root+'timings.ndjson',JSON.stringify({stage:'original-visible',at})+'\n',{mode:0o600});
        seen.set(id,false);
      }
      if(translated){
        appendFileSync(root+'timings.ndjson',JSON.stringify({stage:'translation-visible',at})+'\n',{mode:0o600});
        seen.set(id,true);
      }
    }
  });
  await page.addInitScript(()=>{
    new MutationObserver(()=>{
      const at=Date.now(), rows=[];
      for(const bubble of document.querySelectorAll('#stream [data-message]')){
        const original=bubble.querySelector('.original'),translation=bubble.querySelector('.translation');
        if(!original?.textContent)continue;
        rows.push({id:bubble.dataset.message,at,translated:Boolean(translation?.textContent&&translation.textContent!=='翻譯尚未完成')});
      }
      if(rows.length)void window.observeDemo(rows);
    }).observe(document,{subtree:true,childList:true,characterData:true});
  });
  await page.goto(readFileSync(root+'reader-url.txt','utf8').trim(),{waitUntil:'domcontentloaded'});
  console.log('Reader observer ready');
  await new Promise(resolve=>{process.once('SIGTERM',resolve);process.once('SIGINT',resolve);
    setTimeout(resolve,180000).unref();});
} finally {await browser.close();}
