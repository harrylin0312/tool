import {check,encode,freshness,sha} from '../snapshot-v2/protocol.mjs';

export const signaturePayload = (manifest,digest,indexDigest) =>
  encode(['kakaotalk-reader-publisher',1,manifest.dataset,manifest.generation,
    manifest.revision,manifest.end,digest,indexDigest]);

export const trustFingerprint=pin=>sha(encode([pin.dataset,pin.spki,pin.revision,pin.generation,pin.digest,
  pin.end,pin.transitions]));

const unhex = (value,size) => {
  check(typeof value==='string'&&value.length===size*2&&/^[a-f0-9]+$/.test(value),'Invalid authentication data');
  return Uint8Array.from(value.match(/../g),byte=>parseInt(byte,16));
};

export function checkPublisherScope(pin,dataset,manifest,digest){
  check(manifest.dataset===dataset&&BigInt(manifest.revision)>=BigInt(pin.revision),'Release below trust floor');
  if(manifest.revision===pin.revision)check(digest===pin.digest,'Initial release differs from pin');
  if(pin.transitions)freshness({...pin,dataset},manifest,pin.digest,digest);
  // The signed current release must include the pinned initial generation transition.
  check(manifest.transitions.some(step=>step.generation===pin.generation&&BigInt(step.revision)<=BigInt(pin.revision)),
    'Release predates the trusted generation');
}

export function pinnedPublisher(pin,dataset){
  const key=crypto.subtle.importKey('spki',unhex(pin.spki,91),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  return async ({manifest,digest},proof)=>{
    checkPublisherScope(pin,dataset,manifest,digest);
    check(proof?.index instanceof Uint8Array&&proof.index.length<=8*1024*1024,'Missing encrypted index');
    const valid=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},await key,
      unhex(proof.signature,64),signaturePayload(manifest,digest,await sha(proof.index)));
    check(valid,'Publisher signature is invalid');
  };
}
