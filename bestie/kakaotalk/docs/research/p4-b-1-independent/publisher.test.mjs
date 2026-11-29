import assert from 'node:assert/strict';
import {spawnSync, execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';

const root = resolve(process.env.QA_CANDIDATE_ROOT);
const load = name => import(pathToFileURL(join(root,name)));
const {destination, initialize, run} = await load('snapshot-v2/publisher.mjs');
const {encryptSegment, openManifest, sealManifest, sha, random, encode} = await load('snapshot-v2/protocol.mjs');
const {openArrivals, sealArrivals} = await load('reader-v2/arrivals.mjs');
const native = join(root,'native-v2');
const script = join(root,'reader-v2/publish-events.mjs');

test('P3 release and independently built index stay bound across an append, checkpoint and interruption', async t => {
  const temp = mkdtempSync(join(tmpdir(),'p41-publisher-'));
  t.after(() => rmSync(temp,{recursive:true,force:true}));
  const repo=join(temp,'repo'), work=join(temp,'work'), data=join(temp,'data'), side=join(temp,'isolated');
  const secret=random(32);
  const write = (stage) => execFileSync('python3',['-c',`
import json, sys
from core.model import object_id
from core.repository import Repository
stage = sys.argv[2]
with Repository(sys.argv[1], initialize=stage == "first") as repo:
    with repo.transaction(write=True):
        if stage == "first":
            repo.put("10","message",{"id":"1","type":1,"scope":1,"body":"QA base"},"fixture",True)
        else:
            n = "2" if stage == "second" else "4"
            if stage == "second":
                repo.db.execute("UPDATE sqlite_sequence SET seq=8 WHERE name='events'")
            repo.put("10","message",{"id":n,"type":1,"scope":1,"body":"QA_PRIVATE_BODY"},"fixture",False)
            if stage == "second":
                repo.put("10","message",{"id":"1","type":1,"scope":1,"body":"QA edit"},"fixture",False)
                repo.put("10","message",{"id":"3","type":1,"scope":1,"body":"QA late"},"fixture",True)
    if stage == "second":
        repo.translate(object_id("10","message","1"),"zh-Hant",2,"翻譯")
    print(json.dumps(repo.replay(repo.generation,0,100)))
`,repo,stage],{cwd:native,encoding:'utf8'});
  write('first');
  initialize(work,data,repo,null,{maxDeltas:1});
  const config=JSON.parse(readFileSync(join(work,'config.json')));
  const {dataset}=config;
  const publish=async()=>{
    await run(work,config,secret,{command:'publish',trigger:'manual'});
    const bytes=destination(data).readHead();
    const manifest=await openManifest(bytes,secret,dataset);
    return {bytes,manifest,digest:await sha(bytes),dataset};
  };
  const base=await publish();
  write('second');
  const delta=await publish();
  const events=JSON.parse(write('third'));
  const compact=await publish();
  assert.equal(delta.manifest.deltas.length,1);
  assert.equal(compact.manifest.deltas.length,0);
  const stage=join(temp,'staged.json');
  const command=(context,...extra)=>{
    writeFileSync(stage,context.bytes);
    return spawnSync(process.execPath,[script,'--repo',repo,'--dataset',dataset,
      '--manifest',stage,'--destination',side,...extra],{input:secret,encoding:'utf8'});
  };
  const path=context=>join(side,'events',context.digest+'.bin');
  assert.equal(existsSync(path(delta)),false);
  assert.equal(command(delta,'--after',base.manifest.end).status,0);
  const bytes=readFileSync(path(delta));
  const actual=events.filter(event=>event.kind==='message.created'&&event.change.historical===false);
  assert.deepEqual((await openArrivals(delta,secret,bytes)).events, [[String(actual[0].seq),actual[0].object_id]]);
  assert.equal(command(delta,'--after',base.manifest.end).status,0);
  const changedWindow=command(delta);
  assert.equal(changedWindow.status,1);
  assert.deepEqual(readFileSync(path(delta)),bytes);
  assert.equal(command(compact,'--after',base.manifest.end).status,0);
  assert.deepEqual((await openArrivals(compact,secret,readFileSync(path(compact)))).events,
    actual.map(event=>[String(event.seq),event.object_id]));
  assert.equal(command(base,'--after',compact.manifest.end).status,1);
  assert.equal(existsSync(path(base)),false);
  const gap = '5';
  assert.equal(events.some(event=>String(event.seq)===gap),false);
  const gapCheckpoint=await encryptSegment({schema_version:'2',mode:'snapshot',
    generation:base.manifest.generation,start:'0',end:gap,replace_legacy_and_mappings:true,records:[]},
    dataset,secret,2**18,()=>{});
  const gapManifest={...base.manifest,end:gap,checkpoint:gapCheckpoint};
  const gapBytes=await sealManifest(gapManifest,secret);
  const gapContext={dataset,manifest:gapManifest,bytes:gapBytes,digest:await sha(gapBytes)};
  assert.equal(command(gapContext,'--after','0').status,1);
  assert.equal(command(gapContext,'--after',gap).status,0);
  assert.deepEqual(await openArrivals(gapContext,secret,readFileSync(path(gapContext))),
    {version:1,start:gap,events:[]});
  t.diagnostic('FAIL P4B1-QA-04: zero-length interval accepted a signed Manifest end missing from P2 replay');
  assert.equal(bytes.includes(Buffer.from('QA_PRIVATE_BODY')),false);
  assert.equal(bytes.includes(Buffer.from(secret)),false);
  for(const context of [compact,{...delta,dataset:random(16)},
    {...delta,manifest:{...delta.manifest,generation:random(16)}}])
    await assert.rejects(openArrivals(context,secret,bytes));
  for(const offset of [0,32,44,bytes.length-1]){
    const changed=Uint8Array.from(bytes);
    changed[offset]^=1;
    await assert.rejects(openArrivals(delta,secret,changed));
  }
  const parsed=await openArrivals(delta,secret,bytes);
  assert.notDeepEqual(await sealArrivals(delta,secret,parsed),Uint8Array.from(bytes));
  // Build authenticated malformed plaintext independently of the candidate sealer.
  const associated=encode(['kakao-reader/p4b-arrivals/v1',dataset,delta.manifest.generation,delta.manifest.end,delta.digest]);
  const salt=crypto.getRandomValues(new Uint8Array(32));
  const raw=await crypto.subtle.importKey('raw',Buffer.from(secret,'hex'),'HKDF',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:associated},raw,
    {name:'AES-GCM',length:256},false,['encrypt']);
  const [one,two]=actual.map(event=>event.object_id);
  const end=BigInt(delta.manifest.end);
  for(const malformed of [
    [['1',one],['1',two]],
    [['2',one],['1',two]],
    [['1',one],['2',one]],
    [[String(end+1n),two]]
  ]){
    const nonce=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:associated},key,
      encode({version:1,start:'0',events:malformed}));
    await assert.rejects(openArrivals(delta,secret,Buffer.concat([salt,nonce,Buffer.from(ciphertext)])));
  }
});
