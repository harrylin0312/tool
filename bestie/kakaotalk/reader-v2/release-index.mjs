import {check,decode,encode,hex,sha} from '../snapshot-v2/protocol.mjs';
import {checkPublisherScope,pinnedPublisher} from './authenticity.mjs';
import {openArrivals} from './arrivals.mjs';
import {readArrivalChain} from './arrival-chain.mjs';
import {openReusableAttachment,MAX_HISTORY_ATTACHMENT} from './history-attachment.mjs';
import {verifyPublicationProof} from './publication-proof.mjs';

const marker=encode('kakao-reader-release-index-v2');
export function encodeReleaseIndex(chain,attachment){
  return encode(['kakao-reader-release-index-v2',chain,attachment]);
}

export function releaseIndexV2(bytes){
  return bytes instanceof Uint8Array&&bytes[0]===91&&marker.every((b,i)=>bytes[i+1]===b);
}

export async function readReleaseIndex(pin,secret,snapshot,proof,readBlock){
  const {manifest,digest}=snapshot;
  if(!releaseIndexV2(proof.index)){
    check(!pin.minimumProofRevision||BigInt(manifest.revision)<BigInt(pin.minimumProofRevision),
      'Legacy proof above the configured migration boundary');
    await pinnedPublisher(pin,pin.dataset)(snapshot,proof);
    return {version:1,index:await openArrivals({dataset:pin.dataset,...snapshot},secret,proof.index)};
  }
  check(proof.index.length<=96*1024,'Release index descriptor exceeds limit');
  checkPublisherScope(pin,pin.dataset,manifest,digest);
  const value=decode(proof.index);
  check(Array.isArray(value)&&value.length===3&&hex(encode(value))===hex(proof.index),
    'Invalid release index descriptor');
  const [,chain,attachment]=value;
  check(attachment===null||(Array.isArray(attachment)&&attachment.length===2&&
    /^[a-f0-9]{64}$/.test(attachment[0])&&Number.isSafeInteger(attachment[1])&&
    attachment[1]>=29&&attachment[1]<=MAX_HISTORY_ATTACHMENT),'Invalid attachment descriptor');
  const key=await crypto.subtle.importKey('spki',Uint8Array.from(pin.spki.match(/../g),x=>parseInt(x,16)),
    {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  check(/^[a-f0-9]{128}$/.test(proof.signature),'Invalid release signature encoding');
  const signature=Uint8Array.from(proof.signature.match(/../g),x=>parseInt(x,16));
  // Sign the exact descriptor, including attachment presence and byte length.
  const verified=await verifyPublicationProof(key,snapshot,await sha(proof.index),attachment?.[0]??null,signature);
  const index=await readArrivalChain(manifest,chain,await sha(encode(chain)),secret,readBlock);
  const attachmentBytes=attachment?await readBlock(...attachment):null;
  await verified.checkAttachment(attachmentBytes);
  const history=attachment?await openReusableAttachment({...manifest,secret},attachmentBytes,verified):null;
  return {version:2,index,chain,attachment,history};
}
