import {check,decimal,encode,sha} from '../snapshot-v2/protocol.mjs';
import {openArrivals,sealArrivals} from './arrivals.mjs';

const format=2,maxDeltas=24,maxBytes=2*1024*1024;
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const scope=(dataset,generation,end,digest)=>({dataset,manifest:{generation,end},digest});
const segmentScope=async(dataset,generation,start,end,parent)=>
  scope(dataset,generation,end,await sha(encode(['kakao-reader/arrival-chain/segment',format,dataset,generation,start,end,parent])));

function validateChain(chain,manifest){
  check(chain.version===format&&chain.dataset===manifest.dataset&&chain.generation===manifest.generation,
    'Arrival chain scope mismatch');
  check(hex(chain.dataset,32)&&hex(chain.generation,32)&&Array.isArray(chain.segments)&&
    chain.segments.length>0&&chain.segments.length<=maxDeltas+1,'Invalid arrival chain');
  let end='0',total=0;
  const seen=new Set();
  for(const segment of chain.segments){
    check(Array.isArray(segment)&&segment.length===4,'Invalid arrival descriptor');
    const [start,next,digest,bytes]=segment;
    check(start===end&&decimal(next)>=decimal(start)&&(seen.size===0||next!==start)&&
      hex(digest,64)&&!seen.has(digest)&&Number.isSafeInteger(bytes)&&bytes>=60,'Invalid arrival range or hash');
    seen.add(digest);
    end=next;
    total+=bytes;
  }
  check(total<=maxBytes&&decimal(end)<=decimal(manifest.end),'Arrival chain exceeds release bounds');
}

export async function readArrivalChain(manifest,chain,expectedDigest,secret,readBlock){
  check(await sha(encode(chain))===expectedDigest,'Arrival chain does not match signed release');
  validateChain(chain,manifest);
  const events=[],ids=new Set();
  let parent=null;
  for(const [start,end,digest,size] of chain.segments){
    const bytes=await readBlock(digest);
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
  let segments=[],events=index.events,start='0',parent=null;
  if(previous?.chain.generation===generation&&previous.chain.dataset===dataset){
    validateChain(previous.chain,manifest);
    const prefix=previous.index.events;
    check(prefix.length<=events.length&&prefix.every((row,index)=>same(row,events[index])),
      'Arrival index changed within a generation');
    if(prefix.length===events.length)return previous.chain;
    if(previous.chain.segments.length<=maxDeltas){
      segments=[...previous.chain.segments];
      [,start,parent]=segments.at(-1);
      events=events.slice(prefix.length);
    }
  }
  // Translation-only watermarks are deliberately outside the chain's covered end.
  let end=events.at(-1)?.[0]??'0';
  check(decimal(end)<=decimal(manifest.end),'Arrival event exceeds release watermark');
  let bytes=await sealArrivals(await segmentScope(dataset,generation,start,end,parent),secret,
    {version:1,start,events});
  if(segments.length&&segments.reduce((sum,row)=>sum+row[3],bytes.length)>maxBytes){
    end=index.events.at(-1)?.[0]??'0';
    start='0';
    segments=[];
    bytes=await sealArrivals(await segmentScope(dataset,generation,start,end,null),secret,index);
  }
  const digest=await sha(bytes);
  const chain={version:format,dataset,generation,segments:[...segments,[start,end,digest,bytes.length]]};
  validateChain(chain,manifest);
  await storeBlock(digest,bytes);
  return chain;
}
