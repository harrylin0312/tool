import assert from 'node:assert/strict';
import test from 'node:test';
import {openAttachment,sealAttachment,selectAttachmentRows} from '../history-attachment.mjs';
const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
const other=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
const context={manifest:{dataset:'a'.repeat(32),generation:'b'.repeat(32),revision:'7',end:'12'},
  digest:'c'.repeat(64),secret:'d'.repeat(64),...pair};
const body=[[['history_'+'1'.repeat(64),'3','2'.repeat(64),'合成譯文']],
  [['message_'+'3'.repeat(64),'message_'+'4'.repeat(64),'2','5','manual-review']]];
const valid=await sealAttachment(context,body);
test('independent signed ciphertext round trips',async()=>{
  assert.deepEqual(await openAttachment(context,valid),body);
  assert.notDeepEqual(await sealAttachment(context,body),valid);
});
test('wrong key, wrong publisher, different generation, revision, dataset and digest are rejected',async()=>{
  for(const wrong of [{secret:'0'.repeat(64)},{publicKey:other.publicKey},{digest:'e'.repeat(64)},
      ...[{generation:'f'.repeat(32)},{revision:'8'},{dataset:'f'.repeat(32)},{end:'13'}].map(props=>({
        manifest:{...context.manifest,...props}}))]){
    await assert.rejects(openAttachment({...context,...wrong},valid));
  }
});
test('altered ciphertext, bogus sender and oversized or duplicate rows are rejected',async()=>{
  const parsed=JSON.parse(new TextDecoder().decode(valid));
  parsed[3]=(parsed[3][0]==='a'?'b':'a')+parsed[3].slice(1);
  await assert.rejects(openAttachment(context,new TextEncoder().encode(JSON.stringify(parsed))),/signature/);
  await assert.rejects(openAttachment(context,new Uint8Array(512*1024+1)),/bytes/);
  await assert.rejects(sealAttachment(context,[[...body[0],...body[0]],body[1]]),/unsorted/);
});
test('presentation requires current evidence and yields to native references and recalls',async()=>{
  const [from,to]=body[1][0];
  const historyId=body[0][0][0];
  const original='驗證用正文';
  const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(original))).toString('hex');
  const payload=[[[historyId,'3',hash,'譯文']],body[1]];
  const projection={
    history:new Map([[historyId,{version:'3',body:original}]]),
    messages:new Map([[from,{inputVersion:'2',visible:true,hasNativeReply:false}],
      [to,{inputVersion:'5',visible:true}]]),
  };
  const selected=await selectAttachmentRows(payload,projection);
  assert.equal(selected.translations.get(historyId).source,'歷史譯文');
  assert.deepEqual(selected.references.get(from),{target:to,source:'人工核對引用'});
  for(const [endpoint,change] of [[from,{hasNativeReply:true}],[from,{recalled:true}],
      [to,{recalled:true}],[to,{visible:false}],[to,{inputVersion:'6'}]]){
    const record=projection.messages.get(endpoint);
    projection.messages.set(endpoint,{...record,...change});
    assert.equal((await selectAttachmentRows(payload,projection)).references.size,0);
    projection.messages.set(endpoint,record);
  }
  projection.history.set(historyId,{version:'3',body:'已改正文'});
  assert.equal((await selectAttachmentRows(payload,projection)).translations.size,0);
});
test('rejects alternate encoding and a correctly signed payload from another domain',async()=>{
  const utf8=new TextEncoder();
  const envelope=JSON.parse(new TextDecoder().decode(valid));
  await assert.rejects(openAttachment(context,utf8.encode(JSON.stringify(envelope,null,2))),/Noncanonical/);
  const [,scope,nonce,cipher]=envelope;
  const cipherHash=Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from(cipher,'hex'))).toString('hex');
  const otherDomain=utf8.encode(JSON.stringify(['kakaotalk-reader-publisher',1,scope,nonce,cipherHash]));
  const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,otherDomain);
  envelope[4]=Buffer.from(signature).toString('hex');
  await assert.rejects(openAttachment(context,utf8.encode(JSON.stringify(envelope))),/signature/);
});
