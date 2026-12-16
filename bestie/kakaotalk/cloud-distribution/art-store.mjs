import {DurableObject} from 'cloudflare:workers';

const hex=/^[0-9a-f]{64}$/;
const reply=(status,body=null)=>new Response(body,{status,headers:{'Cache-Control':'no-store'}});
const binary=bytes=>new Response(bytes,{headers:{'Cache-Control':'no-store','Content-Type':'application/octet-stream',
  'Content-Length':String(bytes.byteLength)}});
const cap=4*1024*1024+64;
const chunk=512*1024;
const blobShard=(env,dataset,key)=>env.ART.getByName(dataset+'/objects/'+(parseInt(key[0],16)%4));
export const readArt=/^data\/art\/(?:index|[0-9a-f]{64})$/;
export const writeArt=/^ingest\/art\/(?:wake|index|head|claim|stats|(?:put|fail)\/[0-9a-f]{64}\/[0-9a-f-]{36})$/;

async function body(request,max){
  const size=Number(request.headers.get('Content-Length'));
  if(!Number.isInteger(size)||size<=0||size>max)return null;
  const value=await request.arrayBuffer();
  return value.byteLength===size?value:null;
}

// All public routes have already passed the dataset and origin gates in worker.mjs.
// A hit still checks membership. The edge cache can never enqueue or authorize work.
export async function artRequest(request,env,dataset,route,ctx){
  const index=env.ART.getByName(dataset+'/index');
  const result=await index.fetch(request);
  if(route.startsWith('ingest/art/put/')&&result.ok){
    ctx.waitUntil(env.CIPHER.getByName(dataset).artReady(route.split('/')[3]).catch(()=>{}));
  }
  if(route==='ingest/art/index'&&result.ok){
    const {serial,hash}=await result.clone().json();
    await env.CIPHER.getByName(dataset).artHint(serial,hash);
  }
  if(!result.headers.has('X-Object-Key'))return result;
  const key=result.headers.get('X-Object-Key');
  const cacheKey=new URL(request.url);
  cacheKey.searchParams.set('art','1');
  const cached=await caches.default.match(cacheKey.href).catch(()=>null);
  if(cached)return cached;
  const stored=await blobShard(env,dataset,key).read(key);
  if(stored.ok){
    const copy=new Response(stored.clone().body,stored);
    copy.headers.set('Cache-Control','public,max-age=86400,immutable');
    ctx.waitUntil(caches.default.put(cacheKey.href,copy).catch(()=>{}));
  }
  return stored;
}

