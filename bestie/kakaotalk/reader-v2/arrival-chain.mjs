import {check,decimal,encode,sha} from '../snapshot-v2/protocol.mjs';
import {openArrivals,sealArrivals} from './arrivals.mjs';

const format=2,maxDeltas=24,maxDeltaBytes=2*1024*1024,maxBlockBytes=1024*1024,maxCheckpointBlocks=512,rowsPerBlock=10000;
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const scope=(dataset,generation,end,digest)=>({dataset,manifest:{generation,end},digest});
const segmentScope=async(dataset,generation,start,end,parent)=>
  scope(dataset,generation,end,await sha(encode(['kakao-reader/arrival-chain/segment',format,dataset,generation,start,end,parent])));

function validateChain(chain,manifest){
  check(chain.version===format&&chain.dataset===manifest.dataset&&chain.generation===manifest.generation,
    'Arrival chain scope mismatch');
  check(hex(chain.dataset,32)&&hex(chain.generation,32)&&Array.isArray(chain.segments)&&
    Number.isInteger(chain.checkpointBlocks)&&chain.checkpointBlocks>=1&&chain.checkpointBlocks<=maxCheckpointBlocks&&
    chain.segments.length>=chain.checkpointBlocks&&chain.segments.length<=chain.checkpointBlocks+maxDeltas,'Invalid arrival chain');
  let end='0',total=0;
  const seen=new Set();
  for(const [position,segment] of chain.segments.entries()){
    check(Array.isArray(segment)&&segment.length===4,'Invalid arrival descriptor');
    const [start,next,digest,bytes]=segment;
    check(start===end&&decimal(next)>=decimal(start)&&(seen.size===0||next!==start)&&
      hex(digest,64)&&!seen.has(digest)&&Number.isSafeInteger(bytes)&&bytes>=60&&bytes<=maxBlockBytes,'Invalid arrival range or hash');
    seen.add(digest);
    end=next;
    if(position>=chain.checkpointBlocks)total+=bytes;
  }
  check(total<=maxDeltaBytes&&decimal(end)<=decimal(manifest.end),'Arrival chain exceeds release bounds');
}

export async function readArrivalChain(manifest,chain,expectedDigest,secret,readBlock){
  check(await sha(encode(chain))===expectedDigest,'Arrival chain does not match signed release');
  validateChain(chain,manifest);
  await readBlock.prefetch?.(chain.segments.map(([, ,hash,bytes])=>({hash,bytes})));
  const events=[],ids=new Set();
  let parent=null;
  for(const [start,end,digest,size] of chain.segments){
    const bytes=await readBlock(digest,size);
    check(bytes instanceof Uint8Array&&bytes.length===size&&await sha(bytes)===digest,
      'Missing or modified arrival block');
    const opened=await openArrivals(await segmentScope(chain.dataset,chain.generation,start,end,parent),secret,bytes);
    check(opened.start===start,'Arrival block range mismatch');
    for(const event of opened.events){
      check(!ids.has(event[1]),'Duplicate arrival across blocks');
      ids.add(event[1]);
      events.push(event);
    }
    parent=digest;
  }
  return {version:1,start:'0',events};
}

// The previous value must be the chain and full index verified together by
// readArrivalChain. The next index comes from the witnessed event snapshot.
export async function writeArrivalChain(manifest,index,secret,storeBlock,previous=null){
  check(index.version===1&&index.start==='0'&&Array.isArray(index.events),'Expected full arrival index');
  const {dataset,generation}=manifest;
  let prior=null,events=index.events;
  if(previous?.chain.generation===generation&&previous.chain.dataset===dataset){
    validateChain(previous.chain,manifest);
    const prefix=previous.index.events;
    check(prefix.length<=events.length&&prefix.every((row,position)=>same(row,events[position])),
      'Arrival index changed within a generation');
    if(prefix.length===events.length)return previous.chain;
    prior=previous.chain;
    events=events.slice(prefix.length);
  }
  async function build(rows,segments){
    const created=[];
    let start='0',parent=null;
    if(segments.length)[,start,parent]=segments.at(-1);
    for(let offset=0;offset<Math.max(1,rows.length);offset+=rowsPerBlock){
      const batch=rows.slice(offset,offset+rowsPerBlock),end=batch.at(-1)?.[0]??'0';
      const bytes=await sealArrivals(await segmentScope(dataset,generation,start,end,parent),secret,
        {version:1,start,events:batch});
      const digest=await sha(bytes);
      segments.push([start,end,digest,bytes.length]);
      created.push([digest,bytes]);
      start=end;
      parent=digest;
    }
    return created;
  }
  // Scope and allowable end are checked before any created objects are stored.
  let segments=prior?[...prior.segments]:[],checkpointBlocks=prior?.checkpointBlocks;
  let created=prior&&segments.length-checkpointBlocks<maxDeltas?await build(events,segments):[];
  if(!created.length||segments.length-checkpointBlocks>maxDeltas||
    segments.slice(checkpointBlocks).reduce((sum,row)=>sum+row[3],0)>maxDeltaBytes){
    // Keep completed checkpoint pages; a growing tail does not invalidate
    // the ciphertext of earlier pages or their predecessor links.
    segments=[];
    if(prior){
      for(const page of prior.segments.slice(0,prior.checkpointBlocks)){
        const last=index.events[(segments.length+1)*rowsPerBlock-1];
        if(last?.[0]!==page[1])break;
        segments.push(page);
      }
    }
    created=await build(index.events.slice(segments.length*rowsPerBlock),segments);
    checkpointBlocks=segments.length;
  }
  const chain={version:format,dataset,generation,checkpointBlocks,segments};
  validateChain(chain,manifest);
  for(const [digest,bytes] of created)await storeBlock(digest,bytes);
  return chain;
}
