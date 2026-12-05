import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync,lstatSync,mkdirSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const [repo,destination,input]=process.argv.slice(2);
assert(repo&&input&&/^bestie\/kakaotalk\/[a-z0-9-]+\/data$/.test(destination));
const stage=resolve(input);
const git=(step,dir,...args)=>{
  try {
    return execFileSync('git',['-C',dir,...args],{encoding:'utf8',timeout:30000,
      env:{...process.env,GIT_TERMINAL_PROMPT:'0'},stdio:['ignore','pipe','pipe']});
  }catch(error){
    const reason=error.code==='ETIMEDOUT'?'timeout':error.code==='ENOENT'?'unavailable':'failed';
    process.stderr.write('pages-deploy '+step+' '+reason+'\n');
    process.exitCode=1;
    throw new Error('Git deployment step failed');
  }
};
const top=readdirSync(stage).sort();
const optionalFolder=top.includes('history-attachments')?['history-attachments']:[];
const reactionFile=top.includes('reactions.bin')?['reactions.bin']:[];
assert.deepEqual(top,['blocks','events',...optionalFolder,'manifest.json',...reactionFile,'signatures']);
for(const file of reactionFile){
  const stat=lstatSync(join(stage,file));
  assert(stat.isFile()&&stat.size>0&&stat.size<=1024*1024);
}
assert(lstatSync(join(stage,'manifest.json')).isFile());
for(const folder of ['blocks','events','signatures',...optionalFolder]){
  const path=join(stage,folder);
  assert(lstatSync(path).isDirectory());
  const pattern=folder==='blocks'?/^[a-f0-9]{64}$/:folder==='history-attachments'?/^[a-f0-9]{64}\.json$/:/^[a-f0-9]{64}\.bin$/;
  const files=readdirSync(path);
  assert(files.length&&files.every(file=>pattern.test(file)&&lstatSync(join(path,file)).isFile()));
}
git('access',repo,'rev-parse','--git-dir');
git('fetch',repo,'fetch','origin','main');
const work=mkdtempSync(join(tmpdir(),'kakao-pages-backup-'));
let added=false;
try {
  git('worktree',repo,'worktree','add','--detach',work,'FETCH_HEAD');
  added=true;
  // Existing parents in the publication path must be directories, never symlinks.
  let path=work;
  for(const part of destination.split('/')){
    path=join(path,part);
    try{mkdirSync(path);}catch(error){if(error.code!=='EEXIST')throw error;}
    assert(lstatSync(path).isDirectory());
  }
  function safeCopy(origin,target){
    const existing=lstatSync(target,{throwIfNoEntry:false});
    assert(!existing||existing.isFile(),'Refuse non-regular backup destination');
    copyFileSync(origin,target);
  }
  for(const folder of ['blocks','events','signatures',...optionalFolder]){
    const local=join(path,folder);
    try{mkdirSync(local);}catch(error){if(error.code!=='EEXIST')throw error;}
    assert(lstatSync(local).isDirectory());
    for(const file of readdirSync(join(stage,folder)))safeCopy(join(stage,folder,file),join(local,file));
  }
  for(const file of reactionFile)safeCopy(join(stage,file),join(path,file));
  safeCopy(join(stage,'manifest.json'),join(path,'manifest.json'));
  git('stage',work,'add','--',destination);
  const changed=git('inspect',work,'diff','--cached','--name-only','-z').split('\0').filter(Boolean);
  assert(changed.every(file=>file.startsWith(destination+'/')));
  if(changed.length){
    git('commit',work,'commit','-m','Publish verified encrypted Reader backup');
    git('push',work,'push','origin','HEAD:refs/heads/main');
  }
}finally{
  if(added)git('cleanup',repo,'worktree','remove','--force',work);
  else rmSync(work,{recursive:true,force:true});
}
