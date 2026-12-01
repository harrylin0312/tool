import assert from 'node:assert/strict';
import {createCipheriv,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {resolveBookmarkImport} from '../bookmarks.mjs';

const dataset='b'.repeat(32),sourceRef='0b418c51f8f75174621121c662bfd2a7bd083fd18a26f70d36b2dc8464c6cd83';
const officialOrigin='https://old.example.test',officialPath='/archive/';
test('authenticates the old page, binds the export origin and path, then resolves only the approved P2 mapping',()=>{
  const directory=mkdtempSync(join(tmpdir(),'kakao-bookmark-import-'));
  try{
    const path=name=>join(directory,name);
    const row=(id,body)=>`<article id="${id}"><time datetime="2025-01-02T08:00:00+08:00"></time><div class="name">合成作者</div><div class="original">${body}</div></article>`;
    const key=randomBytes(32),nonce=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',key,nonce);
    const encrypted=Buffer.concat([cipher.update(row('m2','matched secret')+row('m9','ambiguous secret')),cipher.final(),cipher.getAuthTag()]);
    writeFileSync(path('encrypted.html'),`const snapshot = { nonce: '${nonce.toString('base64')}', ciphertext: '${encrypted.toString('base64')}' };`);
    writeFileSync(path('local.html'),row('m42','matched secret')+row('m91','ambiguous secret')+row('m92','ambiguous secret'));
    const exported={origin:officialOrigin,path:officialPath,legacyIds:['m2','m9','m999']};
    writeFileSync(path('export.json'),JSON.stringify(exported));
    const script=fileURLToPath(new URL('../../r2b-integration/compare_official.mjs',import.meta.url));
    const prepare=(filename,link)=>spawnSync(process.execPath,[script,path('encrypted.html'),path('local.html'),
      path(filename),'--bookmarks',path('export.json'),dataset],{input:link,encoding:'utf8'});
    const token=key.toString('base64url');
    const malformed=prepare('malformed.json','not a valid link#'+token);
    assert.notEqual(malformed.status,0);
    assert(!malformed.stderr.includes(token)&&!existsSync(path('malformed.json')));
    assert.notEqual(prepare('wrong-origin.json','https://unrelated.example.test'+officialPath+'#'+token).status,0);
    assert.notEqual(prepare('wrong-path.json',officialOrigin+'/elsewhere/#'+token).status,0);
    assert.notEqual(prepare('wrong-key.json',officialOrigin+officialPath+'#'+randomBytes(32).toString('base64url')).status,0);
    assert(!existsSync(path('wrong-origin.json'))&&!existsSync(path('wrong-path.json'))&&!existsSync(path('wrong-key.json')));
    const result=prepare('import.json',officialOrigin+officialPath+'index.html#'+token);
    assert.equal(result.status,0,result.stderr);
    assert.equal(statSync(path('import.json')).mode&0o077,0);
    const raw=readFileSync(path('import.json'),'utf8');
    for(const secret of [token,'matched secret','ambiguous secret'])assert(!raw.includes(secret));
    const packet=JSON.parse(raw);
    assert.deepEqual(packet.pairs,[['m2','m42']]);
    const mappings=[{source_ref:sourceRef,legacy_id:'m42',object_id:'target'}];
    const messages=[{nativeId:'123',id:'target',type:'text'}];
    assert.deepEqual(resolveBookmarkImport(packet,dataset,mappings,messages),{matched:['target'],unresolved:2});
    assert.deepEqual(resolveBookmarkImport(packet,dataset,mappings,[]),{matched:[],unresolved:3});
    assert.deepEqual(resolveBookmarkImport(packet,dataset,[...mappings,{...mappings[0],legacy_id:'m100'}],messages),
      {matched:[],unresolved:3});
    assert.throws(()=>resolveBookmarkImport({...packet,pairs:[...packet.pairs,['m9','m42']]},dataset,mappings,messages));
  }finally{
    rmSync(directory,{recursive:true,force:true});
  }
});
