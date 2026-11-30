import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { encryptSegment, random, sealManifest, sha } from '../../snapshot-v2/protocol.mjs';
import { sealArrivals } from '../../reader-v2/arrivals.mjs';
import { signaturePayload } from '../../reader-v2/authenticity.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const product=dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const temp=mkdtempSync(join(tmpdir(),'kakao-public-test-'));
const testCertificate=join(temp,'certificate.pem'),keyPath=join(temp,'key.pem');
execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1',
  '-nodes','-days','1','-subj','/CN=localhost','-keyout',keyPath,'-out',testCertificate],{stdio:'ignore'});
const tls={cert:readFileSync(testCertificate),key:readFileSync(keyPath)};
const dataset=random(16),secret=random(32),generation=random(16);
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const spki=pair.publicKey.export({type:'spki',format:'der'}).toString('hex');

async function release(revision){
    const payload=new Map(), n=String(revision);
    const checkpoint=await encryptSegment({mode:'snapshot',schema_version:'2',generation,start:'0',
        end:n,replace_legacy_and_mappings:true,records:[]},dataset,secret,2**18,(id,bytes)=>payload.set('/data/blocks/'+id,bytes));
    const manifest={protocol:1,dataset,generation,revision:n,end:n,publishedAt:new Date().toISOString(),
        transitions:[{generation,revision:'1'}],checkpoint,deltas:[]};
    const envelope=await sealManifest(manifest,secret),digest=await sha(envelope);
    const index=await sealArrivals({dataset,manifest,digest},secret,{version:1,start:'0',events:[]});
    payload.set('/data/manifest.json',envelope);
    payload.set('/data/events/'+digest+'.bin',index);
    payload.set('/data/signatures/'+digest+'.bin',sign('sha256',signaturePayload(manifest,digest,await sha(index)),
        {key:pair.privateKey,dsaEncoding:'ieee-p1363'}));
    return {payload,digest};
}
const first=await release(1),second=await release(2);
const pin={spki,digest:first.digest,generation,revision:'1'};
let origin, primaryLive=false, latest=second, unauthorized=0;
const clients=new Set(),servers=[];
const publicHosts={};
function endpoint(primary){
    return (request,response)=>{
        const {url,headers,method}=request;
        if(headers.origin!==origin||headers.cookie||headers.authorization){
            unauthorized++;
            response.writeHead(403).end();
            return;
        }
        response.setHeader('Access-Control-Allow-Origin',origin);
        response.setHeader('Vary','Origin');
        if(method!=='GET'){response.writeHead(405).end();return;}
        if(primary&&!primaryLive){response.writeHead(503).end();return;}
        if(primary&&url==='/versions'){
            response.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});
            response.write('retry: 250\ndata: ready\n\n');
            clients.add(response);
            response.on('close',()=>clients.delete(response));
            return;
        }
        const bytes=(primary?latest:first).payload.get(url);
        if(!bytes){response.writeHead(404).end();return;}
        response.writeHead(200,{'Content-Type':'application/octet-stream'}).end(Buffer.from(bytes));
    };
}
async function listen(handler){
    const server=createServer(tls,handler);
    servers.push(server);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    return 'https://localhost:'+server.address().port;
}
let browser;
try{
    publicHosts.primary=await listen(endpoint(true));
    publicHosts.backup=await listen(endpoint(false));
    const files=new Set(['reader-v2/live-transport.mjs','reader-v2/cache.mjs','reader-v2/arrivals.mjs',
        'reader-v2/authenticity.mjs','snapshot-v2/protocol.mjs']);
    origin=await listen((request,response)=>{
        if(request.url==='/'){
            response.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':
                "default-src 'none'; script-src 'self'; connect-src "+publicHosts.primary+' '+publicHosts.backup});
            response.end('<script type="module" src="/fixture.mjs"></script>');
        } else if(request.url==='/fixture.mjs'){
            response.writeHead(200,{'Content-Type':'text/javascript'});
            response.end(`
import {liveTransport,watchLive} from '/reader-v2/live-transport.mjs';
import {ReaderSession} from '/reader-v2/cache.mjs';
import {pinnedPublisher} from '/reader-v2/authenticity.mjs';
import {openArrivals} from '/reader-v2/arrivals.mjs';
const dataset=${JSON.stringify(dataset)},secret=${JSON.stringify(secret)},pin=${JSON.stringify(pin)};
const verify=pinnedPublisher(pin,dataset);
const settings={primary:${JSON.stringify(publicHosts.primary+'/data/')},
 backup:${JSON.stringify(publicHosts.backup+'/data/')},eventsURL:${JSON.stringify(publicHosts.primary+'/versions')}};
let record=null;
const cache={load:async()=>record,commit:async (_d,_e,next)=>{record=structuredClone(next);}};
const reader=new ReaderSession({dataset,secret,cache,...liveTransport(settings),
 authenticate:async (snapshot,proof)=>{await verify(snapshot,proof);return openArrivals({dataset,...snapshot},secret,proof.index);}});
window.refresh=async (options)=>{const result=await reader.refresh(options);window.revision=result.snapshot.manifest.revision;};
watchLive(window,settings);
`);
        }else if(files.has(request.url.slice(1))){
            response.writeHead(200,{'Content-Type':'text/javascript'}).end(readFileSync(join(product,request.url.slice(1))));
        }else response.writeHead(404).end();
    });
    browser=await chromium.launch({executablePath:process.env.CHROME});
    const ctx=await browser.newContext({ignoreHTTPSErrors:true});
    const page=await ctx.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin);
    await page.waitForFunction(()=>window.revision==='1',null,{timeout:10000});
    primaryLive=true;
    await page.waitForFunction(()=>window.revision==='2',null,{timeout:10000});
    assert(clients.size>0,'SSE did not reconnect');
    latest=await release(3);
    for(const stream of clients)stream.write('data: changed\n\n');
    await page.waitForFunction(()=>window.revision==='3',null,{timeout:2500});
    primaryLive=false;
    for(const stream of clients)stream.end();
    await page.evaluate(()=>window.refresh({offline:false}));
    assert.equal(await page.evaluate(()=>window.revision),'3');
    assert.equal(page.url(),origin+'/');
    assert.equal(unauthorized,0);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({threeHTTPSOrigins:true,coldBackup:true,liveSSERecovery:true,
        crossOriginCredentialsAbsent:true,olderBackupCannotRollBack:true,stableReaderPage:true}));
}finally{
    await browser?.close();
    for(const server of servers){ server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
    rmSync(temp,{force:true,recursive:true});
}
