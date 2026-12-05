import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [product, output, frontURL, liveURL, backupURL] = process.argv.slice(2);
assert(product && output && frontURL && liveURL && backupURL,
    'Usage: package-fixture.mjs PRODUCT OUTPUT FRONT_ORIGIN LIVE_ORIGIN BACKUP_DATA_BASE');
const safeURL = value => {
    const url = new URL(value);
    assert(url.protocol==='https:' && !url.username && !url.password && !url.search && !url.hash);
    return url;
};
const front=safeURL(frontURL), live=safeURL(liveURL), backup=safeURL(backupURL);
assert(front.pathname==='/'&&live.pathname==='/'&&backup.pathname.endsWith('/'));
assert.equal(new Set([front.origin,live.origin,backup.origin]).size,3);
const source=resolve(product), out=resolve(output);
const at=path=>import(pathToFileURL(join(source,path)));
const {encryptSegment,random,sealManifest,sha}=await at('snapshot-v2/protocol.mjs');
const {sealAttachment}=await at('reader-v2/history-attachment.mjs');
const withHistory=process.env.KAKAO_TEST_HISTORY_ATTACHMENT==='1';
const withReactions=process.env.KAKAO_TEST_REACTIONS==='1';
const {sealReactions}=await at('reader-v2/reaction-proof.mjs');
const {sealArrivals}=await at('reader-v2/arrivals.mjs');
const {signaturePayload,trustFingerprint}=await at('reader-v2/authenticity.mjs');

mkdirSync(out,{mode:0o700});
const frontend=join(out,'cloudflare-pages');
const backupRoot=join(out,'github-pages');
const liveRoot=join(out,'live-assets');
const cloudDataset=process.env.KAKAO_TEST_CLOUD_DATASET;
const first=Number(process.env.KAKAO_TEST_FIRST_REVISION??1);
const burst=Number(process.env.KAKAO_TEST_BURST??0);
assert(Number.isSafeInteger(burst)&&burst>=0&&burst<=5000);
assert(Number.isSafeInteger(first)&&first>=1);
if(cloudDataset)assert(/^[a-f0-9]{32}$/.test(cloudDataset));
assert(!withReactions||cloudDataset,'Reaction fixture requires an explicit isolated cloud dataset');
const dataset=cloudDataset??random(16),secret=random(32),generation=random(16);
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const historyKey=withHistory||withReactions?await crypto.subtle.importKey('pkcs8',pair.privateKey.export({type:'pkcs8',format:'der'}),
    {name:'ECDSA',namedCurve:'P-256'},false,['sign']):null;
const reactionId='message_'+'4'.repeat(64);
const spki=pair.publicKey.export({type:'spki',format:'der'}).toString('hex');
function put(target,file,bytes){
    const path=join(target,file);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,bytes);
}
async function release(target,n){
    const revision=String(n);
    const records=[{section:'legacy',value:{
        id:'history_'+'1'.repeat(64),version:revision,data:{
            author:'合成驗收',body:'合成平台驗收 revision '+revision,confidence:'reviewed',
            precision:'unknown',timestamp:null,
        },
    }}];
    const messageId=n=>'message_'+String(n).repeat(64);
    if(withReactions)records.push({section:'object',value:{
        object:{id:reactionId,native_id:'4',kind:'message',input_version:'1',version:'1',presence:'observed',
            data:{type:'1',scope:'1',sent_at:'1700000004',body:'合成反應驗收'}},
        reply:null,thread_member:null,translations:[],
    }});
    if(withHistory)for(const id of [2,3]){
        records.push({section:'object',value:{
            object:{id:messageId(id),native_id:String(id),kind:'message',input_version:'1',version:'1',presence:'observed',
                data:{type:'1',scope:'1',sent_at:String(1700000000+id),body:'合成人工引用 '+id}},
            reply:n===first+2&&id===3?{child:messageId(3),target_native:'2',preview:'原生引用',evidence:'native'}:null,thread_member:null,translations:[],
        }});
    }
    if(n===first+1)for(let id=100;id<100+burst;id++){
        const message='message_'+id.toString(16).padStart(64,'0');
        records.push({section:'object',value:{
            object:{id:message,native_id:String(id),kind:'message',input_version:'1',version:'1',presence:'observed',
                data:{type:'1',scope:'1',sent_at:String(1700000000+id),body:'합성 메시지 '+id}},
            reply:null,thread_member:null,translations:[{message,locale:'zh-Hant',original_version:'1',
                text:'合成譯文 '+id,version:'1'}],
        }});
    }
    const checkpoint=await encryptSegment({mode:'snapshot',schema_version:'2',generation,start:'0',
        end:revision,replace_legacy_and_mappings:true,records},dataset,secret,2**18,
        (id,bytes)=>put(target,'blocks/'+id,bytes));
    const manifest={protocol:1,dataset,generation,revision,end:revision,publishedAt:new Date().toISOString(),
        transitions:[{generation,revision:'1'}],checkpoint,deltas:[]};
    const envelope=await sealManifest(manifest,secret),digest=await sha(envelope);
    const index=await sealArrivals({dataset,manifest,digest},secret,{version:1,start:'0',events:[]});
    put(target,'manifest.json',envelope);
    put(target,'events/'+digest+'.bin',index);
    put(target,'signatures/'+digest+'.bin',sign('sha256',signaturePayload(manifest,digest,await sha(index)),
        {key:pair.privateKey,dsaEncoding:'ieee-p1363'}));
    if(withHistory)put(target,'history-attachments/'+digest+'.json',await sealAttachment({
        manifest,digest,secret,privateKey:historyKey,
    },[[[records[0].value.id,revision,await sha(new TextEncoder().encode(records[0].value.data.body)),
        '合成歷史譯文 '+revision]],[[messageId(3),messageId(2),'1','1','manual-review']]]));
    if(withReactions){
        const sequence=n-first+1;
        const counts=sequence===3?[]:[[sequence===2?'1200509_001':'1200509_029',sequence]];
        const row=[reactionId,String(sequence),counts];
        const context={dataset,generation,secret,privateKey:historyKey,sequence};
        const full=await sealReactions(context,counts.length?[row]:[],[row]);
        if(target===backupRoot)put(target,'reactions.bin',full);
        const delta=sequence>1?await sealReactions({...context,base:sequence-1},[],[row]):null;
        put(out,'reaction-ingest/'+sequence+'.json',JSON.stringify({generation,sequence,anchor:digest,
            checkpoint:Buffer.from(full).toString('base64'),delta:delta?Buffer.from(delta).toString('base64'):null}));
    }
    return {digest,end:revision};
}
const initial=await release(backupRoot,first);
await release(join(liveRoot,'2'),first+1);
await release(join(liveRoot,'3'),first+2);
if(cloudDataset)await release(join(liveRoot,'4'),first+3);
const pin={dataset,spki,digest:initial.digest,generation,revision:String(first),end:initial.end,
    transitions:[{generation,revision:'1'}]};
