import assert from 'node:assert/strict';
import {sha} from '../../snapshot-v2/protocol.mjs';
import {sealArrivals} from '../arrivals.mjs';

export async function runMobileUat({browser,options,fixture,url,ready,state,renew,id,dataset,secret,indexes,report,requests,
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
    report('UAT-03/04/06','PASS','edited/translated rows and historical backfill preserve anchor and DOM; background failure retains content; dates are unique across chunks');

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
}
