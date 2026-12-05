import {check,decode,encode,hex,sha} from '../snapshot-v2/protocol.mjs';

const purpose='kakao-reader/reactions/v1';
export const MAX_REACTION_PACKET=1024*1024;
const bytes=value=>Uint8Array.from(value.match(/../g)??[],part=>parseInt(part,16));
const hexValue=(value,size)=>typeof value==='string'&&value.length===size&&/^[a-f0-9]+$/.test(value);
const algorithm={name:'ECDSA',hash:'SHA-256'};

async function keyFor(secret,dataset,generation,usage){
  check(hexValue(secret,64)&&hexValue(dataset,32)&&hexValue(generation,32),'Invalid reaction scope');
  const root=await crypto.subtle.importKey('raw',bytes(secret),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:bytes(dataset),info:encode([purpose,generation])},
    root,{name:'AES-GCM',length:256},false,[usage]);
}

function validRows(rows,{empty=false}={}){
  check(Array.isArray(rows)&&rows.length<=4096,'Invalid reaction rows');
  let previous='';
  for(const [id,revision,counts] of rows){
    check(/^message_[a-f0-9]{64}$/.test(id)&&id>previous&&typeof revision==='string'&&/^\d{1,20}$/.test(revision)&&
      Array.isArray(counts)&&counts.length<=128&&(empty||counts.length>0),'Invalid reaction row');
    previous=id;
    let code='';
    for(const [kind,count] of counts){
      check(/^[0-9]{7}_[0-9]{3}$/.test(kind)&&kind>code&&Number.isInteger(count)&&count>0&&count<=2**31-1,
        'Invalid reaction count');
      code=kind;
    }
  }
}

export async function sealReactions({dataset,generation,secret,privateKey,sequence,base=0},current,changes){
  check(Number.isSafeInteger(sequence)&&sequence>0&&(base===0||base===sequence-1),'Invalid reaction sequence');
  validRows(current);validRows(changes,{empty:true});
  const scope=[purpose,dataset,generation,sequence,base];
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode(scope)},
    await keyFor(secret,dataset,generation,'encrypt'),encode([current,changes]));
  const hash=await sha(cipher),nonce=hex(iv);
  const signature=await crypto.subtle.sign(algorithm,privateKey,encode([...scope,nonce,hash]));
  const packet=encode([1,sequence,base,nonce,hex(cipher),hex(signature)]);
  check(packet.length<=MAX_REACTION_PACKET,'Reaction packet too large');
  return packet;
}

export async function openReactions({dataset,generation,secret,publicKey,after=0,expectedBase=0},packet){
  check(packet instanceof Uint8Array&&packet.length<=MAX_REACTION_PACKET,'Invalid reaction packet');
  const envelope=decode(packet);
  check(Array.isArray(envelope)&&envelope.length===6,'Invalid reaction envelope');
  const [version,sequence,base,nonce,body,signature]=envelope;
  check(version===1&&Number.isSafeInteger(sequence)&&sequence>after&&(base===0||base===expectedBase&&base===sequence-1)&&hexValue(nonce,24)&&
    typeof body==='string'&&body.length>=32&&body.length%2===0&&/^[a-f0-9]+$/.test(body)&&hexValue(signature,128),
    'Invalid or older reaction packet');
  const scope=[purpose,dataset,generation,sequence,base],cipher=bytes(body);
  check(await crypto.subtle.verify(algorithm,publicKey,bytes(signature),
    encode([...scope,nonce,await sha(cipher)])),'Invalid reaction signature');
  const [current,changes]=decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(nonce),additionalData:encode(scope)},
    await keyFor(secret,dataset,generation,'decrypt'),cipher));
  validRows(current);validRows(changes,{empty:true});
  return {sequence,base,current,changes};
}
