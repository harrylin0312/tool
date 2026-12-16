import {artRequest,readArt,writeArt} from './art-store.mjs';
export {ArtStore} from './art-store.mjs';
import {DurableObject} from 'cloudflare:workers';

const digestRE=/^[a-f0-9]{64}$/;
const fileRE=/^(?:blocks\/[a-f0-9]{64}|(?:events|signatures)\/[a-f0-9]{64}\.bin|history-attachments\/[a-f0-9]{64}\.json)$/;
const batchRE=/^data\/batch\/([a-f0-9]{64})\/([a-f0-9]{64}(?:-[a-f0-9]{64}){1,7})$/;
const reactionRead=/^data\/reactions\/(latest|[1-9][0-9]{0,14})$/;
const versionRE=/^[1-9]\d{0,19}$/;
const datasetRE=/^[a-f0-9]{32}$/;
const cap=2*1024*1024;
const reactionCap=1024*1024;
const controlCap=96*1024;
const streamingCap=48*1024;
const fail=(status,error)=>Response.json({error},{status});
const toHex=bytes=>Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
const sha=async body=>toHex(await crypto.subtle.digest('SHA-256',body));
const encoder=new TextEncoder();
const base64=buffer=>{
    const bytes=new Uint8Array(buffer);
    let text='';
    for(let offset=0;offset<bytes.length;offset+=8192)text+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
    return btoa(text);
};

async function authorized(request,secret){
    const value=request.headers.get('Authorization');
    if(!secret||!value?.startsWith('Bearer ')||value.length>200)return false;
    const [expected,actual]=await Promise.all([sha(encoder.encode(secret)),sha(encoder.encode(value.slice(7)))]);
    let difference=0;
    for(let index=0;index<expected.length;index++)difference|=expected.charCodeAt(index)^actual.charCodeAt(index);
    return difference===0;
}

async function readBounded(request,limit){
    const size=Number(request.headers.get('Content-Length'));
    if(!Number.isSafeInteger(size)||size<=0||size>limit)return null;
    const body=await request.arrayBuffer();
    return body.byteLength===size?body:null;
}
function validPlan(plan){
    return plan&&typeof plan.revision==='string'&&versionRE.test(plan.revision)&&typeof plan.digest==='string'&&digestRE.test(plan.digest)&&Array.isArray(plan.files)&&
      plan.files.length>=3&&plan.files.length<=560&&new Set(plan.files.map(row=>row?.[0])).size===plan.files.length&&
      plan.files.every(row=>Array.isArray(row)&&row.length===2&&fileRE.test(row[0])&&digestRE.test(row[1])&&
        (!row[0].startsWith('blocks/')||row[0].slice(7)===row[1]))&&
      ['events/'+plan.digest+'.bin','signatures/'+plan.digest+'.bin'].every(file=>plan.files.some(row=>row[0]===file));
}

export default {
    async fetch(request,env,ctx){
        const url=new URL(request.url);
        const [,dataset,...segments]=url.pathname.split('/');
        const datasets=env.ALLOWED_DATASETS?.split(',')??[];
        if(url.search||!datasetRE.test(dataset)||!segments.length||!datasets.includes(dataset))return fail(404,'route');
        const suffix=dataset.toUpperCase();
        const origins=(env['READER_ORIGIN_'+suffix]??(datasets.length===1?env.READER_ORIGIN:'')??'').split(',');
        const origin=request.headers.get('Origin');
        const secret=env['INGEST_SECRET_'+suffix]??(datasets.length===1?env.INGEST_SECRET:undefined);
        const route=segments.join('/');
        const write=route.startsWith('ingest/');
        if(route.startsWith('data/art/')||route.startsWith('ingest/art/')){
            if(env.ART_MODE==='off'||(env.ART_MODE==='cached'&&route.startsWith('ingest/')))return fail(503,'paused');
        }
        const art=env.ART&&(readArt.test(route)||writeArt.test(route));
        if(write){
            if(request.method!=='PUT'&&request.method!=='POST'&&!(art&&route==='ingest/art/wake'&&request.method==='GET'))return fail(405,'method');
            if(!await authorized(request,secret))return fail(401,'publisher');
        }else{
            if(request.method!=='GET')return fail(405,'method');
            if(!origin||!origins.includes(origin)||request.headers.has('Authorization')||
               request.headers.has('Cookie'))return fail(403,'origin');
            if(!art&&route!=='versions'&&route!=='data/manifest.json'&&!fileRE.test(route.slice(5))&&!batchRE.test(route)&&!reactionRead.test(route))return fail(404,'route');
            if(route!=='versions'&&!route.startsWith('data/'))return fail(404,'route');
        }
        const object=env.CIPHER.get(env.CIPHER.idFromName(dataset));
        const response=art?await artRequest(request,env,dataset,route,ctx):await object.fetch(request);
        if(write||response.status===101)return response;
        const result=new Response(response.body,response);
        if(art)result.headers.set('Cache-Control','no-store');
        result.headers.set('Access-Control-Allow-Origin',origin);
        result.headers.set('Vary','Origin');
        result.headers.set('X-Content-Type-Options','nosniff');
        return result;
    },
};

