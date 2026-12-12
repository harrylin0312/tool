import assert from 'node:assert/strict';
import {openAssetLibrary,sealAsset,sealAssetManifest} from '../media-assets.mjs';
import {sha} from '../../snapshot-v2/protocol.mjs';
const secret='a'.repeat(64),scope='synthetic-scope',mime='image/webp',code='4449906.emot_007',origin='https://assets.example';
const bytes=new Uint8Array([1,2,3]);
const sealed=await sealAsset(bytes,{secret,scope,mime});
const hash=await sha(sealed);
const publisher=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
const animatedReaction='1400731_001';
const {manifest,hash:expectedManifest,signature}=await sealAssetManifest([[code,mime,hash,sealed.length],
  [animatedReaction,mime,hash,sealed.length]],
  {scope,privateKey:publisher.privateKey});
let requests=0;
const storage=new Map();
const input={manifest,expectedManifest,publisher:publisher.publicKey,signature,scope,secret,origin,
  storage:{open:async()=>({match:async url=>storage.get(url.href)?.clone(),put:async(url,res)=>storage.set(url.href,res.clone())})},
  fetcher:async(url,options)=>{
    requests++;
    assert.equal(url.href,origin+'/objects/'+hash);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    return new Response(sealed);
  }};
const library=await openAssetLibrary(input);
assert.equal(requests,0);
assert.equal(await library.get('missing'),null);
const [a,b]=await Promise.all([library.get(code),library.get(animatedReaction)]);
assert.equal(a,b);
assert.deepEqual(new Uint8Array(await a.arrayBuffer()),bytes);
assert.equal(requests,1);
await (await openAssetLibrary(input)).get(code);
assert.equal(requests,1);
await assert.rejects(openAssetLibrary({...input,expectedManifest:'b'.repeat(64)}),/manifest digest/);
