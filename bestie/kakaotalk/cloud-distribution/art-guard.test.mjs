import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const {Miniflare,convertV4MiniflareOptions}=createRequire(import.meta.url)('miniflare');
const dataset='2'.repeat(32),root='https://live.example/'+dataset+'/',Origin='https://reader.example';
for(const mode of ['on','off','cached'])test('art guard '+mode,async()=>{
  const opts={host:'127.0.0.1',port:0,compatibilityDate:'2026-11-01',
    modules:['worker.mjs','art-store.mjs'].map(name=>{
      const path=fileURLToPath(new URL(name,import.meta.url));
      return {type:'ESModule',path,contents:readFileSync(path,'utf8')};
    }),bindings:{READER_ORIGIN:Origin,ALLOWED_DATASETS:dataset,ART_MODE:mode,ART_READ_LIMIT:'2',INGEST_SECRET:'q'.repeat(40)},
    durableObjects:{CIPHER:{className:'CipherDistribution',useSQLite:true},ART:{className:'ArtStore',useSQLite:true}}};
  const mf=new Miniflare(convertV4MiniflareOptions?convertV4MiniflareOptions(opts):opts);
  try{
    const get=path=>mf.dispatchFetch(root+path,{headers:{Origin}});
    const before=await get('data/manifest.json');
    for(const status of mode==='off'?[503,503,503]:[404,404,429])assert.equal((await get('data/art/index')).status,status);
    const res=await mf.dispatchFetch(root+'ingest/art/head',{method:'POST',headers:{Authorization:'Bearer '+'q'.repeat(40)}});
    assert.equal(res.status,mode==='on'?200:503);
    assert.equal((await get('data/manifest.json')).status,before.status);
    const ws=await mf.dispatchFetch(root+'versions',{headers:{Origin,Upgrade:'websocket'}});
    assert.equal(ws.status,101);ws.webSocket.accept();ws.webSocket.close();
  }finally{await mf.dispose();}
});
