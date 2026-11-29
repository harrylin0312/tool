import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createReader} from '../controller.mjs';
import {openArrivals,sealArrivals,unseenArrivals} from '../arrivals.mjs';
import {encryptSegment,sealManifest,sha,random} from '../../snapshot-v2/protocol.mjs';

const id=n=>'message_'+n.toString(16).padStart(64,'0');
const native=fileURLToPath(new URL('../../native-v2',import.meta.url));

test('publisher reads actual P2 replay and filters edits, translations and historical creations',async t=>{
  const work=mkdtempSync(join(tmpdir(),'p41-events-'));
  t.after(()=>rmSync(work,{recursive:true,force:true}));
  const repo=join(work,'repo');
  const snapshot=JSON.parse(execFileSync('python3',['-c',`
import sys,json
from core.repository import Repository
from core.model import object_id
with Repository(sys.argv[1],initialize=True) as repo:
    with repo.transaction(write=True):
        for n, old in [(1,True),(2,False),(3,True),(4,False)]:
            repo.put("10","message",{"id":str(n),"body":"test","type":1},"fixture",old)
        repo.put("10","message",{"id":"2","body":"edited","type":1},"fixture",False)
    repo.translate(object_id("10","message","2"),"zh-Hant",2,"譯文")
    print(json.dumps({"generation":repo.generation,"watermark":str(repo.watermark()),
        "ids":[object_id("10","message",str(n)) for n in (2,4)]}))
`,repo],{cwd:native}));
  const dataset=random(16),secret=random(32),generation=snapshot.generation,end=snapshot.watermark;
  const checkpoint=await encryptSegment({mode:'snapshot',schema_version:'2',generation,start:'0',end,
    replace_legacy_and_mappings:true,records:[]},dataset,secret,2**18,()=>{});
  const manifest={protocol:1,dataset,generation,end,revision:'1',publishedAt:new Date().toISOString(),
    transitions:[{generation,revision:'1'}],checkpoint,deltas:[]};
  const envelope=await sealManifest(manifest,secret),path=join(work,'manifest.json');
  writeFileSync(path,envelope);
  const script=fileURLToPath(new URL('../publish-events.mjs',import.meta.url));
  const params=[script,'--repo',repo,'--dataset',dataset,'--manifest',path,'--destination',work];
  assert.equal(JSON.parse(execFileSync(process.execPath,params,{input:secret})).events,2);
  const digest=await sha(envelope);
  const bytes=readFileSync(join(work,'events',digest+'.bin'));
  assert.deepEqual((await openArrivals({dataset,digest,manifest},secret,bytes)).events,
    [['2',snapshot.ids[0]],['4',snapshot.ids[1]]]);
  assert.equal(JSON.parse(execFileSync(process.execPath,params,{input:secret})).events,2);
  await assert.rejects(openArrivals({dataset,digest:random(32),manifest},secret,bytes));
});

