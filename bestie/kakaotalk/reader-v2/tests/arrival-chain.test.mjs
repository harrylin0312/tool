import assert from 'node:assert/strict';
import {test} from 'node:test';
import {encode,sha} from '../../snapshot-v2/protocol.mjs';
import {readArrivalChain,writeArrivalChain} from '../arrival-chain.mjs';

test('arrival chain reuses blocks on translations and rejects missing or reordered blocks',async()=>{
  const secret='a'.repeat(64),dataset='b'.repeat(32),generation='c'.repeat(32),blocks=new Map();
  const manifest={dataset,generation,end:'5'};
  const index={version:1,start:'0',events:[['4','message_'+'1'.repeat(64)]]};
  const store=(hash,bytes)=>blocks.set(hash,bytes);
  const read=hash=>blocks.get(hash);
  const old=await writeArrivalChain(manifest,index,secret,store);
  const later={...manifest,end:'7'};
  const next=await writeArrivalChain(later,index,secret,store,{chain:old,index});
  assert.strictEqual(next,old);
  assert.equal(blocks.size,1);
  const appended={...index,events:[...index.events,['6','message_'+'2'.repeat(64)]]};
  const chain=await writeArrivalChain(later,appended,secret,store,{chain:old,index});
  const digest=await sha(encode(chain));
  assert.deepEqual(chain.segments[0],old.segments[0]);
  assert.deepEqual(await readArrivalChain(later,chain,digest,secret,read),appended);
  await assert.rejects(readArrivalChain({...later,generation:'f'.repeat(32)},chain,digest,secret,read));
  await assert.rejects(readArrivalChain(later,{...chain,segments:[...chain.segments].reverse()},digest,secret,read));
  await assert.rejects(readArrivalChain(later,chain,digest,secret,()=>undefined));
  await assert.rejects(readArrivalChain(later,chain,digest,secret,hash=>{
    const bytes=read(hash);
    return bytes.with(20,bytes[20]^1);
  }));
  await assert.rejects(writeArrivalChain(later,{...appended,events:[]},secret,store,{chain:old,index}));
});

test('arrival chain compacts at the delta bound and resets across generations',async()=>{
  const secret='a'.repeat(64),dataset='b'.repeat(32),generation='c'.repeat(32),blocks=new Map();
  const store=(hash,bytes)=>blocks.set(hash,bytes);
  let previous;
  for(let seq=1;seq<=26;seq++){
    const manifest={dataset,generation,end:String(seq)};
    const index={version:1,start:'0',events:[...(previous?.index.events??[]),
      [String(seq),'message_'+seq.toString(16).padStart(64,'0')]]};
    const chain=await writeArrivalChain(manifest,index,secret,store,previous);
    assert.equal(chain.segments.length,seq===26?1:seq);
    previous={chain,index};
  }
  const manifest={dataset,generation:'d'.repeat(32),end:'1'};
  const index={version:1,start:'0',events:[]};
  const reset=await writeArrivalChain(manifest,index,secret,store,previous);
  assert.equal(reset.segments.length,1);
  assert.deepEqual(await readArrivalChain(manifest,reset,await sha(encode(reset)),secret,hash=>blocks.get(hash)),index);
});

test('checkpoint can exceed the delta compaction budget with independently bounded objects',async()=>{
  const secret='a'.repeat(64),dataset='b'.repeat(32),generation='c'.repeat(32),blocks=new Map();
  const manifest={dataset,generation,end:'35001'};
  const events=Array.from({length:35000},(_,i)=>[String(i+1),'message_'+i.toString(16).padStart(64,'0')]);
  const index={version:1,start:'0',events};
  const store=(hash,bytes)=>blocks.set(hash,bytes);
  const chain=await writeArrivalChain(manifest,index,secret,store);
  assert.ok(chain.checkpointBlocks>1);
  assert.ok(chain.segments.reduce((sum,row)=>sum+row[3],0)>2*1024*1024);
  assert.ok(chain.segments.every(row=>row[3]<=1024*1024));
  const next={...index,events:[...events,['35001','message_'+'f'.repeat(64)]]};
  const extended=await writeArrivalChain(manifest,next,secret,store,{chain,index});
  assert.deepEqual(extended.segments.slice(0,-1),chain.segments);
  assert.deepEqual(await readArrivalChain(manifest,extended,await sha(encode(extended)),secret,
    hash=>blocks.get(hash)),next);
});
