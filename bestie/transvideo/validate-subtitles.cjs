'use strict';
const fs=require('node:fs');
function validate(cues,language,sources=null,exclusions=[]){
 const errors=[],warnings=[],seen=new Set(),index=new Map(),mapped=new Map(),excluded=new Set();
 const bad=(msg)=>errors.push(msg);
 const span=(c)=>c&&Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.start>=0&&c.end>c.start;
 const nonempty=(s)=>typeof s==='string'&&s.trim().length>0;
 if(!Array.isArray(cues)||!cues.length)return {errors:['empty or invalid subtitle array'],warnings};
 if(sources!==null){
  if(!sources||!Array.isArray(sources.whisper)||!sources.whisper.length||!Array.isArray(sources.manual))bad('sources must contain nonempty whisper and manual arrays');
  else for(const s of [...sources.whisper,...sources.manual]){
   if(!s||!nonempty(s.id)||!span(s)||!nonempty(s.text)){bad('invalid source cue');continue}
   if(index.has(s.id))bad('duplicate source ID '+s.id);
   index.set(s.id,s);
  }
  if(!Array.isArray(exclusions))bad('exclusions must be an array');
  else for(const x of exclusions){
   if(!x||!index.has(x.id)||!nonempty(x.reason)||x.reason.trim().length<8){bad('invalid exclusion: '+JSON.stringify(x));continue}
   if(excluded.has(x.id))bad('duplicate exclusion '+x.id);
   excluded.add(x.id);
  }
 }
 let prev=-1,lastEnd=0;
 for(let i=0;i<cues.length;i++){
  const c=cues[i],n=i+1;
  if(!span(c)){bad('invalid span #'+n);continue}
  if(c.start<prev)bad('unsorted cue #'+n);
  if(!nonempty(c[language])||!nonempty(c.zh))bad('empty original or translation #'+n);
  if(c.start<lastEnd-.001)warnings.push('overlap #'+n);
  prev=c.start;lastEnd=Math.max(lastEnd,c.end);
  if(sources!==null){
   if(!Array.isArray(c.sourceIds)||!c.sourceIds.length){bad('missing sourceIds #'+n);continue}
   const ids=new Set(c.sourceIds);
   if(ids.size!==c.sourceIds.length)bad('duplicate sourceIds #'+n);
   for(const id of ids){
    const s=index.get(id);
    if(!s){bad('unknown source '+id+' #'+n);continue}
    seen.add(id);if(!mapped.has(id))mapped.set(id,[]);mapped.get(id).push([c.start,c.end]);
    if(c.end<s.start-.75||c.start>s.end+.75)bad('source timestamp mismatch '+id+' #'+n);
   }
  }
 }
 if(sources!==null)for(const [id,s] of index){
  if(seen.has(id)&&excluded.has(id))bad('mapped and excluded '+id);
  else if(!seen.has(id)&&!excluded.has(id))bad('unaccounted source '+id);
  else if(seen.has(id)){
   let end=s.start;
   for(const [a,b] of mapped.get(id).sort((x,y)=>x[0]-y[0])){
    if(a>end+.8)warnings.push('review possible gap '+id+' '+end.toFixed(3)+'–'+Math.min(a,s.end).toFixed(3));
    end=Math.max(end,b);
   }
   if(end<s.end-.8)warnings.push('review possible tail gap '+id);
  }
 }
 return {errors,warnings};
}
if(require.main===module){
 try{
  const args=process.argv.slice(2),read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
  if(args.length!==2&&args.length!==6)throw Error('usage: node validate-subtitles.cjs FILE.json ko|en [--sources SOURCES.json --exclusions EXCLUSIONS.json]');
  if(!['ko','en'].includes(args[1]))throw Error('invalid language');
  let sources=null,exclusions=[];
  if(args.length===6){if(args[2]!=='--sources'||args[4]!=='--exclusions')throw Error('invalid flags');sources=read(args[3]);exclusions=read(args[5]);}
  const result=validate(read(args[0]),args[1],sources,exclusions);
  console.log(JSON.stringify(result,null,2));
  if(result.errors.length)process.exitCode=1;
  else if(result.warnings.length)console.log('Review warnings manually before release.');
  else console.log('Structural checks passed; semantic review is still required.');
 }catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={validate};