export class CipherDistribution extends DurableObject {
    constructor(ctx,env){
        super(ctx,env);
        this.sql=ctx.storage.sql;
        this.sql.exec('CREATE TABLE IF NOT EXISTS blobs (digest TEXT PRIMARY KEY, body BLOB NOT NULL, born INTEGER NOT NULL)');
        this.sql.exec('CREATE TABLE IF NOT EXISTS releases (digest TEXT PRIMARY KEY, revision TEXT NOT NULL, stamp INTEGER NOT NULL, files TEXT NOT NULL)');
        this.sql.exec('CREATE TABLE IF NOT EXISTS head (singleton INTEGER PRIMARY KEY, digest TEXT NOT NULL, revision TEXT NOT NULL, stamp INTEGER NOT NULL)');
        this.sql.exec('CREATE TABLE IF NOT EXISTS reaction_head (singleton INTEGER PRIMARY KEY, generation TEXT NOT NULL, sequence INTEGER NOT NULL, anchor TEXT NOT NULL, digest TEXT NOT NULL, checkpoint BLOB NOT NULL, delta BLOB)');
        this.sql.exec('CREATE TABLE IF NOT EXISTS paths (name TEXT PRIMARY KEY, digest TEXT NOT NULL)');
    }
    one(query,...args){return this.sql.exec(query,...args).toArray()[0];}
    capacity(){
        const storageBytes=this.sql.databaseSize;
        const maxBytes=Number(this.env.MAX_BYTES);
        const warningBytes=Math.floor(maxBytes*0.7);
        return {storageBytes,maxBytes,warningBytes,storageWarning:storageBytes>=warningBytes};
    }
    head(){return this.one('SELECT digest,revision,stamp FROM head WHERE singleton=1');}
    reactionHead(){return this.one('SELECT generation,sequence,anchor,digest FROM reaction_head WHERE singleton=1');}
    artReady(key){
        if(!digestRE.test(key)||this.env.ART_MODE==='off')return;
        const packet=JSON.stringify({type:'art-ready',key});
        for(const socket of this.ctx.getWebSockets())try{socket.send(packet);}catch{}
    }
    async artHint(serial,hash){
        const previous=await this.ctx.storage.get('artHint');
        if(previous&&previous.serial>=serial)return;
        const hint={type:'art',serial,hash};
        await this.ctx.storage.put('artHint',hint);
        for(const socket of this.ctx.getWebSockets())try{socket.send(JSON.stringify(hint));}catch{}
    }
    sendReactions(socket,head){
        socket.send(JSON.stringify({type:'reactions',generation:head.generation,sequence:head.sequence}));
    }
    async publishReactions(request){
        const raw=await readBounded(request,cap);
        if(!raw)return fail(413,'reaction bound');
        let generation,sequence,anchor,checkpoint,delta;
        try{
            const value=JSON.parse(new TextDecoder().decode(raw));
            ({generation,sequence,anchor}=value);
            if(typeof generation!=='string'||!datasetRE.test(generation)||!Number.isSafeInteger(sequence)||sequence<1||
                typeof anchor!=='string'||!digestRE.test(anchor))return fail(400,'reaction scope');
            const packet=(value,base)=>{
                if(typeof value!=='string'||value.length>Math.ceil(reactionCap/3)*4)throw Error();
                const bytes=Uint8Array.from(atob(value),char=>char.charCodeAt(0));
                if(!bytes.length||bytes.length>reactionCap)throw Error();
                const decoded=JSON.parse(new TextDecoder().decode(bytes));
                if(!Array.isArray(decoded)||decoded.length!==6||decoded[0]!==1||decoded[1]!==sequence||decoded[2]!==base)
                    throw Error();
                return bytes;
            };
            checkpoint=packet(value.checkpoint,0);
            delta=value.delta===null?null:packet(value.delta,sequence-1);
            if(sequence===1&&delta)throw Error();
        }catch{return fail(400,'reaction packet');}
        const [checkpointHash,deltaHash]=await Promise.all([sha(checkpoint),delta?sha(delta):null]);
        const digest=await sha(encoder.encode(JSON.stringify([checkpointHash,deltaHash])));
        const outcome=this.ctx.storage.transactionSync(()=>{
            const prior=this.reactionHead();
            if(prior?.generation===generation&&prior.sequence===sequence)
                return prior.digest===digest?{ready:true}:{code:409};
            const main=this.head();
            if(!main||main.digest!==anchor)return {code:409};
            if(prior&&(prior.generation===generation?prior.sequence>=sequence:BigInt(prior.anchor)>=BigInt(main.revision)))
                return {code:409};
            const retained=this.one('SELECT length(checkpoint)+coalesce(length(delta),0) AS size FROM reaction_head WHERE singleton=1')?.size??0;
            if(this.sql.databaseSize+Math.max(0,checkpoint.byteLength+(delta?.byteLength??0)-retained)>Number(this.env.MAX_BYTES))
                return {code:507};
            this.sql.exec('INSERT OR REPLACE INTO reaction_head VALUES (1,?,?,?,?,?,?)',
                generation,sequence,main.revision,digest,checkpoint,delta);
            return {ready:true,changed:true};
        });
        if(!outcome.ready)return fail(outcome.code,'reaction commit');
        if(outcome.changed)for(const socket of this.ctx.getWebSockets())try{this.sendReactions(socket,{generation,sequence});}catch{}
        return Response.json({generation,sequence,digest});
    }
    async fetch(request){
        const route=new URL(request.url).pathname.split('/').slice(2).join('/');
        if(route==='versions'){
            if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')return fail(426,'upgrade');
            if(this.ctx.getWebSockets().length>=600)return fail(503,'connections');
            const {0:client,1:server}=new WebSocketPair();
            this.ctx.acceptWebSocket(server);
            const latest=this.head();
            if(latest)server.send(JSON.stringify({revision:latest.revision,digest:latest.digest}));
            const reactions=this.reactionHead();
            if(reactions)this.sendReactions(server,reactions);
            if(this.env.ART&&this.env.ART_MODE!=='off'){
                const hint=await this.ctx.storage.get('artHint');
                if(hint)server.send(JSON.stringify(hint));
            }
            return new Response(null,{status:101,webSocket:client});
        }
        if(route==='ingest/reactions'&&request.method==='POST')return this.publishReactions(request);
        const reactions=reactionRead.exec(route);
        if(reactions){
            const prior=Number(reactions[1]);
            const item=this.one('SELECT sequence, CASE WHEN sequence=?+1 THEN coalesce(delta,checkpoint) ELSE checkpoint END AS body FROM reaction_head WHERE singleton=1',Number.isFinite(prior)?prior:0);
            if(!item)return fail(404,'missing reactions');
            if(prior===item.sequence)return new Response(null,{status:204});
            return new Response(item.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store'}});
        }
        const batch=batchRE.exec(route);
        if(batch){
            const hashes=batch[2].split('-');
            if(new Set(hashes).size!==hashes.length)return fail(400,'duplicate block');
            const release=this.one('SELECT files FROM releases WHERE digest=?',batch[1]);
            if(!release)return fail(404,'unknown release');
            const permitted=new Set(JSON.parse(release.files).map(row=>row[0]));
            if(!hashes.every(hash=>permitted.has('blocks/'+hash)))return fail(404,'unlisted block');
            const lengths=hashes.map(hash=>this.one('SELECT length(body) AS bytes FROM blobs WHERE digest=?',hash)?.bytes);
            if(lengths.some(length=>!length))return fail(404,'missing block');
            const total=lengths.reduce((sum,length)=>sum+length,0);
            if(total>1024*1024)return fail(413,'batch budget');
            const body=new Uint8Array(total);
            let offset=0;
            for(const hash of hashes){
                const {body:block}=this.one('SELECT body FROM blobs WHERE digest=?',hash);
                body.set(new Uint8Array(block),offset);
                offset+=block.byteLength;
            }
            return new Response(body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store'}});
        }
        if(route.startsWith('data/')){
            const file=route.slice(5);
            const entry=file==='manifest.json'?this.head():this.one('SELECT digest FROM paths WHERE name=?',file);
            const item=entry&&this.one('SELECT body FROM blobs WHERE digest=?',entry.digest);
            if(!item)return fail(404,'missing');
            return new Response(item.body,{headers:{'Content-Type':'application/octet-stream',
                'Cache-Control':file==='manifest.json'?'no-store':'public, max-age=86400',
                'ETag':'"'+entry.digest+'"'}});
        }
        if(route.startsWith('ingest/blob/')&&request.method==='PUT'){
            const digest=route.slice(12);
            if(!digestRE.test(digest))return fail(400,'digest');
            if(this.one('SELECT 1 AS present FROM blobs WHERE digest=?',digest))return new Response(null,{status:204});
            const bytes=await readBounded(request,cap);
            if(!bytes)return fail(413,'blob bound');
            if(await sha(bytes)!==digest)return fail(422,'blob digest');
            if(this.sql.databaseSize+bytes.byteLength>Number(this.env.MAX_BYTES))return fail(507,'storage budget');
            this.sql.exec('INSERT OR IGNORE INTO blobs VALUES (?,?,?)',digest,bytes,Date.now());
            return new Response(null,{status:204});
        }
        if(route==='ingest/status'&&request.method==='POST'){
            return Response.json({head:this.head()??null,connections:this.ctx.getWebSockets().length,...this.capacity()});
        }
        if(route==='ingest/gc'&&request.method==='POST'){
            const threshold=Date.now()-48*3600000;
            const before=this.capacity().storageBytes;
            const removed=this.ctx.storage.transactionSync(()=>{
                const releases=this.sql.exec('DELETE FROM releases WHERE stamp<? AND digest NOT IN (SELECT digest FROM releases ORDER BY stamp DESC LIMIT 2)',threshold).rowsWritten;
                const paths=this.sql.exec('DELETE FROM paths WHERE name NOT IN (SELECT json_extract(item.value,\'$[0]\') FROM releases r, json_each(r.files) item)').rowsWritten;
                const blobs=this.sql.exec('DELETE FROM blobs WHERE born<? AND digest NOT IN (SELECT digest FROM releases UNION SELECT digest FROM paths)',threshold).rowsWritten;
                return {releases,paths,blobs};
            });
            return Response.json({before,removed,...this.capacity()});
        }
        if((route!=='ingest/commit'&&route!=='ingest/missing')||request.method!=='POST')return fail(404,'route');
        const bytes=await readBounded(request,controlCap);
        if(!bytes)return fail(413,'control bound');
        let plan;
        try{plan=JSON.parse(new TextDecoder().decode(bytes));}catch{return fail(400,'JSON');}
        if(!validPlan(plan))return fail(400,'plan');
        const list=[...new Set([plan.digest,...plan.files.map(row=>row[1])])];
        const missing=()=>list.filter(digest=>!this.one('SELECT 1 AS present FROM blobs WHERE digest=?',digest));
        if(route==='ingest/missing')return Response.json({missing:missing()});
        const outcome=this.ctx.storage.transactionSync(()=>{
            const previous=this.head();
            if(previous?.digest===plan.digest)return previous.revision===plan.revision?{ready:true}:{error:'revision mismatch',code:409};
            if(previous&&BigInt(plan.revision)<=BigInt(previous.revision))return {error:'nonmonotonic',code:409};
            if(previous&&Date.now()-previous.stamp<Number(this.env.MIN_COMMIT_MS))return {error:'rate',code:429};
            if(missing().length)return {error:'missing dependencies',code:409};
            const newPaths=[];
            for(const [path,digest] of plan.files){
                const existing=this.one('SELECT digest FROM paths WHERE name=?',path);
                if(existing&&existing.digest!==digest)return {error:'immutable path',code:409};
                if(!existing)newPaths.push([path,digest]);
            }
            const prior=previous?this.one('SELECT files FROM releases WHERE digest=?',previous.digest):null;
            const old=new Map(prior?JSON.parse(prior.files):[]);
            const changed=plan.files.filter(([path,digest])=>old.get(path)!==digest);
            const stamp=Date.now();
            for(const [path,digest] of newPaths)this.sql.exec('INSERT INTO paths VALUES (?,?)',path,digest);
            this.sql.exec('INSERT INTO releases VALUES (?,?,?,?)',plan.digest,plan.revision,stamp,JSON.stringify(plan.files));
            this.sql.exec('INSERT OR REPLACE INTO head VALUES (1,?,?,?)',plan.digest,plan.revision,stamp);
            return {ready:true,broadcast:true,changed};
        });
        if(!outcome.ready)return fail(outcome.code,outcome.error);
        if(outcome.broadcast){
            const sockets=this.ctx.getWebSockets();
            if(sockets.length){
                const candidates=[['manifest.json',plan.digest],...outcome.changed];
                let budget=0;
                const packet={revision:plan.revision,digest:plan.digest};
                if(candidates.every(([,digest])=>{
                    budget+=this.one('SELECT length(body) AS bytes FROM blobs WHERE digest=?',digest).bytes;
                    return budget<=streamingCap;
                })){
                    packet.files=candidates.map(([path,digest])=>
                        [path,base64(this.one('SELECT body FROM blobs WHERE digest=?',digest).body)]);
                }
                const message=JSON.stringify(packet);
                for(const socket of sockets)try{socket.send(message);}catch{}
            }
        }
        return Response.json({revision:plan.revision,digest:plan.digest});
    }
    webSocketMessage(socket){socket.close(1008,'Read only');}
    webSocketClose(socket,code){try{socket.close(code===1006?1000:code);}catch{}}
}
