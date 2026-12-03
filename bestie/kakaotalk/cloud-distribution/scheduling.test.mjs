import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {test} from 'node:test';
import {waitForHeadChanges} from './upload.mjs';

test('head watcher notices atomic replacement and combines rapid changes',async()=>{
  const root=await mkdtemp(join(tmpdir(),'kakao-head-watch-'));
  const staging=join(root,'staging');
  await mkdir(staging);
  let notifications=0,notify;
  const observed=new Promise(resolve=>{notify=resolve;});
  const close=waitForHeadChanges(root,()=>{notifications++;notify();});
  await delay(200);

  try{
    for(const body of ['first','second']){
      const next=join(staging,'candidate');
      await writeFile(next,body);
      await rename(next,join(root,'live-head.json'));
    }
    await Promise.race([observed,delay(2000,undefined,{ref:false}).then(()=>assert.fail('Head notification missing'))]);
    await delay(200);
    assert.equal(notifications,1);
  }finally{
    close();
    await rm(root,{recursive:true,force:true});
  }
});
