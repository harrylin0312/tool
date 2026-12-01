import assert from 'node:assert/strict';
import {encryptSegment,random,sealManifest,sha} from '../../snapshot-v2/protocol.mjs';
import {sealArrivals} from '../arrivals.mjs';

const gate=()=>{
  let release;
  const wait=new Promise(resolve=>{release=resolve;});
  return {wait,release};
};

async function cacheRecord(page,dataset,change){
  return page.evaluate(({dataset,change})=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('kakao-reader-v2-cipher-cache');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('datasets',change?'readwrite':'readonly');
      const store=tx.objectStore('datasets'),read=store.get(dataset);
      let record;
      read.onsuccess=()=>{
        record=read.result;
        if(!change)return;
        const [field,form]=change;
        if(form==='missing')delete record[field];
        if(form==='null')record[field]=null;
        if(form==='wrong-type')record[field]='wrong type';
        if(form==='bad-map')record[field].set('invalid hash',new Uint8Array(1));
        if(form==='missing-block')record[field].delete([...record[field].keys()].at(-1));
        if(form==='alter-block')record[field].values().next().value[0]^=1;
        if(form==='truncated')record[field]=record[field].slice(0,7);
        if(form==='wrong-mac'){
          const envelope=JSON.parse(new TextDecoder().decode(record[field]));
          envelope.mac=(envelope.mac[0]==='0'?'1':'0')+envelope.mac.slice(1);
          record[field]=new TextEncoder().encode(JSON.stringify(envelope));
        }
        if(form==='bad-structure')record[field]=new TextEncoder().encode('{"body":[],"mac":false}');
        store.put(record,dataset);
      };
      tx.oncomplete=()=>{
        db.close();
        resolve(record&&{digest:record.digest,envelope:record.envelope instanceof Uint8Array?[...record.envelope]:record.envelope,
          blocks:record.blocks instanceof Map?[...record.blocks].map(([hash,bytes])=>[hash,[...bytes]]):record.blocks});
      };
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  }),{dataset,change});
}

