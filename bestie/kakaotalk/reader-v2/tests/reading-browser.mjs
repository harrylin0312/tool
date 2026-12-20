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
  const count=large;
  const release=await fixture(start,{reading:count});
  const events=Array.from({length:count+1},(_,i)=>[String(102+i),id('message',start+i+1)]);
  for(const ix of [1,2]){
    const digest=await sha(release.heads[ix]);
    indexes.set(digest+'.bin',await sealArrivals({dataset,digest,manifest:release.versions[ix]},secret,
      {version:1,start:'101',events:events.slice(0,count+ix-1)}));
  }
  function publish(n){release.head=release.heads[n-1];setRelease(release);}
  const ctx=await browser.newContext({...options,viewport:{width:390,height:812},hasTouch:true,isMobile:type==='chromium',colorScheme:'light'});
  try{
    publish(1);
    let page=await ctx.newPage();
    await page.goto(url('reading'));await ready(page,1);
    await page.locator('#firstLoad').waitFor({state:'hidden'});
    assert.equal(await page.locator('#loadPercent').textContent(),'100%');
    assert.equal(await page.locator('#app').getAttribute('data-appearance'),'dark');
    const marker=await page.locator('#stream .opening-read').getAttribute('id');
    await page.locator('#unreadJump').waitFor({state:'hidden'});
    await page.locator('#latest').waitFor({state:'hidden'});
    await pane(page).evaluate(el=>{el.scrollTop=0;});
    await page.locator('#latest').waitFor({state:'visible'});
    publish(2);await renew(page);await ready(page,2);
    await badge(page,count);
    await page.locator('#unreadJump').click();
    const top=await offset(page,1);
    assert.ok(top>=50&&top<=105,top);
    await page.locator('#'+key(1)+' .nativeMedia').evaluate(slot=>{
      const img=document.createElement('img');img.src='./reader-corgi-180.png';img.alt='';
      img.style.cssText='display:block;width:180px;height:1700px';slot.append(img);
    });
    const previous=page.locator('#'+key(1)).locator('xpath=preceding-sibling::*[starts-with(@id,"m-")][1]');
    await previous.evaluate(el=>{el.style.paddingBottom='260px';});
    await pause(page);
    assert.ok(Math.abs(await offset(page,1)-top)<2);
    // Change the scroll offset in one step without a wheel or touch gesture.
    const duringMotion=await pane(page).evaluate(async el=>{
      let minimum=Infinity;
      for(let i=0;i<18;i++){
        el.scrollTop+=240;
        await new Promise(resolve=>requestAnimationFrame(resolve));
        minimum=Math.min(minimum,Number(document.querySelector('#unreadJump').dataset.count));
      }
      return minimum;
    });
    assert.ok(duringMotion<count,'count updates during continuous motion');
    await page.waitForFunction(n=>Number(document.querySelector('#unreadJump').dataset.count)<n,count);
    const afterDrag=Number(await page.locator('#unreadJump').getAttribute('data-count'));
    assert.ok(afterDrag>0);
    await search(page,500);
    await page.waitForFunction(n=>Number(document.querySelector('#unreadJump').dataset.count)<n,afterDrag);
    const afterJump=Number(await page.locator('#unreadJump').getAttribute('data-count'));
    assert.ok(afterJump<=300&&afterJump>0,afterJump);
    await search(page,100);
    await badge(page,afterJump);
    if(await page.locator('#stream .opening-read').count())assert.equal(await page.locator('#stream .opening-read').getAttribute('id'),marker);
    assert.ok(marker);

    await page.waitForTimeout(350);
    const saved=await offset(page,100);
    await page.reload();await ready(page,2);
    await badge(page,afterJump);
    await page.locator('#firstLoad').waitFor({state:'hidden'});
    assert.ok(Math.abs(await offset(page,100)-saved)<3);
    assert.equal(await page.locator('#unreadJump').getAttribute('data-direction'),'down');
    const capture=page=>pane(page).evaluate(el=>{
      const top=el.getBoundingClientRect().top;
      const row=Array.from(el.querySelectorAll('[id^="m-"]')).find(node=>node.getBoundingClientRect().bottom>top);
      return {id:row.id,offset:row.getBoundingClientRect().top-top};
    });
    const beforeClose=await capture(page);
    await page.close();
    page=await ctx.newPage();
    await page.goto(url('reading'));await ready(page,2);
    await page.locator('#firstLoad').waitFor({state:'hidden'});
    const reopened=await capture(page);
    assert.equal(reopened.id,beforeClose.id,'fresh tab restores the last viewed historical message');
    assert.ok(Math.abs(reopened.offset-beforeClose.offset)<3,JSON.stringify({beforeClose,reopened}));
    await badge(page,afterJump);
    report('VIEWPORT-REOPEN','PASS',{engine:type,before:beforeClose,after:reopened});
    await pane(page).evaluate(el=>el.scrollBy({top:4800,behavior:'smooth'}));
    await page.locator('#latest').click();
    assert.equal(await tail(page),true);
    await badge(page,0);
    await page.locator('#latest').waitFor({state:'hidden'});
    await page.locator('#unreadJump').waitFor({state:'hidden'});
    const before=await pane(page).evaluate(el=>el.scrollTop);
    await pane(page).hover();
    await page.mouse.wheel(0,-350);
    await page.waitForFunction(n=>document.querySelector('#stream').scrollTop<n-10,before);
    await badge(page,0);
  }finally{await ctx.close();}
  report('READING','PASS',{engine:type,viewport:390,cold:true,reload:true,unread:count,
    offsetJump:true,monotonic:true,mediaReflow:true,boundaryButton:true,bottomButton:true,nextInput:true});
}
