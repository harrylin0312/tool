import {check,encode,sha} from '../snapshot-v2/protocol.mjs';

const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const algorithm={name:'ECDSA',hash:'SHA-256'};

export function encodePublicationPayload({manifest,digest},indexDigest,attachmentDigest){
  check(hash(digest)&&hash(indexDigest)&&(attachmentDigest===null||hash(attachmentDigest)),
    'Invalid release proof reference');
  return encode(['kakaotalk-reader-publisher',2,manifest.dataset,manifest.generation,
    manifest.revision,manifest.end,digest,indexDigest,attachmentDigest]);
}

export function signPublicationProof(key,scope,indexDigest,attachmentDigest){
  return crypto.subtle.sign(algorithm,key,encodePublicationPayload(scope,indexDigest,attachmentDigest));
}

export async function verifyPublicationProof(key,scope,indexDigest,attachmentDigest,signature){
  check(signature instanceof Uint8Array&&signature.length===64,'Invalid release proof signature');
  check(await crypto.subtle.verify(algorithm,key,signature,encodePublicationPayload(scope,indexDigest,attachmentDigest)),
    'Invalid release proof signature');
  return {
    attachmentDigest,
    async checkAttachment(bytes){
      check(attachmentDigest===null?bytes===null:
        bytes instanceof Uint8Array&&await sha(bytes)===attachmentDigest,
      'History attachment does not match signed release');
    },
  };
}
