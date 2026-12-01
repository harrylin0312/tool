import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync,lstatSync,mkdirSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const [repo,destination,input]=process.argv.slice(2);
assert(repo&&input&&/^bestie\/kakaotalk\/[a-z0-9-]+\/data$/.test(destination));
const stage=resolve(input);
const git=(dir,...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'});
const top=readdirSync(stage).sort();
assert.deepEqual(top,['blocks','events','manifest.json','signatures']);
assert(lstatSync(join(stage,'manifest.json')).isFile());
for(const folder of ['blocks','events','signatures']){
  const path=join(stage,folder);
  assert(lstatSync(path).isDirectory());
  const pattern=folder==='blocks'?/^[a-f0-9]{64}$/:/^[a-f0-9]{64}\.bin$/;
  const files=readdirSync(path);
  assert(files.length&&files.every(file=>pattern.test(file)&&lstatSync(join(path,file)).isFile()));
}
git(repo,'fetch','origin','main');
const work=mkdtempSync(join(tmpdir(),'kakao-pages-backup-'));
let added=false;
try {
  git(repo,'worktree','add','--detach',work,'FETCH_HEAD');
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
  for(const folder of ['blocks','events','signatures']){
    const local=join(path,folder);
    try{mkdirSync(local);}catch(error){if(error.code!=='EEXIST')throw error;}
    assert(lstatSync(local).isDirectory());
    for(const file of readdirSync(join(stage,folder)))safeCopy(join(stage,folder,file),join(local,file));
  }
  safeCopy(join(stage,'manifest.json'),join(path,'manifest.json'));
  git(work,'add','--',destination);
  const changed=git(work,'diff','--cached','--name-only','-z').split('\0').filter(Boolean);
  assert(changed.every(file=>file.startsWith(destination+'/')));
  if(changed.length){
    git(work,'commit','-m','Publish verified encrypted Reader backup');
    git(work,'push','origin','HEAD:refs/heads/main');
  }
}finally{
  if(added)git(repo,'worktree','remove','--force',work);
  else rmSync(work,{recursive:true,force:true});
}
