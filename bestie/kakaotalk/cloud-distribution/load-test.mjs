import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
import {consume,encode,encryptSegment,hex,random,sealManifest,sha} from '../snapshot-v2/protocol.mjs';
import {sealArrivals} from '../reader-v2/arrivals.mjs';
import {pinnedPublisher,signaturePayload} from '../reader-v2/authenticity.mjs';
import {digestOf,releasePlan,upload} from './upload.mjs';

const [target,tokenFile,...sizes]=process.argv.slice(2);
if(!target||!tokenFile||!process.env.WS_MODULE)throw Error('Usage: WS_MODULE=... load-test.mjs ORIGIN TOKEN_FILE [SIZES...]');
const {default:WS}=await import(process.env.WS_MODULE);
const token=readFileSync(tokenFile,'utf8').trim();
const origin='https://reader-v3-fixture.pages.dev',dataset=process.env.TEST_DATASET,secret=random(32),generation=random(16);
assert.match(dataset,/^[a-f0-9]{32}$/);
const base=new URL('/'+dataset+'/',target);
const signing=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const spki=hex(await crypto.subtle.exportKey('spki',signing.publicKey));
const transitions=[{generation,revision:'1'}];
const files=new Map();
let manifest,pin,sentAt=0,currentOriginal="1";
async function prepare(revision,kind){
    const n=String(revision);
    const message='message_'+'1'.repeat(64);
    if(kind!=='翻譯')currentOriginal=n;
    const translations=kind==='翻譯'?[{message,locale:'zh-Hant',original_version:currentOriginal,text:'合成譯文 '+n,version:n}]:[];
    const values=[{section:'object',value:{object:{id:message,kind:'message',native_id:'1',version:currentOriginal,
        input_version:currentOriginal,presence:'observed',data:{body:'합성 메시지 '+currentOriginal,type:'1',scope:'1',sent_at:'1796000000'}},
        reply:null,thread_member:null,translations}}];
    const initial=!manifest?.checkpoint;
    const block=await encryptSegment({mode:initial?'snapshot':'delta',schema_version:'2',generation,
        start:initial?'0':manifest.end,end:n,replace_legacy_and_mappings:initial,records:values},
        dataset,secret,262144,(digest,body)=>{files.set('blocks/'+digest,body);});
    manifest={protocol:1,dataset,generation,revision:n,end:n,publishedAt:new Date().toISOString(),transitions,
        checkpoint:initial?block:manifest.checkpoint,deltas:initial?[]:[...manifest.deltas,block]};
    const envelope=await sealManifest(manifest,secret),digest=digestOf(envelope);
    const index=await sealArrivals({dataset,manifest,digest},secret,{version:1,start:'0',events:[]});
    const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signing.privateKey,
        signaturePayload(manifest,digest,await sha(index)));
    const blobs=new Map([...files,['manifest.json',envelope],['events/'+digest+'.bin',index],
        ['signatures/'+digest+'.bin',new Uint8Array(signature)]]);
    pin??={dataset,spki,revision:n,end:n,generation,digest,transitions};
    return {blobs,plan:releasePlan(n,blobs)};
}
async function publish(next){
    sentAt=performance.now();
    return upload({base,token,...next});
}
const verify=()=>pinnedPublisher(pin,dataset);
// Keep 500 WebSockets online while bounding the test driver's HTTP sockets.
let activeHTTP=0;
const waiters=[];
async function withHTTP(run){
    if(activeHTTP>=32)await new Promise(resolve=>waiters.push(resolve));
    else activeHTTP++;
    try{return await run();}
    finally{
        const next=waiters.shift();
        if(next)next();
        else activeHTTP--;
    }
}
async function viewer(){
    const cache=new Map();
    const url=new URL('versions',base);url.protocol=url.protocol==='https:'?'wss:':'ws:';
    const socket=new WS(url,{origin,handshakeTimeout:20000});
    const inbox=[];
    let http=0;
    socket.on('message',value=>inbox.push(JSON.parse(value)));
    await once(socket,'open',{signal:AbortSignal.timeout(20000)});
    const httpGet=path=>withHTTP(async()=>{
        http++;
        const res=await fetch(new URL('data/'+path,base),{headers:{Origin:origin},signal:AbortSignal.timeout(20000)});
        assert.equal(res.status,200);
        return new Uint8Array(await res.arrayBuffer());
    });
    return {socket,httpCount:()=>http,async apply(revision){
        const limit=performance.now()+20000;
        while(!inbox.some(event=>event.revision===revision)){
            if(performance.now()>limit)throw Error('Missing WebSocket notice '+revision);
            await sleep(12);
        }
        const envelope=inbox.find(event=>event.revision===revision);
        const pushed=new Map((envelope.files??[]).map(([path,b64])=>[path,new Uint8Array(Buffer.from(b64,'base64'))]));
        const get=path=>pushed.get(path)??httpGet(path);
        const snapshot=await consume(await get('manifest.json'),secret,dataset,async hash=>{
            if(!cache.has(hash))cache.set(hash,await get('blocks/'+hash));
            return cache.get(hash);
        });
        const {digest}=snapshot;
        const [signature,index]=await Promise.all([get('signatures/'+digest+'.bin'),get('events/'+digest+'.bin')]);
        await verify()(snapshot,{signature:hex(signature),index});
        assert.equal(snapshot.manifest.revision,revision);
        return performance.now()-sentAt;
    }};
}

