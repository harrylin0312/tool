import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {atomic} from '../snapshot-v2/publisher.mjs';
import {sealReactions,openReactions} from '../reader-v2/reaction-proof.mjs';

export async function reactionLive(root,{dataset,generation,secret,key,spki}){
  const file='reaction-checkpoint.json';
  const curve={name:'ECDSA',namedCurve:'P-256'};
  const privateKey=await crypto.subtle.importKey('pkcs8',key.export({type:'pkcs8',format:'der'}),curve,false,['sign']);
  const publicKey=await crypto.subtle.importKey('spki',Buffer.from(spki,'hex'),curve,false,['verify']);
  const context={dataset,generation,secret,privateKey,publicKey};
  let state;
  try{
    state=JSON.parse(readFileSync(join(root,file),'utf8'));
    if(state.dataset!==dataset||state.generation!==generation)state=null;
    else if(state.packet){
      const proof=await openReactions(context,Buffer.from(state.packet,'base64'));
      if(proof.sequence!==state.sequence)throw Error('Reaction checkpoint mismatch');
    }
  }catch(error){if(error.code!=='ENOENT')throw error;}
  state??={dataset,generation,sequence:0,rows:[],packet:null};
  const sorted=rows=>[...rows.values()].sort(([a],[b])=>a.localeCompare(b));
  return {
    get sequence(){return state.sequence;},
    get packet(){return state.packet?Buffer.from(state.packet,'base64'):null;},
    since(prior){
      const value=prior>0&&prior===state.sequence-1?state.delta:null;
      return value?Buffer.from(value,'base64'):this.packet;
    },
    async update(observation,visible){
      if(observation.generation!==generation)return false;
      const rows=new Map(state.rows.map(row=>[row[0],row]));
      const changes=new Map();
      for(const [id,row] of rows){
        if(!visible.has(id)){
          rows.delete(id);
          if(row[2].length)changes.set(id,[id,row[1],[]]);
        }
      }
      for(const row of observation.rows){
        const [id,revision,counts]=row;
        if(!visible.has(id))continue;
        const prior=rows.get(id);
        const same=prior&&JSON.stringify(prior[2])===JSON.stringify(counts);
        if(prior&&(BigInt(revision)<BigInt(prior[1])||revision===prior[1]&&!same))continue;
        rows.set(id,row);
        // Missing rows retain the last observation. Only a newer explicit empty list clears.
        if(!same&&(counts.length||prior))changes.set(id,row);
      }
      const next={...state,rows:sorted(rows)};
      if(JSON.stringify(state.rows)===JSON.stringify(next.rows))return false;
      if(changes.size){
        next.sequence++;
        next.packet=Buffer.from(await sealReactions({...context,sequence:next.sequence},
          next.rows.filter(row=>row[2].length),sorted(changes))).toString('base64');
        if(state.sequence>0)next.delta=Buffer.from(await sealReactions({...context,sequence:next.sequence,
          base:state.sequence},[],sorted(changes))).toString('base64');
      }
      atomic(root,file,JSON.stringify(next));
      state=next;
      return Boolean(changes.size);
    }
  };
}
