import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {test} from 'node:test';
import {encryptSegment,openManifest,random,sealManifest,sha} from '../../snapshot-v2/protocol.mjs';
import {sealArrivals,openArrivals} from '../../reader-v2/arrivals.mjs';
import {ReaderSession} from '../../reader-v2/cache.mjs';
import {pinnedPublisher,signaturePayload} from '../../reader-v2/authenticity.mjs';

const dataset=random(16),secret=random(32),generation=random(16),other=random(16);
const keys=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const trusted=keys(),attacker=keys();
const spki=trusted.publicKey.export({type:'spki',format:'der'}).toString('hex');
const signProof=async (m,d,index,key)=>({
  index,signature:sign('sha256',signaturePayload(m,d,await sha(index)),
    {key:key.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex')});
const create=async (revision,{room=dataset,gen=generation,transition='1',watermark=revision,key=trusted,
  ancestry=[{generation:gen,revision:transition}],end=String(watermark)}={})=>{
  const blocks=new Map();
  const checkpoint=await encryptSegment({mode:'snapshot',schema_version:'2',generation:gen,start:'0',
    end,replace_legacy_and_mappings:true,records:[]},room,secret,2**18,(hash,bytes)=>blocks.set(hash,bytes));
  const manifest={protocol:1,dataset:room,generation:gen,revision:String(revision),end,
    publishedAt:new Date().toISOString(),transitions:ancestry,checkpoint,deltas:[]};
  const envelope=await sealManifest(manifest,secret),digest=await sha(envelope);
  const index=await sealArrivals({dataset:room,manifest,digest},secret,{version:1,start:'0',events:[]});
  const proof=await signProof(manifest,digest,index,key);
  return {manifest,envelope,digest,proof,blocks};
};
const first=await create(1);
const second=await create(2);
const third=await create(3);
const pin={spki,digest:first.digest,generation,revision:'1'};
const bad=bytes=>Uint8Array.from(bytes,(x,i)=>i===bytes.length-1?x^1:x);

function readers(){
  let head=first,mirror=first,cacheRecord=null;
  const source=get=>({manifest:async()=>get().envelope,block:async id=>get().blocks.get(id),
    proof:async()=>get().proof});
  const cache={load:async()=>cacheRecord,commit:async (_d,_e,next)=>{cacheRecord=structuredClone(next);}};
  const verify=pinnedPublisher(pin,dataset);
  const authenticate=async (snapshot,proof)=>{
    await verify(snapshot,proof);
    return openArrivals({dataset,...snapshot},secret,proof.index);
  };
  return {session:(fallback=false)=>new ReaderSession({dataset,secret,cache,authenticate,
    source:source(()=>head),fallback:fallback?source(()=>mirror):null}),
    primary:next=>{head=next;},backup:next=>{mirror=next;},cached:()=>cacheRecord};
}

test('a reader-key holder, a wrong dataset and an unrelated publisher cannot authenticate',async()=>{
  const r=readers(),session=r.session();
  assert.equal((await session.refresh()).snapshot.digest,first.digest);
  const cases=[await create(2,{key:attacker}),await create(2,{room:random(16)}),
    {...second,proof:first.proof},{...second,envelope:bad(second.envelope)}];
  for(const badRelease of cases){
    r.primary(badRelease);
    const result=await session.refresh();
    assert.equal(result.state,'retained');
    assert.equal(result.snapshot.digest,first.digest);
    assert.equal(r.cached().digest,first.digest);
  }
  r.primary(second);
  assert.equal((await session.refresh()).snapshot.digest,second.digest);
});

test('missing or tampered index, signature or block does not replace the complete cache',async()=>{
  const r=readers(),session=r.session();
  await session.refresh();
  const [hash,cipher]=second.blocks.entries().next().value;
  for(const candidate of [
    {...second,proof:null},
    {...second,proof:{...second.proof,index:null}},
    {...second,proof:{...second.proof,index:bad(second.proof.index)}},
    {...second,blocks:new Map()},
    {...second,blocks:new Map([[hash,bad(cipher)]])},
  ]){
    r.primary(candidate);
    assert.equal((await session.refresh()).snapshot.digest,first.digest);
    assert.equal((await r.session().refresh({offline:true})).snapshot.digest,first.digest);
  }
  r.primary(second);
  assert.equal((await session.refresh()).snapshot.digest,second.digest);
});

test('mirror shares the authenticated floor and accepts only correctly chained generations',async()=>{
  const r=readers(),session=r.session(true);
  await session.refresh();
  r.primary(second);
  await session.refresh();
  r.primary({...third,proof:null});
  assert.equal((await session.refresh()).snapshot.digest,second.digest,'Older mirror cannot roll back');
  r.backup(third);
  assert.equal((await session.refresh()).snapshot.digest,third.digest);
  const fork=await create(4,{gen:other,transition:'1'});
  r.primary(fork);
  assert.equal((await session.refresh()).snapshot.digest,third.digest);
  const replacement=await create(4,{gen:other,transition:'4',watermark:0,
    ancestry:[{generation,revision:'1'},{generation:other,revision:'4'}]});
  r.primary(replacement);
  assert.equal((await session.refresh()).snapshot.digest,replacement.digest);
  r.primary(third);
  assert.equal((await r.session(true).refresh()).snapshot.digest,replacement.digest);
});

test('first trust refuses a different envelope at the pinned revision',async()=>{
  const r=readers();
  r.primary(await create(1));
  await assert.rejects(r.session().refresh(),/No verified snapshot/);
  assert.equal(r.cached(),null);
  r.primary(first);
  const result=await r.session().refresh();
  assert.equal((await openManifest(first.envelope,secret,dataset)).revision,result.snapshot.manifest.revision);
});