for(const file of ['index.html','ui.mjs','media-reference.mjs','media-attachment.mjs','media-view.mjs','media-assets.mjs','reaction-proof.mjs','deployment.mjs','controller.mjs','adapter.mjs','history-attachment.mjs','history-loader.mjs','arrivals.mjs',
    'reading.mjs','bookmarks.mjs','cache.mjs','authenticity.mjs','release-index.mjs','publication-proof.mjs','arrival-chain.mjs','live-transport.mjs','sw.js','backgrounds']){
    cpSync(join(source,'reader-v2',file),join(frontend,'reader-v2',file),{recursive:true});
}
put(frontend,'snapshot-v2/protocol.mjs',readFileSync(join(source,'snapshot-v2/protocol.mjs')));
const prefix=cloudDataset?'/'+dataset:'';
const events=new URL(prefix+'/versions',live);
if(cloudDataset)events.protocol='wss:';
const settings={pin,primary:new URL(prefix+'/data/',live).href,
    eventsURL:events.href,backup:backup.href,historyAttachments:withHistory,
    ...(cloudDataset?{eventsMode:'websocket'}:{}),...(withReactions?{reactions:true}:{})};
put(frontend,'reader-v2/live-settings.mjs','export default '+JSON.stringify(settings)+';\n');
const indexPath=join(frontend,'reader-v2/index.html');
const index=readFileSync(indexPath,'utf8');
const existingTitle=index.match(/<h1 id="title">([^<]+)<\/h1>/)?.[1];
assert(existingTitle);
const uiPath=join(frontend,'reader-v2/ui.mjs');
writeFileSync(uiPath,readFileSync(uiPath,'utf8').replaceAll(existingTitle,'合成平台驗收'));
assert(index.includes('connect-src https:;'));
writeFileSync(indexPath,index.replaceAll(existingTitle,'合成平台驗收').replace('connect-src https:;',
    "connect-src 'self' "+live.origin+' '+backup.origin+(cloudDataset?' '+events.origin:'')+';').replace(/<title>[^<]*<\/title>/,
    '<title>Reader 合成平台驗收</title>'));
put(frontend,'_headers',`/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex
/reader-v2/sw.js
  Cache-Control: no-cache
/reader-v2/live-settings.mjs
  Cache-Control: no-cache
`);
const url=new URL('/reader-v2/',front);
url.searchParams.set('dataset',dataset);
url.hash=secret+'.'+await trustFingerprint(pin);
writeFileSync(join(out,'synthetic-unlock.txt'),url.href+'\n',{mode:0o600,flag:'wx'});
put(backupRoot,'.nojekyll','');
console.log(JSON.stringify({built:true,syntheticOnly:true,cloudflare:'cloudflare-pages',
    github:'github-pages',funnelAssets:'live-assets',backupRevision:first,liveRevisions:[first+1,first+2]}));
