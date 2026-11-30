import {readFileSync, appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
const privateRoot=join(homedir(),'Library/Application Support/KakaoTalkReaderV2');
const {chromium}=await import(pathToFileURL(join(privateRoot,'dependencies/playwright-1.65.1/node_modules/playwright/index.mjs')));

const root=resolve(process.env.KAKAO_R2A_ROOT??join(privateRoot,'r2a'),'real')+'/';
const log=root+'live-acceptance.ndjson';
const record=value=>appendFileSync(log,JSON.stringify(value)+'\n',{mode:0o600});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--ignore-certificate-errors']});
let done;
const completed=new Promise(resolve=>done=resolve);
try {
  const context=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:{username:'reader',
    password:readFileSync(root+'state/access.key','utf8').trim()}});
  const page=await context.newPage();
  await page.addInitScript(()=>{
    window.r2a={open:false, notifications:0, baseline:null, states:new Map()};
    const state=window.r2a, Base=window.EventSource;
    window.EventSource=class extends Base {
      constructor(url,options){
        super(url,options);
        this.addEventListener('open',()=>state.open=true);
        this.addEventListener('error',()=>state.open=false);
        this.addEventListener('message',()=>state.notifications++);
      }
    };
    new MutationObserver(()=>{
      if(!state.baseline)return;
      for(const bubble of document.querySelectorAll('#stream [data-message]')){
        const id=bubble.dataset.message, original=bubble.querySelector('.original'), translation=bubble.querySelector('.translation');
        if(state.baseline.has(id)||!original?.getClientRects().length||!original.textContent)continue;
        const translated=Boolean(translation?.textContent&&translation.textContent!=='翻譯尚未完成');
        const at=Date.now(), last=state.states.get(id);
        if(!last){
          state.states.set(id,{originalAt:at,wasPending:!translated,notification:state.notifications,connected:state.open});
        } else if(translated&&!last.translationAt){
          last.translationAt=at;
          last.translationNotification=state.notifications;
          last.translationConnected=state.open;
          void window.reportR2a(id,last);
        }
      }
    }).observe(document,{subtree:true,childList:true,characterData:true});
  });
  let readyAt;
  await page.exposeFunction('reportR2a',(id,frame)=>{
    if(!frame.wasPending||!frame.connected||!frame.translationConnected||
       frame.notification===0||frame.translationNotification<=frame.notification)return;
    const seq=execFileSync('python3',['-c',`
import sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as c:
 r=c.execute("SELECT seq FROM events WHERE object_id=? AND kind='message.created' ORDER BY seq DESC LIMIT 1",(sys.argv[2],)).fetchone()
 print(r[0] if r else '')
`,root+'demo.sqlite',id],{encoding:'utf8'}).trim();
    const rows=readFileSync(root+'timings.ndjson','utf8').trim().split('\n').map(line=>JSON.parse(line));
    const received=rows.find(row=>row.stage==='accepted'&&row.watermark===seq&&row.receivedAtMs>=readyAt);
    if(!received||frame.originalAt<received.receivedAtMs)return;
    const result={status:'passed',originalMs:frame.originalAt-received.receivedAtMs,
      translationMs:frame.translationAt-received.receivedAtMs, browserRefreshes:0, sseObserved:true};
    record(result);
    console.log(JSON.stringify(result));
    done();
  });
  await page.goto(readFileSync(root+'reader-url.txt','utf8').trim(),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.r2a.open&&document.querySelector('#stream [data-message]'),null,{timeout:15000});
  readyAt=await page.evaluate(()=>{
    window.r2a.baseline=new Set([...document.querySelectorAll('#stream [data-message]')].map(x=>x.dataset.message));
    window.r2a.notifications=0;
    return Date.now();
  });
  record({status:'ready',at:readyAt});
  console.log('Reader and SSE connected; waiting for a new event.');
  await completed;
} finally {await browser.close();}