test('coverage, generation and repeated arrivals remain conservative across skip, compaction and offline',async()=>{
  const dataset=random(16),secret=random(32),generation=random(16),blocks=new Map(),sidecars=new Map();
  let active,record,offline=false;
  const source={manifest:async()=>{if(offline)throw Error('offline');return active.bytes},
    block:async h=>blocks.get(h),events:async digest=>{if(!sidecars.has(digest))throw Error('missing');return sidecars.get(digest)}};
  const cache={load:async()=>record??null,commit:async(_d,_expect,r)=>{record=r}};
  let delivered;
  const reader=createReader({dataset,secret,source,cache,
    onState:({phase,visible})=>{if(phase==='arrivals')delivered?.(visible.arrivals);}});
  const entry=(n,scope='1')=>({section:'object',value:{object:{kind:'message',id:id(n),native_id:String(n),
    data:{type:'1',scope,body:'fixture'}},translations:[],thread_member:scope==='2'?{message:id(n),thread_native:'1'}:null}});
  async function release(revision,end,g,rows,events,start='0'){
    const checkpoint=await encryptSegment({mode:'snapshot',schema_version:'2',generation:g,start:'0',end,
      replace_legacy_and_mappings:true,records:rows},dataset,secret,2**18,(h,b)=>blocks.set(h,b));
    const manifest={protocol:1,dataset,generation:g,end,revision:String(revision),publishedAt:new Date().toISOString(),
      transitions:[{generation,revision:'1'},...(g===generation?[]:[{generation:g,revision:String(revision)}])],checkpoint,deltas:[]};
    const bytes=await sealManifest(manifest,secret),digest=await sha(bytes);
    active={bytes,digest,manifest};
    if(events)sidecars.set(digest,await sealArrivals({dataset,digest,manifest},secret,{version:1,start,events}));
  }
  await release(1,'10',generation,[entry(1)],[['10',id(1)]]);
  assert.deepEqual((await reader.refresh()).arrivals,[]);
  await release(3,'30',generation,[entry(1),entry(2),entry(3,'2'),entry(4)],
    [['15',id(2)],['20',id(3)],['22',id(4)]],'11');
  assert.deepEqual((await reader.refresh()).arrivals,[]);
  offline=true;assert.deepEqual((await reader.refresh({offline:true})).arrivals,[]);offline=false;
  sidecars.set(active.digest,await sealArrivals({...active,dataset},secret,{version:1,start:'10',
    events:[['15',id(2)],['20',id(3)],['22',id(4)]]}));
  const arrivals=new Promise(resolve=>{delivered=resolve;});
  assert.deepEqual((await reader.refresh()).arrivals,[]);
  assert.deepEqual(await arrivals,[id(2),id(4)]);
  assert.deepEqual((await reader.refresh()).arrivals,[]);
  const reopened=createReader({dataset,secret,source,cache});
  assert.deepEqual((await reopened.refresh({offline:true})).arrivals,[]);
  await release(4,'40',generation,[entry(1),entry(2),entry(4),entry(5)],null);
  await reader.refresh();
  reader.markRead();
  sidecars.set(active.digest,await sealArrivals({...active,dataset},secret,
    {version:1,start:'30',events:[['40',id(5)]]}));
  assert.deepEqual((await reader.refresh()).arrivals,[]);
  await release(5,'0',random(16),[entry(1)],[]);
  assert.deepEqual((await reader.refresh()).arrivals,[]);
  assert.throws(()=>unseenArrivals({start:'11',events:[]},'10',[]));
  await assert.rejects(sealArrivals({...active,dataset},secret,{version:1,start:'0',
    events:[['1',id(2)],['2',id(2)]]}));
});


test('publisher rejects the missing end of an empty interval in real P2 replay',async t=>{
  const work=mkdtempSync(join(tmpdir(),'p42-watermark-'));
  t.after(()=>rmSync(work,{recursive:true,force:true}));
  const repo=join(work,'repo'),manifestPath=join(work,'manifest.json');
  const generation=execFileSync('python3',['-c',`
import sys
from core.repository import Repository
with Repository(sys.argv[1],initialize=True) as repo:
    with repo.transaction(write=True):
        repo.put("10","message",{"id":"1","body":"first","type":1},"fixture",True)
        repo.db.execute("UPDATE sqlite_sequence SET seq=8 WHERE name='events'")
        repo.put("10","message",{"id":"2","body":"second","type":1},"fixture",False)
    assert [row["seq"] for row in repo.replay(repo.generation,0,10)] == [1,9]
    print(repo.generation)
`,repo],{cwd:native,encoding:'utf8'}).trim();
  const dataset=random(16),secret=random(32);
  async function publish(end,after,g=generation){
    const checkpoint=await encryptSegment({mode:'snapshot',schema_version:'2',generation:g,start:'0',end,
      replace_legacy_and_mappings:true,records:[]},dataset,secret,2**18,()=>{});
    const manifest={protocol:1,dataset,generation:g,end,revision:'1',publishedAt:new Date().toISOString(),
      transitions:[{generation:g,revision:'1'}],checkpoint,deltas:[]};
    const envelope=await sealManifest(manifest,secret),digest=await sha(envelope);
    writeFileSync(manifestPath,envelope);
    const result=spawnSync(process.execPath,[fileURLToPath(new URL('../publish-events.mjs',import.meta.url)),
      '--repo',repo,'--dataset',dataset,'--manifest',manifestPath,'--destination',work,'--after',after],{input:secret});
    const sidecar=join(work,'events',digest+'.bin');
    if(!existsSync(sidecar))return {status:result.status,index:null};
    return {status:result.status,index:await openArrivals({dataset,manifest,digest},secret,readFileSync(sidecar))};
  }
  for(const after of ['0','5'])
    assert.deepEqual(await publish('5',after),{status:1,index:null});
  for(const end of ['0','1','9'])
    assert.deepEqual(await publish(end,end),{status:0,index:{version:1,start:end,events:[]}});
  const nonempty=await publish('9','1');
  assert.equal(nonempty.status,0);
  assert.deepEqual(nonempty.index.events.map(([seq])=>seq),['9']);
  assert.deepEqual(await publish('9','9',random(16)),{status:1,index:null});
});
