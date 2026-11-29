import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, unlinkSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [candidate, engine] = process.argv.slice(2);
assert.ok(candidate && ['chromium','webkit'].includes(engine));
const root = resolve(candidate);
const {encryptSegment, sealManifest, random, sha} = await import(pathToFileURL(resolve(root,'snapshot-v2/protocol.mjs')));
const {sealArrivals} = await import(pathToFileURL(resolve(root,'reader-v2/arrivals.mjs')));
const filename = resolve(root,'reader-v2/tests/remediation-browser.mjs');
const temporary = resolve(root,'reader-v2/tests/.independent-'+process.pid+'.mjs');
const harness = readFileSync(filename,'utf8');
const entry = "  }else if(suite==='mobile-uat'){";
assert.equal(harness.split(entry).length,2);
const run = Symbol.for('independent-mobile-uat');

globalThis[run] = async ({browser, options, fixture, message, url, ready, state, id, dataset, secret, generation,
  indexes, setRelease, setInterrupted, setBlockGate, setOffline}) => {
  const count=720;
  const release=await fixture(count);
  release.versions.length=1;
  release.heads.length=1;
  const base=release.versions[0];
  const midnight=Date.parse('2026-12-02T16:00:00Z')/1000;
  const newIds=[721,722,723].map(n=>id('message',n));
  const records=newIds.map((mid,i)=>{
    const n=721+i, row=message(n,count);
    row.value.object.data={type:'1',scope:'1',author:'501',sent_at:String(midnight+(i-1)*30),
      body:(`INDEPENDENT-ARRIVAL-${i+1} `).repeat(180)};
    row.value.thread_member=null;
    row.value.reply=i===2?{child:mid,target_native:'721',preview:'獨立引用',evidence:'native'}:null;
    return row;
  });
  const edited=message(643,count);
  edited.value.object.version=edited.value.object.input_version='2';
  edited.value.object.data.body='INDEPENDENT-EDIT';
  edited.value.translations=[];
  const translated=message(645,count);
  translated.value.translations=[{message:id('message',645),original_version:'1',locale:'zh-Hant',text:'獨立長翻譯'.repeat(250)}];
  const history=message(724,count);
  history.value.object.data.sent_at=String(midnight-86400*12);
  history.value.object.data.body='INDEPENDENT-BACKFILL';
  const delta=await encryptSegment({schema_version:'2',mode:'delta',generation,start:'101',end:'108',
    replace_legacy_and_mappings:false,records:[edited,translated,history,...records]},dataset,secret,524288,
  (key,bytes)=>release.blocks.set(key,bytes));
  const manifest={...base,revision:'2',end:'108',deltas:[delta]};
  release.heads.push(await sealManifest(manifest,secret));
  const digest=await sha(release.heads[1]);
  const indexKey=digest+'.bin';
  const context={dataset,digest,manifest};
  const events=newIds.map((mid,i)=>[String(105+i),mid]);
  const index=await sealArrivals(context,secret,{version:1,start:'101',events});
  const shortIndex=await sealArrivals(context,secret,{version:1,start:'105',events:events.slice(1)});
  const wrongIndex=Buffer.from(index);
  wrongIndex[wrongIndex.length-1]^=1;
  const shortDelta=await encryptSegment({schema_version:'2',mode:'delta',generation,start:'101',end:'108',
    replace_legacy_and_mappings:false,records:records.map((record,i)=>{
      const copy=structuredClone(record);
      copy.value.object.data.body='短訊息 '+(i+1);
      copy.value.translations=[];
      copy.value.reply=null;
      return copy;
    })},dataset,secret,524288,(key,bytes)=>release.blocks.set(key,bytes));
  const shortManifest={...manifest,deltas:[shortDelta]};
  const shortHead=await sealManifest(shortManifest,secret);
  const shortDigest=await sha(shortHead);
  indexes.set(shortDigest+'.bin',await sealArrivals({dataset,digest:shortDigest,manifest:shortManifest},
    secret,{version:1,start:'101',events}));
  const nextGeneration=random(16), nextDataset=random(16);
  const isolated=async (dataset,generation,revision,transitions)=>{
    const checkpoint=await encryptSegment({schema_version:'2',mode:'snapshot',generation,start:'0',end:'10',
      replace_legacy_and_mappings:true,records:[...Array.from({length:16},(_,i)=>({section:'object',value:{
        object:{id:id('author',501+i),native_id:String(501+i),kind:'author',input_version:'1',version:'1',presence:'observed',
          data:{name:'QA '+i}},reply:null,thread_member:null,translations:[]}})),message(700,count)]},
      dataset,secret,524288,(key,bytes)=>release.blocks.set(key,bytes));
    return sealManifest({protocol:1,dataset,generation,revision,end:'10',publishedAt:new Date().toISOString(),
      transitions,checkpoint,deltas:[]},secret);
  };
  const alternate=await isolated(nextDataset,generation,'1',[{generation,revision:'1'}]);
  const rollover=await isolated(dataset,nextGeneration,'3',[...base.transitions,{generation:nextGeneration,revision:'3'}]);
  const publish=bytes=>{release.head=bytes;setRelease(release);};
  const ctx=await browser.newContext({...options,reducedMotion:'no-preference',hasTouch:true});
  const unopened=await browser.newContext({...options,hasTouch:true});
  const failures=[];
  const probe=async (name, test)=>{
    try{await test();console.log(JSON.stringify({name,result:'PASS'}));}
    catch(error){failures.push(name);console.error(JSON.stringify({name,result:'FAIL',reason:String(error).replaceAll(secret,'[fragment]')}));}
  };
  const storage=page=>page.evaluate(async()=>{
    const value=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});
    const d=await value(indexedDB.open('kakao-reader-v2-reading',1));
    try{
      const s=d.transaction('progress').objectStore('progress');
      const [keys,rows]=await Promise.all([value(s.getAllKeys()),value(s.getAll())]);
      return keys.map((key,i)=>[key,rows[i]]);
    }finally{d.close();}
  });
  const pending=async (page,expected)=>{
    await page.waitForFunction(n=>document.querySelector('#latest').dataset.count===String(n),expected,{timeout:6500});
    const row=(await storage(page)).find(([key])=>key[0]===dataset&&key[1]===generation);
    assert.equal(row[1].pending.length,expected);
  };
  const pane=page=>page.locator('#stream');
  const row=(page,n)=>page.locator('#m-'+id('message',n));
  const pos=(page,n)=>row(page,n).evaluate(el=>el.getBoundingClientRect().top-document.querySelector('#stream').getBoundingClientRect().top);
  const search=async(page,query)=>{
    await page.locator('[data-panel=search]').click();
    await page.locator('#query').fill(query);
    await page.locator('#results .content').first().click();
  };
  const refresh=async page=>{
    await page.locator('[data-panel=settings]').click();
    await page.locator('#refreshData').click();
  };
  const open=async (context,label,revision)=>{
    const page=await context.newPage();
    page.setDefaultTimeout(6500);
    await page.goto(url(label));
    await ready(page,revision);
    return page;
  };
  const wheel=async(page,distance)=>{
    await page.bringToFront();
    await pane(page).hover();
    await page.mouse.wheel(0,distance);
  };
  try{
    publish(release.heads[0]);
    const closed=await open(unopened,'closed-before-release',1);
    await pending(closed,0);
    await closed.close();
    const shortContext=await browser.newContext(options);
    await (await open(shortContext,'short-base',1)).close();
    const old=await open(ctx,'old',1);
    await search(old,'唯一舊段 QA');
    const page=await open(ctx,'live',1);
    await probe('first use at bottom',async()=>{
      assert.ok(await pane(page).evaluate(e=>e.scrollHeight-e.scrollTop-e.clientHeight<=2));
      await pending(page,0);
    });
    await probe('cold failure and retry; key stays out of requests and logs',async()=>{
      const cold=await browser.newContext({...options,reducedMotion:'no-preference'});
      try{
        const p=await cold.newPage(), network=[], logs=[];
        p.on('request',req=>network.push([req.url(),req.headers(),req.postData()]));
        p.on('console',entry=>logs.push(entry.text()));
        p.on('pageerror',error=>logs.push(error.message));
        setInterrupted(true);
        await p.addInitScript(()=>{
          window.qaStages=[];
          new MutationObserver(changes=>{
            for(const change of changes){
              if(change.target.id==='loadStage')window.qaStages.push(change.target.textContent);
            }
          }).observe(document,{childList:true,subtree:true});
        });
        await p.goto(url('retry'));
        await p.locator('#retryLoad').waitFor();
        assert.equal(await pane(p).locator('.msg').count(),0);
        setInterrupted(false);
        let unblock;
        setBlockGate(new Promise(resolve=>{unblock=resolve;}));
        try{
          const requestedBlock=p.waitForRequest(req=>new URL(req.url()).pathname.includes('/blocks/'));
          await p.locator('#retryLoad').click();
          await requestedBlock;
          await p.locator('#firstSpinner').waitFor();
          assert.notEqual(await p.locator('#firstSpinner').evaluate(e=>getComputedStyle(e).animationName),'none');
          assert.equal(await p.locator('#loadStage').textContent(),'正在下載加密資料');
        }finally{setBlockGate(null);unblock();}
        await ready(p,1);
        const stages=await p.evaluate(()=>window.qaStages);
        assert.ok(['正在下載加密資料','正在驗證與解密','正在準備聊天紀錄'].every(stage=>stages.includes(stage)));
        await p.reload();
        await ready(p,1);
        const local=await p.evaluate(async()=>{
          const entries=[];
          for(const cache of await caches.keys()){
            for(const req of await (await caches.open(cache)).keys())entries.push(req.url);
          }
          return [Object.entries(localStorage),Object.entries(sessionStorage),entries,document.cookie];
        });
        assert.equal(await p.evaluate(()=>location.hash),'#'+secret);
        assert.ok(!JSON.stringify([network,logs,local,await storage(p)]).includes(secret));
      }finally{setInterrupted(false);await cold.close();}
    });
    await probe('mixed update, delayed and broken data preserve the anchor and existing rows',async()=>{
      await row(page,646).evaluate(e=>{e.scrollIntoView({block:'start'});document.querySelector('#stream').scrollTop+=17;});
      const anchor=await pos(page,646);
      const original=await row(page,646).elementHandle();
      let unblock;
      setBlockGate(new Promise(resolve=>{unblock=resolve;}));
      publish(release.heads[1]);
      try{
        await refresh(page);
        await state(page,'正在驗證資料');
        assert.equal(await page.locator('#firstLoad').isVisible(),false);
        assert.equal(await original.evaluate(e=>e.isConnected),true);
      }finally{setBlockGate(null);unblock();}
      await ready(page,2);
      setInterrupted(true);
      try{
        await refresh(page);
        await state(page,'保留版本 2');
      }finally{setInterrupted(false);}
      assert.equal(await original.evaluate(e=>e.isConnected),true);
      const drift=Math.abs(await pos(page,646)-anchor);
      console.log(JSON.stringify({anchor:id('message',646),before:anchor,after:await pos(page,646),drift}));
      assert.ok(drift<=2);
      assert.match(await row(page,643).innerText(),/INDEPENDENT-EDIT/);
      assert.match(await row(page,645).innerText(),/獨立長翻譯/);
    });
    await probe('missing, corrupt, insufficient and recovered authenticated indexes',async()=>{
      const request=()=>page.waitForResponse(r=>r.url().endsWith(indexKey),{timeout:9000});
      for(const candidate of [undefined,wrongIndex,shortIndex]){
        if(candidate)indexes.set(indexKey,candidate);else indexes.delete(indexKey);
        const response=request();
        await refresh(page);
        assert.equal((await response).status(),candidate?200:404);
        await page.locator('#unreadStatus').waitFor();
        assert.equal(await page.locator('#latest').getAttribute('data-count'),'unknown');
      }
      indexes.set(indexKey,index);
      await refresh(page);
      await pending(page,3);
      await refresh(page);
      await pending(page,3);
      assert.deepEqual((await storage(page))[0][1].pending,events);
    });
    await probe('date pill and adjacent same-author grouping across Taipei midnight',async()=>{
      const reopened=await open(unopened,'after-publish',2);
      try{
        await pending(reopened,3);
        assert.ok(Math.abs(await pos(reopened,721))<=180);
        for(const [n,date,continuation] of [[721,'2026/12/02',false],[722,'2026/12/03',false],[723,null,true]]){
          const style=await row(reopened,n).evaluate(e=>{
            const label=e.previousElementSibling, css=getComputedStyle(label), stream=e.parentElement.getBoundingClientRect();
            const rect=label.getBoundingClientRect();
            return {date:label.classList.contains('day')?label.textContent:null,continuation:e.classList.contains('cont'),
              center:Math.abs((rect.left+rect.right-stream.left-stream.right)/2),background:css.backgroundColor,radius:css.borderRadius};
          });
          assert.equal(style.date,date);
          assert.equal(style.continuation,continuation);
          if(date){assert.ok(style.center<2);assert.match(style.background,/^rgba\(.*0\.\d+\)$/);assert.ok(parseFloat(style.radius)>=10);}
        }
        const anchor=await row(reopened,721).elementHandle();
        const first=await pane(reopened).locator('.msg').count();
        await pane(reopened).evaluate(e=>{e.scrollTop=1;});
        await reopened.waitForFunction(n=>document.querySelectorAll('#stream .msg').length>n,first);
        assert.equal(await anchor.evaluate(e=>e.isConnected),true);
        const days=await pane(reopened).locator('.day').allTextContents();
        assert.equal(new Set(days).size,days.length);
      }finally{await reopened.close();}
    });
    await probe('jumping and a stale tab cannot consume skipped unread rows',async()=>{
      await pending(page,3);
      await search(page,'INDEPENDENT-ARRIVAL-3');
      await row(page,723).locator('.quote').click();
      await pending(page,3);
      await row(page,721).locator('.bubble').press('Enter');
      await page.locator('[data-menu=save]').click();
      await page.locator('[data-panel=bookmark]').click();
      await page.locator('#panelBody .content').first().click();
      await pending(page,3);
      await search(page,'唯一舊段 QA');
      const thread=page.locator('#stream .thread').first();
      await thread.click();
      await page.locator('#backThread').click();
      await pending(page,3);
      await ready(old,1);
      await old.locator('#latest').click();
      await ready(old,1);
      await pending(page,3);
    });
    await probe('trusted wheel progressively reads 3→2→1→0; reload and offline reopen preserve boundary',async()=>{
      const readingPage=await open(ctx,'read-one',2);
      await pending(readingPage,3);
      await wheel(readingPage,70);
      await pending(readingPage,2);
      await pending(page,2);
      await wheel(readingPage,-55);
      await pending(readingPage,2);
      await readingPage.reload();
      await ready(readingPage,2);
      await pending(readingPage,2);
      assert.ok(Math.abs(await pos(readingPage,722))<=180);
      await readingPage.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
      await readingPage.close();
      setOffline(true);
      await ctx.setOffline(true);
      const offline=await open(ctx,'offline',2);
      assert.equal(await offline.evaluate(()=>location.hash),'#'+secret);
      await pending(offline,2);
      await wheel(offline,70);
      await pending(offline,1);
      await offline.reload();
      await ready(offline,2);
      await pending(offline,1);
      await wheel(offline,70);
      await pending(offline,0);
      await pending(page,0);
      assert.equal((await storage(offline))[0][1].all,'101');
      await offline.close();
      setOffline(false);
      await ctx.setOffline(false);
      const explicit=await open(unopened,'return-latest',2);
      await pending(explicit,3);
      await explicit.locator('#latest').click();
      await pending(explicit,0);
      assert.equal((await storage(explicit))[0][1].all,'108');
      await explicit.close();
    });
    if(engine==='chromium')await probe('trusted touch drag advances reading without opening the message menu',async()=>{
      const touchContext=await browser.newContext({...options,hasTouch:true,isMobile:true});
      try{
        publish(release.heads[0]);
        await (await open(touchContext,'touch-base',1)).close();
        publish(release.heads[1]);
        const touch=await open(touchContext,'touch-reopen',2);
        await pending(touch,3);
        const bounds=await pane(touch).boundingBox();
        const cdp=await touchContext.newCDPSession(touch);
        const x=Math.round(bounds.x+bounds.width/2), y=Math.round(bounds.y+bounds.height*0.65);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        for(let step=1;step<=8;step++){
          await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-step*10}]});
        }
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await pending(touch,2);
        assert.equal(await touch.locator('#menu').isVisible(),false);
      }finally{await touchContext.close();publish(release.heads[1]);}
    });
    await probe('short unread rows respond to downward reading at the bottom edge',async()=>{
      publish(shortHead);
      try{
        const short=await open(shortContext,'short-reopen',2);
        await pending(short,3);
        const visible=await pane(short).evaluate((e,ids)=>{
          const pane=e.getBoundingClientRect();
          return ids.every(id=>{
            const row=document.getElementById('m-'+id).getBoundingClientRect();
            return row.top>=pane.top && row.bottom<=pane.bottom;
          });
        },newIds);
        assert.equal(visible,true);
        const bottom=await pane(short).evaluate(e=>e.scrollHeight-e.clientHeight-e.scrollTop);
        assert.ok(bottom<=2);
        await pane(short).evaluate(e=>e.addEventListener('wheel',event=>{
          e.dataset.qaWheel=String(event.isTrusted&&event.deltaY>0);
        },{once:true,passive:true}));
        await wheel(short,140);
        await short.waitForFunction(()=>document.querySelector('#stream').dataset.qaWheel==='true');
        await short.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const afterWheel=Number(await short.locator('#latest').getAttribute('data-count'));
        const ledgerAfterWheel=(await storage(short))[0][1].pending.length;
        await short.reload();
        await ready(short,2);
        await pending(short,ledgerAfterWheel);
        const afterReload=Number(await short.locator('#latest').getAttribute('data-count'));
        if(afterReload){
          await short.locator('#latest').click();
          await pending(short,0);
        }
        console.log(JSON.stringify({bottom,afterWheel,ledgerAfterWheel,afterReload,afterReturnLatest:0}));
        assert.deepEqual([afterWheel,ledgerAfterWheel,afterReload],[0,0,0],
          'A trusted downward wheel over fully visible unread messages at the last scroll position should register reading');

      }finally{
        await shortContext.close();
        publish(release.heads[1]);
      }
    });
    await probe('dataset and generation use separate persisted ledger keys',async()=>{
      setOffline(false);
      await ctx.setOffline(false);
      publish(alternate);
      const other=await ctx.newPage();
      await other.goto(url('other-dataset').replace(dataset,nextDataset));
      await ready(other,1);
      publish(rollover);
      const next=await open(ctx,'next-generation',3);
      const entries=await storage(next);
      assert.equal(entries.length,3);
      for(const key of [[dataset,generation],[dataset,nextGeneration],[nextDataset,generation]]){
        assert.ok(entries.some(([found])=>JSON.stringify(found)===JSON.stringify(key)));
      }
      assert.equal(entries.find(([key])=>key[1]===nextGeneration)[1].covered,'10');
      assert.ok(!JSON.stringify(entries).includes('INDEPENDENT-')&&!JSON.stringify(entries).includes(secret));
    });
  }finally{
    setInterrupted(false);setOffline(false);setBlockGate(null);
    await Promise.all([ctx.close(),unopened.close()]);
  }
  assert.deepEqual(failures,[]);
};

writeFileSync(temporary,harness.replace(entry,`  }else if(suite==='independent'){
    await globalThis[Symbol.for('independent-mobile-uat')]({
      browser,options,fixture,message,url,ready,state,id,dataset,secret,generation,indexes,
      setRelease:value=>{release=value;},setInterrupted:value=>{interrupt=value;},
      setBlockGate:value=>{blockGate=value;},setOffline:value=>{offline=value;}
    });
${entry}`));
try{
  process.argv[2]='independent';
  process.argv[3]=engine;
  await import(pathToFileURL(temporary));
}finally{unlinkSync(temporary);}
