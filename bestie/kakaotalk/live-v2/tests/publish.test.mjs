import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createPrivateKey} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {run} from '../../snapshot-v2/publisher.mjs';
import {sha} from '../../snapshot-v2/protocol.mjs';
import {releases} from '../publish.mjs';

const fixture=fileURLToPath(new URL('../../snapshot-v2/tests/fixture.py',import.meta.url));
const manage=fileURLToPath(new URL('../manage.mjs',import.meta.url));
const exec=(tool,...args)=>execFileSync(tool,args,{stdio:'pipe'});

test('restarts at the last complete Live head and finishes the exact staged P3 revision',async t=>{
  const dir=mkdtempSync('/tmp/kakao-live-publish-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'p2.sqlite'),state=join(dir,'state'),plan=join(dir,'config.json');
  exec('python3',fixture,repo,'initial','2');
  writeFileSync(plan,JSON.stringify({repo}));
  exec('node',manage,'init',state,plan);
  exec('node',manage,'once',state);
  const read=name=>readFileSync(join(state,name));
  const first=read('live-head.json');
  const cfg=JSON.parse(read('publisher/config.json'));
  const key=createPrivateKey(read('publisher.pem')),secret=read('reader.key').toString().trim();
  exec('python3',fixture,repo,'B','0');
  const staged=await run(join(state,'publisher'),cfg,secret,{command:'publish',trigger:'manual'});
  const second=read('encrypted/manifest.json');
  assert.equal(staged.revision,'2');
  assert.notDeepEqual(second,first);
  assert.deepEqual(read('live-head.json'),first);
  const publisher=releases(state,cfg,secret,key);
  await publisher.recover();
  assert.equal(publisher.current.digest,await sha(first));
  const proof=join(state,'encrypted/events',await sha(second)+'.bin');
  writeFileSync(proof,Buffer.alloc(60)); // Crash residue or altered staged bytes.
  await assert.rejects(publisher.publish(staged.generation));
  assert.deepEqual(read('live-head.json'),first);
  assert.equal(existsSync(join(state,'encrypted/signatures',await sha(second)+'.bin')),false);
  rmSync(proof);
  assert.equal(await publisher.publish(staged.generation),true);
  assert.deepEqual(read('live-head.json'),second);
  assert.equal(await publisher.publish(staged.generation),false);
});

test('opt-in publisher upgrades an existing release and copies verified v2 dependencies into backup',async t=>{
  const dir=mkdtempSync('/tmp/kakao-live-p5-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'p2.sqlite'),state=join(dir,'state'),plan=join(dir,'config.json');
  exec('python3',fixture,repo,'initial','2');
  writeFileSync(plan,JSON.stringify({repo}));
  exec('node',manage,'init',state,plan);
  exec('node',manage,'once',state);
  const read=name=>readFileSync(join(state,name));
  const cfg={...JSON.parse(read('publisher/config.json')),p5Proof:true};
  const pin=JSON.parse(read('trust.json'));
  const key=createPrivateKey(read('publisher.pem')),secret=read('reader.key').toString().trim();
  const publisher=releases(state,cfg,secret,key,{historyAttachments:true});
  await publisher.recover();
  assert.equal(publisher.current.published.version,1);
  const legacyRelease=publisher.current;
  const {readReleaseIndex}=await import('../../reader-v2/release-index.mjs');
  const {hex}=await import('../../snapshot-v2/protocol.mjs');
  const legacyProof={index:read('encrypted/events/'+legacyRelease.digest+'.bin'),
    signature:hex(read('encrypted/signatures/'+legacyRelease.digest+'.bin'))};
  assert.equal((await readReleaseIndex(pin,secret,legacyRelease,legacyProof)).version,1);
  await assert.rejects(readReleaseIndex({...pin,minimumProofRevision:legacyRelease.manifest.revision},
    secret,legacyRelease,legacyProof),/migration boundary/);
  const {adapt}=await import('../../reader-v2/adapter.mjs');
  const {projection}=await import('../../snapshot-v2/protocol.mjs');
  const [legacy]=adapt(projection(publisher.current.view)).legacy;
  const approved={dataset:pin.dataset,references:[],translations:[[legacy.id,legacy.version,
    await sha(new TextEncoder().encode(legacy.data.body)),'歷史核對譯文']]};
  writeFileSync(join(state,'history-approved.json'),JSON.stringify(approved),{mode:0o600});
  exec('python3',fixture,repo,'P5','0');
  await publisher.publish(publisher.current.manifest.generation);
  assert.equal(publisher.current.published.version,2);
  assert.deepEqual(publisher.current.published.history,[approved.translations,[]]);
  const {backup}=await import('../backup.mjs');
  const target=join(dir,'backup');
  assert.equal((await backup(state,cfg,secret,pin,'backup-export',target)).exported,publisher.current.manifest.revision);
  for(const [, ,hash] of publisher.current.published.chain.segments){
    assert.equal(await sha(readFileSync(join(target,'blocks',hash))),hash);
  }
  const restarted=releases(state,{...cfg,p5Proof:false},secret,key);
  await restarted.recover();
  assert.equal(restarted.current.published.version,2);
  const blocks=new Map(readdirSync(target,{recursive:true,withFileTypes:true}).filter(row=>row.isFile())
    .map(row=>{const path=join(row.parentPath,row.name);return [path.slice(target.length+1),readFileSync(path)];}));
  const current=publisher.current;
  const makeProof=digest=>({signature:hex(blocks.get('signatures/'+digest+'.bin')),
    index:blocks.get('events/'+digest+'.bin')});
  const checkRelease=(snapshot,proof,read)=>readReleaseIndex(pin,secret,snapshot,proof,read);
  const authenticate=async(snapshot,proof)=>{
    const {index,version,history}=await checkRelease(snapshot,proof,(hash,length)=>
      proof.block?.(hash,length)??proof.parts?.get(hash));
    return {...index,proofVersion:version,history};
  };
  const cache={record:null,async load(){return this.record;},
    async commit(_dataset,_before,record){this.record=structuredClone(record);}};
  const makeSource=()=>({manifest:()=>blocks.get('manifest.json'),proof:makeProof,
    block:hash=>blocks.get('blocks/'+hash)});
  const {ReaderSession}=await import('../../reader-v2/cache.mjs');
  const options={dataset:pin.dataset,secret,authenticate,cache,source:makeSource()};
  const client=new ReaderSession(options);
  assert.equal((await client.refresh()).snapshot.digest,current.digest);
  assert.equal((await new ReaderSession(options).refresh({offline:true})).snapshot.digest,current.digest);
  assert.equal((await new ReaderSession({...options,cache:{...cache,record:null},
    source:{manifest:()=>{throw Error('primary offline');}},fallback:makeSource()}).refresh()).snapshot.digest,current.digest);

  if(process.env.KAKAO_TEST_MINIFLARE){
    const {Miniflare,convertV4MiniflareOptions}=await import(process.env.KAKAO_TEST_MINIFLARE);
    const origin='https://reader.example',token='synthetic-reaction-credential-0123456789';
    const options=convertV4MiniflareOptions({name:'p6-candidate',modules:true,modulesRoot:fileURLToPath(new URL('../../cloud-distribution/',import.meta.url)),
      scriptPath:fileURLToPath(new URL('../../cloud-distribution/worker.mjs',import.meta.url)),
      compatibilityDate:'2026-11-25',isolatedResourcePersistencePath:join(dir,'durable-state'),durableObjects:{CIPHER:{className:'CipherDistribution',useSQLite:true}},
      bindings:{ALLOWED_DATASETS:pin.dataset,READER_ORIGIN:origin,INGEST_SECRET:token,MAX_BYTES:'134217728',MIN_COMMIT_MS:'2500'}});
    const mf=new Miniflare(options);
    try{
      const {releasePlan,upload}=await import('../../cloud-distribution/upload.mjs');
      const base=new URL('http://localhost/'+pin.dataset+'/');
      const fetcher=(url,init)=>mf.dispatchFetch(url.href,init);
      const published=await upload({base,token,plan:releasePlan(current.manifest.revision,blocks),blobs:blocks,fetcher});
      assert.equal(published.digest,current.digest);
      const data=path=>fetcher(new URL('data/'+path,base),{headers:{Origin:origin}});
      const {uploadReactionsOnce}=await import('../../cloud-distribution/upload.mjs');
      const {reactionLive}=await import('../reaction-live.mjs');
      const {openReactions}=await import('../../reader-v2/reaction-proof.mjs');
      const generation=current.manifest.generation;
      const lane=await reactionLive(state,{dataset:pin.dataset,generation,secret,key,spki:pin.spki});
      const spool=join(dir,'reaction-spool'),tokenFile=join(dir,'reaction-token');
      mkdirSync(spool);
      writeFileSync(join(spool,'confirmed.json'),JSON.stringify({digest:current.digest}));
      writeFileSync(tokenFile,token,{mode:0o600});
      const id=adapt(projection(current.view)).messages.find(row=>!row.historical&&row.main).id,visible=new Set([id]);
      const observe=(revision,counts)=>lane.update({generation,rows:[[id,revision,counts]]},visible);
      const origins={Origin:origin,Upgrade:'websocket'};
      const ws=(await fetcher(new URL('versions',base),{headers:origins})).webSocket;
      assert.ok(ws);
      const notices=[];
      ws.addEventListener('message',event=>notices.push(JSON.parse(event.data)));
      ws.accept();
      let requests=0;
      const send=()=>uploadReactionsOnce(state,spool,'https://fixture.example',tokenFile,{fetcher:(url,init)=>{
        requests++;return fetcher(url,init);
      }});
      assert.equal(await observe('1',[['1200509_029',2]]),true);
      assert.equal((await send()).sequence,1);
      assert.equal(await send(),null);
      assert.equal(requests,1);
      assert.equal((await fetcher(new URL('ingest/reactions',base),{method:'POST',body:'{}'})).status,401);
      assert.equal(await observe('2',[]),true);
      assert.equal((await send()).sequence,2);
      const publisherKey=await crypto.subtle.importKey('spki',Buffer.from(pin.spki,'hex'),
        {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
      const context={dataset:pin.dataset,generation,secret,publicKey:publisherKey};
      const pull=async(path,options)=>openReactions({...context,...options},
        new Uint8Array(await (await data(path)).arrayBuffer()));
      assert.deepEqual((await pull('reactions/1',{expectedBase:1})).changes,[[id,'2',[]]]);
      assert.equal((await pull('reactions/latest')).sequence,2);
      assert.equal((await data('reactions/2')).status,204);
      for(let tries=0;notices.filter(value=>value.type==='reactions').length<2&&tries<30;tries++)
        await new Promise(resolve=>setTimeout(resolve,10));
      assert.deepEqual(notices.filter(value=>value.type==='reactions').map(value=>value.sequence),[1,2]);
      assert.equal(notices.filter(value=>value.digest===current.digest).length,1);
      ws.close(1000);
      const reconnected=(await fetcher(new URL('versions',base),{headers:origins})).webSocket;
      const resumed=new Promise(resolve=>reconnected.addEventListener('message',event=>{
        const parsed=JSON.parse(event.data);
        if(parsed.type==='reactions')resolve(parsed);
      }));
      reconnected.accept();
      assert.equal((await resumed).sequence,2);
      reconnected.close(1000);
      await mf.setOptions(options);
      assert.equal((await pull('reactions/latest')).sequence,2);
      const reactionBackup=join(dir,'reaction-backup');
      await backup(state,{...cfg,reactions:true},secret,pin,'backup-export',reactionBackup);
      assert.equal((await openReactions(context,readFileSync(join(reactionBackup,'reactions.bin')))).sequence,2);

      const hashes=[...new Set([...blocks.keys()].filter(path=>path.startsWith('blocks/')).map(path=>path.slice(7)))].slice(0,2);
      assert.equal(hashes.length,2);
      const batch=await data('batch/'+current.digest+'/'+hashes.join('-'));
      assert.equal(batch.status,200);
      assert.deepEqual(Buffer.from(await batch.arrayBuffer()),Buffer.concat(hashes.map(hash=>blocks.get('blocks/'+hash))));
      assert.equal((await data('batch/'+current.digest+'/'+[hashes[0],'f'.repeat(64)].join('-'))).status,404);
      assert.equal((await data('batch/'+current.digest+'/'+[hashes[0],hashes[0]].join('-'))).status,400);
      const gc=await fetcher(new URL('ingest/gc',base),{method:'POST',headers:{Authorization:'Bearer '+token}});
      assert.equal(gc.status,200);
      assert.equal((await data('batch/'+current.digest+'/'+hashes.join('-'))).status,200);

      if(process.env.KAKAO_TEST_PLAYWRIGHT){
        const engines=await import(process.env.KAKAO_TEST_PLAYWRIGHT);
        const engine=engines[process.env.KAKAO_TEST_ENGINE??'chromium'];
        const pageDir=join(dir,'page');
        const packageReader=fileURLToPath(new URL('../../public-platform/package-reader.mjs',import.meta.url));
        const product=fileURLToPath(new URL('../../',import.meta.url));
        const liveHost='https://live.example',mirrorHost='https://mirror.example';
        exec('node',packageReader,product,join(state,'trust.json'),pageDir,origin,liveHost,mirrorHost+'/data/',
          '--cloud-distribution','--history-attachments','--root','--reactions');
        const {trustFingerprint}=await import('../../reader-v2/authenticity.mjs');
        const href=new URL(origin);
        href.searchParams.set('dataset',pin.dataset);
        href.hash=secret+'.'+await trustFingerprint(pin);
        const browser=await engine.launch(process.env.KAKAO_TEST_CHROME?
          {executablePath:process.env.KAKAO_TEST_CHROME}:{});
        try{
          let blocked=false,readbacks=0,disconnect;
          const createContext=async()=>{
            const browserContext=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
            await browserContext.route(origin+'/**',async route=>{
              const name=new URL(route.request().url()).pathname.slice(1)||'index.html';
              if(!/^[a-zA-Z0-9/_.-]+$/.test(name)||name.includes('..'))return route.abort();
              const path=join(pageDir,name);
              if(!existsSync(path))return route.abort();
              return route.fulfill({path,contentType:name.endsWith('.mjs')?'text/javascript':undefined});
            });
            await browserContext.route(liveHost+'/**',async route=>{
              if(blocked)return route.abort();
              const response=await data(new URL(route.request().url()).pathname.split('/data/').at(-1));
              return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),
                body:Buffer.from(await response.arrayBuffer())});
            });
            await browserContext.route(mirrorHost+'/**',async route=>{
              const bytes=blocks.get(new URL(route.request().url()).pathname.slice('/data/'.length));
              if(bytes)readbacks++;
              return route.fulfill({status:bytes?200:404,headers:{'access-control-allow-origin':origin},
                body:bytes??Buffer.alloc(0)});
            });
            await browserContext.routeWebSocket('wss://live.example/**',async socket=>{
              if(blocked){socket.close();return;}
              const response=await fetcher(new URL('versions',base),{headers:{Origin:origin,Upgrade:'websocket'}});
              const clientSocket=response.webSocket;
              if(!clientSocket){socket.close();return;}
              clientSocket.addEventListener('message',event=>socket.send(event.data));
              clientSocket.accept();
              let closed=false;
              const closeUpstream=()=>{
                if(closed)return;
                closed=true;
                clientSocket.close();
              };
              socket.onClose(closeUpstream);
              disconnect=()=>{closeUpstream();socket.close();};
            });
            return browserContext;
          };
          const browserContext=await createContext();
          const page=await browserContext.newPage();
          const ready=(page,revision)=>page.waitForFunction(
            revision=>document.querySelector('#status')?.textContent.includes('已驗證版本 '+revision),revision);
          await page.goto(href.href);
          await ready(page,current.manifest.revision);
          assert.deepEqual(publisher.current.published.history,[approved.translations,[]]);
          assert.equal(await observe('3',[['1200509_001',3]]),true);
          assert.equal((await send()).sequence,3);
          await page.locator('.reactionChip').getByText('反應 3',{exact:true}).waitFor();
          blocked=true;
          disconnect?.();
          exec('python3',fixture,repo,'C','1');
          await publisher.publish(publisher.current.manifest.generation);
          const third=join(dir,'backup-third');
          assert.equal((await backup(state,{...cfg,reactions:true},secret,pin,'backup-export',third)).exported,publisher.current.manifest.revision);
          blocks.clear();
          for(const row of readdirSync(third,{recursive:true,withFileTypes:true})){
            if(!row.isFile())continue;
            const path=join(row.parentPath,row.name);
            blocks.set(path.slice(third.length+1),readFileSync(path));
          }
          const advanced=publisher.current;
          await new Promise(resolve=>setTimeout(resolve,2500));
          const primaryBlocks=new Map(blocks);
          primaryBlocks.delete('reactions.bin');
          await upload({base,token,plan:releasePlan(advanced.manifest.revision,primaryBlocks),blobs:primaryBlocks,fetcher});
          blocked=false;
          await ready(page,advanced.manifest.revision);
          // A fresh context must open even with the primary unavailable.
          blocked=true;
          await browserContext.close();
          const fallbackContext=await createContext();
          const fallbackPage=await fallbackContext.newPage();
          await fallbackPage.goto(href.href);
          await ready(fallbackPage,advanced.manifest.revision);
          assert.ok(readbacks>0);
          await fallbackPage.locator('.reactionChip').getByText('反應 3',{exact:true}).waitFor();
          await fallbackContext.close();
        }finally{await browser.close();}
      }
    }finally{await mf.dispose();}
  }

  const beforeTranslation=publisher.current;
  exec('python3',fixture,repo,'P5T','0');
  assert.equal(await publisher.publish(beforeTranslation.manifest.generation),true);
  assert.deepEqual(publisher.current.published.chain,beforeTranslation.published.chain);
  assert.deepEqual(publisher.current.published.attachment,beforeTranslation.published.attachment);

});

test('approved media is published as an independent signed block and mirrored',async t=>{
  const dir=mkdtempSync('/tmp/kakao-live-p6-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'p2.sqlite'),state=join(dir,'state'),plan=join(dir,'config.json');
  exec('python3',fixture,repo,'initial','0');
  writeFileSync(plan,JSON.stringify({repo}));
  exec('node',manage,'init',state,plan);
  exec('node',manage,'once',state);
  const read=name=>readFileSync(join(state,name));
  const cfg={...JSON.parse(read('publisher/config.json')),p5Proof:true};
  const pin=JSON.parse(read('trust.json'));
  const key=createPrivateKey(read('publisher.pem')),secret=read('reader.key').toString().trim();
  const publisher=releases(state,cfg,secret,key,{mediaReferences:true});
  await publisher.recover();
  exec('python3',fixture,repo,'media','0');
  const nativeId=String(exec('python3','-c',
    "import sqlite3,sys; print(sqlite3.connect(sys.argv[1]).execute(\"SELECT id FROM objects WHERE native_id='84'\").fetchone()[0])",repo)).trim();
  writeFileSync(join(state,'media-approved.json'),JSON.stringify({dataset:pin.dataset,ids:[nativeId]}),{mode:0o600});
  assert.equal(await publisher.publish(publisher.current.manifest.generation),true);
  const current=publisher.current;
  assert.ok(current.published.media);
  assert.equal((await current.published.loadMedia()).get(nativeId).kind,'image');
  const [hash]=current.published.media;
  assert.ok(!read('encrypted/blocks/'+hash).includes('talk.kakaocdn.net'));
  const {backup}=await import('../backup.mjs');
  const target=join(dir,'backup');
  await backup(state,cfg,secret,pin,'backup-export',target);
  assert.equal(await sha(readFileSync(join(target,'blocks',hash))),hash);
  const {readReleaseIndex}=await import('../../reader-v2/release-index.mjs');
  const proof={index:read('encrypted/events/'+current.digest+'.bin'),
    signature:read('encrypted/signatures/'+current.digest+'.bin').toString('hex')};
  let fetched=false;
  const verified=await readReleaseIndex(pin,secret,current,proof,h=>{
    if(h===hash){fetched=true;throw Error('missing optional media');}
    return read('encrypted/blocks/'+h);
  },{readMedia:false});
  assert.equal(fetched,false);
  await assert.rejects(verified.loadMedia(),/missing optional media/);

  const author=String(exec('python3','-c',
    "import sqlite3,sys; print(sqlite3.connect(sys.argv[1]).execute(\"SELECT id FROM objects WHERE kind='author' AND native_id='42'\").fetchone()[0])",repo)).trim();
  const scoped={dataset:pin.dataset,ids:[],room:'10',link:'20',rules:[
    {author,kinds:['image','video'],from:1795840000,until:1795840060,revoked:false}]};
  const approve=value=>writeFileSync(join(state,'media-approved.json'),JSON.stringify(value),{mode:0o600});
  approve(scoped);
  exec('python3',fixture,repo,'scope matched','0');
  assert.equal(await publisher.publish(current.manifest.generation),true);
  const published=await publisher.current.published.loadMedia();
  assert.deepEqual([...published.values()].map(record=>record.kind).sort(),['image','video']);

  const unchanged=publisher.current;
  approve({...scoped,link:'21'});
  assert.equal(await publisher.publish(current.manifest.generation),false);
  assert.equal(publisher.current.digest,unchanged.digest);
  exec('python3',fixture,repo,'wrong room binding','0');
  assert.equal(await publisher.publish(current.manifest.generation),true);
  assert.equal(publisher.current.published.media,null);

  approve({...scoped,ids:[nativeId],rules:scoped.rules.map(rule=>({...rule,revoked:true}))});
  exec('python3',fixture,repo,'revoke scope','0');
  assert.equal(await publisher.publish(current.manifest.generation),true);
  assert.equal(publisher.current.published.media,null);
});

test('witnesses policy-only grants and revocations, recovers after restart and mirrors the new proof',async t=>{
  const dir=mkdtempSync('/tmp/kakao-live-media-policy-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'p2.sqlite'),state=join(dir,'state'),config=join(dir,'config.json');
  const read=name=>readFileSync(join(state,name));
  exec('python3',fixture,repo,'initial','0');
  exec('python3',fixture,repo,'media','0');
  writeFileSync(config,JSON.stringify({repo,mediaReferences:true,managedMediaPolicy:true}));
  exec('node',manage,'init',state,config);
  const cfg={...JSON.parse(read('publisher/config.json')),p5Proof:true};
  writeFileSync(join(state,'publisher/config.json'),JSON.stringify(cfg));
  const policyFile=join(state,'media-approved.json');
  const once=()=>exec('node',manage,'once',state);
  const key=createPrivateKey(read('publisher.pem')),secret=read('reader.key').toString().trim();
  const publisher=releases(state,cfg,secret,key,{mediaReferences:true});
  const latest=async()=>{await publisher.recover();return publisher.current;};
  once();
  const start=await latest(),dataset=cfg.dataset;
  assert.equal(start.published.media,null);
  const {adapt}=await import('../../reader-v2/adapter.mjs');
  const {projection,freshness}=await import('../../snapshot-v2/protocol.mjs');
  const [photo,video]=adapt(projection(start.view)).messages.filter(row=>['image','video'].includes(row.type));
  const rules=[{scope:'room',kinds:['image','video'],from:0,until:null,revoked:false}];
  const policy={dataset,room:'10',link:'20',ids:[],rules};
  const write=value=>writeFileSync(policyFile,JSON.stringify(value),{mode:0o600});

  write(policy);
  once();
  const granted=await latest();
  assert.equal(BigInt(granted.manifest.end),BigInt(start.manifest.end)+1n);
  assert.deepEqual(granted.published.index.events,start.published.index.events);
  assert.deepEqual([...await granted.published.loadMedia()].map(([id,record])=>[id,record.kind]).sort(),
    [[photo.id,'image'],[video.id,'video']].sort());
  freshness(start.manifest,granted.manifest,start.digest,granted.digest);

  write({...policy,rules:[{...rules[0],kinds:['video','image']}]});
  once();
  assert.equal((await latest()).digest,granted.digest);
  const pin=JSON.parse(read('trust.json'));
  const {createReader}=await import('../../reader-v2/controller.mjs');
  const {readReleaseIndex}=await import('../../reader-v2/release-index.mjs');
  const {hex}=await import('../../snapshot-v2/protocol.mjs');
  const block=hash=>read('encrypted/blocks/'+hash);
  const network={manifest:()=>read('live-head.json'),block,
    proof:digest=>({index:read('encrypted/events/'+digest+'.bin'),
      signature:hex(read('encrypted/signatures/'+digest+'.bin'))})};
  const cache={record:null,async load(){return this.record;},
    async commit(_dataset,_before,record){this.record=structuredClone(record);}};
  const readerOptions={dataset,secret,cache,
    authenticate:async(snapshot,proof)=>{
      const verified=await readReleaseIndex(pin,secret,snapshot,proof,block,{readMedia:false});
      return {...verified.index,proofVersion:verified.version,loadMedia:verified.loadMedia};
    }};
  let nextMedia;
  const reader=createReader({...readerOptions,source:network,onState(event){
    if(event.phase==='media')nextMedia?.(event.media);
  }});
  const refreshMedia=async()=>{
    const result=Promise.withResolvers();
    nextMedia=result.resolve;
    const updated=await reader.refresh();
    return {updated,media:await result.promise};
  };
  const online=await refreshMedia();
  assert.equal(online.media.size,2);
  assert.equal(online.updated.revision,granted.manifest.revision);
  const worker=fileURLToPath(new URL('../worker.py',import.meta.url));
  const {loadMediaPolicy}=await import('../media-policy.mjs');
  // Leave a valid P3 envelope staged under an older policy to exercise restart/supersession.
  const intermediate={...policy,exclude:[photo.id]};
  write(intermediate);
  exec('python3',worker,'media-policy',state,dataset,loadMediaPolicy(policyFile,dataset).digest);
  const staged=await run(join(state,'publisher'),cfg,secret,{command:'publish',trigger:'manual'});
  assert.equal(staged.published,true);
  const stagedDigest=await sha(read('encrypted/manifest.json'));
  assert.equal((await latest()).digest,granted.digest);

  write({...policy,ids:[photo.id],rules:[{...rules[0],revoked:true}]});
  once();
  const revoked=await latest();
  assert.notEqual(revoked.digest,stagedDigest);
  assert.equal(existsSync(join(state,'encrypted/signatures',stagedDigest+'.bin')),false);
  assert.equal(BigInt(revoked.manifest.end),BigInt(granted.manifest.end)+2n);
  assert.deepEqual(revoked.published.index.events,granted.published.index.events);
  assert.equal(revoked.published.media,null);
  assert.throws(()=>freshness(revoked.manifest,granted.manifest,revoked.digest,granted.digest),/stale/i);

  const removed=await refreshMedia();
  assert.equal(removed.updated.revision,revoked.manifest.revision);
  assert.equal(removed.media,null);

  const {backup}=await import('../backup.mjs');
  const target=join(dir,'mirror');
  assert.equal((await backup(state,cfg,secret,pin,'backup-export',target)).exported,revoked.manifest.revision);
  assert.equal(await sha(readFileSync(join(target,'manifest.json'))),revoked.digest);
  const proof={index:readFileSync(join(target,'events',revoked.digest+'.bin')),
    signature:readFileSync(join(target,'signatures',revoked.digest+'.bin')).toString('hex')};
  assert.equal((await readReleaseIndex(pin,secret,revoked,proof,
    hash=>readFileSync(join(target,'blocks',hash)))).media,null);

  const backupReader=createReader({...readerOptions,cache:{...cache,record:null},
    source:{manifest:()=>{throw Error('primary offline');}},fallback:{
      manifest:()=>readFileSync(join(target,'manifest.json')),proof:()=>proof,
      block:hash=>readFileSync(join(target,'blocks',hash)),
    },onState(event){if(event.phase==='media')assert.equal(event.media,null);}});
  assert.equal((await backupReader.refresh()).revision,revoked.manifest.revision);

  write(policy);
  once();
  assert.ok((await latest()).published.media);
  writeFileSync(policyFile,'{ malformed');
  once();
  const safe=await latest();
  assert.equal(safe.published.media,null);
  rmSync(policyFile);
  once();
  assert.equal((await latest()).digest,safe.digest);
  // Even an all-author grant has no authority when either room identifier mismatches.
  write({...policy,room:'11'});
  once();
  const wrongRoom=await latest();
  assert.equal(wrongRoom.published.media,null);
  assert.equal(BigInt(wrongRoom.manifest.end),BigInt(safe.manifest.end)+1n);

});
