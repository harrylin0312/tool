import assert from 'node:assert/strict';
import {approvedMedia,cdnReference,mediaItemsFor,partState} from '../media-reference.mjs';

const now=1800000000000;
const src=(id,expires=1800000100)=>'https://talk.kakaocdn.net/'+id+'?credential=synthetic&expires='+expires+'&signature=synthetic';
const original=src('original'),thumbnail=src('thumbnail');
assert.equal(cdnReference(original).expires,1800000100000);
for(const invalid of [
  original.replace('https:','http:'),original.replace('.net/','.net.example/'),
  original.replace('.net/','.net@evil.example/'),original+'#fragment',
  original+'&expires=1900000000',original.replace('/original','/../original'),
  original.replace('/original','/foo\\original'),original.replace('&signature=synthetic','')
])assert.equal(cdnReference(invalid),null);
const expired=src('expired',1799999999);
assert.equal(partState(expired,now),'expired');
assert.deepEqual(approvedMedia('image',{url:expired,thumbnailUrl:expired,expire:1900000000000},now),
  [{thumbnail:null,original:null,width:null,height:null,thumbnailWidth:null,thumbnailHeight:null,thumbnailExpired:true,originalExpired:true,expired:true}]);
assert.equal(approvedMedia('video',{url:original,urlh:src('alt')},now)[0].thumbnail,null);
const items=approvedMedia('image',{imageUrls:[original,src('second')],
  thumbnailUrls:[thumbnail,src('second-thumb')],wl:[111,222],hl:[333,444]},now);
assert.deepEqual(items.map(x=>x.width),[111,222]);
assert.equal(approvedMedia('image',{imageUrls:[original],thumbnailUrls:[]},now),null);
const row={id:'test',inputVersion:'2',type:'image',presence:'observed',recalled:false};
const records=new Map([['test',{inputVersion:'2',kind:'image',items}]]);
assert.equal(mediaItemsFor(row,records),null);
assert.equal(mediaItemsFor({...row,recalled:true},records,{verifiedOnline:true}),null);
assert.equal(mediaItemsFor({...row,inputVersion:'3'},records,{verifiedOnline:true}),null);
assert.equal(mediaItemsFor(row,records,{verifiedOnline:true}),items);

const [videoPreview]=approvedMedia('video',{url:original,urlh:src('alternate'),thumbnailUrl:thumbnail,d:21},now,{videoPreview:true});
assert.equal(videoPreview.thumbnail,thumbnail);
assert.equal(videoPreview.durationSeconds,21);
assert.equal(approvedMedia('video',{url:original,d:21},now)[0].durationSeconds,undefined);
assert.equal(approvedMedia('video',{url:original,d:-2},now,{videoPreview:true})[0].durationSeconds,undefined);
