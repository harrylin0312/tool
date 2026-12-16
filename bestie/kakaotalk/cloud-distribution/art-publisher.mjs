import {createHmac,createPrivateKey,createPublicKey} from 'node:crypto';
import {readFileSync,existsSync,unlinkSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {atomic} from '../snapshot-v2/publisher.mjs';
import {check,consume,encode,sha} from '../snapshot-v2/protocol.mjs';
import {readReleaseIndex} from '../reader-v2/release-index.mjs';
import {openReactions} from '../reader-v2/reaction-proof.mjs';
import {artworkMessages} from '../reader-v2/adapter.mjs';
import {assetCodeMatches,stickerAssetCode} from '../reader-v2/media-assets.mjs';
import {packArt,unpackArt,readIndex,kakaoReactionPngCodes} from '../reader-v2/demand-art.mjs';

const max=2*1024*1024;
const validDigest=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
const fileUrl=name=>fileURLToPath(new URL(name,import.meta.url));
function pipe(script,args,input,limit,timeout){
  return new Promise((resolve,reject)=>{
    const child=spawn('python3',['-B',script.startsWith('/')?script:fileUrl(script),...args],{stdio:['pipe','pipe','ignore'],timeout,
      env:{PATH:process.env.PATH,...(process.env.KAKAO_ART_PROFILE?{KAKAO_ART_PROFILE:process.env.KAKAO_ART_PROFILE}:{}),
        ...(process.env.KAKAO_ART_APP?{KAKAO_ART_APP:process.env.KAKAO_ART_APP}:{})}});
    const chunks=[];
    let size=0;
    child.stdout.on('data',chunk=>{
      size+=chunk.length;
      if(size>limit)child.kill();else chunks.push(chunk);
    });
    child.on('error',reject);
    child.on('close',code=>code===0&&size>0&&size<=limit?resolve(Buffer.concat(chunks)):reject(Error('Art adapter failed')));
    child.stdin.on('error',()=>{});
    child.stdin.end(input);
  });
}
export const convertArt=bytes=>{
  const adapter=process.env.KAKAO_ART_ADAPTER;
  check(typeof adapter==='string'&&adapter.startsWith('/'),'KAKAO_ART_ADAPTER must be an absolute path');
  return pipe(adapter,[],bytes,max,70000);
};

export async function getOriginal(code,fetcher=fetch){
  check(assetCodeMatches(code,'image/webp'),'Invalid source');
  const name=stickerAssetCode.test(code)?code:code.replace('_','.emoji_');
  const response=await fetcher('https://item.kakaocdn.net/dw/'+name+'.webp',{
    redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
  check(response.status===200&&response.body&&Number(response.headers.get('content-length'))<=max,'CDN unavailable');
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
    size+=chunk.length;
    check(size<=max,'Oversize source');
    chunks.push(chunk);
  }
  check(size>=20,'Truncated source');
  return Buffer.concat(chunks);
}

// Read names only from the witnessed source. Never interpret chat text as an asset URL.
export function stickerName(value){
  const matches=new Set();
  function visit(x,depth){
    if(depth>6)return;
    if(typeof x==='string'){
      const match=x.match(/^(?:https:\/\/item\.kakaocdn\.net\/dw\/)?([0-9]{7}\.emot_[0-9]{3})\.webp$/);
      if(match)matches.add(match[1]);
    }else if(x&&typeof x==='object')for(const item of Object.values(x))visit(item,depth+1);
  }
  visit(value,0);
  return matches.size===1?[...matches][0]:null;
}

export function inventory(context,policy,messages,attachments,reactions){
  check(policy.dataset===context.dataset&&policy.generation===context.generation&&
    Array.isArray(policy.exclude)&&['reactionPacks','stickerPacks'].every(name=>Array.isArray(policy[name])&&
    policy[name].every(pack=>pack==='*'||/^[0-9]{7}$/.test(pack))),'Invalid artwork policy');
  const approvedCodes=Object.hasOwn(policy,'allowCodes')?policy.allowCodes:undefined;
  check(approvedCodes===undefined||Array.isArray(approvedCodes)&&
    approvedCodes.every(code=>typeof code==='string'&&assetCodeMatches(code,'image/webp')),
    'Invalid artwork allowlist');
  const allowed=approvedCodes===undefined?null:new Set(approvedCodes);
  const codes=new Map(),stickers=[],active=new Set();
  function add(code){
    if(!assetCodeMatches(code,'image/webp')||policy.exclude.includes(code)||kakaoReactionPngCodes.has(code))return false;
    if(allowed&&!allowed.has(code))return false;
    if(codes.has(code))return true;
    const kind=stickerAssetCode.test(code)?'sticker':'reaction';
    const packs=policy[kind+'Packs'];
    if(!packs.includes('*')&&!packs.includes(code.slice(0,7)))return false;
    const version=policy.versions?.[code]??policy.version;
    check(typeof version==='string'&&/^[A-Za-z0-9._-]{1,48}$/.test(version),'Missing asset revision');
    const key=createHmac('sha256',Buffer.from(context.secret,'hex')).update(encode([
      'reader/art-key/v1',context.dataset,context.generation,kind,code,version])).digest('hex');
    codes.set(code,key);
    return true;
  }
  for(const row of messages){
    if(row.recalled||row.mediaRestricted||row.presence!=='observed')continue;
    active.add(row.id);
    if(row.type!=='sticker')continue;
    const code=stickerName(attachments[row.id]);
    if(code&&add(code))stickers.push([row.id,row.assetVersion??row.inputVersion,code]);
  }
  for(const [id,,counts] of reactions)if(active.has(id))for(const [code] of counts)add(code);
  return [[...codes].sort(),stickers.sort()];
}

export function producer({context,request,spool,source=getOriginal,convert=convertArt}){
  let lookup=new Map(),active=false,dirty=false;
  const checkpoint=join(spool,'art-confirmed.json');
  async function publish([items,mapping]){
    const fingerprint=await sha(encode([context.dataset,context.generation,items,mapping]));
    const prior=existsSync(checkpoint)?JSON.parse(readFileSync(checkpoint)):null;
    const {serial,hash}=await (await request('head')).json();
    check(Number.isSafeInteger(serial)&&serial>=0&&(!prior||serial>=prior.serial&&
      (serial!==prior.serial||hash===prior.hash)),'Remote artwork rollback');
    const next=new Map(items.map(([code,key])=>[key,code]));
    if(prior?.fingerprint!==fingerprint||prior.serial!==serial){
      const plain=encode([serial+1,items,mapping]);
      readIndex(plain);
      check(plain.length+93<=1900000,'Catalog capacity');
      const metadata=encode({serial:serial+1,keys:[...next.keys()]});
      const packet=await packArt(context,'catalog',plain);
      const header=Buffer.alloc(4);
      header.writeUInt32BE(metadata.length);
      const ack=await (await request('index',Buffer.concat([header,metadata,packet]))).json();
      check(ack.serial===serial+1&&ack.hash===await sha(packet),'Incorrect catalog acknowledgment');
      atomic(spool,'art-confirmed.json',JSON.stringify({...ack,fingerprint}));
    }
    lookup=next;
  }
  async function drain(){
    dirty=true;
    if(active)return;
    active=true;
    try{
      while(dirty){
        dirty=false;
        const claim=await request('claim');
        if(claim.status===204)continue;
        const {key,lease}=await claim.json();
        check(validDigest(key)&&/^[a-f0-9-]{36}$/.test(lease),'Invalid job');
        const code=lookup.get(key),suffix='/'+key+'/'+lease;
        const filename='art-'+key+'.pending',path=join(spool,filename);
        try{
          check(code,'Outside approved catalog');
          let packet;
          if(existsSync(path)){
            packet=readFileSync(path);
            try{await unpackArt(context,key,packet);}catch{unlinkSync(path);throw Error('Damaged pending asset');}
          }else{
            const bytes=await convert(await source(code));
            packet=await packArt(context,key,bytes);
            atomic(spool,filename,packet);
          }
          check(lookup.get(key)===code,'Withdrawn');
          await request('put'+suffix,packet);
          unlinkSync(path);
        }catch{
          await request('fail'+suffix).catch(()=>{});
          console.warn('Artwork unavailable; queued for backoff');
        }
        dirty=true;
      }
    }finally{active=false;}
  }
  return {publish,drain};
}

// One optional wake socket, hibernating at the DO. No background CDN work.
// The uploader only signals changes; it never awaits the artwork lane.
export async function startArt({state,spool,origin,tokenFile,policyFile,beforeRequest,memo},transport={}){
  const WebSocket=transport.Socket??(await import(process.env.KAKAO_ART_WS_MODULE||'ws')).default;
  const read=name=>readFileSync(join(state,name));
  const pin=JSON.parse(read('trust.json'));
  const secret=read('reader.key').toString().trim();
  const key=createPrivateKey(read('publisher.pem'));
  check(validDigest(secret)&&createPublicKey(key).export({type:'spki',format:'der'}).toString('hex')===pin.spki,
    'Publisher mismatch');
  const curve={name:'ECDSA',namedCurve:'P-256'};
  const publisher=await crypto.subtle.importKey('spki',Buffer.from(pin.spki,'hex'),curve,false,['verify']);
  const privateKey=await crypto.subtle.importKey('pkcs8',key.export({type:'pkcs8',format:'der'}),curve,false,['sign']);
  const config=JSON.parse(read('publisher/config.json'));
  const token=readFileSync(tokenFile,'utf8').trim();
  check(new URL(origin).protocol==='https:'&&new URL(origin).origin===origin&&token.length>=32,'Invalid art target');
  const base=origin+'/'+pin.dataset+'/ingest/art/';
  const headers={Authorization:'Bearer '+token};
  async function request(action,body){
    beforeRequest();
    const response=await (transport.fetcher??fetch)(base+action,{method:'POST',body,headers,redirect:'error',signal:AbortSignal.timeout(15000)});
    check(response.ok,'Artwork ingest unavailable');
    return response;
  }
  let generation,service,signature,inventoryHash,snapshot,socket,waiting=false;
  let attachmentScope,stickerVersions=new Map(),raw={},reactionStamp,reactions=[];
  let nextWake=0,backoff=3000,nextAudit=0,nextAttempt=0;
  const warn=()=>console.warn('Artwork lane deferred');
  function listen(){
    if(socket||Date.now()<nextWake)return;
    beforeRequest();
    socket=new WebSocket(base.replace('https:','wss:')+'wake',{headers,followRedirects:false,handshakeTimeout:10000,maxPayload:64});
    socket.on('open',()=>{backoff=3000;});
    socket.on('message',message=>{if(String(message)==='work')void service?.drain().catch(warn);});
    socket.on('error',()=>socket?.terminate());
    socket.on('close',()=>{socket=null;nextWake=Date.now()+backoff;backoff=Math.min(120000,backoff*2);});
  }
  async function update(){
    const confirmed=JSON.parse(readFileSync(join(spool,'confirmed.json')));
    const policy=JSON.parse(readFileSync(policyFile));
    const reactionPath=join(state,'reaction-checkpoint.json');
    const mtime=statSync(reactionPath,{throwIfNoEntry:false})?.mtimeMs;
    const stamp=JSON.stringify([confirmed.digest,mtime,policy]);
    if(stamp===signature)return;
    const envelope=read('live-head.json');
    check(await sha(envelope)===confirmed.digest,'Waiting for verified head');
    if(snapshot?.digest!==confirmed.digest){
      if(memo.snapshot?.digest===confirmed.digest)snapshot=memo.snapshot;
      else{
        const load=name=>readFileSync(join(config.dest,name));
        const candidate=await consume(envelope,secret,pin.dataset,h=>load('blocks/'+h),snapshot);
        const proof=await readReleaseIndex(pin,secret,candidate,{index:load('events/'+confirmed.digest+'.bin'),
          signature:load('signatures/'+confirmed.digest+'.bin').toString('hex')},h=>load('blocks/'+h));
        check(proof.version>=(confirmed.proofVersion??1),'Proof downgrade');
        snapshot=candidate;
      }
    }
    const manifest=snapshot.manifest;
    const context={dataset:pin.dataset,generation:manifest.generation,privateKey,publisher,secret};
    check(policy.dataset===pin.dataset&&policy.generation===manifest.generation&&
      ['room','link'].every(k=>typeof policy.source?.[k]==='string'&&/^-?[0-9]{1,20}$/.test(policy.source[k])),
      'Wrong artwork approval scope');
    const messages=artworkMessages(snapshot.view);
    const stickers=messages.filter(m=>m.type==='sticker'&&m.presence==='observed'&&!m.recalled&&!m.mediaRestricted);
    const scope=JSON.stringify([manifest.generation,policy.source]);
    const changed=stickers.filter(m=>scope!==attachmentScope||!stickerVersions.has(m.id)||
      stickerVersions.get(m.id)!==m.assetVersion);
    const result=Object.fromEntries(stickers.map(m=>[m.id,raw[m.id]]));
    for(let start=0;start<changed.length;start+=512){
      const ids=changed.slice(start,start+512).map(m=>m.id);
      const bytes=await (transport.attachments??pipe)('../live-v2/media-source.py',[config.repo,config.witness??'',manifest.generation,manifest.end],
        JSON.stringify({ids,source:policy.source,artwork:true}),8*1024*1024,3000);
      const attachment=JSON.parse(bytes);
      check(ids.every(id=>Object.hasOwn(attachment,id)),'Unconfirmed sticker snapshot');
      for(const id of ids){
        const name=stickerName(attachment[id]);
        result[id]=name?{name:name+'.webp'}:null;
      }
    }
    raw=result;
    attachmentScope=scope;
    stickerVersions=new Map(stickers.map(m=>[m.id,m.assetVersion]));
    const stampRx=JSON.stringify([manifest.generation,mtime]);
    if(stampRx!==reactionStamp){
      const saved=mtime===undefined?null:JSON.parse(read('reaction-checkpoint.json'));
      reactions=saved?.packet&&saved.generation===manifest.generation?
        (await openReactions({...context,publicKey:publisher},Buffer.from(saved.packet,'base64'))).current:[];
      reactionStamp=stampRx;
    }
    const rows=inventory(context,policy,messages,raw,reactions);
    check(JSON.stringify(JSON.parse(readFileSync(policyFile)))===JSON.stringify(policy)&&
      JSON.parse(readFileSync(join(spool,'confirmed.json'))).digest===confirmed.digest,'Approval or head changed');
    const digest=await sha(encode([manifest.generation,rows]));
    if(inventoryHash!==digest){
      if(generation!==manifest.generation){
        generation=manifest.generation;
        service=producer({context,request,spool,source:transport.source});
      }
      await service.publish(rows);
      inventoryHash=digest;
    }
    signature=stamp;
  }
  return async function tick(){
    if(waiting||Date.now()<nextAttempt)return;
    waiting=true;
    try{
      await update();
      if(service){
        listen();
        if(Date.now()>=nextAudit){
          nextAudit=Date.now()+300000;
          void service.drain().catch(warn);
        }
      }
    }catch{nextAttempt=Date.now()+30000;warn();}
    finally{waiting=false;}
  };
}
