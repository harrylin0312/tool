import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createPrivateKey,createPublicKey} from 'node:crypto';
import {mkdir,readFile,stat,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {assetCodeMatches,MAX_ASSET,openAssetLibrary,sealAsset,sealAssetManifest,stickerAssetCode} from '../reader-v2/media-assets.mjs';
import {sha} from '../snapshot-v2/protocol.mjs';

const [planFile,trustFile,privateKeyFile,readerKeyFile,output,readerOrigin,assetOrigin]=process.argv.slice(2);
assert(assetOrigin,'Usage: package-media-assets.mjs PLAN TRUST PUBLISHER_PEM READER_KEY NEW_OUTPUT READER_ORIGIN ASSET_ORIGIN');
for(const value of [readerOrigin,assetOrigin]){
    const url=new URL(value);
    assert(url.protocol==='https:'&&url.origin===value,'Expected a canonical HTTPS origin');
}
assert(readerOrigin!==assetOrigin,'Expected a separate asset origin');
const plan=JSON.parse(await readFile(planFile,'utf8'));
assert(Array.isArray(plan.assets)&&plan.assets.length>0&&plan.assets.length<=512,'Expected assets');
const pin=JSON.parse(await readFile(trustFile,'utf8'));
const scope=pin.dataset;
assert(/^[a-f0-9]{32}$/.test(scope),'Invalid dataset');
const pem=await readFile(privateKeyFile);
const privateKey=createPrivateKey(pem);
const publicBytes=createPublicKey(privateKey).export({type:'spki',format:'der'});
assert.equal(publicBytes.toString('hex'),pin.spki,'Publisher must match dataset pin');
const signingKey=await crypto.subtle.importKey('pkcs8',privateKey.export({type:'pkcs8',format:'der'}),
    {name:'ECDSA',namedCurve:'P-256'},false,['sign']);
const secret=(await readFile(readerKeyFile,'utf8')).trim();
const invoke=(tool,args)=>execFileSync(tool,args,{timeout:10000,encoding:'utf8',stdio:['ignore','pipe','ignore']});

// Reuse an earlier authenticated object only when its decrypted bytes still match the current input.
const previous=process.env.KAKAO_MEDIA_PREVIOUS_PACKAGE;
const previousObjects=new Map();
let previousLibrary;
if(previous){
    const config=JSON.parse(await readFile(join(previous,'reader-config.json'),'utf8'));
    assert.equal(config.origin,assetOrigin,'Previous package must use the same asset origin');
    const manifest=Uint8Array.from(config.manifest);
    const publisher=await crypto.subtle.importKey('spki',publicBytes,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    previousLibrary=await openAssetLibrary({...config,manifest,signature:Uint8Array.from(config.signature),
        publisher,scope,secret,storage:null,fetcher:async(url)=>{
            const hash=url.pathname.split('/').at(-1);
            const row=previousObjects.get(hash);
            assert(row,'Previous object not in signed manifest');
            const source=join(previous,'site','objects',hash);
            assert.equal((await stat(source)).size,row[3],'Previous object length differs from signed manifest');
            return new Response(await readFile(source));
        }});
    for(const row of JSON.parse(Buffer.from(manifest).toString('utf8'))){
        previousObjects.set(row[0],row);
        previousObjects.set(row[2],row);
    }
}

const rows=[],stats=[],objects=new Map(),byPlaintext=new Map(),codes=new Set();
for(const {code,file} of plan.assets){
    const mime='image/webp';
    assert(assetCodeMatches(code,mime)&&!codes.has(code)&&typeof file==='string','Invalid or duplicate asset');
    const source=resolve(dirname(planFile),file);
    const {size}=await stat(source);
    assert(size>=12&&size<=MAX_ASSET-29,'Asset outside package bounds');
    const bytes=await readFile(source);
    assert(bytes.length===size&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&
        bytes.readUInt32LE(4)+8===size,'Expected a complete standard WebP');
    const key=await sha(bytes);
    if(!byPlaintext.has(key)){
        const parsed=invoke('webpmux',['-info',source]);
        invoke('webpinfo',['-summary',source]);
        assert.equal(await sha(await readFile(source)),key,'Source changed during validation');
        const canvas=parsed.match(/Canvas size:\s*(\d+)\s*x\s*(\d+)/);
        const frames=Number(parsed.match(/Number of frames:\s*(\d+)/)?.[1]);
        const loop=Number(parsed.match(/Loop Count\s*:\s*(\d+)/)?.[1]);
        const frameMetadata=[...parsed.matchAll(/^\s*\d+:\s+\d+\s+\d+\s+(yes|no)\s+\d+\s+\d+\s+(\d+)\s+(\w+)\s+(yes|no)\s+/gm)]
            .map(([,alpha,duration,dispose,blend])=>({alpha:alpha==='yes',duration:Number(duration),dispose,blend:blend==='yes'}));
        assert(canvas&&frames>=2&&Number.isInteger(loop)&&frameMetadata.length===frames,
            'Expected complete standard animation metadata');
        const width=Number(canvas[1]),height=Number(canvas[2]);
        const decodedRGBAUpperBound=width*height*frames*4;
        assert(width>0&&height>0&&decodedRGBAUpperBound<=64*1024*1024,'Animation exceeds package memory budget');
        const previousRow=previousObjects.get(code);
        let sealed;
        if(previousRow?.[1]===mime){
            const oldPlain=await previousLibrary.get(code);
            if(await sha(new Uint8Array(await oldPlain.arrayBuffer()))===key){
                const oldHash=previousRow[2];
                sealed=await readFile(join(previous,'site','objects',oldHash));
                assert.equal(await sha(sealed),oldHash,'Previous object changed during validation');
            }
        }
        const reused=Boolean(sealed);
        sealed??=await sealAsset(bytes,{mime,scope,secret});
        const hash=await sha(sealed);
        objects.set(hash,sealed);
        byPlaintext.set(key,{hash,size:sealed.length,width,height,frames,loop,frameMetadata,decodedRGBAUpperBound,reused});
    }
    const {hash,size:sealedSize,...metadata}=byPlaintext.get(key);
    codes.add(code);
    rows.push([code,mime,hash,sealedSize]);
    stats.push({code,bytes:size,...metadata});
}
const stickers=plan.stickers??{};
assert(stickers&&typeof stickers==='object'&&!Array.isArray(stickers)&&Object.entries(stickers).every(([id,code])=>
    /^message_[a-f0-9]{64}$/.test(id)&&typeof code==='string'&&stickerAssetCode.test(code)&&codes.has(code)),
    'Sticker assignments must refer to a packaged code and a stable message ID');
const {manifest,hash,signature}=await sealAssetManifest(rows,{scope,privateKey:signingKey});
assert(manifest.length<=128*1024,'Asset manifest too large');
await mkdir(output,{mode:0o700});
const site=join(output,'site');
await mkdir(site);
await mkdir(join(site,'objects'));
for(const [hash,bytes] of objects)await writeFile(join(site,'objects',hash),bytes,{flag:'wx'});
await writeFile(join(site,'_headers'),`/objects/*
  Access-Control-Allow-Origin: ${readerOrigin}
  Cache-Control: public, max-age=31536000, immutable
  Content-Type: application/octet-stream
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex
`,{flag:'wx'});
await writeFile(join(output,'reader-config.json'),JSON.stringify({origin:assetOrigin,manifest:[...manifest],
    signature:[...new Uint8Array(signature)],expectedManifest:hash,stickers}),{flag:'wx'});
console.log(JSON.stringify({objects:objects.size,assets:stats},null,2));
