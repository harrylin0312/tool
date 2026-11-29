const utf8 = new TextEncoder();
export const encode = value => utf8.encode(JSON.stringify(value));
export const decode = bytes => JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
export const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
export const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha = async bytes => hex(await crypto.subtle.digest('SHA-256', bytes));
const unhex = (value, size) => {
  check(typeof value === 'string' && value.length === size * 2 && /^[a-f0-9]+$/.test(value), 'Invalid hexadecimal value');
  return Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
};
const b64 = bytes => {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
};
const unb64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
export function check(ok, message) { if (!ok) throw new Error(message); }
export const decimal = value => {
  check(typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value), 'Invalid decimal watermark');
  return BigInt(value);
};
const MAX_BLOCK = 2 ** 20;
const MAX_BATCH = 256 * MAX_BLOCK;
export const MAX_MANIFEST = 16 * MAX_BLOCK;
const token = value => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const hkdf = root => crypto.subtle.importKey('raw', unhex(root, 32), 'HKDF', false, ['deriveKey']);
function derive(root, salt, domain, algorithm, usages) {
  return crypto.subtle.deriveKey({name: 'HKDF', hash: 'SHA-256', salt,
    info: utf8.encode('kakao-reader-p3/v1/' + domain)}, root, algorithm, false, usages);
}
const manifestKey = (key, dataset) => derive(key, unhex(dataset, 16), 'manifest',
  {name: 'HMAC', hash: 'SHA-256', length: 256}, ['sign', 'verify']);
export async function sealManifest(manifest, secret) {
  const body = encode(manifest);
  const key = await manifestKey(await hkdf(secret), manifest.dataset);
  const mac = await crypto.subtle.sign('HMAC', key, body);
  return encode({body: b64(body), mac: hex(mac)});
}
export async function openManifest(bytes, secret, dataset) {
  check(bytes.length <= MAX_MANIFEST, 'Manifest too large');
  const envelope = decode(bytes);
  const body = unb64(envelope.body);
  const key = await manifestKey(await hkdf(secret), dataset);
  check(await crypto.subtle.verify('HMAC', key, unhex(envelope.mac, 32), body), 'Manifest authentication failed');
  const manifest = decode(body);
  validate(manifest, dataset);
  return manifest;
}

function validate(m, dataset) {
  check(m.protocol === 1 && m.dataset === dataset && token(m.generation) &&
    Number.isFinite(Date.parse(m.publishedAt)), 'Invalid release identity');
  const revision = decimal(m.revision);
  check(revision > 0n && Array.isArray(m.transitions) && m.transitions.length > 0, 'Invalid release revision');
  let last = 0n;
  const generations = new Set();
  for (const step of m.transitions) {
    const at = decimal(step.revision);
    check(at > last && at <= revision && token(step.generation) && !generations.has(step.generation),
      'Invalid generation transition');
    if (!last) check(at === 1n, 'Missing dataset origin');
    generations.add(step.generation);
    last = at;
  }
  check(m.transitions.at(-1).generation === m.generation, 'Invalid generation ancestry');
  check(Array.isArray(m.deltas) && m.deltas.length <= 1024, 'Invalid delta chain');
  let end = '0';
  const segments = new Set();
  const blocks = new Set();
  for (const [i, segment] of [m.checkpoint, ...m.deltas].entries()) {
    check(token(segment.id) && !segments.has(segment.id) && segment.generation === m.generation &&
      segment.kind === (i === 0 ? 'checkpoint' : 'delta') && segment.start === end, 'Invalid segment chain');
    segments.add(segment.id);
    const upper = decimal(segment.end);
    check(upper >= decimal(end) && (!i || upper > decimal(end)), 'Invalid segment range');
    end = segment.end;
    check(Array.isArray(segment.blocks) && segment.blocks.length > 0 && segment.blocks.length <= 1024, 'Invalid block count');
    let size = 0;
    for (const b of segment.blocks) {
      check(hash(b.hash) && !blocks.has(b.hash) && Number.isSafeInteger(b.bytes) && b.bytes >= 60 &&
        b.bytes <= MAX_BLOCK + 4096 && Number.isSafeInteger(b.raw) && b.raw > 0 && b.raw <= MAX_BLOCK, 'Invalid block descriptor');
      blocks.add(b.hash);
      size += b.raw;
    }
    check(size <= MAX_BATCH, 'Segment too large');
  }
  check(end === m.end, 'Manifest watermark mismatch');
}

// Compare against a trusted manifest and its authenticated envelope digest.
export function freshness(previous, next, previousDigest, nextDigest) {
  if (!previous) return;
  check(next.dataset === previous.dataset, 'Dataset changed');
  check(decimal(next.revision) >= decimal(previous.revision), 'Stale release');
  if (next.revision === previous.revision) {
    check(previousDigest === nextDigest, 'Release history diverged');
    return;
  }
  const ancestry = next.transitions;
  check(previous.transitions.every((step, i) => step.revision === ancestry[i]?.revision &&
    step.generation === ancestry[i]?.generation), 'Generation history diverged');
  if (next.generation === previous.generation) {
    check(decimal(next.end) > decimal(previous.end), 'Stale watermark');
  } else {
    check(ancestry.length > previous.transitions.length &&
      decimal(ancestry[previous.transitions.length].revision) > decimal(previous.revision), 'Unproven generation transition');
  }
}

async function transform(bytes, stream, max) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.length;
      check(length <= max, 'Compression size limit exceeded');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

const aad = (dataset, s, index, count, raw) =>
  encode([1, dataset, s.id, s.kind, s.generation, s.start, s.end, index, count, raw, 'gzip']);
