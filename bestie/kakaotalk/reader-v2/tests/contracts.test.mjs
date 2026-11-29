import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {adapt} from '../adapter.mjs';
import {migrateBookmarks} from '../bookmarks.mjs';
import {createReader} from '../controller.mjs';
import {encryptSegment,sealManifest,random} from '../../snapshot-v2/protocol.mjs';
import {readSource} from '../../snapshot-v2/publisher.mjs';

test('consumes the frozen real Repository projection and its reviewed stable IDs',t=>{
  const path=mkdtempSync(join(tmpdir(),'kakao-p4-contract-'));
  t.after(()=>rmSync(path,{force:true,recursive:true}));
  const repo=join(path,'sidecar');
  const fixture=fileURLToPath(new URL('../../snapshot-v2/tests/fixture.py',import.meta.url));
  execFileSync('python3',[fixture,repo,'initial','0']);
  execFileSync('python3',[fixture,repo,'B','0']);
  const nativeDir=fileURLToPath(new URL('../../native-v2',import.meta.url));
  execFileSync('python3',['-c',`
import sys
from core.repository import Repository
with Repository(sys.argv[1]) as repo, repo.transaction(write=True):
    repo.put("10", "message", {"id":"9223372036854775807", "body":"原文 B", "type":1, "scope":3,
             "sent_at":1795840000, "author":"42", "thread":"44", "reply_target":"1",
             "reply_preview":"older quote"}, "fixture", False)
`,repo],{cwd:nativeDir});
  const {snapshot}=readSource({repo},'bootstrap','0');
  const model=adapt(snapshot,{specialAuthorId:'42'});
  const big=model.messages.find(m=>m.nativeId==='9223372036854775807');
  assert.equal(big.a,model.specialAuthor);
  assert.equal(big.t,'新版譯文');
  assert.equal(big.replyPreview,'older quote');
  assert.equal(big.reply,model.messages.find(m=>m.nativeId==='1').id);
  assert.deepEqual(migrateBookmarks(['old-1'],model.mappings,model.mappings[0].source_ref,model.messages),[big.id]);
});

test('bookmark migration ignores wrong sources and ambiguous forward/reverse mappings',()=>{
  const source='a'.repeat(64),other='b'.repeat(64);
  const messages=[{id:'m1',nativeId:'1'},{id:'m2',nativeId:'2'},{id:'m3',nativeId:'3'}];
  const row=(legacy_id,object_id,source_ref=source)=>({legacy_id,object_id,source_ref});
  const map=[row('ok','m1'),row('ok','m3',other),row('amb','m2'),row('amb','m3'),row('duplicate','m3')];
  assert.deepEqual(migrateBookmarks(['ok','amb','duplicate'],map,source,messages),['m1']);
  assert.deepEqual(migrateBookmarks(['ok'],map,null,messages),[]);
});

test('coalesces concurrent refreshes and suppresses unverifiable live-arrival counts',async()=>{
  const dataset=random(16),secret=random(32),generation=random(16),blocks=new Map();
  const id='message_'+'2'.repeat(64);
  const shape={mode:'snapshot',schema_version:'2',generation,start:'0',end:'1',replace_legacy_and_mappings:true,records:[]};
  const seal=batch=>encryptSegment(batch,dataset,secret,2**18,(h,b)=>blocks.set(h,b));
  const manifest={protocol:1,dataset,generation,revision:'1',end:'1',publishedAt:new Date().toISOString(),
    transitions:[{generation,revision:'1'}],checkpoint:await seal(shape),deltas:[]};
  let envelope=await sealManifest(manifest,secret),stored=null,calls=0;
  const reader=createReader({dataset,secret,cache:{load:async()=>stored,commit:async(_d,_e,r)=>{stored=r}},
    source:{manifest:async()=>{calls++;return envelope},block:async h=>blocks.get(h)}});
  const a=reader.refresh(),b=reader.refresh();
  assert.equal(a,b);await a;assert.equal(calls,1);
  const delta=await seal({...shape,mode:'delta',start:'1',end:'2',replace_legacy_and_mappings:false,records:[
    {section:'object',value:{object:{id,kind:'message',native_id:'2',data:{type:'1',sent_at:'1795840000',body:'imported'}},
      translations:[]}}]});
  envelope=await sealManifest({...manifest,revision:'2',end:'2',deltas:[delta]},secret);
  const result=await reader.refresh();assert.equal(result.model.messages.length,1);assert.deepEqual(result.arrivals,[]);
});
