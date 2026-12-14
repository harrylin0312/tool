import assert from 'node:assert/strict';
import {openMedia,sealMedia} from '../media-attachment.mjs';
import {approvedMedia} from '../media-reference.mjs';

const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
const context={dataset:'a'.repeat(32),generation:'b'.repeat(32),revision:'7',end:'15',digest:'c'.repeat(64)};
const base={context,secret:'e'.repeat(64),...keys};
const id='message_'+'f'.repeat(64);
const url='https://talk.kakaocdn.net/example?credential=synthetic&expires=1900000000&signature=synthetic';
const row={id,inputVersion:'3',kind:'image',items:approvedMedia('image',{url},1800000000000)};
const envelope=await sealMedia(base,[row]);
assert.ok(!new TextDecoder().decode(envelope).includes('talk.kakaocdn.net'));
assert.deepEqual((await openMedia(base,envelope)).get(id),row);
for(const other of [{...context,generation:'d'.repeat(32)},{...context,revision:'8'},{...context,digest:'d'.repeat(64)}]){
  await assert.rejects(openMedia({...base,context:other},envelope),/Wrong media release/);
}
const edited=JSON.parse(new TextDecoder().decode(envelope));
edited[3]=(edited[3][0]==='0'?'1':'0')+edited[3].slice(1);
await assert.rejects(openMedia(base,new TextEncoder().encode(JSON.stringify(edited))),/Invalid media signature/);
await assert.rejects(sealMedia(base,[row,row]),/Invalid media record/);

const video={...row,kind:'video',items:approvedMedia('video',{url,thumbnailUrl:url,d:21},1800000000000,{videoPreview:true})};
assert.deepEqual((await openMedia(base,await sealMedia(base,[video]))).get(id),video);
await assert.rejects(sealMedia(base,[{...video,items:[{...video.items[0],durationSeconds:-1}]}]),/Invalid media item/);
