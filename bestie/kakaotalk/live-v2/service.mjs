import {loadMediaPolicy} from './media-policy.mjs';
import {reactionLive} from './reaction-live.mjs';
import {adapt} from '../reader-v2/adapter.mjs';
import {projection} from '../snapshot-v2/protocol.mjs';
import {execFile,spawn} from 'node:child_process';
import {createPrivateKey,createHash,timingSafeEqual} from 'node:crypto';
import {createReadStream,existsSync,readFileSync,statSync,unlinkSync} from 'node:fs';
import {createServer} from 'node:https';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {releases} from './publish.mjs';
import {atomic} from '../snapshot-v2/publisher.mjs';
import {check} from '../snapshot-v2/protocol.mjs';

const work=fileURLToPath(new URL('./worker.py',import.meta.url));
const assets=fileURLToPath(new URL('../',import.meta.url));
const exec=promisify(execFile);
const hash=value=>createHash('sha256').update(value).digest();
const [mode,root,lock]=process.argv.slice(2);
const log=(stage,value={})=>console.log(JSON.stringify({at:new Date().toISOString(),stage,...value}));
let stopping=false,server,translator;

async function main(){
  check(['serve','once'].includes(mode)&&statSync(root).mode%512===448&&Number(lock)>=3&&
    statSync(join(root,'service.lock')).ino===statSync('/dev/fd/'+lock).ino,'Start through worker.py');
  process.env.KAKAO_P3_LOCK_FDS=lock;
  const config=JSON.parse(readFileSync(join(root,'settings.json')));
  const externalCapture=config.externalCapture===true;
  check(!externalCapture||!config.capture,'Choose exactly one capture owner');
  const interval=config.captureSeconds??2;
  check(Number.isFinite(interval)&&interval>=0.25,'Invalid capture interval');
  const translationInterval=config.translationIntervalSeconds??0.5;
  check(Number.isFinite(translationInterval)&&translationInterval>=0.5,'Invalid translation interval');
  const publisher=JSON.parse(readFileSync(join(root,'publisher/config.json')));
  const read=name=>readFileSync(join(root,name));
  const secret=read('reader.key').toString().trim(),key=createPrivateKey(read('publisher.pem'));
  check(/^[a-f0-9]{64}$/.test(secret),'Invalid Reader key');
  const release=releases(root,publisher,secret,key,{historyAttachments:config.historyAttachments===true,mediaReferences:config.mediaReferences===true,
    mediaPreviewMetadata:config.mediaPreviewMetadata===true});
  await release.recover();
  const managedMediaPolicy=config.managedMediaPolicy===true;
  check(!managedMediaPolicy||config.mediaReferences===true&&config.repo===publisher.repo&&
    (config.witness??null)===(publisher.witness??null)&&
    (publisher.p5Proof===true||release.current?.published.version===2),
    'Managed media requires references and proof v2');
  const mediaPolicyPath=join(root,'media-approved.json');
  let policyPoint=null,mediaPolicyHealth=null;
  let translationBusy=false;
  const clientSet=new Set();
  let lastCapture=null,lastPublish=null,lastTranslation=null,remainingTranslations=null;
  const python=async (operation,...args)=>JSON.parse((await exec('python3',[work,operation,root,...args],{timeout:120000})).stdout);
  let lastSuccessfulCaptureAt=null, repository=null, writeProbe=null, nextWriteProbe=0;
  let unpublishedSince=null, lastPipelineState=null, historicalSince=null;
  const p5Scheduling=config.p5Scheduling===true;
  const health=()=>{
    const trusted=release.current?.manifest;
    const age=Date.now()-Date.parse(lastSuccessfulCaptureAt);
    const ready=externalCapture?Number.isFinite(age)&&age>=0&&age<=30000:lastCapture==='ready';
    return {serviceOnline:mode==='serve'&&!stopping,sourceCaptureReady:ready,lastSuccessfulCaptureAt,
      lastTrustedRelease:trusted?{revision:trusted.revision,publishedAt:trusted.publishedAt}:null,
      revision:trusted?.revision??null,repository,writeProbe,
      pipeline:repository==='witness-blocked'||repository==='sqlite-error'?'blocked':
        unpublishedSince!==null&&Date.now()-unpublishedSince>=15000?'publication-stalled':
        !ready?'source-stale':repository!=='ready'?'repository-unconfirmed':'ready',
      capture:externalCapture?(ready?'external-ready':'external-stale'):lastCapture,
      publish:lastPublish,translation:lastTranslation,remainingTranslations,
      backup:config.backupURL?'configured':'not-configured',reaction:reactionHealth,mediaPolicy:mediaPolicyHealth};
  };
  const notify=()=>{
    const mark=performance.now();
    for(const response of clientSet){
      if(!response.write('data: update\n\n'))response.destroy();
    }
    log('sse',{clients:clientSet.size,ms:Math.round(performance.now()-mark)});
  };
  const reactionsEnabled=config.reactions===true&&Boolean(config.reactionObservation||config.reactionCapture||config.capture);
  const reactionSource=fileURLToPath(new URL('./reaction-source.py',import.meta.url));
  let reactionLane=null,reactionGeneration=null,reactionBusy=false,nextReaction=0;
  let reactionHealth={state:reactionsEnabled?'waiting':'disabled',lastAttemptAt:null,
    lastObservedAt:null,lastReconciledAt:null,signedSequence:null,confirmedSequence:null};
  function reactionState(state,fields={}){
    if(reactionHealth.state!==state)log('reaction',{state,...fields});
    reactionHealth={...reactionHealth,...fields,state};
  }
  function reconcileReactions(now){
    if(!reactionsEnabled||reactionBusy||now<nextReaction||!release.current)return;
    nextReaction=now+30000;
    reactionBusy=true;
    reactionHealth.lastAttemptAt=new Date().toISOString();
    void (async()=>{
      try{
        const {generation}=release.current.manifest;
        if(reactionGeneration!==generation){
          reactionLane=await reactionLive(root,{dataset:publisher.dataset,generation,secret,key,spki:release.spki});
          reactionGeneration=generation;
        }
        let observation,observedAt=new Date().toISOString(),confirmedSequence=null;
        if(config.reactionReceipt){
          try{
            const receipt=JSON.parse(readFileSync(config.reactionReceipt,'utf8'));
            if(receipt.generation===generation&&Number.isSafeInteger(receipt.sequence)&&receipt.sequence>0)
              confirmedSequence=receipt.sequence;
          }catch{/* Receipt may be absent during bootstrap. */}
        }
        reactionHealth={...reactionHealth,signedSequence:reactionLane.sequence,confirmedSequence};
        if(config.reactionObservation){
          let stat;
          try{stat=statSync(config.reactionObservation);}
          catch(error){if(error.code==='ENOENT')return reactionState('missing');throw error;}
          observedAt=new Date(stat.mtimeMs).toISOString();
          const age=Date.now()-stat.mtimeMs;
          if(!stat.isFile()||stat.mode%512!==384||stat.uid!==process.getuid()||
             stat.size>2*1024*1024)return reactionState('invalid-observation');
          if(age<0||age>90000)return reactionState('stale',{lastObservedAt:observedAt});
          observation=JSON.parse(readFileSync(config.reactionObservation,'utf8'));
        }else{
          const {stdout}=await exec('nice',['-n','10','python3',reactionSource,root],
            {timeout:5000,maxBuffer:2*1024*1024});
          observation=JSON.parse(stdout);
        }
        if(observation.generation!==generation)return reactionState('generation-mismatch');
        if(stopping||release.current.manifest.generation!==generation)return;
        const visible=new Set(adapt(projection(release.current.view)).messages
          .filter(row=>!row.historical&&!row.recalled&&!row.mediaRestricted&&row.presence==='observed').map(row=>row.id));
        const changed=await reactionLane.update(observation,visible);
        reactionState(changed?'signed':confirmedSequence===null||confirmedSequence<reactionLane.sequence?'awaiting-upload':'current',
          {lastObservedAt:observedAt,lastReconciledAt:new Date().toISOString(),signedSequence:reactionLane.sequence,failureClass:null});
        if(changed){
          for(const response of clientSet)
            if(!response.write('event: reactions\ndata: update\n\n'))response.destroy();
        }
      }catch(error){
        const stderr=typeof error.stderr==='string'?error.stderr:'';
        const failureClass=stderr.match(/(?:^|\n)(PermissionError|WitnessBusy|SourceError|ValueError):/)?.[1]??
          (error.killed?'timeout':typeof error.code==='string'&&/^[A-Z0-9_]+$/.test(error.code)?error.code:'unclassified');
        reactionState('retry',{failureClass});
      }
      finally{reactionBusy=false;}
    })();
  }
  let translatorRetryAfter=0;
  function startTranslator(){
    if(!config.translator||translator||performance.now()<translatorRetryAfter)return;
    translator=spawn('python3',[work,'translate',root],{stdio:['pipe','pipe','ignore']});
    const reset=()=>{
      translator=null;
      translationBusy=false;
      translatorRetryAfter=performance.now()+2000;
      if(!stopping&&mode==='serve'){
        lastTranslation='worker-exit';
        log('translation',{translation:lastTranslation});
      }
    };
    translator.once('error',reset);
    translator.stdin.on('error',()=>{lastTranslation='worker-error';});
    translator.once('exit',reset);
    createInterface({input:translator.stdout}).on('line',line=>{
      try {
        const result=JSON.parse(line);
        if(lastTranslation!==result.translation||result.translationMs)log('translation',result);
        lastTranslation=result.translation;
        remainingTranslations=result.remaining??remainingTranslations;
      } catch { lastTranslation='worker-error'; }
      translationBusy=false;
    });
  }
  async function publishOnce(){
    try {
      const started=performance.now();
      const current=release.current?.manifest;
      const probe=performance.now()>=nextWriteProbe;
      if(probe)nextWriteProbe=performance.now()+5000;
      const prior=p5Scheduling&&mode==='serve'&&current?[current.generation,current.end]:[];
      const state=await python(probe?'check-write':'watermark',...prior);
      repository=state.repository;
      if(probe)writeProbe={state:repository,at:new Date().toISOString()};
      if(repository!=='ready')throw Error('Repository is not ready');
      lastSuccessfulCaptureAt=state.lastSuccessfulCaptureAt;
      let managed=null;
      if(managedMediaPolicy){
        const observed=loadMediaPolicy(mediaPolicyPath,publisher.dataset);
        if(policyPoint?.digest!==observed.digest||policyPoint.generation!==state.generation){
          policyPoint={...await python('media-policy',publisher.dataset,observed.digest),digest:observed.digest};
        }
        mediaPolicyHealth={state:observed.state,witnessedEnd:policyPoint.end,
          published:current?.generation===policyPoint.generation&&BigInt(current.end)>=BigInt(policyPoint.end)};
        if(policyPoint.generation!==state.generation)return;
        if(BigInt(state.end)<BigInt(policyPoint.end)){
          state.end=policyPoint.end;
          state.historicalOnly=false;
        }
        managed={...observed,...policyPoint};
      }
      if(current?.generation===state.generation&&current.end===state.end){
        unpublishedSince=null;
        historicalSince=null;
        return;
      }
      if(state.historicalOnly){
        historicalSince??=performance.now();
        if(performance.now()-historicalSince<25000)return;
      }
      unpublishedSince??=Date.now();
      if(await release.publish(state.generation,managed)){
        const {revision,end}=release.current.manifest;
        lastPublish='ready';
        historicalSince=null;
        unpublishedSince=null;
        log('publish',{revision,end,ms:Math.round(performance.now()-started)});
        notify();
      }
    } catch {
      if(lastPublish!=='retry')log('publish',{state:'retry'});
      lastPublish='retry';
    }
  }
  if(mode==='serve'){
    const pin=JSON.parse(read('trust.json'));
    check(release.current&&pin.dataset===publisher.dataset&&pin.spki===release.spki,'Initialize and pin the first release');
    const expected=hash('Basic '+Buffer.from('reader:'+read('access.key').toString().trim()).toString('base64'));
    const respond=(req,res)=>{
      const path=req.url?.split('?')[0];
      res.setHeader('Cache-Control','no-store');
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Referrer-Policy','no-referrer');
      if(!timingSafeEqual(hash(req.headers.authorization??''),expected)){
        res.writeHead(401,{'WWW-Authenticate':'Basic realm="KakaoTalk Reader", charset="UTF-8"'}).end();
        return;
      }
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      if(path==='/health'){
        res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(health()));
        return;
      }
      if(path==='/reader-v2/versions'){
        if(clientSet.size>=16){res.writeHead(503).end();return;}
        res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
        res.write('retry: 2000\ndata: ready\n\n');
        clientSet.add(res);
        res.on('close',()=>clientSet.delete(res));
        return;
      }
      if(path==='/reader-v2/data/manifest.json'){
        if(!release.current){res.writeHead(503).end();return;}
        res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(release.current.envelope);
        return;
      }
      if(path==='/reader-v2/data/reactions.bin'&&reactionsEnabled){
        const after=/^\?after=([1-9]\d{0,14})$/.exec(req.url.slice(path.length));
        const packet=reactionGeneration===release.current?.manifest.generation?
          reactionLane?.since(Number(after?.[1]??0)):null;
        if(!packet)return res.writeHead(404).end();
        return res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(packet);
      }
      if(path==='/reader-v2/live-settings.mjs'){
        const setting={pin,backup:config.backupURL??null,historyAttachments:config.historyAttachments===true,reactions:reactionsEnabled,mediaAssets:config.mediaAssets??null};
        res.writeHead(200,{'Content-Type':'text/javascript'}).end('export default '+JSON.stringify(setting)+';');
        return;
      }
      let file,type;
      const encrypted=path?.match(/^\/reader-v2\/data\/(blocks\/[a-f0-9]{64}|history-attachments\/[a-f0-9]{64}\.json|(?:events|signatures)\/[a-f0-9]{64}\.bin)$/);
      if(encrypted){file=join(publisher.dest,encrypted[1]);type='application/octet-stream';}
      else if(path==='/reader-v2/'||path==='/reader-v2/index.html'){file=join(assets,'reader-v2/index.html');type='text/html; charset=utf-8';}
      else if(/^\/(?:reader-v2\/(?:ui|appearance|deployment|controller|adapter|history-attachment|history-loader|arrivals|reading|bookmarks|cache|authenticity|live-transport|release-index|publication-proof|arrival-chain|media-reference|media-attachment|media-view|media-assets|reaction-proof)\.mjs|reader-v2\/sw\.js|snapshot-v2\/protocol\.mjs)$/.test(path)){
        file=join(assets,path);type='text/javascript';
      }else if(path==='/reader-v2/appearance.css'){
        file=join(assets,path);type='text/css';
      }else if(/^\/reader-v2\/reader-corgi-(?:32|180|192)\.png$/.test(path)){
        file=join(assets,path);type='image/png';
      } else if(/^\/reader-v2\/backgrounds\/(manifest\.json|bg-(?:0[1-9]|1[0-2])(?:-thumb)?\.webp)$/.test(path)){
        file=join(assets,path);type=path.endsWith('.json')?'application/json':'image/webp';
      }
      if(!file||!existsSync(file)){res.writeHead(404).end();return;}
      const stream=createReadStream(file);
      stream.on('error',()=>res.destroy());
      res.on('close',()=>stream.destroy());
      res.writeHead(200,{'Content-Type':type});
      stream.pipe(res);
    };
    server=createServer({key:read('tls.key'),cert:read('tls.crt'),minVersion:'TLSv1.2'},respond);
    await new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(config.port??8443,'127.0.0.1',resolve);
    });
    setInterval(()=>{for(const response of clientSet)if(!response.write(': heartbeat\n\n'))response.destroy();},15000).unref();
    log('listening');
  }
  let lastCaptureTime=-Infinity,nextTranslation=0,lastTranslationSlot=-1,lastHealthWrite=-Infinity;
  do {
    const tick=performance.now();
    const trigger=join(root,'sync.request');
    const manual=existsSync(trigger);
    if(manual)unlinkSync(trigger);
    if(config.capture&&(manual||tick-lastCaptureTime>=interval*1000)){
      lastCaptureTime=tick;
      try{
        const result=await python('capture');
        lastSuccessfulCaptureAt=result.lastSuccessfulCaptureAt;
        lastCapture='ready';
        if(result.changes||manual||mode==='once')log('capture',result);
      }catch{
        if(lastCapture!=='retry')log('capture',{state:'retry'});
        lastCapture='retry';
      }
    }
    await publishOnce();
    const pipeline=health().pipeline;
    if(pipeline!==lastPipelineState){
      log('pipeline',{state:pipeline,repository});
      lastPipelineState=pipeline;
    }
    if(externalCapture&&mode==='serve'&&tick-lastHealthWrite>=2000){
      atomic(root,'local-health.json',JSON.stringify({...health(),reportedAt:new Date().toISOString()}));
      lastHealthWrite=tick;
    }
    startTranslator();
    const translationClock=Date.now()-1000;
    const slot=Math.floor(translationClock/3000);
    const phased=p5Scheduling&&mode==='serve'&&translationInterval===3;
    const translationDue=phased?slot>lastTranslationSlot:tick>=nextTranslation;
    if(translator&&!translationBusy&&translationDue){
      lastTranslationSlot=slot;
      translationBusy=true;
      nextTranslation=tick+translationInterval*1000;
      translator.stdin.write('next\n');
      if(mode==='once'){
        while(translator&&translationBusy&&!stopping)await delay(25);
        await publishOnce();
      }
    }
    if(mode==='once'&&release.current&&!existsSync(join(root,'trust.json'))){
      const {manifest,digest}=release.current;
      atomic(root,'trust.json',JSON.stringify({dataset:manifest.dataset,spki:release.spki,
        revision:manifest.revision,generation:manifest.generation,digest,end:manifest.end,transitions:manifest.transitions}),{exclusive:true});
    }
    if(mode==='serve'&&!stopping){reconcileReactions(tick);await delay(350);}
  } while(mode==='serve'&&!stopping);
  translator?.stdin.end();
  if(mode==='once'&&(!release.current||lastCapture==='retry'||lastPublish==='retry'))process.exitCode=1;
}

for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{
  stopping=true;
  server?.close();
  server?.closeAllConnections();
  translator?.kill();
});
main().catch(()=>{
  log('fatal',{state:'startup-failed'});
  server?.close();
  translator?.kill();
  process.exitCode=1;
});
