export const MAX_HISTORY_ATTACHMENT=512*1024;
const utf8=new TextEncoder();
const encode=data=>utf8.encode(JSON.stringify(data));
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const check=(condition,message)=>{if(!condition)throw Error(message);};
const hexPattern=(value,length)=>typeof value==='string'&&value.length===length*2&&/^[a-f0-9]+$/.test(value);
const unhex=(value,length)=>{
  check(hexPattern(value,length),'Invalid hexadecimal value');
  return Uint8Array.from(value.match(/../g),pair=>parseInt(pair,16));
};
const decimal=value=>typeof value==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(value);
const id=(value,kind)=>typeof value==='string'&&value.startsWith(kind+'_')&&hexPattern(value.slice(kind.length+1),32);
const sha=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));
const purpose='kakao-reader/history-attachment';
function scopeFor(manifest,digest){
  const {dataset,generation,revision,end}=manifest;
  check(hexPattern(dataset,16)&&hexPattern(generation,16)&&decimal(revision)&&revision!=='0'&&decimal(end)&&hexPattern(digest,32),
    'Invalid attachment context');
  return [dataset,generation,revision,end,digest];
}
async function keyFor(secret,dataset,usage){
  const root=await crypto.subtle.importKey('raw',unhex(secret,32),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:unhex(dataset,16),info:utf8.encode(purpose+'/v1/aes-gcm')},
    root,{name:'AES-GCM',length:256},false,[usage]);
}
const gcm=(scope,iv)=>({name:'AES-GCM',iv,tagLength:128,additionalData:encode([purpose+'/aad',1,scope])});
const signed=(scope,iv,digest)=>encode([purpose+'/publisher',1,scope,iv,digest]);
const signatureAlgorithm={name:'ECDSA',hash:'SHA-256'};
function validRows(body){
  check(Array.isArray(body)&&body.length===2,'Invalid attachment body');
  const [translations,references]=body;
  const validators=[
    row=>row.length===4&&id(row[0],'history')&&decimal(row[1])&&hexPattern(row[2],32)
      &&typeof row[3]==='string'&&row[3].trim().length>0&&row[3].length<=65536,
    row=>row.length===5&&id(row[0],'message')&&id(row[1],'message')&&row[0]!==row[1]
      &&decimal(row[2])&&decimal(row[3])&&row[4]==='manual-review',
  ];
  for(const [index,rows] of [translations,references].entries()){
    check(Array.isArray(rows)&&rows.length<=128,'Too many attachment rows');
    let previous='';
    for(const row of rows){
      check(Array.isArray(row)&&validators[index](row)&&row[0]>previous,'Invalid or unsorted attachment row');
      previous=row[0];
    }
  }
}
export async function sealAttachment({manifest,digest,secret,privateKey},body){
  validRows(body);
  const scope=scopeFor(manifest,digest),iv=crypto.getRandomValues(new Uint8Array(12));
  const plaintext=encode(body);
  check(plaintext.length<=MAX_HISTORY_ATTACHMENT/2-512,'Attachment body too large');
  const cipher=await crypto.subtle.encrypt(gcm(scope,iv),await keyFor(secret,scope[0],'encrypt'),plaintext);
  const signature=await crypto.subtle.sign(signatureAlgorithm,privateKey,signed(scope,hex(iv),await sha(cipher)));
  const envelope=encode([1,scope,hex(iv),hex(cipher),hex(signature)]);
  check(envelope.length<=MAX_HISTORY_ATTACHMENT,'Attachment too large');
  return envelope;
}

export async function openAttachment({manifest,digest,secret,publicKey},bytes){
  check(bytes instanceof Uint8Array&&bytes.length<=MAX_HISTORY_ATTACHMENT,'Invalid attachment bytes');
  const scope=scopeFor(manifest,digest);
  const serialized=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const envelope=JSON.parse(serialized);
  check(JSON.stringify(envelope)===serialized,'Noncanonical attachment envelope');
  check(Array.isArray(envelope)&&envelope.length===5&&envelope[0]===1&&
    JSON.stringify(envelope[1])===JSON.stringify(scope),'Attachment version or release mismatch');
  const [, ,nonce,cipherHex,signature]=envelope;
  const iv=unhex(nonce,12);
  check(typeof cipherHex==='string'&&cipherHex.length>=32&&cipherHex.length%2===0,'Invalid ciphertext');
  const cipher=unhex(cipherHex,cipherHex.length/2);
  const authentic=await crypto.subtle.verify(signatureAlgorithm,publicKey,unhex(signature,64),
    signed(scope,nonce,await sha(cipher)));
  check(authentic,'Invalid history attachment signature');
  const plaintext=await crypto.subtle.decrypt(gcm(scope,iv),await keyFor(secret,scope[0],'decrypt'),cipher);
  const decoded=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(plaintext);
  const body=JSON.parse(decoded);
  check(JSON.stringify(body)===decoded,'Noncanonical attachment body');
  validRows(body);
  return body;
}

