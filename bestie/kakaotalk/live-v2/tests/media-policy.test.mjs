import assert from 'node:assert/strict';
import {test} from 'node:test';
import {allowsMedia,orderMediaRecords,readMediaPolicy,selectMediaCandidates} from '../media-policy.mjs';
import {approvedMedia} from '../../reader-v2/media-reference.mjs';

const dataset='a'.repeat(32),author='author_'+'b'.repeat(64);
const id=number=>'message_'+number.toString(16).padStart(64,'0');
const row=(number,extra={})=>({id:id(number),a:author,epoch:31,type:'image',presence:'observed',...extra});
const active={author,kinds:['image','album','video'],from:30,until:40,revoked:false};
const config=(extra={})=>({dataset,ids:[],room:'15',link:'52',rules:[active],...extra});

test('expired explicit records do not consume the automatic quota or precede active records',()=>{
  const ids=Array.from({length:512},(_,index)=>id(index));
  const policy=readMediaPolicy(config({ids}),dataset);
  const candidates=selectMediaCandidates(policy,[...ids.map((_,index)=>row(index)),row(512)]);
  assert.equal(candidates.length,513);
  const expired={id:id(1),items:[{original:null,thumbnail:null,expired:true}]};
  const activeReference={id:id(512),items:[{original:'active',thumbnail:null}]};
  assert.deepEqual(orderMediaRecords([expired,activeReference]),[activeReference,expired]);
});

test('scopes by author, period, visibility and native media type',()=>{
  const policy=readMediaPolicy(config(),dataset);
  assert.deepEqual(policy.source,{room:'15',link:'52'});
  const candidates=selectMediaCandidates(policy,[
    row(1,{epoch:30}),row(2,{epoch:40}),row(3,{a:'author_'+'f'.repeat(64)}),
    row(4,{recalled:true}),row(5,{mediaRestricted:true}),row(6,{presence:'absent'}),
    row(7,{type:'video'}),row(8,{type:'text'}),
  ]);
  assert.deepEqual(candidates.map(value=>value.row.id),[id(7),id(1)]);
  assert.ok(allowsMedia(candidates[0],{url:'video'}));
  const imagesOnly=readMediaPolicy(config({rules:[{...active,kinds:['image']}]}),dataset);
  const [single]=selectMediaCandidates(imagesOnly,[row(1)]);
  assert.ok(allowsMedia(single,{url:'single'}));
  assert.equal(allowsMedia(single,{imageUrls:[]}),false);
});

test('individual exclusion and type-specific revocation override explicit and automatic approvals',()=>{
  const policy=readMediaPolicy(config({ids:[id(1),id(2)],exclude:[id(1)],
    rules:[active,{...active,kinds:['album'],revoked:true}]}),dataset);
  const [explicit,automatic]=selectMediaCandidates(policy,[row(1),row(2),row(3)]);
  assert.equal(explicit.row.id,id(2));
  for(const candidate of [explicit,automatic]){
    assert.ok(allowsMedia(candidate,{url:'single'}));
    assert.equal(allowsMedia(candidate,{imageUrls:['first','second']}),false);
  }
  const onlyRevoked=readMediaPolicy(config({rules:[{...active,revoked:true}]}),dataset);
  assert.deepEqual(selectMediaCandidates(onlyRevoked,[row(1)]),[]);
});

test('accepts the existing exact-message list, rejects malformed scopes, and drops expired URLs',()=>{
  const legacy=readMediaPolicy({dataset,ids:[id(1)]},dataset);
  assert.equal(legacy.source,null);
  assert.equal(selectMediaCandidates(legacy,[row(1),row(2)]).length,1);
  assert.throws(()=>readMediaPolicy(config(), 'c'.repeat(32)));
  assert.throws(()=>readMediaPolicy(config({room:'*'}),dataset));
  assert.throws(()=>readMediaPolicy(config({rules:[{...active,from:null}]}),dataset));
  const url='https://talk.kakaocdn.net/sample?expires=1000000000&credential=c&signature=s';
  const [item]=approvedMedia('video',{url},1000000000000);
  assert.equal(item.original,null);
  assert.equal(item.expired,true);
});

test('room grants include unseen authors and room and author revocations override grants',()=>{
  const group={scope:'room',kinds:['image','album','video'],from:0,until:null,revoked:false};
  const other='author_'+'f'.repeat(64);
  const policy=readMediaPolicy(config({ids:[id(2)],exclude:[id(4)],rules:[
    group,{...active,author:other,kinds:['image'],revoked:true},
  ]}),dataset);
  const selected=new Map(selectMediaCandidates(policy,[
    row(1,{epoch:1,a:null}),row(2,{a:other}),row(3,{epoch:500,a:other,type:'video'}),
    row(4,{epoch:500,a:other}),row(5,{epoch:0,recalled:true}),row(6,{mediaRestricted:true}),
  ]).map(candidate=>[candidate.row.id,candidate]));
  assert.equal(selected.size,3);
  assert.ok(allowsMedia(selected.get(id(1)),{url:'photo'}));
  assert.equal(allowsMedia(selected.get(id(2)),{url:'photo'}),false);
  assert.ok(allowsMedia(selected.get(id(2)),{imageUrls:['first','second']}));
  assert.ok(allowsMedia(selected.get(id(3)),{url:'movie'}));
  const revoked=readMediaPolicy(config({ids:[id(1)],rules:[active,{...group,revoked:true}]}),dataset);
  assert.equal(allowsMedia(selectMediaCandidates(revoked,[row(1)])[0],{url:'photo'}),false);
  assert.throws(()=>readMediaPolicy({dataset,ids:[],rules:[group]},dataset),/room binding/);
  assert.throws(()=>readMediaPolicy(config({rules:[{...group,author}]}),dataset),/media rule/);
  assert.throws(()=>readMediaPolicy(config({rules:[{...group,scope:'all'}]}),dataset),/media rule/);
});
