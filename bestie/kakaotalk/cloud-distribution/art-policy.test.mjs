import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {producer,stickerName,inventory,getOriginal} from './art-publisher.mjs';
import {artworkMessages} from '../reader-v2/adapter.mjs';
import {mountAsset} from '../reader-v2/media-assets.mjs';
import {unpackArt} from '../reader-v2/demand-art.mjs';

const context={dataset:'a'.repeat(32),generation:'b'.repeat(32),secret:'c'.repeat(64)};
const policy={...context,version:'1',stickerPacks:['1111111'],reactionPacks:['2222222'],exclude:[]};
const id='message_'+'2'.repeat(64);
const code='1111111.emot_003',rx='2222222_007';
const msg={id,inputVersion:'1',type:'sticker',presence:'observed'};
const attachments={[id]:{name:code+'.webp'}};
const rows=[[id,1,[[rx,1],['1200100_001',2]]]];
const plan=inventory(context,policy,[msg],attachments,rows);
test('approved packs, automatic discovery, version identity and visible messages only',async()=>{
  assert.equal(plan[0].length,2);
  assert.deepEqual(inventory(context,{...policy,allowCodes:[rx]},[msg],attachments,rows),
    [plan[0].filter(([name])=>name===rx),[]]);
  assert.deepEqual(inventory(context,{...policy,allowCodes:[]},[msg],attachments,rows),[[],[]]);
  assert.throws(()=>inventory(context,{...policy,allowCodes:null},[msg],attachments,rows));
  for(const change of [{recalled:true},{mediaRestricted:true},{presence:'unverified'}])
    assert.deepEqual(inventory(context,policy,[{...msg,...change}],attachments,rows),[[],[]]);
  const updated=inventory(context,{...policy,versions:{[code]:'2'}},[msg],attachments,rows);
  assert.notEqual(new Map(plan[0]).get(code),new Map(updated[0]).get(code));
  assert.equal(new Map(plan[0]).get(rx),new Map(updated[0]).get(rx));
  assert.equal(stickerName({item:[code+'.webp','1111111.emot_004.webp']}),null);
  assert.equal(stickerName({link:'https://untrusted.example/'+code+'.webp'}),null);
  await assert.rejects(getOriginal('../evil',()=>assert.fail()));
  let invoked=false;
  await assert.rejects(getOriginal('2222222_001',async url=>{
    invoked=true;
    assert.equal(url,'https://item.kakaocdn.net/dw/2222222.emoji_001.webp');
    return new Response('invalid',{status:302});
  }));
  assert.ok(invoked);
  const object={...msg,kind:'message',native_id:'9',version:'3',data:{type:'20'}};
  const recall={id:'feed',kind:'message',native_id:'10',data:{type:'0',status:'5',body:'{"feedType":14,"logId":9,"hidden":true}'}};
  assert.equal(artworkMessages({bundles:new Map([[id,{object}]])})[0].assetVersion,'3');
  assert.deepEqual(artworkMessages({bundles:new Map([[id,{object}],['feed',{object:recall}]])}),[]);
});
test('P2 witnessed sticker metadata, malformed row isolation and wrong room/watermark rejection',()=>{
  const product=fileURLToPath(new URL('../',import.meta.url));
  const dir=mkdtempSync(join(tmpdir(),'p2-art-'));
  try{
    const db=join(dir,'db');
    const [generation,end,ids]=JSON.parse(execFileSync('python3',['-B','-c',`
import json,sys
sys.path.insert(0,"native-v2")
from core.repository import Repository
from core.model import object_id
with Repository(sys.argv[1],initialize=True) as repo:
    with repo.transaction(write=True):
        repo.save_state("10","11","sample",10,"2",1,"sample")
        for n,raw in [("1",'{"path":"1111111.emot_003.webp"}'),("2","bad")]:
            repo.put("10","message",{"id":n,"type":20,"body":"","attachment":raw},"test",False)
    with repo.transaction():
        print(json.dumps([repo.generation,str(repo.watermark()),[object_id("10","message",n) for n in ["1","2"]]]))
`,db],{cwd:product}));
    const run=(room,watermark)=>JSON.parse(execFileSync('python3',['-B','live-v2/media-source.py',db,'',generation,watermark],
      {cwd:product,input:JSON.stringify({ids,source:{room,link:'11'},artwork:true})}));
    const result=run('10',end);
    assert.equal(stickerName(result[ids[0]]),code);
    assert.equal(result[ids[1]],null);
    assert.deepEqual(run('99',end),{});
    assert.deepEqual(run('10','0'),{});
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('unseen placeholder does not request assets',async()=>{
  let callback,retained=0;
  const observer=globalThis.IntersectionObserver;
  globalThis.IntersectionObserver=class {constructor(cb){callback=cb;}observe(){}disconnect(){}};
  try{
    const unmount=mountAsset({isConnected:true,textContent:'貼圖'},code,{retain(){retained++;return null;}},{allow:()=>true});
    await callback([{isIntersecting:false}]);
    assert.equal(retained,0);
    unmount();
    await callback([{isIntersecting:true}]);
    assert.equal(retained,0);
  }finally{globalThis.IntersectionObserver=observer;}
});
test('interrupted upload reuses signed spool across restart and rejects other generations',async()=>{
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const ctx={...context,publisher:pair.publicKey,privateKey:pair.privateKey};
  const spool=mkdtempSync(join(tmpdir(),'art-spool-'));
  let source=0,convert=0,claim=0,put=0,fail=0;
  const key=plan[0][0][1];
  let head={serial:0};
  const request=async(path,body)=>{
    if(path==='head')return Response.json(head);
    if(path==='index'){
      const {sha}=await import('../snapshot-v2/protocol.mjs');
      head={serial:1,hash:await sha(body.subarray(4+body.readUInt32BE()))};
      return Response.json(head);
    }
    if(path==='claim')return claim++%2===0?Response.json({key,lease:crypto.randomUUID()}):new Response(null,{status:204});
    if(path.startsWith('fail/')){fail++;return;}
    assert.ok(path.startsWith('put/'));
    if(++put===1)throw Error('connection lost');
    await assert.rejects(unpackArt({...ctx,generation:'0'.repeat(32)},key,body));
    assert.deepEqual([...await unpackArt(ctx,key,body)],[1,2]);
  };
  try{
    for(let pass=0;pass<2;pass++){
      const relay=producer({context:ctx,request,spool,source:()=>source++,convert:()=>{convert++;return Uint8Array.of(1,2);}});
      await relay.publish(plan);
      await relay.drain();
    }
    assert.deepEqual({source,convert,put,fail},{source:1,convert:1,put:2,fail:1});
  }finally{rmSync(spool,{recursive:true,force:true});}
});

test('visible asset resumes after throttling without requesting another lease',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000});
  const {packArt,demandLibrary}=await import('../reader-v2/demand-art.mjs');
  const {sha,encode}=await import('../snapshot-v2/protocol.mjs');
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const ctx={...context,privateKey:pair.privateKey,publisher:pair.publicKey};
  const key='1'.repeat(64);
  const catalog=await packArt(ctx,'catalog',encode([1,[[code,key]],[]]));
  const asset=await packArt(ctx,key,new Uint8Array([1,2,3]));
  const delays=[];
  let calls=0;
  const library=demandLibrary(ctx,{base:'https://test.example/'+ctx.dataset+'/data/',resume:true,
    wait:async ms=>{delays.push(ms);t.mock.timers.tick(ms);},
    fetcher:async address=>address.pathname.endsWith('/index')?new Response(catalog):
      ++calls<=2?new Response(null,{status:calls===1?429:503}):new Response(asset)});
  await library.refresh(await sha(catalog));
  const retained=library.retain(code);
  try{assert.equal((await retained.blob).size,3);}
  finally{retained.release();}
  assert.deepEqual(delays,[30000,60000]);
  assert.equal(calls,3);
});
