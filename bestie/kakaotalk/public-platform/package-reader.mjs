import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {stickerAssetCode} from '../reader-v2/media-assets.mjs';

const [product, trustFile, output, frontOrigin, liveOrigin, backupBase, ...options] = process.argv.slice(2);
assert(product && trustFile && output && frontOrigin && liveOrigin && backupBase,
    'Usage: package-reader.mjs PRODUCT TRUST_JSON NEW_OUTPUT FRONT_ORIGIN LIVE_ORIGIN BACKUP_BASE [--history-attachments] [--cloud-distribution] [--root]');
function https(value) {
    const url = new URL(value);
    assert(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash);
    return url;
}
const front = https(frontOrigin), live = https(liveOrigin), backup = https(backupBase);
assert(front.origin === frontOrigin && live.origin === liveOrigin && backup.pathname.endsWith('/'));
assert.equal(new Set([front.origin, live.origin, backup.origin]).size, 3);
const pin = JSON.parse(readFileSync(trustFile, 'utf8'));
const pinKeys = ['dataset', 'digest', 'end', 'generation', 'revision', 'spki', 'transitions'];
if(Object.hasOwn(pin,'minimumProofRevision')){
    assert(typeof pin.minimumProofRevision==='string'&&/^[1-9]\d{0,19}$/.test(pin.minimumProofRevision)&&
        BigInt(pin.minimumProofRevision)>=BigInt(pin.revision));
    pinKeys.push('minimumProofRevision');
}
assert.deepEqual(Object.keys(pin).sort(), pinKeys.sort());
assert(/^[a-f0-9]{32}$/.test(pin.dataset) && /^[a-f0-9]{32}$/.test(pin.generation) &&
    /^[a-f0-9]{64}$/.test(pin.digest) && /^[a-f0-9]{182}$/.test(pin.spki));
assert([pin.revision, pin.end].every(value => typeof value === 'string' && /^\d+$/.test(value)));
assert(Array.isArray(pin.transitions) && pin.transitions.length > 0 && pin.transitions.every(step =>
    Object.keys(step).sort().join(',') === 'generation,revision' &&
    /^[a-f0-9]{32}$/.test(step.generation) && typeof step.revision === 'string' && /^\d+$/.test(step.revision)));

assert(options.every(value=>['--history-attachments','--cloud-distribution','--root','--reactions','--demand-art'].includes(value)));
const cloud=options.includes('--cloud-distribution');
const demandArt=options.includes('--demand-art');
assert(!demandArt||cloud,'Demand artwork requires the encrypted cloud transport');
const history=options.includes('--history-attachments');
const root=options.includes('--root');
const mapPath=file=>root&&file.startsWith('reader-v2/')?file.slice('reader-v2/'.length):file;
const prefix=cloud?'/'+pin.dataset:'';
const events=new URL(prefix+'/versions',live);
if(cloud)events.protocol='wss:';
const assetConfig=process.env.KAKAO_MEDIA_ASSET_CONFIG;
const mediaAssets=assetConfig?JSON.parse(readFileSync(assetConfig,'utf8')):null;
let assetOrigin='';
if(mediaAssets){
    const origin=new URL(mediaAssets.origin);
    assert(origin.protocol==='https:'&&origin.href===origin.origin+'/');
    assert(Array.isArray(mediaAssets.manifest)&&mediaAssets.manifest.length<=128*1024&&
        Array.isArray(mediaAssets.signature)&&mediaAssets.signature.length===64&&
        /^[a-f0-9]{64}$/.test(mediaAssets.expectedManifest));
    assert(Object.entries(mediaAssets.stickers??{}).every(([id,code])=>
        /^message_[a-f0-9]{64}$/.test(id)&&typeof code==='string'&&stickerAssetCode.test(code)));
    assetOrigin=' '+origin.origin;
}
const settings = 'export default ' + JSON.stringify({
    pin,...(demandArt?{demandArt:true}:{}),primary:new URL(prefix+'/data/',live).href,eventsURL:events.href,backup:backup.href,
    ...(history?{historyAttachments:true}:{}),...(options.includes('--reactions')?{reactions:true}:{}),...(mediaAssets?{mediaAssets}:{}),...(cloud?{eventsMode:'websocket'}:{}),
}) + ';\n';
const html = readFileSync(join(product, 'reader-v2/index.html'), 'utf8');
assert(html.includes('connect-src https:;'));
const fixedHTML = html.replace('connect-src https:;', "connect-src 'self' " + live.origin + ' ' + backup.origin + (cloud?' '+events.origin:'') + assetOrigin + ';');
import {replaceGallery,galleryFiles} from './reader-wallpapers.mjs';
const productionGallery=front.hostname==='yujikakaotalk.pages.dev';
const overrides=productionGallery?galleryFiles(readFileSync(join(product,'reader-v2/ui.mjs'),'utf8')):new Map();
let worker = readFileSync(join(product, 'reader-v2/sw.js'), 'utf8');
if(productionGallery)worker=replaceGallery(worker);
const versionExpression = /const VERSION='([^']+)';/;
assert(versionExpression.test(worker));
const indexAssets = ['reader-v2/reset.html','reader-v2/reset.mjs','reader-v2/reader-corgi-32.png','reader-v2/reader-corgi-180.png','reader-v2/reader-corgi-192.png','reader-v2/ui.mjs','reader-v2/appearance.mjs','reader-v2/appearance.css','reader-v2/media-reference.mjs','reader-v2/media-attachment.mjs','reader-v2/media-view.mjs','reader-v2/media-assets.mjs','reader-v2/demand-art.mjs','reader-v2/reaction-proof.mjs', 'reader-v2/deployment.mjs', 'reader-v2/controller.mjs',
    'reader-v2/adapter.mjs', 'reader-v2/history-attachment.mjs', 'reader-v2/history-loader.mjs', 'reader-v2/arrivals.mjs', 'reader-v2/reading.mjs', 'reader-v2/bookmarks.mjs',
    'reader-v2/cache.mjs', 'reader-v2/authenticity.mjs','reader-v2/release-index.mjs','reader-v2/publication-proof.mjs','reader-v2/arrival-chain.mjs', 'reader-v2/live-transport.mjs',
    'reader-v2/backgrounds/manifest.json', 'snapshot-v2/protocol.mjs'];
