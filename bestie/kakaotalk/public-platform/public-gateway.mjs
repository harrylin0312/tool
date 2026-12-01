import {createServer} from 'node:http';
import {request} from 'node:https';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const [state, upstreamPort, readerOrigin, port] = process.argv.slice(2);
const validPort = value => /^\d{1,5}$/.test(value) && +value > 0 && +value <= 65535;
assert(state?.startsWith('/') && validPort(upstreamPort) && validPort(port) && port !== upstreamPort);
const reader = new URL(readerOrigin);
assert(reader.protocol === 'https:' && reader.origin === readerOrigin);
const access = readFileSync(join(state, 'access.key'), 'utf8').trim();
assert(/^[a-f0-9]{64}$/.test(access));
const authorization = 'Basic ' + Buffer.from('reader:' + access).toString('base64');
const ca = readFileSync(join(state, 'tls.crt'));
const routes = /^\/(?:versions|data\/(?:manifest\.json|blocks\/[a-f0-9]{64}|history-attachments\/[a-f0-9]{64}\.json|(?:events|signatures)\/[a-f0-9]{64}\.bin))$/;

const server = createServer((incoming, outgoing) => {
    if (incoming.headers.origin !== readerOrigin || incoming.headers.authorization || incoming.headers.cookie) {
        outgoing.writeHead(403, {Vary: 'Origin'}).end();
        return;
    }
    const headers = {
        'Access-Control-Allow-Origin': readerOrigin,
        'Vary': 'Origin',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
    };
    if (incoming.method !== 'GET') {
        outgoing.writeHead(405, {...headers, Allow: 'GET'}).end();
        return;
    }
    if (!routes.test(incoming.url) || incoming.url.includes('\n')) {
        outgoing.writeHead(404, headers).end();
        return;
    }
    const sse = incoming.url === '/versions';
    const upstream = request({
        hostname: '127.0.0.1', servername: 'localhost', port: +upstreamPort, ca,
        path: '/reader-v2' + incoming.url, headers: {Authorization: authorization},
    }, response => {
        if (response.statusCode !== 200) {
            response.resume();
            outgoing.writeHead(response.statusCode === 404 ? 404 : 503, headers).end();
            return;
        }
        const type = sse ? 'text/event-stream' : 'application/octet-stream';
        if (response.headers['content-type'] !== type) {
            response.destroy();
            outgoing.writeHead(502, headers).end();
            return;
        }
        outgoing.writeHead(200, {...headers, 'Content-Type': type, ...(sse && {'X-Accel-Buffering': 'no'})});
        outgoing.flushHeaders();
        response.on('error', () => outgoing.destroy());
        response.pipe(outgoing);
    });
    upstream.setTimeout(sse ? 45000 : 15000, () => upstream.destroy());
    upstream.on('error', () => {
        if (outgoing.headersSent) outgoing.destroy();
        else outgoing.writeHead(502, headers).end();
    });
    outgoing.on('close', () => upstream.destroy());
    upstream.end();
});

server.listen(+port, '127.0.0.1');
