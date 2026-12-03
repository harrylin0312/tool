import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sha} from '../../snapshot-v2/protocol.mjs';
import {openReusableAttachment,sealReusableAttachment} from '../history-attachment.mjs';
import {signPublicationProof,verifyPublicationProof} from '../publication-proof.mjs';

test('one immutable attachment can bind to successive signed releases, with no removal or substitution',async()=>{
  const settings={dataset:'a'.repeat(32),generation:'b'.repeat(32),secret:'c'.repeat(64)};
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const scope={manifest:{...settings,revision:'2',end:'19'},digest:'d'.repeat(64)};
  const next={manifest:{...scope.manifest,revision:'3',end:'20'},digest:'e'.repeat(64)};
  const index='f'.repeat(64);
  const body=[[['history_'+'1'.repeat(64),'1','2'.repeat(64),'測試']],[]];
  const bytes=await sealReusableAttachment(settings,body),digest=await sha(bytes);
  const prior=new Uint8Array(await signPublicationProof(pair.privateKey,scope,index,digest));
  await assert.rejects(verifyPublicationProof(pair.publicKey,next,index,digest,prior));
  const current=new Uint8Array(await signPublicationProof(pair.privateKey,next,index,digest));
  await assert.rejects(verifyPublicationProof(pair.publicKey,next,index,null,current));
  const proof=await verifyPublicationProof(pair.publicKey,next,index,digest,current);
  await assert.rejects(proof.checkAttachment(null));
  await assert.rejects(openReusableAttachment(settings,bytes.with(15,bytes[15]^1),proof));
  await assert.rejects(openReusableAttachment({...settings,generation:'7'.repeat(32)},bytes,proof));
  await assert.rejects(openReusableAttachment({...settings,dataset:'7'.repeat(32)},bytes,proof));
  assert.deepEqual(await openReusableAttachment(settings,bytes,proof),body);
  assert.notEqual(await sha(await sealReusableAttachment(settings,body)),digest);
});