const blockKey = (key, dataset, salt) => derive(key, salt, 'block/' + dataset, {name: 'AES-GCM', length: 256}, ['encrypt', 'decrypt']);

export async function encryptSegment(batch, dataset, secret, blockSize, store) {
  const s = {id: random(16), kind: batch.mode === 'snapshot' ? 'checkpoint' : 'delta',
    generation: batch.generation, start: batch.mode === 'snapshot' ? '0' : batch.start, end: batch.end, blocks: []};
  const bytes = encode(batch);
  check(Number.isSafeInteger(blockSize) && blockSize >= 2 ** 18 && blockSize <= MAX_BLOCK &&
    bytes.length <= MAX_BATCH, 'Invalid block size or batch too large');
  const key = await hkdf(secret);
  const count = Math.ceil(bytes.length / blockSize);
  for (let i = 0; i < count; i++) {
    const raw = bytes.subarray(i * blockSize, (i + 1) * blockSize);
    const compressed = await transform(raw, new CompressionStream('gzip'), MAX_BLOCK + 4000);
    // New random subkey salt and nonce for each encryption, including retries.
    const header = crypto.getRandomValues(new Uint8Array(44));
    const cipher = await crypto.subtle.encrypt({name: 'AES-GCM', iv: header.subarray(32),
      additionalData: aad(dataset, s, i, count, raw.length)}, await blockKey(key, dataset, header.subarray(0, 32)), compressed);
    const block = new Uint8Array(header.length + cipher.byteLength);
    block.set(header);
    block.set(new Uint8Array(cipher), header.length);
    const id = await sha(block);
    await store(id, block);
    s.blocks.push({hash: id, bytes: block.length, raw: raw.length});
  }
  return s;
}

async function decryptSegment(segment, dataset, key, read) {
  const bytes = new Uint8Array(segment.blocks.reduce((sum, b) => sum + b.raw, 0));
  let offset = 0;
  for (const [i, b] of segment.blocks.entries()) {
    const block = await read(b.hash, b.bytes);
    check(block.length === b.bytes && await sha(block) === b.hash, 'Block integrity check failed');
    const compressed = await crypto.subtle.decrypt({name: 'AES-GCM', iv: block.subarray(32, 44),
      additionalData: aad(dataset, segment, i, segment.blocks.length, b.raw)},
    await blockKey(key, dataset, block.subarray(0, 32)), block.subarray(44));
    const raw = await transform(compressed, new DecompressionStream('gzip'), b.raw);
    check(raw.length === b.raw, 'Block decompression length mismatch');
    bytes.set(raw, offset);
    offset += raw.length;
  }
  const batch = decode(bytes);
  check(batch.generation === segment.generation && batch.end === segment.end &&
    (segment.kind === 'checkpoint' ? batch.mode === 'snapshot' : batch.mode === 'delta' && batch.start === segment.start),
  'Batch identity mismatch');
  return batch;
}

export function applyBatch(view, batch) {
  check(batch.schema_version === '2' && typeof batch.replace_legacy_and_mappings === 'boolean' &&
    Array.isArray(batch.records), 'Unsupported P2 projection');
  decimal(batch.end);
  if (batch.mode === 'snapshot') {
    check(batch.replace_legacy_and_mappings, 'Incomplete checkpoint');
    view = {generation: batch.generation, event_seq: batch.end, event_schema_version: '2',
      bundles: new Map(), legacy: [], legacy_assertions: []};
  } else {
    check(batch.mode === 'delta' && view?.generation === batch.generation && view.event_seq === batch.start &&
      decimal(batch.end) >= decimal(batch.start), 'Batch is not contiguous');
    view = {...view, event_seq: batch.end, bundles: new Map(view.bundles)};
  }
  if (batch.replace_legacy_and_mappings) {
    view.legacy = [];
    view.legacy_assertions = [];
  }
  const seen = new Set();
  for (const {section, value} of batch.records) {
    if (section === 'object') {
      const id = value.object.id;
      check(typeof id === 'string' && !seen.has(id) && Array.isArray(value.translations), 'Invalid object record');
      seen.add(id);
      view.bundles.set(id, value);
    } else {
      check(batch.replace_legacy_and_mappings && (section === 'legacy' || section === 'mapping'), 'Unexpected projection record');
      view[section === 'legacy' ? 'legacy' : 'legacy_assertions'].push(value);
    }
  }
  return view;
}

export function projection(view) {
  const bundles = [...view.bundles.values()];
  return {generation: view.generation, event_seq: view.event_seq, event_schema_version: view.event_schema_version,
    objects: bundles.map(b => b.object),
    replies: bundles.flatMap(b => b.reply ? [b.reply] : []),
    thread_members: bundles.flatMap(b => b.thread_member ? [b.thread_member] : []),
    translations: bundles.flatMap(b => b.translations),
    legacy: view.legacy, legacy_assertions: view.legacy_assertions};
}

export async function consume(bytes, secret, dataset, read, previous = null) {
  const manifest = await openManifest(bytes, secret, dataset);
  const digest = await sha(bytes);
  freshness(previous?.manifest, manifest, previous?.digest, digest);
  if (previous?.digest === digest) return previous;
  const key = await hkdf(secret);
  const segments = [manifest.checkpoint, ...manifest.deltas];
  const prior = previous && [previous.manifest.checkpoint, ...previous.manifest.deltas];
  const reuse = prior && previous.manifest.generation === manifest.generation &&
    prior.length <= segments.length && prior.every((s, i) => JSON.stringify(s) === JSON.stringify(segments[i]));
  let view = reuse ? previous.view : null;
  for (const segment of segments.slice(reuse ? prior.length : 0)) {
    view = applyBatch(view, await decryptSegment(segment, dataset, key, read));
  }
  return {manifest, digest, view};
}
