import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {cpSync,existsSync,mkdtempSync,readFileSync,rmSync,utimesSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:https';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {sha,openManifest} from '../../snapshot-v2/protocol.mjs';
import {createPrivateKey} from 'node:crypto';
import {reactionLive} from '../reaction-live.mjs';

const product=fileURLToPath(new URL('../../',import.meta.url));
const temp=mkdtempSync(join(tmpdir(),'kakao-backup-regression-'));
const at=name=>join(temp,name);
const git=(dir,...args)=>execFileSync('git',['-C',at(dir),...args],{stdio:['ignore','pipe','ignore']});
const silent={stdio:'ignore'};
const rel='bestie/kakaotalk/backup-regression/data';
let server,worker,reactionVisible=false;
async function stop(){
  if(worker&&worker.exitCode===null&&worker.signalCode===null){
    const stopped=once(worker,'exit');
    worker.kill();
    await stopped;
  }
}
function start(){
  worker=spawn('python3',[join(product,'live-v2/worker.py'),'backup-auto',at('state')],{
    env:{...process.env,NODE_EXTRA_CA_CERTS:at('cert')},stdio:['ignore','pipe','inherit'],
  });
  const output=createInterface({input:worker.stdout});
  return Promise.race([once(output,'line').then(([line])=>JSON.parse(line)),
    once(worker,'exit').then(()=>{throw Error('Backup worker exited early');})]);
}
try{
  execFileSync('git',['init','--bare','--initial-branch=main',at('remote')],silent);
  execFileSync('git',['clone',at('remote'),at('checkout')],silent);
  execFileSync('git',['init','--bare',at('transport')],silent);
  git('transport','remote','add','origin',at('remote'));
  git('checkout','config','user.email','backup-regression@example.test');
  git('checkout','config','user.name','Backup Regression');
  git('transport','config','user.email','backup-regression@example.test');
  git('transport','config','user.name','Backup Regression');
  git('checkout','commit','--allow-empty','-m','Initial');
  git('checkout','push','origin','main');
  writeFileSync(at('deploy.cjs'),`const fs=require('node:fs'),cp=require('node:child_process');
    const [marker,program,repo,target,stage]=process.argv.slice(2);
    if(!fs.existsSync(marker)){
      fs.writeFileSync(marker,'1');
      console.error('pages-deploy access timeout');
      console.error('private text must not leave stderr');
      process.exit(1);
    }
    cp.execFileSync(process.execPath,[program,repo,target,stage],{stdio:'inherit'});`);
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
    '-addext','subjectAltName=IP:127.0.0.1','-keyout',at('key'),'-out',at('cert')],silent);
  server=createServer({key:readFileSync(at('key')),cert:readFileSync(at('cert'))},(req,res)=>{
    const name=req.url.slice(1);
    if(name==='reactions.bin'&&reactionVisible){
      try{return res.end(git('remote','show','main:'+rel+'/'+name));}catch{return res.writeHead(404).end();}
    }
    if(!/^(?:manifest\.json|blocks\/[a-f0-9]{64}|history-attachments\/[a-f0-9]{64}\.json|(?:events|signatures)\/[a-f0-9]{64}\.bin)$/.test(name))
      return res.writeHead(404).end();
    try{res.end(git('remote','show','main:'+rel+'/'+name));}catch{res.writeHead(404).end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  execFileSync('python3',[join(product,'snapshot-v2/tests/fixture.py'),at('repo.sqlite'),'initial','5'],silent);
  writeFileSync(at('plan.json'),JSON.stringify({repo:at('repo.sqlite'),
    backupURL:'https://127.0.0.1:'+server.address().port+'/',historyAttachments:true,reactions:true,
    backupDeploy:[process.execPath,at('deploy.cjs'),at('attempted'),join(product,'live-v2/pages-deploy.mjs'),at('transport'),rel]}));
  const run=(command,...args)=>execFileSync(process.execPath,[join(product,'live-v2/manage.mjs'),command,at('state'),...args],silent);
  run('init',at('plan.json'));
  const dataset=JSON.parse(readFileSync(at('state/publisher/config.json'))).dataset;
  const [historyId,version,body]=JSON.parse(execFileSync('python3',['-c',`
import json, sqlite3, sys
db=sqlite3.connect(sys.argv[1])
history_id, version, raw=db.execute("SELECT id,version,data FROM legacy_views").fetchone()
print(json.dumps([history_id, str(version), json.loads(raw)["body"]]))
`,at('repo.sqlite')]));
  writeFileSync(at('state/history-approved.json'),JSON.stringify({dataset,
    translations:[[historyId,version,await sha(new TextEncoder().encode(body)),'歷史合成譯文']],references:[]}),{mode:0o600});
  run('once');
  const secret=readFileSync(at('state/reader.key'),'utf8').trim();
  const pin=JSON.parse(readFileSync(at('state/trust.json')));
  const {generation}=await openManifest(readFileSync(at('state/live-head.json')),secret,dataset);
  const key=createPrivateKey(readFileSync(at('state/publisher.pem')));
  const id='message_'+'a'.repeat(64);
  const reactions=await reactionLive(at('state'),{dataset,generation,secret,key,spki:pin.spki});
  assert.equal(await reactions.update({generation,rows:[[id,'1',[['1200509_001',3]]]]},new Set([id])),true);
  assert.deepEqual(await start(),{state:'retry',retryMs:15000,step:'deploy',gitStep:'access',reason:'timeout'});
  assert(existsSync(at('state/backup-pending/manifest.json')));
  assert(!existsSync(at('state/backup-confirmed.json')));
  await stop();
  const oldDate=new Date(Date.now()-60*60*1000);
  utimesSync(at('state/backup-pending/reactions.bin'),oldDate,oldDate);
  assert.deepEqual(await start(),{state:'retry',retryMs:15000,step:'reaction-confirm'});
  assert(existsSync(at('state/backup-pending/manifest.json')));
  assert(existsSync(at('state/backup-pending/reactions.bin')));
  const bodyOnly=JSON.parse(readFileSync(at('state/backup-confirmed.json')));
  assert.equal(bodyOnly.manifest.revision,'1');
  assert.equal(bodyOnly.reactionDigest,null);
  await stop();
  const receipt=readFileSync(at('state/backup-reaction-readback.json'));
  assert.deepEqual(await start(),{state:'retry',retryMs:15000,step:'reaction-confirm'});
  assert.deepEqual(readFileSync(at('state/backup-reaction-readback.json')),receipt);
  await stop();
  cpSync(at('state/backup-pending'),at('expired-pending'),{recursive:true});
  reactionVisible=true;
  assert.deepEqual(await start(),{state:'confirmed',revision:'1',reactionsConfirmed:true});
  assert(!existsSync(at('state/backup-pending')));
  assert(!existsSync(at('state/backup-reaction-readback.json')));
  const confirmed=JSON.parse(readFileSync(at('state/backup-confirmed.json')));
  assert.equal(confirmed.manifest.revision,'1');
  assert.deepEqual(git('remote','show','main:'+rel+'/manifest.json'),readFileSync(at('state/live-head.json')));
  const files=git('remote','diff','--name-only','main^','main').toString().trim().split('\n');
  assert(files.length>=5&&files.every(file=>file.startsWith(rel+'/')));
  assert(files.includes(rel+'/history-attachments/'+confirmed.digest+'.json'));
  assert.deepEqual(git('remote','show','main:'+rel+'/history-attachments/'+confirmed.digest+'.json'),
    readFileSync(at('state/encrypted/history-attachments/'+confirmed.digest+'.json')));
  await stop();
  reactionVisible=false;
  cpSync(at('expired-pending'),at('state/backup-pending'),{recursive:true});
  const expiredReceipt={...JSON.parse(receipt),firstBodyVerifiedAt:Date.now()-6*60*1000};
  writeFileSync(at('state/backup-reaction-readback.json'),JSON.stringify(expiredReceipt));
  assert.deepEqual(await start(),{state:'degraded',revision:'1',reactionsConfirmed:false});
  assert(!existsSync(at('state/backup-pending')));
  assert(!existsSync(at('state/backup-reaction-readback.json')));
  console.log('PASS backup deployment failure, durable restart, HTTPS readback and bounded degraded recovery');
}finally{
  await stop();
  if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
  rmSync(temp,{force:true,recursive:true});
}
