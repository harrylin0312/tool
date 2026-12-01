import { createServer as http } from 'node:http';
import { createServer as https } from 'node:https';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [root, selector, allowedOrigin, port, cert, key] = process.argv.slice(2);
assert(root&&selector&&allowedOrigin&&/^\d+$/.test(port));
assert.equal(new URL(allowedOrigin).origin,allowedOrigin);
const clients=new Set();
const current=()=>{try{return readFileSync(selector,'utf8').trim()}catch{return ''}};
const available=version=>version==='2'||version==='3';
let observed=current(), heartbeat=Date.now();
function respond(req,res){
    if(req.headers.origin!==allowedOrigin||req.headers.authorization||req.headers.cookie){
        res.writeHead(403).end();return;
    }
    res.setHeader('Access-Control-Allow-Origin',allowedOrigin);
    res.setHeader('Vary','Origin');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    if(req.method!=='GET'){res.writeHead(405).end();return;}
    const route=req.url;
    if(route!=='/versions'&&!/^\/data\/(?:manifest\.json|blocks\/[a-f0-9]{64}|history-attachments\/[a-f0-9]{64}\.json|(?:events|signatures)\/[a-f0-9]{64}\.bin)$/.test(route)){
        res.writeHead(404).end();return;
    }
    if(!available(observed)){res.writeHead(503).end();return;}
    if(route==='/versions'){
        if(clients.size>=16){res.writeHead(503).end();return;}
        res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
        res.write('retry: 1000\ndata: ready\n\n');
        clients.add(res);
        res.on('close',()=>clients.delete(res));
        return;
    }
    try{
        const contents=readFileSync(join(root,observed,route.slice('/data/'.length)));
        res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(contents);
    }catch{
        res.writeHead(404).end();
    }
}
const server=cert&&key?https({cert:readFileSync(cert),key:readFileSync(key)},respond):http(respond);
const watch=setInterval(()=>{
    const next=current();
    if(next!==observed){
        observed=next;
        for(const res of clients){
            if(!available(next))res.end();
            else if(!res.write('data: update\n\n'))res.destroy();
        }
    }
    if(Date.now()-heartbeat>=15000){
        heartbeat=Date.now();
        for(const res of clients)if(!res.write(': heartbeat\n\n'))res.destroy();
    }
},250);
function stop(){
    clearInterval(watch);
    for(const res of clients)res.end();
    server.close();
    server.closeAllConnections();
}
process.on('SIGINT',stop);
process.on('SIGTERM',stop);
server.listen(Number(port),'127.0.0.1',()=>console.log(JSON.stringify({fixtureListening:true,port:server.address().port})));
