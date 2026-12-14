import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,openSync,readSync} from 'node:fs';
import {check} from '../snapshot-v2/protocol.mjs';

const messageId=value=>typeof value==='string'&&/^message_[a-f0-9]{64}$/.test(value);
const authorId=value=>typeof value==='string'&&/^author_[a-f0-9]{64}$/.test(value);
const nativeId=value=>typeof value==='string'&&/^-?\d{1,20}$/.test(value);
const instant=value=>Number.isSafeInteger(value)&&value>=0&&value<=253402300799;
const kinds=['image','album','video'];
const maxRecords=512;

export function readMediaPolicy(value,dataset){
  check(value?.dataset===dataset&&Array.isArray(value.ids)&&
    value.ids.length<=maxRecords&&value.ids.every(messageId),'Invalid media approval scope');
  const excluded=value.exclude??[];
  const rules=value.rules??[];
  check(Array.isArray(excluded)&&excluded.length<=2048&&excluded.every(messageId)&&
    Array.isArray(rules)&&rules.length<=128,'Invalid media rules');
  const scoped=value.room!==undefined||value.link!==undefined||rules.length>0;
  if(scoped)check(nativeId(value.room)&&nativeId(value.link),'Invalid media room binding');
  check(rules.every(rule=>rule&&
    (rule.scope==='room'?!Object.hasOwn(rule,'author'):rule.scope===undefined&&authorId(rule.author))&&
    Array.isArray(rule.kinds)&&
    rule.kinds.length>0&&rule.kinds.length<=3&&rule.kinds.every(kind=>kinds.includes(kind))&&
    instant(rule.from)&& (rule.until===null||instant(rule.until)&&rule.until>rule.from)&&
    typeof rule.revoked==='boolean'),'Invalid media rule');
  return {allow:new Set(value.ids),exclude:new Set(excluded),rules,
    source:scoped?{room:value.room,link:value.link}:null};
}

// A single bounded read of the private, atomically replaced operating policy.
export function loadMediaPolicy(path,dataset){
  let fd;
  try{
    fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const stat=fstatSync(fd),limit=64*1024;
    check(stat.isFile()&&stat.uid===process.getuid()&&(stat.mode&0o777)===0o600&&stat.size<=limit,
      'Expected a bounded private media approval file');
    const bytes=Buffer.alloc(stat.size+1);
    let offset=0,length;
    while(offset<bytes.length&&(length=readSync(fd,bytes,offset,bytes.length-offset))>0)offset+=length;
    check(offset===stat.size,'Media policy changed while reading');
    const policy=readMediaPolicy(JSON.parse(bytes.subarray(0,offset).toString('utf8')),dataset);
    const rules=[...new Set(policy.rules.map(rule=>JSON.stringify([
      rule.scope==='room'?null:rule.author,[...new Set(rule.kinds)].sort(),rule.from,rule.until,rule.revoked,
    ])))].sort();
    return mediaPolicyState(dataset,'ready',policy,[
      [...policy.allow].sort(),[...policy.exclude].sort(),policy.source,rules,
    ]);
  }catch(error){
    return mediaPolicyState(dataset,error.code==='ENOENT'?'missing':'invalid',null,null);
  }finally{if(fd!==undefined)closeSync(fd);}
}

function mediaPolicyState(dataset,state,policy,canonical){
  const digest=createHash('sha256').update(JSON.stringify(['kakao-media-policy-v1',dataset,canonical])).digest('hex');
  return {state,policy,digest};
}

function matches(rule,row){
  return (rule.scope==='room'||row.a===rule.author)&&instant(row.epoch)&&row.epoch>=rule.from&&
    (rule.until===null||row.epoch<rule.until);
}

export function selectMediaCandidates(policy,messages){
  const explicit=[],automatic=[];
  for(const row of messages){
    if(row.presence!=='observed'||row.recalled||row.mediaRestricted||
       !['image','video'].includes(row.type)||policy.exclude.has(row.id))continue;
    const rules=policy.rules.filter(rule=>matches(rule,row)&&rule.kinds.some(kind=>
      row.type==='video'?kind==='video':kind!=='video'));
    if(policy.allow.has(row.id))explicit.push({row,rules,explicit:true});
    else if(rules.some(rule=>!rule.revoked)){
      automatic.push({row,rules,explicit:false});
    }
  }
  automatic.sort((left,right)=>right.row.epoch-left.row.epoch||left.row.id.localeCompare(right.row.id));
  return explicit.concat(automatic.slice(0,maxRecords));
}

export function allowsMedia(candidate,attachment){
  if(!attachment)return false;
  const kind=candidate.row.type==='video'?'video':
    attachment.imageUrls!==undefined||attachment.thumbnailUrls!==undefined?'album':'image';
  const rules=candidate.rules.filter(rule=>rule.kinds.includes(kind));
  return !rules.some(rule=>rule.revoked)&&(candidate.explicit||rules.some(rule=>!rule.revoked));
}

export function orderMediaRecords(records){
  return records.map(record=>({record,active:record.items.some(item=>item.original||item.thumbnail)}))
    .sort((left,right)=>Number(right.active)-Number(left.active))
    .map(({record})=>record);
}
