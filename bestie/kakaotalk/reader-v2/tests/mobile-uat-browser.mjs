import assert from 'node:assert/strict';
import {sha} from '../../snapshot-v2/protocol.mjs';
import {sealArrivals} from '../arrivals.mjs';

export async function runMobileUat({browser,options,type,fixture,url,ready,state,renew,id,dataset,secret,indexes,report,requests,
  setRelease,setInterrupted,setBlockGate,setOffline}){
  const count=750,release=await fixture(count,{mobile:true});
  const selector=n=>'#m-'+id('message',n);
  const digest=await sha(release.heads[1]),context={dataset,digest,manifest:release.versions[1]};
  const events=[1,2,3].map(n=>[String(101+n),id('message',count+n)]);
  const index=await sealArrivals(context,secret,{version:1,start:'101',events});
  const insufficient=await sealArrivals(context,secret,{version:1,start:'102',events:events.slice(1)});
  const badge=(page,count)=>page.locator('#latest span').getByText(count+' 則新訊息',{exact:true});
  const pending=(page,count)=>badge(page,count).waitFor();
  const unknown=page=>page.locator('#unreadStatus');
  const pane=page=>page.locator('#stream');
  const locate=(page,n)=>page.locator(selector(n));
  const offset=(page,n)=>locate(page,n).evaluate(el=>el.getBoundingClientRect().top-
    document.querySelector('#stream').getBoundingClientRect().top);
  const search=async(page,text)=>{
    await page.locator('[data-panel=search]').click();
    await page.locator('#query').fill(text);
    await page.locator('#results .content').first().click();
  };
  const setVersion=n=>{release.head=release.heads[n-1];setRelease(release);};
  const registered=page=>page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  const ctx=await browser.newContext(options),closed=await browser.newContext(options);
  ctx.setDefaultTimeout(14000);closed.setDefaultTimeout(14000);
  try{
    setVersion(1);
    const closedPage=await closed.newPage();await closedPage.goto(url('closed'));await ready(closedPage,1);
    await registered(closedPage);await closedPage.close();

    let unpause;
    setBlockGate(new Promise(resolve=>{unpause=resolve;}));
    const page=await ctx.newPage();
    await page.goto(url('live'));await page.locator('#firstLoad').waitFor();
    assert.match(await page.locator('#firstLoad').innerText(),/正在載入聊天紀錄[\s\S]*首次載入可能需要較長時間/);
    assert.equal(await page.locator('#firstSpinner').evaluate(el=>getComputedStyle(el).animationName),'none');
    assert.equal(await page.locator('#loadStage').textContent(),'正在下載加密資料');
    unpause();setBlockGate(null);await ready(page,1);
    await page.locator('#firstLoad').waitFor({state:'hidden'});
    await registered(page);
    await page.reload();await ready(page,1);
    assert.equal(await page.evaluate(()=>location.hash),'#'+secret);
    const wrong=await ctx.newPage();await wrong.goto(url('wrong').replace(secret,'f'.repeat(64)));
    await wrong.locator('#retryLoad').waitFor();
    assert.equal(await pane(wrong).locator('.msg').count(),0);
    await wrong.close();
    assert.ok(requests.every(r=>!r.ref&&!r.url.includes(secret)));
    report('UAT-01/02','PASS','reload keeps Fragment; wrong key rejected; no request contains the key; cold loading and reduced motion verified');

    const dateData=async page=>pane(page).locator('.day').evaluateAll(nodes=>nodes.map(n=>n.textContent));
    await search(page,'唯一舊段 QA');
    const retained=await locate(page,1).evaluateHandle(node=>node);
    for(let i=0;i<2;i++){
      const before=await pane(page).locator('.msg').count();
      await pane(page).evaluate(e=>{e.scrollTop=e.scrollHeight;});
      await page.waitForFunction(n=>document.querySelectorAll('#stream .msg').length>n,before);
      assert.equal(await retained.evaluate(node=>node.isConnected),true);
    }
    await retained.dispose();
    const dates=await dateData(page);
    assert.ok(dates.length>1&&dates.every(d=>/^\d{4}\/\d{2}\/\d{2}$/.test(d)));
    assert.equal(new Set(dates).size,dates.length);
    await page.locator('#latest').click();
    await page.reload();await ready(page,1);
    const tail=await locate(page,750).evaluateHandle(node=>node);
    for(let i=0;i<2;i++){
      const before=await pane(page).locator('.msg').count();
      await pane(page).evaluate(e=>{e.scrollTop=1;});
      await page.waitForFunction(n=>document.querySelectorAll('#stream .msg').length>n,before);
      assert.equal(await tail.evaluate(node=>node.isConnected),true);
    }
    await tail.dispose();
    const expandedDates=await dateData(page);
    assert.equal(new Set(expandedDates).size,expandedDates.length);
    await locate(page,672).evaluate(el=>{el.scrollIntoView({block:'start'});document.querySelector('#stream').scrollTop+=10;});
    const anchor=await offset(page,672);
    const sameNode=await locate(page,672).evaluateHandle(node=>node);
    let releaseUpdate;
    setBlockGate(new Promise(resolve=>{releaseUpdate=resolve;}));
    indexes.set(digest+'.bin',insufficient);
    setVersion(2);await renew(page);await state(page,'正在驗證資料');
    assert.equal(await page.locator('#firstLoad').isVisible(),false);
    assert.equal(await sameNode.evaluate(node=>node.isConnected),true);
    releaseUpdate();setBlockGate(null);await ready(page,2);
    await unknown(page).waitFor();
    assert.equal(await page.locator('#latest span').count(),0);
    assert.ok(Math.abs(await offset(page,672)-anchor)<=2);
    assert.equal(await sameNode.evaluate(node=>node.isConnected),true);
    assert.equal(await locate(page,673).locator('.quoteOriginal').textContent(),'UAT-REVISED-QUOTE');
    setInterrupted(true);await renew(page);await state(page,'保留版本 2');
    assert.equal(await sameNode.evaluate(node=>node.isConnected),true);
    assert.ok(Math.abs(await offset(page,672)-anchor)<=2);
    setInterrupted(false);
    indexes.set(digest+'.bin',index);await renew(page);await pending(page,3);
    assert.ok(Math.abs(await offset(page,672)-anchor)<=2);
    await page.setViewportSize({width:395,height:812});
    await page.waitForFunction(({key,want})=>{
      const stream=document.querySelector('#stream'),row=document.getElementById(key);
      return Math.abs(row.getBoundingClientRect().top-stream.getBoundingClientRect().top-want)<=2;
    },{key:selector(672).slice(1),want:anchor});
    await sameNode.dispose();
    await page.reload();await ready(page,2);
    await page.waitForFunction(({key,want})=>{
      const stream=document.querySelector('#stream'),row=document.getElementById(key);
      return row&&Math.abs(row.getBoundingClientRect().top-stream.getBoundingClientRect().top-want)<=2;
    },{key:selector(672).slice(1),want:anchor});
    const dateLabel=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'})
      .format(new Date((1795651200+224*163)*1000)).replaceAll('-','/');
    await page.waitForFunction(expected=>{
      const floating=document.querySelector('#currentDate'),stream=document.querySelector('#stream');
      const viewport=stream.getBoundingClientRect();
      const inline=[...stream.querySelectorAll('.day')].some(el=>{
        const box=el.getBoundingClientRect();
        return el.textContent===expected&&box.bottom>viewport.top&&box.top<viewport.bottom;
      });
      return floating.hidden?inline:floating.textContent===expected;
    },dateLabel);
    assert.equal(await page.evaluate(()=>Object.values(sessionStorage).some(value=>value.includes(location.hash.slice(1)))),false);
    report('UAT-03/04/06','PASS','edited/translated rows and historical backfill preserve anchor and DOM across refresh and reload; background failure retains content; dates are unique across chunks');

    await search(page,'UAT-NEW-3');
    await locate(page,753).locator('.quote').click();
    await pending(page,3);
    await renew(page);await pending(page,3);

    const fromClosed=await closed.newPage();
    await fromClosed.goto(url('after-publish'));await ready(fromClosed,2);await pending(fromClosed,3);
    assert.ok(Math.abs(await offset(fromClosed,751))<180);
    await fromClosed.close();

    const second=await ctx.newPage();
    await second.goto(url('boundary'));await ready(second,2);await pending(second,3);
    assert.ok(Math.abs(await offset(second,751))<180);
    assert.equal(await pane(second).locator('.unread-start').count(),1);
    await second.bringToFront();
    await pane(second).hover();
    await second.mouse.wheel(0,70);
    await pending(second,2);await pending(page,2);
    await second.close();

    const offlinePage=await ctx.newPage();
    setOffline(true);await ctx.setOffline(true);
    await offlinePage.goto(url('offline-reopen'));await ready(offlinePage,2);await pending(offlinePage,2);
    assert.equal(await offlinePage.evaluate(()=>location.hash),'#'+secret);
    assert.ok(await offset(offlinePage,752)<180);
    await offlinePage.bringToFront();
    await pane(offlinePage).hover();await offlinePage.mouse.wheel(0,70);
    await pending(offlinePage,1);
    await offlinePage.locator('#latest').click();
    await offlinePage.locator('#latest').waitFor({state:'hidden'});
    await page.locator('#latest span').waitFor({state:'hidden'});
    report('UAT-05','PASS','authenticated three arrivals; insufficient coverage has no exact count; search and quote preserve unread; close/reopen, offline, progressive reading and cross-tab merge verified');
  }finally{
    setOffline(false);setInterrupted(false);setBlockGate(null);
    await ctx.close();await closed.close();
  }

  const exerciseEdge=async compact=>{
    const edgeRelease=compact?await fixture(count,{mobile:true,compact:true}):release;
    const edgeDigest=await sha(edgeRelease.heads[1]);
    indexes.set(edgeDigest+'.bin',await sealArrivals({dataset,digest:edgeDigest,manifest:edgeRelease.versions[1]},
      secret,{version:1,start:'101',events}));
    const edgeContext=await browser.newContext({...options,hasTouch:compact,isMobile:compact});
    const publish=revision=>{
      edgeRelease.head=edgeRelease.heads[revision-1];
      setRelease(edgeRelease);
    };
    try{
      await edgeContext.addInitScript(()=>{
        window.readingWritePositions=[];
        const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(...args){
          if(this.transaction.db.name==='kakao-reader-v2-reading'&&this.name==='progress'){
            window.readingWritePositions.push(document.querySelector('#stream').scrollTop);
          }
          return put.apply(this,args);
        };
      });
      edgeContext.setDefaultTimeout(14000);
      publish(1);
      const before=await edgeContext.newPage();
      await before.goto(url('edge-baseline'));
      await ready(before,1);
      await registered(before);
      await before.close();
      publish(2);
      const page=await edgeContext.newPage();
      await page.goto(url('edge-reopen'));
      await ready(page,2);
      await pending(page,3);
      await page.bringToFront();

      const persisted=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
        const request=indexedDB.open('kakao-reader-v2-reading',1);
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
          const db=request.result,tx=db.transaction('progress'),entry=tx.objectStore('progress').getAll();
          tx.oncomplete=()=>{db.close();resolve(entry.result[0]);};
          tx.onerror=()=>{db.close();reject(tx.error);};
        };
      }));
      const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const scroll=()=>pane(page).evaluate(el=>el.scrollTop);
      const toBottom=async()=>{
        await pane(page).evaluate(el=>{el.scrollTop=el.scrollHeight;});
        await settle();
      };
      const wheel=async delta=>{
        await pane(page).hover();
        await page.mouse.wheel(0,delta);
      };
      const atEdge=()=>pane(page).evaluate(el=>Math.abs(el.scrollHeight-el.clientHeight-el.scrollTop)<=1);

      if(!compact){
        const response=page.waitForResponse(r=>r.url().endsWith('/manifest.json'));
        await renew(page);
        await response;
        await ready(page,2);
        await toBottom();
        const bottom=await scroll();
        await wheel(-90);
        await page.waitForFunction(bottom=>document.querySelector('#stream').scrollTop<bottom-5,bottom);
        await settle();
        await pending(page,3);
        await toBottom();
      }
      assert.equal(await atEdge(),true);
      assert.deepEqual((await persisted()).pending,events);
      const visibleIds=await pane(page).evaluate((stream,ids)=>{
        const bounds=stream.getBoundingClientRect();
        return ids.filter(id=>{
          const rect=document.getElementById('m-'+id).getBoundingClientRect();
          return Math.min(bounds.bottom,rect.bottom)-Math.max(bounds.top,rect.top)>=Math.min(30,rect.height);
        });
      },events.map(([,id])=>id));
      assert.deepEqual(visibleIds,events.slice(compact?0:2).map(([,id])=>id));
      const writes=await page.evaluate(()=>window.readingWritePositions.length);
      const position=await scroll();
      if(compact){
        const bounds=await pane(page).boundingBox(),cdp=await edgeContext.newCDPSession(page);
        const x=Math.round(bounds.x+bounds.width/2),y=Math.round(bounds.y+bounds.height*0.65);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        for(let step=1;step<=8;step++){
          await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-step*10}]});
        }
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.waitForFunction(()=>document.querySelector('#latest').dataset.count==='0');
        assert.equal(await page.locator('#menu').isVisible(),false);
      }else{
        await wheel(90);
        await pending(page,2);
      }
      await settle();
      const left=compact?[]:events.slice(0,2);
      const record=await persisted();
      assert.deepEqual(record.pending,left);
      assert.equal(record.all,'101');
      await wheel(90);
      await wheel(90);
      await settle();
      assert.deepEqual(await persisted(),record);
      assert.deepEqual(await page.evaluate(writes=>window.readingWritePositions.slice(writes),writes),[position]);
      await page.reload();
      await ready(page,2);
      await page.waitForFunction(count=>document.querySelector('#latest').dataset.count===String(count),left.length);
      assert.deepEqual(await persisted(),record);
    }finally{await edgeContext.close();}
  };
  const artistContext=await browser.newContext(options);
  try{
    setVersion(1);
    const artistPage=await artistContext.newPage();
    await artistPage.goto(url('artist-live'));await ready(artistPage,1);
    await artistPage.locator('[data-panel=bookmark]').click();
    await artistPage.locator('[data-tab=yudi]').click();
    const artistRow=n=>artistPage.locator('#panelBody .content[data-jump="'+id('message',n)+'"]');
    assert.equal(await artistRow(751).count(),0);
    assert.doesNotMatch(await artistRow(656).textContent(),/UAT-TRANSLATION/);
    setVersion(2);await renew(artistPage);await ready(artistPage,2);
    await artistRow(751).waitFor();
    assert.match(await artistRow(656).textContent(),/UAT-TRANSLATION/);
    await artistPage.locator('[data-tab=manual]').click();
    assert.equal(await artistRow(751).count(),0);
    report('UAT-YUDI-LIVE','PASS','穩定作者鍵的獨立分頁立即新增發言與補譯，手動收藏維持獨立');
  }finally{await artistContext.close();}
  await exerciseEdge(false);
  if(type==='chromium')await exerciseEdge(true);
  report('UAT-05-EDGE','PASS',type==='chromium'?
    'wheel consumes only visible IDs; trusted touch drag at bottom reads all three compact rows; one persisted write; survives reload':
    'wheel consumes only visible IDs; upward, background and programmatic movement do not mark read; one persisted write; survives reload');

}