// Accept data from the already verified primary projection and opened attachment.
export async function selectAttachmentRows(body,projection){
  validRows(body);
  const translations=new Map(),references=new Map();
  for(const [historyId,version,bodyDigest,text] of body[0]){
    const row=projection.history.get(historyId);
    if(row?.version===version&&typeof row.body==='string'&&await sha(utf8.encode(row.body))===bodyDigest){
      translations.set(historyId,{text,source:'歷史譯文'});
    }
  }
  for(const [fromId,toId,fromVersion,toVersion] of body[1]){
    const from=projection.messages.get(fromId),to=projection.messages.get(toId);
    if(from?.inputVersion===fromVersion&&to?.inputVersion===toVersion&&from.visible&&to.visible&&
      !from.recalled&&!to.recalled&&!from.hasNativeReply){
      references.set(fromId,{target:toId,source:'人工核對引用'});
    }
  }
  return {translations,references};
}

export async function selectHistoryForModel(model,body){
  const history=new Map(model.legacy.map(row=>[row.id,{version:row.version,body:row.data.body}]));
  const messages=new Map(model.messages.filter(row=>!row.historical).map(row=>[row.id,{
    inputVersion:row.inputVersion,visible:row.presence==='observed'&&row.type==='text',
    recalled:row.recalled,hasNativeReply:row.hasNativeReply,
  }]));
  return selectAttachmentRows(body,{history,messages});
}

export async function applyHistoryAttachment(model,body){
  if(!body)return model;
  const {translations,references}=await selectHistoryForModel(model,body);
  if(!translations.size&&!references.size)return model;
  return {...model,messages:model.messages.map(row=>{
    const translation=translations.get(row.id),reference=references.get(row.id);
    if(translation)return {...row,t:translation.text,translationSource:translation.source};
    if(reference)return {...row,reply:reference.target,replySource:reference.source};
    return row;
  })};
}

// This object is immutable within a dataset generation. Authentication against
// the current release is separate and must precede opening the object.
async function reusableKey(secret,dataset,generation,usage){
  const root=await crypto.subtle.importKey('raw',unhex(secret,32),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({
    name:'HKDF',hash:'SHA-256',salt:unhex(dataset,16),
    info:encode([purpose+'/v2/aes-gcm',generation]),
  },root,{name:'AES-GCM',length:256},false,[usage]);
}

function reusableAAD(dataset,generation){
  check(hexPattern(dataset,16)&&hexPattern(generation,16),'Invalid immutable attachment scope');
  return encode([purpose+'/aad',2,dataset,generation]);
}

export async function sealReusableAttachment({dataset,generation,secret},body){
  validRows(body);
  const plaintext=encode(body);
  check(plaintext.length+29<=MAX_HISTORY_ATTACHMENT,'Attachment body too large');
  const aad=reusableAAD(dataset,generation),nonce=crypto.getRandomValues(new Uint8Array(12));
  const result=new Uint8Array(plaintext.length+29);
  result[0]=2;
  result.set(nonce,1);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:aad},
    await reusableKey(secret,dataset,generation,'encrypt'),plaintext);
  result.set(new Uint8Array(cipher),13);
  return result;
}

export async function openReusableAttachment({dataset,generation,secret},bytes,proof){
  check(bytes instanceof Uint8Array&&bytes.length>=29&&bytes.length<=MAX_HISTORY_ATTACHMENT&&
    bytes[0]===2,'Invalid immutable history attachment');
  await proof.checkAttachment(bytes);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(1,13),
    additionalData:reusableAAD(dataset,generation)},await reusableKey(secret,dataset,generation,'decrypt'),
  bytes.subarray(13));
  const decoded=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(plain);
  const body=JSON.parse(decoded);
  check(JSON.stringify(body)===decoded,'Noncanonical attachment body');
  validRows(body);
  return body;
}