let revision=1;
const response=await publish(await prepare(revision,'初版'));
assert.equal(response.revision,'1');
const unauthorized=await fetch(new URL('ingest/status',base),{method:'POST',body:'{}'});
assert.equal(unauthorized.status,401);
assert.equal((await fetch(new URL('data/manifest.json',base),{headers:{Origin:'https://unapproved.invalid'}})).status,403);
const stats=(values)=>{
    values.sort((a,b)=>a-b);
    return {p50Ms:Math.round(values[Math.ceil(values.length*.50)-1]),p95Ms:Math.round(values[Math.ceil(values.length*.95)-1])};
};
for(const size of (sizes.length?sizes:[1,10,50,100,500]).map(Number)){
    const sessions=[];
    try{
        while(sessions.length<size){
            sessions.push(...await Promise.all(Array.from({length:Math.min(size-sessions.length,32)},viewer)));
        }
        await Promise.all(sessions.map(session=>session.apply(String(revision))));
        for(const kind of ['原文','翻譯']){
            await sleep(2750);
            const draft=await prepare(++revision,kind);
            const start=performance.now(),before=sessions.reduce((n,s)=>n+s.httpCount(),0);
            const metrics=await publish(draft);
            const latencies=await Promise.all(sessions.map(session=>session.apply(String(revision))));
            const elapsed=performance.now()-start;
            console.log(JSON.stringify({size,kind,...stats(latencies),elapsedMs:Math.round(elapsed),
                uploadBytes:metrics.uploadBytes,uploadRequests:metrics.requests,connections:metrics.connections,
                storageBytes:metrics.storageBytes,filesUploaded:metrics.filesUploaded,viewerRequests:sessions.reduce((n,s)=>n+s.httpCount(),0)-before}));
        }
    }finally{for(const {socket} of sessions)socket.close();}
}
const reconnected=await viewer();
try{await reconnected.apply(String(revision));}finally{reconnected.socket.close();}
assert.equal((await fetch(new URL('ingest/commit',base),{method:'POST',body:JSON.stringify({...response,
    files:[['blocks/'+'2'.repeat(64),'2'.repeat(64)],['events/'+response.digest+'.bin','3'.repeat(64)],
        ['signatures/'+response.digest+'.bin','4'.repeat(64)]]}),headers:{Authorization:'Bearer '+token}})).status,409);
console.log(JSON.stringify({reconnect:true,rollbackRejected:true}));
