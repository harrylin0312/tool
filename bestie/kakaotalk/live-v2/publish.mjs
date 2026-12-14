import {execFileSync} from 'node:child_process';
import {createPublicKey,sign} from 'node:crypto';
import {closeSync,constants,existsSync,fstatSync,mkdirSync,openSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {atomic,destination,run} from '../snapshot-v2/publisher.mjs';
import {check,consume,encode,freshness,openManifest,projection,sha} from '../snapshot-v2/protocol.mjs';
import {sealArrivals,openArrivals} from '../reader-v2/arrivals.mjs';
import {signaturePayload} from '../reader-v2/authenticity.mjs';

import {approvedMedia} from '../reader-v2/media-reference.mjs';
import {sealMedia,MAX_MEDIA_BODY_BYTES} from '../reader-v2/media-attachment.mjs';
import {allowsMedia,loadMediaPolicy,orderMediaRecords,selectMediaCandidates} from './media-policy.mjs';
import {adapt} from '../reader-v2/adapter.mjs';
import {sealAttachment,openAttachment,sealReusableAttachment,selectHistoryForModel,MAX_HISTORY_ATTACHMENT} from '../reader-v2/history-attachment.mjs';

import {encodeReleaseIndex,readReleaseIndex,releaseIndexV2} from '../reader-v2/release-index.mjs';
import {encodePublicationPayload} from '../reader-v2/publication-proof.mjs';
import {writeArrivalChain} from '../reader-v2/arrival-chain.mjs';

const indexer=fileURLToPath(new URL('../reader-v2/index-events.py',import.meta.url));

export function releases(root,config,secret,key,{historyAttachments=false,mediaReferences=false,mediaPreviewMetadata=false}={}){
  const dest=destination(config.dest);
  const head=join(root,'live-head.json');
  const indexPath=join(config.dest,'events'),signPath=join(config.dest,'signatures');
  mkdirSync(indexPath,{recursive:true,mode:0o700});
  mkdirSync(signPath,{recursive:true,mode:0o700});
  const spki=createPublicKey(key).export({type:'spki',format:'der'}).toString('hex');
  let historyKeyPair;
  async function attachHistory({manifest,digest,view},reusable=false){
    const path=join(config.dest,'history-attachments'),file=digest+'.json';
    if(!historyAttachments||(!reusable&&existsSync(join(path,file))))return;
    const approvalPath=join(root,'history-approved.json');
    let fd;
    try{fd=openSync(approvalPath,constants.O_RDONLY|constants.O_NOFOLLOW);}
    catch(error){if(error.code==='ENOENT')return;throw error;}
    let approval;
    try{
      const stat=fstatSync(fd);
      check(stat.isFile()&&!(stat.mode&0o077)&&stat.size<=MAX_HISTORY_ATTACHMENT,'Expected a bounded private history review file');
      approval=readFileSync(fd);
    }finally{closeSync(fd);}
    const {dataset,translations,references}=JSON.parse(approval.toString('utf8'));
    check(dataset===manifest.dataset,'Unexpected history approval dataset');
    const body=[translations,references];
    const model=adapt(projection(view));
    const selected=await selectHistoryForModel(model,body);
    const valid=[translations.filter(row=>selected.translations.has(row[0])),
      references.filter(row=>selected.references.has(row[0]))];
    if(!valid.some(rows=>rows.length))return;
    if(reusable)return valid;
    const algorithm={name:'ECDSA',namedCurve:'P-256'};
    historyKeyPair??=Promise.all([
      crypto.subtle.importKey('pkcs8',key.export({type:'pkcs8',format:'der'}),algorithm,false,['sign']),
      crypto.subtle.importKey('spki',Buffer.from(spki,'hex'),algorithm,false,['verify']),
    ]);
    const [privateKey,publicKey]=await historyKeyPair;
    const context={manifest,digest,secret};
    const encrypted=await sealAttachment({...context,privateKey},valid);
    await openAttachment({...context,publicKey},encrypted);
    mkdirSync(path,{recursive:true,mode:0o700});
    atomic(path,file,encrypted,{exclusive:true});
  }
  async function attachMedia(snapshot,storeBlock,managed){
    if(!mediaReferences)return null;
    try{
      const {manifest,digest,view}=snapshot;
      const policy=managed?managed.policy:loadMediaPolicy(join(root,'media-approved.json'),manifest.dataset).policy;
      if(!policy)return null;
      const model=adapt(projection(view));
      const now=Date.now();
      const eligible=selectMediaCandidates(policy,model.messages);
      if(!eligible.length)return null;
      const source=fileURLToPath(new URL('./media-source.py',import.meta.url));
      const raw=JSON.parse(execFileSync('python3',[source,config.repo,config.witness??'',manifest.generation,manifest.end],
        {input:JSON.stringify({ids:eligible.map(({row})=>row.id),source:policy.source}),encoding:'utf8',maxBuffer:4*1024*1024,
          timeout:250,stdio:['pipe','pipe','ignore']}));
      const candidates=[];
      for(const candidate of eligible){
        const {row,explicit}=candidate,attachment=raw[row.id];
        if(!allowsMedia(candidate,attachment))continue;
        const items=approvedMedia(row.type,attachment,now,{videoPreview:mediaPreviewMetadata});
        if(!items||(!explicit&&!items.some(item=>item.original||item.thumbnail||
          item.originalExpired||item.thumbnailExpired)))continue;
        candidates.push({id:row.id,inputVersion:row.inputVersion,kind:row.type,items});
      }
      const records=[];
      let size=2;
      for(const record of orderMediaRecords(candidates)){
        if(records.length===512)break;
        const length=encode(record).length+(records.length?1:0);
        if(size+length>MAX_MEDIA_BODY_BYTES)continue;
        records.push(record);
        size+=length;
      }
      records.sort((a,b)=>a.id.localeCompare(b.id));
      if(!records.length)return null;
      const privateKey=await crypto.subtle.importKey('pkcs8',key.export({type:'pkcs8',format:'der'}),
        {name:'ECDSA',namedCurve:'P-256'},false,['sign']);
      const bytes=await sealMedia({context:{...manifest,digest},secret,privateKey},records);
      const hash=await sha(bytes);
      storeBlock(hash,bytes);
      return [hash,bytes.length];
    }catch{return null;}
  }
  function proof(digest){
    return {index:readFileSync(join(indexPath,digest+'.bin')),signature:readFileSync(join(signPath,digest+'.bin')).toString('hex')};
  }
  async function verify(envelope){
    const snapshot=await consume(envelope,secret,config.dataset,dest.readBlock);
    const {digest,manifest}=snapshot;
    const authentication=proof(digest);
    const published=await readReleaseIndex({dataset:config.dataset,spki,revision:manifest.revision,
      digest,generation:manifest.generation},secret,snapshot,authentication,dest.readBlock);
    return {...snapshot,envelope,published};
  }
  let current=null;
  async function recover(){
    let envelope;
    try{envelope=readFileSync(head);}catch(error){if(error.code==='ENOENT')return;throw error;}
    current=await verify(envelope);
  }
  const isManagedRelease=(manifest,managed)=>!managed||
    (manifest.generation===managed.generation&&BigInt(manifest.end)>=BigInt(managed.end));
  async function expose(envelope,managed){
    const digest=await sha(envelope);
    if(digest===current?.digest)return false;
    const manifest=await openManifest(envelope,secret,config.dataset);
    check(isManagedRelease(manifest,managed),'Release precedes the witnessed media policy');
    if(current)freshness(current.manifest,manifest,current.digest,digest);
    const context={dataset:config.dataset,manifest,digest};
    const file=digest+'.bin';
    if(!existsSync(join(signPath,file))){
      const events=JSON.parse(execFileSync('python3',[indexer,config.repo,config.witness??'',manifest.generation,'0',manifest.end],
        {encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']}));
      let index,signature;
      const useV2=config.p5Proof===true||current?.published.version===2||(
        existsSync(join(indexPath,file))&&releaseIndexV2(readFileSync(join(indexPath,file))));
      if(useV2){
        const snapshot=await consume(envelope,secret,config.dataset,dest.readBlock);
        const storeBlock=(hash,bytes)=>atomic(join(config.dest,'blocks'),hash,bytes,{exclusive:true});
        const old=current?.published.version===2?current.published:null;
        if(existsSync(join(indexPath,file))){
          // A staged descriptor already covers durable objects. Verify it before signing.
          index=readFileSync(join(indexPath,file));
        }else{
          const chain=await writeArrivalChain(manifest,events,secret,storeBlock,old);
          const body=await attachHistory(snapshot,true);
          let attachment=null;
          if(body){
            if(old&&current.manifest.generation===manifest.generation&&JSON.stringify(old.history)===JSON.stringify(body)){
              attachment=old.attachment;
            }else{
              const bytes=await sealReusableAttachment({...manifest,secret},body);
              attachment=[await sha(bytes),bytes.length];
              storeBlock(attachment[0],bytes);
            }
          }
          index=encodeReleaseIndex(chain,attachment,await attachMedia(snapshot,storeBlock,managed));
        }
        const attachment=JSON.parse(new TextDecoder().decode(index))[2];
        signature=sign('sha256',encodePublicationPayload(snapshot,await sha(index),attachment?.[0]??null),
          {key,dsaEncoding:'ieee-p1363'});
        const verified=await readReleaseIndex({dataset:config.dataset,spki,revision:manifest.revision,
          digest,generation:manifest.generation},secret,snapshot,{index,signature:signature.toString('hex')},dest.readBlock);
        check(JSON.stringify(verified.index)===JSON.stringify(events),'Staged arrival chain differs from witnessed events');
      }else{
        index=existsSync(join(indexPath,file))?readFileSync(join(indexPath,file)):await sealArrivals(context,secret,events);
        const validated=await openArrivals(context,secret,index);
        check(JSON.stringify(validated)===JSON.stringify(events),'Staged index differs from the P2 event interval');
        signature=sign('sha256',signaturePayload(manifest,digest,await sha(index)),{key,dsaEncoding:'ieee-p1363'});
      }
      if(!existsSync(join(indexPath,file)))atomic(indexPath,file,index,{exclusive:true});
      atomic(signPath,file,signature,{exclusive:true});
    }
    const verified=await verify(envelope);
    try{if(verified.published.version===1)await attachHistory(verified);}catch{console.log(JSON.stringify({stage:'history-attachment',state:'skipped'}));}
    if(managed){
      check(loadMediaPolicy(join(root,'media-approved.json'),config.dataset).digest===managed.digest,
        'Media policy changed during publication');
    }
    atomic(root,'live-head.json',envelope);
    current=verified;
    return true;
  }
  return {recover,get current(){return current;},spki,
    async publish(generation,managed=null){
      check(!managed||mediaReferences&&(config.p5Proof===true||current?.published.version===2),
        'Managed media policy requires proof v2');
      const work=join(root,'publisher');
      // Finish serving the last staged P3 revision before advancing the sequencer.
      const staged=dest.readHead();
      if(staged){
        const manifest=await openManifest(staged,secret,config.dataset);
        // An unexposed release from a restored-away P2 generation may have no index
        // to recover. P3 keeps its sequence and emits the next generation checkpoint.
        if(isManagedRelease(manifest,managed)&&
          (manifest.generation===generation||existsSync(join(signPath,(await sha(staged))+'.bin')))&&
          await expose(staged,managed))return true;
      }
      const result=await run(work,config,secret,{command:'publish',trigger:'manual'});
      if(!result.published)return false;
      check(dest.readHead(),'Missing staged head');
      return expose(dest.readHead(),managed);
    }};
}
