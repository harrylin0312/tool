// Isolated sidecar builder. Takes the same private dataset key on stdin.
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {atomic} from '../snapshot-v2/publisher.mjs';
import {check,decimal,MAX_MANIFEST,openManifest,sha} from '../snapshot-v2/protocol.mjs';
import {sealArrivals,openArrivals} from './arrivals.mjs';

async function main(){
  const {values}=parseArgs({options:{repo:{type:'string'},witness:{type:'string'},dataset:{type:'string'},
    manifest:{type:'string'},destination:{type:'string'},after:{type:'string',default:'0'}}});
  check(values.repo&&values.manifest&&values.destination&&/^[a-f0-9]{32}$/.test(values.dataset??''),'Missing arrival publishing arguments');
  decimal(values.after);
  check(statSync(values.manifest).size<=MAX_MANIFEST,'Manifest is too large');
  const secret=readFileSync(0,'utf8').trim(),envelope=readFileSync(values.manifest);
  const dataset=values.dataset,manifest=await openManifest(envelope,secret,dataset),digest=await sha(envelope);
  const context={dataset,manifest,digest};
  const directory=join(values.destination,'events'),name=digest+'.bin',path=join(directory,name);
  mkdirSync(directory,{recursive:true});
  const reader=fileURLToPath(new URL('./index-events.py',import.meta.url));
  const index=JSON.parse(execFileSync('python3',[reader,values.repo,values.witness??'',manifest.generation,
    values.after,manifest.end],{encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']}));
  try{
    const bytes=await sealArrivals(context,secret,index);
    await openArrivals(context,secret,bytes);
    atomic(directory,name,bytes,{exclusive:true,mode:0o644});
  }catch(error){
    if(error.code!=='EEXIST')throw error;
    const existing=await openArrivals(context,secret,readFileSync(path));
    check(JSON.stringify(existing)===JSON.stringify(index),'Existing index interval differs');
  }
  console.log(JSON.stringify({revision:manifest.revision,events:index.events.length}));
}
main().catch(()=>{console.error('Could not build the authenticated arrival index');process.exitCode=1;});
