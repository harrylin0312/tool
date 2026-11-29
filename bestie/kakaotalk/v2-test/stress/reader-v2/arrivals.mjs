import {check,decimal,decode,encode} from '../snapshot-v2/protocol.mjs';

export const MAX_INDEX=8*1024*1024;
const domain='kakao-reader/p4b-arrivals/v1';
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^message_[a-f0-9]{64}$/.test(v);
const header=({dataset,digest,manifest})=>{
  check(hash(digest),'Invalid Manifest digest');
  return [domain,dataset,manifest.generation,manifest.end,digest];
};
async function key(secret,salt,context,usage){
  check(hash(secret),'Invalid index key');
  const bytes=Uint8Array.from(secret.match(/../g),pair=>parseInt(pair,16));
  const root=await crypto.subtle.importKey('raw',bytes,'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:encode(context)},
    root,{name:'AES-GCM',length:256},false,[usage]);
}
function validated(index,context){
  check(index?.version===1&&Array.isArray(index.events),'Invalid arrival index');
  const end=decimal(context[3]),start=decimal(index.start);
  check(start<=end,'Invalid index interval');
  let prior=start;
  const ids=new Set();
  for(const row of index.events){
    check(Array.isArray(row)&&row.length===2,'Invalid arrival event');
    const [seq,object]=row,n=decimal(seq);
    check(n>prior&&n<=end&&id(object)&&!ids.has(object),'Duplicate or invalid arrival event');
    prior=n;ids.add(object);
  }
  return index;
}

export async function sealArrivals(context,secret,index){
  const associated=header(context),plain=encode(validated(index,associated));
  check(plain.length+60<=MAX_INDEX,'Arrival index too large');
  const prefix=crypto.getRandomValues(new Uint8Array(44));
  const body=await crypto.subtle.encrypt({name:'AES-GCM',iv:prefix.subarray(32),additionalData:encode(associated)},
    await key(secret,prefix.subarray(0,32),associated,'encrypt'),plain);
  const out=new Uint8Array(prefix.length+body.byteLength);
  out.set(prefix);out.set(new Uint8Array(body),prefix.length);
  return out;
}

export async function openArrivals(context,secret,bytes){
  check(bytes instanceof Uint8Array&&bytes.length>=60&&bytes.length<=MAX_INDEX,'Invalid arrival index size');
  const associated=header(context);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(32,44),additionalData:encode(associated)},
    await key(secret,bytes.subarray(0,32),associated,'decrypt'),bytes.subarray(44));
  return validated(decode(plain),associated);
}

export function unseenArrivals(index,after,messages){
  const cursor=decimal(after);
  check(decimal(index.start)<=cursor,'Arrival index interval is incomplete');
  const ids=new Set(index.events.filter(([seq])=>decimal(seq)>cursor).map(([,object])=>object));
  return messages.filter(m=>m.main&&!m.historical&&ids.has(m.id)).map(m=>m.id);
}