export class ArtStore extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.sql=ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS catalog(id INTEGER PRIMARY KEY,serial INTEGER,hash TEXT,packet BLOB);
      CREATE TABLE IF NOT EXISTS entries(k TEXT PRIMARY KEY, active INTEGER, ready INTEGER, retry INTEGER);
      CREATE TABLE IF NOT EXISTS jobs(k TEXT PRIMARY KEY, due INTEGER, attempt INTEGER, lease TEXT);
      CREATE TABLE IF NOT EXISTS objects(k TEXT, n INTEGER, b BLOB, PRIMARY KEY(k,n));
      CREATE TABLE IF NOT EXISTS limits(id INTEGER PRIMARY KEY, day INTEGER, starts INTEGER, slot INTEGER, burst INTEGER)`);
  }
  one(sql,...params){return this.sql.exec(sql,...params).toArray()[0];}
  head(){return this.one('SELECT serial,hash FROM catalog WHERE id=1')??{serial:0,hash:null};}
  // Only internal DO RPC can address object shards. First successful write is immutable.
  space(){
    const bytes=this.sql.databaseSize,limit=512*1024*1024;
    return {bytes,limit,warning:bytes>=limit*0.7};
  }
  store(key,packet){
    if(!hex.test(key)||packet.byteLength>cap||packet.byteLength<=93)return false;
    return this.ctx.storage.transactionSync(()=>{
      if(this.one('SELECT 1 FROM objects WHERE k=? LIMIT 1',key))return true;
      if(this.sql.databaseSize+packet.byteLength*1.1>512*1024*1024)return false;
      for(let i=0;i<packet.byteLength;i+=chunk)
        this.sql.exec('INSERT INTO objects VALUES(?,?,?)',key,i,packet.slice(i,i+chunk));
      return true;
    });
  }
  read(key){
    const rows=this.sql.exec('SELECT b FROM objects WHERE k=? ORDER BY n',key).toArray();
    if(!rows.length)return reply(503);
    const bytes=new Uint8Array(rows.reduce((sum,r)=>sum+r.b.byteLength,0));
    for(let i=0;i<rows.length;i++)bytes.set(new Uint8Array(rows[i].b),i*chunk);
    return binary(bytes);
  }
  async install(request){
    const raw=await body(request,3*1024*1024);
    if(!raw||raw.byteLength<100)return reply(413);
    const offset=4+new DataView(raw).getUint32(0);
    if(offset>700000||raw.byteLength-offset<94||raw.byteLength-offset>1900000)return reply(413);
    let meta;
    try{meta=JSON.parse(new TextDecoder().decode(raw.slice(4,offset)));}catch{return reply(400);}
    const {serial,keys}=meta??{};
    if(!Number.isSafeInteger(serial)||serial<1||!Array.isArray(keys)||keys.length>10000||
      keys.some(k=>typeof k!=='string'||!hex.test(k))||new Set(keys).size!==keys.length)return reply(400);
    const packet=raw.slice(offset);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',packet)),v=>v.toString(16).padStart(2,'0')).join('');
    const prior=this.head();
    if(prior.serial===serial&&prior.hash===hash)return Response.json(prior);
    if(serial!==prior.serial+1)return reply(409);
    const previous=new Set(this.sql.exec('SELECT k FROM entries WHERE active=1').toArray().map(r=>r.k));
    const next=new Set(keys);
    this.ctx.storage.transactionSync(()=>{
      for(const key of previous)if(!next.has(key)){
        this.sql.exec('UPDATE entries SET active=0 WHERE k=?',key);
        this.sql.exec('DELETE FROM jobs WHERE k=?',key);
      }
      for(const key of next)if(!previous.has(key))
        this.sql.exec('INSERT INTO entries VALUES(?,1,0,0) ON CONFLICT(k) DO UPDATE SET active=1',key);
      this.sql.exec('INSERT OR REPLACE INTO catalog VALUES(1,?,?,?)',serial,hash,packet);
    });
    return Response.json({serial,hash});
  }
  wake(){
    for(const socket of this.ctx.getWebSockets())try{socket.send('work');}catch{}
  }
  webSocketMessage(socket){socket.close(1008,'Publisher wake only');}
  webSocketClose(socket){try{socket.close();}catch{}}
  // Reserve in blocks to bound SQLite writes. Eviction can only discard unused credits.
  admit(){
    const now=Date.now(),day=Math.floor(now/86400000),minute=Math.floor(now/60000);
    if(this.minute!==minute){this.minute=minute;this.burst=0;}
    if(++this.burst>180)return false;
    if(this.day!==day){this.day=day;this.credits=0;this.exhausted=false;}
    if(this.exhausted)return false;
    if(!this.credits){
      this.sql.exec('CREATE TABLE IF NOT EXISTS art_budget(id INTEGER PRIMARY KEY,day INTEGER,used INTEGER)');
      const row=this.one('SELECT day,used FROM art_budget WHERE id=1');
      const used=row?.day===day?row.used:0;
      const cap=Number(this.env.ART_READ_LIMIT??8000);
      if(!Number.isSafeInteger(cap)||cap<1||cap>8000||used>=cap){this.exhausted=true;return false;}
      const n=Math.min(32,cap-used);
      this.sql.exec('INSERT OR REPLACE INTO art_budget VALUES(1,?,?)',day,used+n);
      this.credits=n;
    }
    this.credits--;
    return true;
  }
  get(key){
    const entry=this.one('SELECT ready,retry FROM entries WHERE k=? AND active=1',key);
    if(!entry)return reply(404);
    if(entry.retry>Date.now())return reply(429);
    if(entry.ready)return new Response(null,{headers:{'X-Object-Key':key}});
    if(this.env.ART_MODE==='cached')return reply(503);
    const job=this.one('SELECT due,lease FROM jobs WHERE k=?',key);
    if(job)return reply(job.lease||job.due<=Date.now()?202:429);
    if(this.one('SELECT count(*) n FROM jobs').n>=128)return reply(429);
    this.sql.exec('INSERT INTO jobs VALUES(?,?,0,NULL)',key,Date.now());
    this.wake();
    return reply(202);
  }
  claim(){
    const now=Date.now(),day=Math.floor(now/86400000),slot=Math.floor(now/60000);
    const job=this.one('SELECT k,attempt FROM jobs WHERE due<=? ORDER BY due LIMIT 1',now);
    if(!job)return reply(204);
    const usage=this.one('SELECT * FROM limits WHERE id=1');
    const starts=usage?.day===day?usage.starts:0,burst=usage?.slot===slot?usage.burst:0;
    if(starts>=300||burst>=12)return reply(429);
    const lease=crypto.randomUUID();
    this.ctx.storage.transactionSync(()=>{
      this.sql.exec('INSERT OR REPLACE INTO limits VALUES(1,?,?,?,?)',day,starts+1,slot,burst+1);
      this.sql.exec('UPDATE jobs SET lease=?,due=?,attempt=attempt+1 WHERE k=?',lease,now+120000,job.k);
    });
    return Response.json({key:job.k,lease});
  }
  async fetch(request){
    const [,dataset,role,,action,first,lease]=new URL(request.url).pathname.split('/');
    if(role==='data'){
      if(!this.admit())return reply(429);
      if(action!=='index')return this.get(action);
      const row=this.one('SELECT packet FROM catalog WHERE id=1');
      return row?binary(row.packet):reply(404);
    }
    if(action==='wake'){
      if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return reply(426);
      if(this.ctx.getWebSockets().length>=3)return reply(429);
      const {0:client,1:server}=new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      if(this.one('SELECT 1 FROM jobs WHERE due<=? LIMIT 1',Date.now()))server.send('work');
      return new Response(null,{status:101,webSocket:client});
    }
    if(action==='head')return Response.json(this.head());
    if(action==='index')return this.install(request);
    if(action==='claim')return this.claim();
    if(action==='stats')return Response.json({...this.head(),indexBytes:this.sql.databaseSize,
      shards:await Promise.all(['0','1','2','3'].map(k=>blobShard(this.env,dataset,k).space())),...this.one('SELECT count(*) entries,sum(ready) ready FROM entries'),
      ...this.one('SELECT count(*) pending FROM jobs'),...this.one('SELECT starts FROM limits WHERE id=1')});
    const packet=action==='put'?await body(request,cap):null;
    const job=this.one('SELECT attempt FROM jobs WHERE k=? AND lease=? AND due>?',first,lease,Date.now());
    if(!job)return reply(409);
    if(action==='fail'){
      if(job.attempt>=4){
        // Permanent failures cannot occupy all queue slots or trigger daily background fetches.
        this.ctx.storage.transactionSync(()=>{
          this.sql.exec('UPDATE entries SET retry=? WHERE k=?',Date.now()+86400000,first);
          this.sql.exec('DELETE FROM jobs WHERE k=?',first);
        });
      }else this.sql.exec('UPDATE jobs SET due=?,lease=NULL WHERE k=?',Date.now()+30000*2**(job.attempt-1),first);
      return reply(204);
    }
    if(!packet||packet.byteLength<=93)return reply(413);
    if(!await blobShard(this.env,dataset,first).store(first,packet))return reply(507);
    this.ctx.storage.transactionSync(()=>{
      this.sql.exec('UPDATE entries SET ready=1 WHERE k=?',first);
      this.sql.exec('DELETE FROM jobs WHERE k=?',first);
    });
    return reply(204);
  }
}
