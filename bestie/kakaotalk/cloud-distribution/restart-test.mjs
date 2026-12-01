import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {openManifest,sha} from '../snapshot-v2/protocol.mjs';

process.umask(0o077);
const [origin,token,dataset,first]=process.argv.slice(2);
assert(origin&&token&&dataset&&/^\d+$/.test(first));
const product=fileURLToPath(new URL('../',import.meta.url));
const work=mkdtempSync(join(tmpdir(),'reader-v3-restart-'));
const fixture=join(work,'fixture'),state=join(work,'state'),spool=join(work,'spool');
const fixtureOrigin='https://reader-v3-fixture.pages.dev';
try{
  execFileSync(process.execPath,[join(product,'public-platform/package-fixture.mjs'),product,fixture,
    fixtureOrigin,origin,'https://github-backup-fixture.example/data/'],
    {env:{...process.env,KAKAO_TEST_CLOUD_DATASET:dataset,KAKAO_TEST_FIRST_REVISION:first}});
  const secret=new URL(readFileSync(join(fixture,'synthetic-unlock.txt'),'utf8').trim()).hash.slice(1).split('.')[0];
  const settings=readFileSync(join(fixture,'cloudflare-pages/reader-v2/live-settings.mjs'),'utf8');
  const {pin}=JSON.parse(settings.trim().slice('export default '.length,-1));
  const dest=join(fixture,'live-assets/2');
  const manifest=readFileSync(join(dest,'manifest.json'));
  const {revision}=await openManifest(manifest,secret,dataset);
  mkdirSync(join(state,'publisher'),{recursive:true});
  mkdirSync(spool);
  writeFileSync(join(state,'publisher/config.json'),JSON.stringify({dest}));
  writeFileSync(join(state,'trust.json'),JSON.stringify(pin));
  writeFileSync(join(state,'reader.key'),secret);
  writeFileSync(join(state,'live-head.json'),manifest);
  const budget=join(spool,'request-budget.json');
  writeFileSync(budget,JSON.stringify({day:new Date().toISOString().slice(0,10),count:15000}));
  const args=[process.execPath,join(product,'cloud-distribution/upload.mjs'),state,spool,origin,token];
  const blocked=spawnSync('/usr/bin/time',['-l',...args],{encoding:'utf8'});
  assert.notEqual(blocked.status,0);
  assert(existsSync(join(spool,'pending/plan.json')));
  assert(!existsSync(join(spool,'confirmed.json')));
  // Simulate the next UTC budget window without exhausting the provider account.
  writeFileSync(budget,JSON.stringify({day:'2000-01-01',count:15000}));
  const resumed=spawnSync('/usr/bin/time',['-l',...args],{encoding:'utf8'});
  assert.equal(resumed.status,0,resumed.stderr);
  const confirmed=JSON.parse(readFileSync(join(spool,'confirmed.json'),'utf8'));
  assert.equal(confirmed.revision,revision);
  assert.equal(confirmed.digest,await sha(manifest));
  assert(!existsSync(join(spool,'pending')));
  console.log(JSON.stringify({quotaGate:true,acrossProcesses:true,...confirmed,
    publisherResources:resumed.stderr.trim().split('\n').filter(line=>/real|resident set size|swaps|block (input|output)/.test(line))}));
}finally{rmSync(work,{recursive:true,force:true});}
