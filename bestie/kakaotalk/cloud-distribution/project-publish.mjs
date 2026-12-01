import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,createPrivateKey,createPublicKey} from 'node:crypto';
import {mkdtempSync,readFileSync,realpathSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {releases} from '../live-v2/publish.mjs';

process.umask(0o077);
const [root,source,witness,producerTrust,lock]=process.argv.slice(2);
assert(root&&source&&witness&&producerTrust&&Number(lock)>=3&&
  statSync(join(root,'service.lock')).ino===statSync('/dev/fd/'+lock).ino,'Start through project-publish.py');
process.env.KAKAO_P3_LOCK_FDS=lock;
assert((statSync(root).mode&0o077)===0,'Private UAT state required');
const read=name=>readFileSync(join(root,name),'utf8');
const settings=JSON.parse(read('settings.json'));
assert(!settings.capture&&!settings.translator&&!settings.externalCapture,'Projection cannot capture or translate');
const config=JSON.parse(read('publisher/config.json'));
const pin=JSON.parse(read('trust.json'));
const producer=JSON.parse(readFileSync(producerTrust,'utf8'));
const secret=read('reader.key').trim(),key=createPrivateKey(read('publisher.pem'));
const spki=createPublicKey(key).export({type:'spki',format:'der'}).toString('hex');
assert(pin.dataset===config.dataset&&pin.dataset!==producer.dataset&&pin.spki===spki&&spki!==producer.spki,
  'Independent UAT dataset and signing identity required');
assert(!realpathSync(config.dest).startsWith(realpathSync(join(producerTrust,'..'))+'/'),
  'UAT output cannot be under producer state');
const release=releases(root,config,secret,key,{historyAttachments:settings.historyAttachments===true});
await release.recover();
const producerWitness=JSON.parse(readFileSync(witness,'utf8'));
assert(producerWitness.format===1&&producerWitness.pending===null,'Producer witness is not stable');
const producerPoint=producerWitness.committed;
const projectedGeneration=createHash('sha256').update(
  'kakao-uat-projection-v1:'+pin.dataset+':'+producerPoint.generation).digest('hex').slice(0,32);
if(release.current?.manifest.generation===projectedGeneration&&
    release.current.manifest.end===String(producerPoint.seq)){
  console.log(JSON.stringify({published:false,unchanged:true}));
}else{
  const work=mkdtempSync(join(root,'.projection-run-'));
  try{
    const replica=join(work,'snapshot');
    const project=fileURLToPath(new URL('./project-repository.py',import.meta.url));
    const {generation}=JSON.parse(execFileSync('python3',[project,source,witness,replica,'--dataset',pin.dataset],{encoding:'utf8',timeout:120000}));
    config.repo=join(replica,'repository.sqlite');
    config.witness=join(replica,'repository.witness');
    const published=await release.publish(generation);
    console.log(JSON.stringify({published,revision:release.current?.manifest.revision??null}));
  }finally{rmSync(work,{recursive:true,force:true});}
}
