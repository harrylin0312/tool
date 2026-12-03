import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createPrivateKey} from 'node:crypto';
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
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
    const origin='https://reader.example',token='test-only-credential';
    const mf=new Miniflare(convertV4MiniflareOptions({modules:true,modulesRoot:fileURLToPath(new URL('../../cloud-distribution/',import.meta.url)),
      scriptPath:fileURLToPath(new URL('../../cloud-distribution/worker.mjs',import.meta.url)),
      compatibilityDate:'2026-11-25',durableObjectsPersist:join(dir,'durable-state'),durableObjects:{CIPHER:{className:'CipherDistribution',useSQLite:true}},
      bindings:{ALLOWED_DATASETS:pin.dataset,READER_ORIGIN:origin,INGEST_SECRET:token,MAX_BYTES:'134217728',MIN_COMMIT_MS:'2500'}}));
    try{
      const {releasePlan,upload}=await import('../../cloud-distribution/upload.mjs');
      const base=new URL('http://localhost/'+pin.dataset+'/');
      const fetcher=(url,init)=>mf.dispatchFetch(url.href,init);
      const published=await upload({base,token,plan:releasePlan(current.manifest.revision,blocks),blobs:blocks,fetcher});
      assert.equal(published.digest,current.digest);
      const data=path=>fetcher(new URL('data/'+path,base),{headers:{Origin:origin}});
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
          '--cloud-distribution','--history-attachments','--root');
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
          blocked=true;
          disconnect?.();
          exec('python3',fixture,repo,'C','1');
          await publisher.publish(publisher.current.manifest.generation);
          const third=join(dir,'backup-third');
          assert.equal((await backup(state,cfg,secret,pin,'backup-export',third)).exported,publisher.current.manifest.revision);
          blocks.clear();
          for(const row of readdirSync(third,{recursive:true,withFileTypes:true})){
            if(!row.isFile())continue;
            const path=join(row.parentPath,row.name);
            blocks.set(path.slice(third.length+1),readFileSync(path));
          }
          const advanced=publisher.current;
          await new Promise(resolve=>setTimeout(resolve,2500));
          await upload({base,token,plan:releasePlan(advanced.manifest.revision,blocks),blobs:blocks,fetcher});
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
});
