import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createPrivateKey} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {run} from '../../snapshot-v2/publisher.mjs';
import {sha} from '../../snapshot-v2/protocol.mjs';
import {releases} from '../publish.mjs';

const fixture=fileURLToPath(new URL('../../snapshot-v2/tests/fixture.py',import.meta.url));
const manage=fileURLToPath(new URL('../manage.mjs',import.meta.url));
const exec=(tool,...args)=>execFileSync(tool,args,{stdio:'pipe'});

test('restarts at the last complete Live head and finishes the exact staged P3 revision',async t=>{
  const dir=mkdtempSync('/tmp/kakao-live-publish-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'p2.sqlite'),state=join(dir,'state'),plan=join(dir,'config.json');
  exec('python3',fixture,repo,'initial','2');
  writeFileSync(plan,JSON.stringify({repo}));
  exec('node',manage,'init',state,plan);
  exec('node',manage,'once',state);
  const read=name=>readFileSync(join(state,name));
  const first=read('live-head.json');
  const cfg=JSON.parse(read('publisher/config.json'));
  const key=createPrivateKey(read('publisher.pem')),secret=read('reader.key').toString().trim();
  exec('python3',fixture,repo,'B','0');
  const staged=await run(join(state,'publisher'),cfg,secret,{command:'publish',trigger:'manual'});
  const second=read('encrypted/manifest.json');
  assert.equal(staged.revision,'2');
  assert.notDeepEqual(second,first);
  assert.deepEqual(read('live-head.json'),first);
  const publisher=releases(state,cfg,secret,key);
  await publisher.recover();
  assert.equal(publisher.current.digest,await sha(first));
  const proof=join(state,'encrypted/events',await sha(second)+'.bin');
  writeFileSync(proof,Buffer.alloc(60)); // Crash residue or altered staged bytes.
  await assert.rejects(publisher.publish(staged.generation));
  assert.deepEqual(read('live-head.json'),first);
  assert.equal(existsSync(join(state,'encrypted/signatures',await sha(second)+'.bin')),false);
  rmSync(proof);
  assert.equal(await publisher.publish(staged.generation),true);
  assert.deepEqual(read('live-head.json'),second);
  assert.equal(await publisher.publish(staged.generation),false);
});
