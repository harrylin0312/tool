import {check,decode,encode,hex,sha} from '../snapshot-v2/protocol.mjs';
import {cdnReference,MAX_MEDIA_ITEMS} from './media-reference.mjs';

const PURPOSE='kakao-reader/media-references/v1';
const MAX_BYTES=256*1024;
export const MAX_MEDIA_BODY_BYTES=MAX_BYTES-16;
export const MAX_MEDIA_ENVELOPE=MAX_BYTES*2+1024;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const identity=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
const revision=value=>typeof value==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(value);
const fromHex=value=>Uint8Array.from(value.match(/../g),pair=>parseInt(pair,16));
const fields=['thumbnail','original','width','height','thumbnailWidth','thumbnailHeight','expired','thumbnailExpired','originalExpired'];

function scopeOf({dataset,generation,revision:release,end,digest:head}){
  check(identity(dataset)&&identity(generation)&&revision(release)&&revision(end)&&digest(head),'Invalid media scope');
  return [dataset,generation,release,end,head];
}

function valid(records){
  check(Array.isArray(records)&&records.length<=512,'Too many media records');
  let previous='';
  for(const record of records){
    check(record&&Object.keys(record).sort().join(',')==='id,inputVersion,items,kind'&&
      /^message_[a-f0-9]{64}$/.test(record.id)&&record.id>previous&&revision(record.inputVersion)&&
      ['image','video'].includes(record.kind)&&Array.isArray(record.items)&&record.items.length>0&&
      record.items.length<=(record.kind==='video'?1:MAX_MEDIA_ITEMS),'Invalid media record');
    previous=record.id;
    for(const item of record.items){
      const hasDuration=item&&Object.hasOwn(item,'durationSeconds');
      check(item&&Object.keys(item).length===fields.length+Number(Boolean(hasDuration))&&
        fields.every(field=>Object.hasOwn(item,field))&&
        (!hasDuration||record.kind==='video'&&Number.isInteger(item.durationSeconds)&&
          item.durationSeconds>0&&item.durationSeconds<=86400)&&
        (item.original===null||cdnReference(item.original))&&
        (item.thumbnail===null||cdnReference(item.thumbnail))&&
        fields.slice(2,6).every(field=>item[field]===null||
          Number.isInteger(item[field])&&item[field]>0&&item[field]<=32768)&&
        typeof item.expired==='boolean'&&(!item.expired||item.original===null&&item.thumbnail===null)&&
        typeof item.thumbnailExpired==='boolean'&&(!item.thumbnailExpired||item.thumbnail===null)&&
        typeof item.originalExpired==='boolean'&&(!item.originalExpired||item.original===null),'Invalid media item');
    }
  }
}

async function keyFor(secret,scope,usage){
  check(digest(secret),'Invalid media key');
  const root=await crypto.subtle.importKey('raw',fromHex(secret),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:fromHex(scope[0]),
    info:encode([PURPOSE,'aes-gcm',scope[1]])},root,{name:'AES-GCM',length:256},false,[usage]);
}
const gcm=(scope,iv)=>({name:'AES-GCM',iv,additionalData:encode([PURPOSE,'aad',scope])});
const signed=(scope,iv,hash)=>encode([PURPOSE,'signature',scope,iv,hash]);
const ecdsa={name:'ECDSA',hash:'SHA-256'};

export async function sealMedia({context,secret,privateKey},records){
  valid(records);
  const bytes=encode(records),scope=scopeOf(context);
  check(bytes.length<=MAX_MEDIA_BODY_BYTES,'Media body exceeds limit');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt(gcm(scope,iv),await keyFor(secret,scope,'encrypt'),bytes);
  const signature=await crypto.subtle.sign(ecdsa,privateKey,signed(scope,hex(iv),await sha(cipher)));
  return encode([1,scope,hex(iv),hex(new Uint8Array(cipher)),hex(new Uint8Array(signature))]);
}

export async function openMedia({context,secret,publicKey},bytes){
  check(bytes instanceof Uint8Array&&bytes.length<=MAX_MEDIA_ENVELOPE,'Media envelope exceeds limit');
  const scope=scopeOf(context),envelope=decode(bytes);
  check(Array.isArray(envelope)&&envelope.length===5&&envelope[0]===1&&
    JSON.stringify(envelope[1])===JSON.stringify(scope),'Wrong media release');
  const [,,nonce,body,signature]=envelope;
  check(typeof nonce==='string'&&/^[a-f0-9]{24}$/.test(nonce)&&typeof body==='string'&&body.length>=32&&
    body.length<=MAX_BYTES*2&&/^(?:[a-f0-9]{2})+$/.test(body)&&
    typeof signature==='string'&&/^[a-f0-9]{128}$/.test(signature),'Invalid media envelope');
  const cipher=fromHex(body),iv=fromHex(nonce);
  check(await crypto.subtle.verify(ecdsa,publicKey,fromHex(signature),signed(scope,nonce,await sha(cipher))),'Invalid media signature');
  const records=decode(await crypto.subtle.decrypt(gcm(scope,iv),await keyFor(secret,scope,'decrypt'),cipher));
  valid(records);
  return new Map(records.map(record=>[record.id,record]));
}
