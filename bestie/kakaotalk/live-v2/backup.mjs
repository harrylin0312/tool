import {readReactionState,verifyReactionState} from './reaction-checkpoint.mjs';
import {openReactions,MAX_REACTION_PACKET} from '../reader-v2/reaction-proof.mjs';
// Copies a signed live release byte-for-byte. P3's live publisher owns revision assignment.
import {copyFileSync,existsSync,mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {atomic,destination} from '../snapshot-v2/publisher.mjs';
import {check,consume,freshness,MAX_MANIFEST,sha} from '../snapshot-v2/protocol.mjs';
import {decide,settings} from '../snapshot-v2/policy.mjs';
import {MAX_INDEX} from '../reader-v2/arrivals.mjs';
import {readReleaseIndex} from '../reader-v2/release-index.mjs';
import {openAttachment} from '../reader-v2/history-attachment.mjs';
import {fetchBytes,httpsSource} from '../reader-v2/cache.mjs';

export async function backup(root,config,secret,pin,command,target,{trigger='auto'}={}){
  const head=readFileSync(join(root,'live-head.json'));
  const destinationFiles=destination(config.dest);
  const events=digest=>readFileSync(join(config.dest,'events',digest+'.bin'));
  const signature=digest=>readFileSync(join(config.dest,'signatures',digest+'.bin'));
  const current=await consume(head,secret,config.dataset,destinationFiles.readBlock);
  const {manifest,digest}=current;
  const index=events(digest);
  const release=await readReleaseIndex(pin,secret,current,{index,signature:signature(digest).toString('hex')},destinationFiles.readBlock);
  const arrivals=release.index;
  const historyFile=digest=>join(config.dest,'history-attachments',digest+'.json');
  const history=async snapshot=>{
    const file=historyFile(snapshot.digest);
    if(!existsSync(file))return null;
    const bytes=readFileSync(file);
    const publicKey=await crypto.subtle.importKey('spki',Buffer.from(pin.spki,'hex'),
      {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    await openAttachment({...snapshot,secret,publicKey},bytes);
    return bytes;
  };
  let previous=null;
  try{previous=JSON.parse(readFileSync(join(root,'backup-confirmed.json')));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  if(command==='backup-confirm'){
    const deadline=AbortSignal.timeout(90000);
    const boundedFetch=(url,max,signal)=>fetchBytes(url,max,signal?AbortSignal.any([deadline,signal]):deadline);
    const remote=httpsSource(target,boundedFetch,'https://invalid.example/');
    const envelope=await remote.manifest();
    const remoteDigest=await sha(envelope);
    // A slightly older exported revision is valid when live advanced during deployment.
    const localEnvelope=remoteDigest===digest?head:readFileSync(join(root,'backup-candidate.json'));
    check(envelope.length<=MAX_MANIFEST&&await sha(localEnvelope)===remoteDigest,'Mirror did not serve the selected release');
    const remoteView=await consume(envelope,secret,config.dataset,remote.block);
    freshness(remoteView.manifest,manifest,remoteDigest,digest);
    if(previous)freshness(previous.manifest,remoteView.manifest,previous.digest,remoteDigest);
    const [cipher,proof]=await Promise.all([remote.events(remoteDigest),remote.signature(remoteDigest)]);
    check(cipher.length<=MAX_INDEX,'Index too large');
    const mirroredRelease=await readReleaseIndex(pin,secret,remoteView,
      {index:cipher,signature:Buffer.from(proof).toString('hex')},remote.block);
    check(mirroredRelease.version>=(previous?.proofVersion??1),'Backup publisher proof downgrade');
    const attachment=mirroredRelease.version===1?await history(remoteView):null;
    if(attachment){
      const mirrored=await remote.historyAttachment(remoteDigest,new AbortController().signal);
      check(Buffer.from(mirrored).equals(attachment),'Mirror did not serve the selected history attachment');
    }
    let reactionDigest=null;
    if(config.reactions===true)try{
      const bytes=await fetchBytes(new URL('reactions.bin',target),MAX_REACTION_PACKET,AbortSignal.timeout(3000));
      const publicKey=await crypto.subtle.importKey('spki',Buffer.from(pin.spki,'hex'),
        {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
      const proof=await openReactions({dataset:pin.dataset,generation:remoteView.manifest.generation,secret,publicKey},bytes);
      if(proof.base===0)reactionDigest=await sha(bytes);
    }catch{}
    atomic(root,'backup-confirmed.json',JSON.stringify({digest:remoteDigest,manifest:remoteView.manifest,proofVersion:mirroredRelease.version,
      reactionDigest,confirmedAt:Date.now()}));
    return {confirmed:remoteView.manifest.revision,reactionDigest};
  }
  let reactionState=null,reactionChanged=false;
  if(config.reactions===true)try{
    reactionState=readReactionState(root);
    if(reactionState?.dataset===pin.dataset&&reactionState.generation===manifest.generation&&
       typeof reactionState.packet==='string'&&reactionState.packet.length<=Math.ceil(MAX_REACTION_PACKET/3)*4){
      const digest=await sha(Buffer.from(reactionState.packet,'base64'));
      reactionChanged=digest!==previous?.reactionDigest;
    }
  }catch{}
  const changed=digest!==previous?.digest||reactionChanged;
  const newMessages=arrivals.events.filter(([seq])=>previous?.manifest.generation!==manifest.generation||
    BigInt(seq)>BigInt(previous.manifest.end)).length;
  const decision=decide({changed,newMessages,now:Date.now(),
    previousAt:previous?new Date(previous.confirmedAt).toISOString():null,trigger},settings(config.policy));
  if(!decision.due)return decision;
  mkdirSync(target,{mode:0o700});
  for(const folder of ['events','blocks','signatures'])mkdirSync(join(target,folder),{mode:0o700});
  for(const segment of [manifest.checkpoint,...manifest.deltas])
    for(const block of segment.blocks)copyFileSync(join(config.dest,'blocks',block.hash),join(target,'blocks',block.hash));
  atomic(join(target,'events'),digest+'.bin',index);
  atomic(join(target,'signatures'),digest+'.bin',signature(digest));
  if(release.version===2){
    const hashes=release.chain.segments.map(row=>row[2]);
    if(release.attachment)hashes.push(release.attachment[0]);
    if(release.media)hashes.push(release.media[0]);
    for(const hash of hashes)copyFileSync(join(config.dest,'blocks',hash),join(target,'blocks',hash));
  }
  const attachment=release.version===1?await history(current):null;
  if(attachment){
    mkdirSync(join(target,'history-attachments'),{mode:0o700});
    atomic(join(target,'history-attachments'),digest+'.json',attachment);
  }
  if(config.reactions===true)try{
    const reactions=await verifyReactionState(reactionState,pin,secret,manifest.generation);
    if(reactions)atomic(target,'reactions.bin',reactions.checkpoint);
  }catch{}
  atomic(target,'manifest.json',head);
  atomic(root,'backup-candidate.json',head);
  return {exported:manifest.revision};
}