export async function runTargeted({browser,options,type,fixture,url,ready,state,renew,tick,id,dataset,secret,generation,
  indexes,indexGates,report,frontOrigin,setRelease,setInterrupted,setBlockGate}){
  const release=await fixture(750);
  setRelease(release);
  const repairDigest=await sha(release.heads[2]),newest=await sha(release.heads[3]);
  const envelope=[...release.heads[2]];
  const contexts=[];
  const context=async()=>{const ctx=await browser.newContext(options);contexts.push(ctx);return ctx;};
  const open=async(ctx,label)=>{const page=await ctx.newPage();await page.goto(url(label));return page;};
  const record=(page,...change)=>cacheRecord(page,dataset,change.length?change:null);
  const verified=async(page,version)=>{
    await ready(page,version);
    assert.equal(await page.locator('#status').innerText(),'已驗證版本 '+version);
  };
  const complete=async(page,version)=>{
    const stored=await record(page);
    const manifest=release.versions[version-1];
    const required=[manifest.checkpoint,...manifest.deltas].flatMap(segment=>segment.blocks);
    assert.equal(stored.digest,await sha(release.heads[version-1]));
    assert.deepEqual(stored.envelope,[...release.heads[version-1]]);
    assert.equal(stored.blocks.length,required.length);
    const blocks=new Map(stored.blocks);
    for(const {hash,bytes} of required){
      assert.equal(blocks.get(hash).length,bytes);
      assert.equal(await sha(Uint8Array.from(blocks.get(hash))),hash);
    }
  };
  const ask=async(page,accept)=>{
    const dialog=page.waitForEvent('dialog').then(async dialog=>{
      assert.match(dialog.message(),/失去.*本機版本下界.*已認證的舊版本/);
      await (accept?dialog.accept():dialog.dismiss());
    });
    await Promise.all([dialog,page.locator('#status').click()]);
  };
  const history=async(page)=>{
    await page.locator('[data-panel=search]').click();
    await page.locator('#query').fill('唯一舊段 QA');
    await page.locator('#results .content').click();
  };
  const recoverable=async(page)=>{
    await state(page,'點此恢復');
    assert.equal(await page.locator('#stream [id^="m-"]').count(),0);
  };
  const notifications=page=>page.evaluate(()=>{
    for(let i=0;i<12;i++)dispatchEvent(new Event('online'));
  });
  async function sidecar(version,events){
    const digest=await sha(release.heads[version-1]);
    const file=digest+'.bin';
    indexes.set(file,await sealArrivals({dataset,digest,manifest:release.versions[version-1]},secret,
      {version:1,start:'101',events}));
    return file;
  }

  try{
    const cacheCtx=await context();
    release.head=release.heads[2];
    const base=await open(cacheCtx,'repair-base');
    await verified(base,3);
    const timings=[];
    for(const form of ['null','missing','wrong-type','bad-map','missing-block','alter-block']){
      await record(base,'blocks',form);
      const start=performance.now();
      const page=await open(cacheCtx,'blocks-'+form);
      await verified(page,3);
      timings.push(Math.round(performance.now()-start));
      await complete(page,3);
      await page.close();
    }
    await record(base,'blocks','null');
    release.head=release.heads[1];
    const blocked=await open(cacheCtx,'blocks-rollback');
    await state(blocked,'無法驗證資料');
    assert.equal(await blocked.locator('#status').getAttribute('data-recover'),'no');
    assert.equal(await blocked.locator('#stream [id^="m-"]').count(),0);
    assert.deepEqual(await record(base),{digest:repairDigest,envelope,blocks:null});
    release.head=release.heads[3];setInterrupted(true);
    const interrupted=await open(cacheCtx,'blocks-interrupted');
    await state(interrupted,'無法驗證資料');
    assert.deepEqual(await record(base),{digest:repairDigest,envelope,blocks:null});
    setInterrupted(false);
    const tabs=await Promise.all(['first','second'].map(name=>open(cacheCtx,'blocks-race-'+name)));
    await Promise.all(tabs.map(page=>verified(page,4)));
    await complete(base,4);
    await cacheCtx.close();
    report('P4B1-QA-01','PASS',{sameRevisionMs:timings,checked:'container shapes, damaged/missing block, rollback, network, concurrent upgrade'});

    if(type==='chromium'){
      const ctx=await context();
      release.head=release.heads[2];
      const base=await open(ctx,'quota-base');
      await verified(base,3);
      await record(base,'blocks','null');
      const cdp=await ctx.newCDPSession(base);
      await cdp.send('Storage.overrideQuotaForOrigin',{origin:frontOrigin,quotaSize:1});
      assert.ok((await cdp.send('Storage.getUsageAndQuota',{origin:frontOrigin})).overrideActive);
      await tick(31000);
      release.head=release.heads[3];
      const limited=await open(ctx,'quota-broken-container');
      await state(limited,'無法驗證資料');
      assert.deepEqual(await record(base),{digest:repairDigest,envelope,blocks:null});
      await cdp.send('Storage.overrideQuotaForOrigin',{origin:frontOrigin});
      await renew(limited);await verified(limited,4);await complete(limited,4);
      await ctx.close();
      report('P4B1-QA-01-QUOTA','PASS','Real Chromium quota rejected the repair and preserved the authenticated floor');
    }

    const recoveryCtx=await context();
    release.head=release.heads[2];
    const original=await open(recoveryCtx,'envelope-base');
    await verified(original,3);
    for(const form of ['null','missing','wrong-type','truncated','wrong-mac','bad-structure']){
      const corrupted=await record(original,'envelope',form);
      const page=await open(recoveryCtx,'envelope-'+form);
      await recoverable(page);
      await ask(page,false);
      assert.deepEqual(await record(original),corrupted);
      await ask(page,true);
      await verified(page,3);
      await complete(page,3);
      await page.close();
    }
    await record(original,'envelope','null');
    const older=await open(recoveryCtx,'older-confirmation');
    await recoverable(older);
    const newer=await open(recoveryCtx,'other-tab-confirmation');
    await recoverable(newer);
    release.head=release.heads[3];
    await ask(newer,true);
    await verified(newer,4);
    await ask(older,true);
    await older.getByText('快取已更動，請到設定更新資料後再次確認',{exact:true}).waitFor();
    await ask(older,true);
    assert.equal((await record(newer)).digest,newest);
    release.head=release.heads[2];
    const replay=await open(recoveryCtx,'replay-after-stale-confirmation');
    await state(replay,'保留版本 4');
    await complete(replay,4);
    await recoveryCtx.close();
    report('P4B1-QA-02','PASS','All envelope forms enter confirmation; cancel preserves data; stale and repeated confirmation preserve the newer record');

    const chatCtx=await context();
    release.head=release.heads[0];
    const page=await open(chatCtx,'gated-sidecar');
    await verified(page,1);await history(page);
    const second=await sidecar(2,[['102',id('message',751)]]);
    await sidecar(3,[['102',id('message',751)],['103',id('message',752)]]);
    const slow=gate();indexGates.set(second,slow.wait);
    const fetchSecond=page.waitForRequest(req=>req.url().endsWith(second));
    release.head=release.heads[1];
    await renew(page);await fetchSecond;await verified(page,2);
    release.head=release.heads[2];
    const start=performance.now();
    await page.locator('[data-panel=settings]').click();
    await page.locator('#refreshData').click();
    await renew(page);await verified(page,3);
    const ms=Math.round(performance.now()-start);
    await page.getByText('2 則新訊息',{exact:true}).waitFor();
    slow.release();indexGates.delete(second);
    await tick(200);
    assert.equal(await page.locator('#status').innerText(),'已驗證版本 3');
    assert.equal(await page.locator('#latest span').innerText(),'2 則新訊息');
    await page.locator('#latest').click();
    await page.locator('#latest').waitFor({state:'hidden'});
    await chatCtx.close();

    const pendingCtx=await context();
    release.head=release.heads[0];
    const pending=await open(pendingCtx,'pending-chat');
    await verified(pending,1);
    await history(pending);
    await pendingCtx.setOffline(true);
    await renew(pending);await state(pending,'保留版本 1');
    release.head=release.heads[1];
    const blocks=gate();setBlockGate(blocks.wait);
    let heads=0;
    pending.on('request',request=>{if(request.url().endsWith('/manifest.json'))heads++;});
    const fetchBlock=pending.waitForRequest(req=>req.url().includes('/blocks/'));
    await pendingCtx.setOffline(false);
    await fetchBlock;
    release.head=release.heads[2];
    await notifications(pending);
    blocks.release();setBlockGate(null);
    await verified(pending,3);
    assert.equal(heads,2);
    await pendingCtx.close();

    const validationCtx=await context();
    await validationCtx.addInitScript(()=>{
      const decrypt=SubtleCrypto.prototype.decrypt;
      SubtleCrypto.prototype.decrypt=async function(algorithm,...args){
        const associated=algorithm.additionalData;
        if(associated&&new TextDecoder().decode(associated).includes('kakao-reader/p4b-arrivals/v1')){
          const result=await decrypt.call(this,algorithm,...args);
          await new Promise(resolve=>{window.releaseValidation=resolve;});
          return result;
        }
        return decrypt.call(this,algorithm,...args);
      };
    });
    release.head=release.heads[0];
    const validating=await open(validationCtx,'validation');
    await verified(validating,1);await history(validating);
    release.head=release.heads[1];
    await renew(validating);await verified(validating,2);
    await validating.waitForFunction(()=>window.releaseValidation);
    await validating.locator('#latest').click();
    await validating.locator('#latest').waitFor({state:'hidden'});
    await history(validating);
    await validating.evaluate(()=>{window.releaseValidation();delete window.releaseValidation;});
    await tick(150);
    assert.equal(await validating.locator('#latest span').count(),0);
    release.head=release.heads[2];
    await renew(validating);await verified(validating,3);
    await validating.waitForFunction(()=>window.releaseValidation);
    const nextGeneration=random(16);
    const checkpoint=await encryptSegment({mode:'snapshot',schema_version:'2',generation:nextGeneration,
      start:'0',end:'0',replace_legacy_and_mappings:true,records:[]},dataset,secret,524288,(hash,bytes)=>release.blocks.set(hash,bytes));
    release.head=await sealManifest({...release.versions[2],generation:nextGeneration,revision:'4',end:'0',checkpoint,deltas:[],
      transitions:[{generation,revision:'1'},{generation:nextGeneration,revision:'4'}]},secret);
    await renew(validating);await verified(validating,4);
    await validating.evaluate(()=>window.releaseValidation());
    await tick(150);
    assert.equal(await validating.locator('#latest span').count(),0);
    assert.equal(await validating.locator('#status').innerText(),'已驗證版本 4');
    await validationCtx.close();
    report('P4B1-QA-03','PASS',{revision3MsWhileRevision2IndexBlocked:ms,
      checked:'one pending primary refresh, 12 notifications, offline/online, read cursor, stale index, generation change'});
  }finally{
    setInterrupted(false);setBlockGate(null);
    indexGates.clear();
    await Promise.all(contexts.map(ctx=>ctx.close()));
  }
}
