import assert from 'node:assert/strict';
import {openAssetLibrary,sealAsset,sealAssetManifest} from '../media-assets.mjs';
import {sha} from '../../snapshot-v2/protocol.mjs';
const secret='a'.repeat(64),scope='synthetic-scope',mime='image/webp',code='4449906.emot_007',origin='https://assets.example';
const bytes=new Uint8Array([1,2,3]);
const sealed=await sealAsset(bytes,{secret,scope,mime});
const hash=await sha(sealed);
const publisher=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
const animatedReaction='1400731_001',secondPack='4448071.emot_003';
const {manifest,hash:expectedManifest,signature}=await sealAssetManifest([[code,mime,hash,sealed.length],
  [animatedReaction,mime,hash,sealed.length],[secondPack,mime,hash,sealed.length]],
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
assert.equal(library.has(secondPack),true);
assert.equal(library.has('missing'),false);
const [a,b]=await Promise.all([library.get(code),library.get(animatedReaction)]);
assert.equal(a,b);
assert.deepEqual(new Uint8Array(await a.arrayBuffer()),bytes);
assert.equal(requests,1);
await (await openAssetLibrary(input)).get(code);
assert.equal(requests,1);
await assert.rejects(openAssetLibrary({...input,expectedManifest:'b'.repeat(64)}),/manifest digest/);

// A malformed saved response cannot bypass the signed size or hash.
storage.set(origin+'/objects/'+hash,new Response(new Uint8Array(sealed.length+50)));
assert.deepEqual(new Uint8Array(await (await library.get(secondPack)).arrayBuffer()),bytes);
assert.equal(requests,2);
const unlisted=await sealAssetManifest([['4448071.emot_003','image/png',hash,sealed.length]],{scope,privateKey:publisher.privateKey});
await assert.rejects(openAssetLibrary({...input,...unlisted,expectedManifest:unlisted.hash}),/Invalid asset row/);

const firstLease=library.retain(code);
const retainedBlob=await firstLease.blob;
const laterLease=library.retain(animatedReaction);
assert.equal(await laterLease.blob,retainedBlob);
firstLease.release();
firstLease.release();
assert.equal(await library.get(secondPack),retainedBlob);
laterLease.release();
assert.notEqual(await library.get(code),retainedBlob);
assert.equal(requests,2);
