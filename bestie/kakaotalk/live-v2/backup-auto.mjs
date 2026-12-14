import {execFile} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,renameSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {backup} from './backup.mjs';
import {openManifest,sha} from '../snapshot-v2/protocol.mjs';
import {atomic} from '../snapshot-v2/publisher.mjs';

const exec=promisify(execFile);
const [root,lock]=process.argv.slice(2);
const state=file=>join(root,file);
if(statSync(state('backup.lock')).ino!==statSync('/dev/fd/'+lock).ino)throw Error('Start through worker.py');
const config=JSON.parse(readFileSync(state('settings.json')));
const publisher={...JSON.parse(readFileSync(state('publisher/config.json'))),reactions:config.reactions===true};
const pin=JSON.parse(readFileSync(state('trust.json')));
const secret=readFileSync(state('reader.key'),'utf8').trim();
const target=new URL(config.backupURL);
if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||
    !target.pathname.endsWith('/')||!Array.isArray(config.backupDeploy)||!config.backupDeploy.length||
    !config.backupDeploy.every(arg=>typeof arg==='string'&&arg.length))throw Error('Invalid backup deployment settings');
const pending=state('backup-pending');
const reactionReceipt=state('backup-reaction-readback.json');
let step='export', lastReactionDeploy=null;
const reactionGraceMs=5*60*1000;
const confirm=()=>backup(root,publisher,secret,pin,'backup-confirm',target.href);
async function cycle(){
  step='export';
  if(!existsSync(pending)){
    const temp=mkdtempSync(state('.backup-export-'));
    try{
      const stage=join(temp,'data');
      const result=await backup(root,publisher,secret,pin,'backup-export',stage);
      if(!result.exported)return {state:'idle'};
      renameSync(stage,pending);
    }finally{rmSync(temp,{force:true,recursive:true});}
  }
  step='confirm';
  const envelope=readFileSync(join(pending,'manifest.json'));
  const selected=await openManifest(envelope,secret,publisher.dataset);
  const expected=BigInt(selected.revision);
  const reactionFile=join(pending,'reactions.bin');
  const expectedReaction=existsSync(reactionFile)?await sha(readFileSync(reactionFile)):null;
  let verified=await confirm().catch(()=>null);
  const bodyBehind=()=>!verified||BigInt(verified.confirmed)<expected;
  const reactionBehind=()=>expectedReaction!==null&&verified?.reactionDigest!==expectedReaction;
  if(bodyBehind()||reactionBehind()&&lastReactionDeploy!==expectedReaction){
    const [command,...args]=config.backupDeploy;
    step='deploy';
    await exec(command,[...args,pending],{timeout:120000});
    lastReactionDeploy=expectedReaction;
    step='confirm';
    verified=await confirm();
  }
  if(bodyBehind())throw Error('Backup selected version not available');
  if(reactionBehind()){
    step='reaction-confirm';
    const manifestDigest=await sha(envelope);
    const now=Date.now();
    let receipt=null;
    try{receipt=JSON.parse(readFileSync(reactionReceipt,'utf8'));}
    catch(error){if(error.code!=='ENOENT')throw error;}
    if(receipt?.manifestDigest!==manifestDigest||receipt.reactionDigest!==expectedReaction||
       !Number.isSafeInteger(receipt.firstBodyVerifiedAt)||receipt.firstBodyVerifiedAt>now){
      receipt={manifestDigest,reactionDigest:expectedReaction,firstBodyVerifiedAt:now};
      atomic(root,'backup-reaction-readback.json',JSON.stringify(receipt));
    }
    if(now-receipt.firstBodyVerifiedAt<reactionGraceMs)throw Error('Backup reaction is not visible yet');
  }
  rmSync(pending,{force:true,recursive:true});
  rmSync(reactionReceipt,{force:true});
  lastReactionDeploy=null;
  return {state:reactionBehind()?'degraded':'confirmed',revision:verified.confirmed,
    ...(expectedReaction&&{reactionsConfirmed:!reactionBehind()})};
}
let retryMs=15000;
for(;;){
  try{
    const result=await cycle();
    if(result.state!=='idle')console.log(JSON.stringify(result));
    retryMs=15000;
    await delay(30000);
  }catch(error){
    const details=step==='deploy'&&typeof error.stderr==='string'
      ? /^pages-deploy (access|fetch|worktree|stage|inspect|commit|push|cleanup) (timeout|unavailable|failed)$/m.exec(error.stderr)
      : null;
    console.log(JSON.stringify({state:'retry',retryMs,step,...(details&&{gitStep:details[1],reason:details[2]})}));
    await delay(retryMs);
    retryMs=Math.min(retryMs*2,300000);
  }
}