if(productionGallery)indexAssets.push(...[...overrides.keys()].filter(path=>path.endsWith('.webp')));
else for (let i = 1; i <= 12; i++) {
    const prefix = 'reader-v2/backgrounds/bg-' + String(i).padStart(2, '0');
    indexAssets.push(prefix + '.webp', prefix + '-thumb.webp');
}
const reviewedAuthor=process.env.KAKAO_READER_SPECIAL_AUTHOR;
const deploymentAsset='reader-v2/deployment.mjs';
const originalDeployment=readFileSync(join(product,deploymentAsset),'utf8');
let deployment=originalDeployment;
if(reviewedAuthor){
    assert(/^(?:[1-9]\d{0,19}|author_[a-f0-9]{64})$/.test(reviewedAuthor),'Invalid reviewed author ID');
    const slot='export const SPECIAL_AUTHOR_IDS=Object.freeze({});';
    assert(originalDeployment.includes(slot),'Missing author configuration slot');
    deployment=originalDeployment.replace(slot,
        'export const SPECIAL_AUTHOR_IDS=Object.freeze('+JSON.stringify({[pin.dataset]:reviewedAuthor})+');');
}
const avatarConfig=process.env.KAKAO_READER_AVATARS;
if(avatarConfig){
    const {profiles}=JSON.parse(readFileSync(avatarConfig,'utf8'));
    assert(Array.isArray(profiles)&&profiles.length===3&&new Set(profiles.map(row=>row.id)).size===3);
    const reviewed=Object.fromEntries(profiles.map(({id,file,crown})=>{
        assert(/^author_[a-f0-9]{64}$/.test(id)&&['blue','pink'].includes(crown));
        const bytes=readFileSync(file);
        assert(bytes.length<1024*1024);
        const format=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'png':'jpeg';
        assert(format==='png'||bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')));
        return [id,{image:'data:image/'+format+';base64,'+bytes.toString('base64'),crown}];
    }));
    const slot='export const REVIEWED_AVATARS = Object.freeze({});';
    assert(deployment.includes(slot));
    deployment=deployment.replace(slot,'export const REVIEWED_AVATARS = Object.freeze('+JSON.stringify(reviewed)+');');
}
const versionHash = createHash('sha256');
for (const value of [fixedHTML, settings, worker]) versionHash.update(value);
for (const file of indexAssets) versionHash.update(file===deploymentAsset?deployment:overrides.get(file)??readFileSync(join(product, file)));
versionHash.update(root?'root':'nested');
const version = versionHash.digest('hex').slice(0, 16);
mkdirSync(output, {mode: 0o700});
function put(file, bytes) {
    const path = join(output, mapPath(file));
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, bytes, {flag: 'wx'});
}
for (const file of indexAssets) {
    const path = join(output, mapPath(file));
    mkdirSync(dirname(path), {recursive: true});
    if(file===deploymentAsset)put(file,deployment);
    else if(file==='reader-v2/ui.mjs')put(file,(overrides.get(file)??readFileSync(join(product,file),'utf8')).replace("const RUNNING_VERSION='development';","const RUNNING_VERSION='"+version+"';"));
    else if(overrides.has(file))put(file,overrides.get(file));
    else copyFileSync(join(product, file), path);
}
put('reader-v2/index.html', fixedHTML.replace('src="./ui.mjs"','src="./ui.mjs?v='+version+'"'));
put('reader-v2/live-settings.mjs', settings);
put('reader-v2/reader-version.json', JSON.stringify({version})+'\n');
put('reader-v2/sw.js', worker.replace(versionExpression, (_, previous) =>
    "const VERSION='" + previous + '-' + version + "';").replace("ENTRY_SCRIPT='ui.mjs'", "ENTRY_SCRIPT='ui.mjs?v="+version+"'"));
put('_headers', `/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex
/${root?'': 'reader-v2/'}
  Cache-Control: no-cache
/${mapPath('reader-v2/index.html')}
  Cache-Control: no-cache
/${mapPath('reader-v2/reset')}
  Cache-Control: no-store
/${mapPath('reader-v2/reset.html')}
  Cache-Control: no-store
/${mapPath('reader-v2/reset.mjs')}
  Cache-Control: no-store
/${mapPath('reader-v2/reader-version.json')}
  Cache-Control: no-store
/${mapPath('reader-v2/ui.mjs')}
  Cache-Control: no-cache
/${mapPath('reader-v2/sw.js')}
  Cache-Control: no-cache
/${mapPath('reader-v2/live-settings.mjs')}
  Cache-Control: no-cache
`);
console.log(JSON.stringify({built:true,assetCount:indexAssets.length+5,version}));
