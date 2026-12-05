import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {openReactions,MAX_REACTION_PACKET} from '../reader-v2/reaction-proof.mjs';

export function readReactionState(root){
  try{return JSON.parse(readFileSync(join(root,'reaction-checkpoint.json'),'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw error;return null;}
}

export async function verifyReactionState(state,pin,secret,generation){
  if(!state?.packet||state.generation!==generation||state.dataset!==pin.dataset)return null;
  const publicKey=await crypto.subtle.importKey('spki',Buffer.from(pin.spki,'hex'),
    {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const context={dataset:pin.dataset,generation,secret,publicKey};
  const read=async(value,base)=>{
    if(typeof value!=='string'||value.length>Math.ceil(MAX_REACTION_PACKET/3)*4)throw Error('Invalid reaction state');
    const bytes=Buffer.from(value,'base64');
    const proof=await openReactions({...context,expectedBase:base},bytes);
    if(proof.sequence!==state.sequence||proof.base!==base)throw Error('Invalid reaction checkpoint state');
    return bytes;
  };
  const checkpoint=await read(state.packet,0);
  const delta=state.sequence>1&&state.delta?await read(state.delta,state.sequence-1):null;
  return {generation,sequence:state.sequence,checkpoint,delta};
}
