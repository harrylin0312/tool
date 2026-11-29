import assert from 'node:assert/strict';
import {test} from 'node:test';
import {baseline,extendProgress,readProgress} from '../reading.mjs';
const id=n=>'message_'+String(n).padStart(64,'0');
const rows=[[11,1],[12,2],[13,3]].map(([seq,n])=>[String(seq),id(n)]);
const eligible=new Set(rows.map(([,id])=>id));
const index={start:'10',events:[...rows,['14',id(4)]]};

test('only authenticated covered and eligible arrivals extend the ledger',()=>{
  const first=baseline('10');
  assert.equal(extendProgress(first,{...index,start:'11'},'14',eligible),first);
  const next=extendProgress(first,index,'14',eligible);
  assert.deepEqual(next,{...first,covered:'14',pending:rows});
  assert.equal(extendProgress(next,index,'14',eligible),next);
});

test('noncontiguous reading and older tab actions preserve skipped and newer unread IDs',()=>{
  const all=extendProgress(baseline('10'),index,'14',eligible);
  const third=readProgress(all,'14',new Set([id(3)]));
  assert.deepEqual(third.pending,rows.slice(0,2));
  assert.equal(readProgress(third,'14',new Set([id(3)])),third);
  const older=readProgress(all,'11');
  assert.deepEqual(older.pending,rows.slice(1));
  assert.deepEqual(readProgress(all,'11',new Set([id(3)])),all);
  assert.deepEqual(readProgress(older,'14'),baseline('14'));
  assert.deepEqual(readProgress(third,'16'),baseline('16'));
});
