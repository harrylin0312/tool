import assert from 'node:assert/strict';
import {sha} from '../../snapshot-v2/protocol.mjs';
import {sealArrivals} from '../arrivals.mjs';

export async function runReading({browser,options,type,fixture,url,ready,renew,id,dataset,secret,indexes,report,setRelease,setBlockGate}){
  const start=160,large=800;
  const key=n=>'m-'+id('message',start+n);
  const pane=page=>page.locator('#stream');
  const pause=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const badge=(page,n)=>page.waitForFunction(n=>document.querySelector('#unreadJump').dataset.count===String(n),n);
  const tail=page=>pane(page).evaluate(el=>Math.abs(el.scrollHeight-el.scrollTop-el.clientHeight)<=1);
  const offset=(page,n)=>page.locator('#'+key(n)).evaluate(el=>el.getBoundingClientRect().top-el.parentElement.getBoundingClientRect().top);
  const search=async(page,n)=>{
    await page.locator('[data-panel=search]').click();
    await page.locator('#query').fill('READING-QA-'+n+' 唯一測試記號');
    await page.locator('#results .content').first().click();
    await pause(page);
  };
  async function exercise(count){
    const release=await fixture(start,{reading:count});
    const events=Array.from({length:count+1},(_,i)=>[String(102+i),id('message',start+i+1)]);
    for(const ix of [1,2]){
      const digest=await sha(release.heads[ix]);
      indexes.set(digest+'.bin',await sealArrivals({dataset,digest,manifest:release.versions[ix]},secret,
        {version:1,start:'101',events:events.slice(0,count+ix-1)}));
    }
    function publish(n){release.head=release.heads[n-1];setRelease(release);}
    const ctx=await browser.newContext({...options,viewport:{width:390,height:812},hasTouch:true,isMobile:type==='chromium'});
    try{
      publish(1);
      const page=await ctx.newPage();
      await page.goto(url('reading'));await ready(page,1);
      publish(2);await renew(page);await ready(page,2);
      await badge(page,count);
      if(count===3){
        await page.locator('#unreadJump').click();
        await badge(page,count);
        assert.ok(await pane(page).locator('.unread-start').count());
        await search(page,1);
        if(await page.locator('#latest').isVisible())await page.locator('#latest').click();
        assert.equal(await tail(page),true);
        await page.locator('#latest').waitFor({state:'hidden'});
        await badge(page,count);
        await page.reload();await ready(page,2);await badge(page,count);
        return;
      }
      await search(page,count);
      await page.locator('#'+key(count)+' .quote').click();
      await pause(page);
      await badge(page,count);
      await page.locator('[data-panel=calendar]').click();
      await page.locator('#datego').click();
      await pause(page);
      await badge(page,count);

      await search(page,790);
      await pane(page).hover();
      await page.mouse.wheel(0,9000);
      await pause(page);await badge(page,count);
      assert.equal(await tail(page),true);
      await page.reload();await ready(page,2);await badge(page,count);
      assert.equal(await tail(page),true);
      assert.equal(await page.locator('#unreadJump').getAttribute('data-direction'),'up');
      await page.locator('#latest').waitFor({state:'hidden'});
      await page.locator('#unreadJump').click();
      const preserve=await offset(page,1);
      assert.ok(preserve>=55&&preserve<=105,preserve);
      assert.equal(await tail(page),false);
      await badge(page,count);

      const previousRow=page.locator('#'+key(1)).locator('xpath=preceding-sibling::*[starts-with(@id,"m-")][1]');
      await previousRow.evaluate(el=>{el.style.paddingBottom='260px';});
      await pause(page);
      assert.ok(Math.abs(await offset(page,1)-preserve)<2,'boundary survives media growth above it');

      // Mount a deliberately tall image in the media slot; the native Image element
      // takes part in the real document layout while this fixture keeps signed text simple.
      await page.locator('#'+key(1)+' .nativeMedia').evaluate(slot=>{
        const img=document.createElement('img');
        img.src='./reader-corgi-180.png';
        img.alt='';
        img.style.cssText='display:block;width:180px;height:1700px';
        slot.append(img);
      });
      await pane(page).hover();
      await page.mouse.wheel(0,560);
      await pause(page);
      await badge(page,count);
      await page.mouse.wheel(0,1400);
      await page.waitForFunction(n=>Number(document.querySelector('#unreadJump').dataset.count)<n,count);
      // Keep the same input run past the old 1.5 s limit. The sequenced
      // scroll writes model compositor motion; no additional input is sent.
      await pane(page).hover();
      await page.mouse.wheel(0,75);
      const sustained=await pane(page).evaluate(async el=>{
        const begin=performance.now();
        let afterOldLimit=null;
        return new Promise(resolve=>{
          function step(now){
            el.scrollTop+=22;
            const unread=Number(document.querySelector('#unreadJump').dataset.count);
            if(now-begin>=1650&&afterOldLimit===null)afterOldLimit=unread;
            if(now-begin>=2200)resolve({afterOldLimit,after:unread});
            else requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        });
      });
      assert.ok(sustained.after<sustained.afterOldLimit,JSON.stringify(sustained));

      // Queue the new head during a running scroll animation, then interrupt
      // that animation with the unread-boundary button while transport waits.
      await search(page,790);
      await page.emulateMedia({reducedMotion:'no-preference'});
      await pane(page).evaluate(el=>el.scrollBy({top:5000,behavior:'smooth'}));
      let finishDownload;
      setBlockGate(new Promise(resolve=>{finishDownload=resolve;}));
      const manifest=page.waitForResponse(r=>r.url().endsWith('/manifest.json'));
      publish(3);await renew(page);await manifest;
      let beforeNew,boundary;
      try{
        await page.locator('#unreadJump').click();
        await pause(page);
        beforeNew=Number(await page.locator('#unreadJump').getAttribute('data-count'));
        boundary=await pane(page).locator('.unread-start').getAttribute('id');
      }finally{finishDownload();setBlockGate(null);}
      await ready(page,3);
      await badge(page,beforeNew+1);
      assert.equal(await pane(page).locator('.unread-start').getAttribute('id'),boundary);
      const second=await ctx.newPage();
      await second.goto(url('reading-second'));await ready(second,3);await badge(second,beforeNew+1);
      await page.bringToFront();
      await pane(page).hover();

      const firstWindow=await pane(page).locator('[id^=m-]').first().getAttribute('id');
      for(let i=0;i<35;i++){
        if(await page.locator('#unreadJump').getAttribute('data-count')==='0')break;
        await page.mouse.wheel(0,4400);
        await pause(page);
      }
      await badge(page,0);await badge(second,0);
      assert.equal(await tail(page),true);
      assert.equal(await pane(page).locator('[id^=m-]').last().getAttribute('id'),key(count+1));
      assert.notEqual(await pane(page).locator('[id^=m-]').first().getAttribute('id'),firstWindow);
      await page.reload();await ready(page,3);await badge(page,0);

      // An active smooth animation must stop when the bottom button runs, and
      // the very next input must be accepted.
      await search(page,40);
      await pane(page).evaluate(el=>el.scrollBy({top:4600,behavior:'smooth'}));
      await page.locator('#latest').click();
      assert.equal(await tail(page),true);
      const atTail=await pane(page).evaluate(el=>el.scrollTop);
      await pane(page).hover();
      await page.mouse.wheel(0,-350);
      await page.waitForFunction(y=>document.querySelector('#stream').scrollTop<y-10,atTail);
      if(type==='chromium'){
        const cdp=await ctx.newCDPSession(page);
        const box=await pane(page).boundingBox();
        const x=Math.trunc(box.x+box.width/2),y=Math.trunc(box.y+box.height/2);
        const saved=await pane(page).evaluate(el=>el.scrollTop);
        await cdp.send('Input.synthesizeScrollGesture',{x,y,yDistance:330,speed:1600,
          gestureSourceType:'touch',preventFling:false});
        await page.waitForFunction(top=>document.querySelector('#stream').scrollTop<top-10,saved);
      }
    }finally{await ctx.close();}
  }
  await exercise(3);
  await exercise(large);
  report('READING','PASS',{engine:type,viewport:390,unread:large,compact:true,largeImage:true,
    searchQuoteDate:true,crossTab:true,updateDuringJump:true,virtualWindow:true,reload:true,
    sustainedMotionMs:2200,cancelSmoothScroll:true,nextInput:true,nativeTouchInput:type==='chromium'});
}
