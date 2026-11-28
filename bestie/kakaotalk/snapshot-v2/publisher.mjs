import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, closeSync, fsyncSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {applyBatch, check, consume, decimal, encode, encryptSegment, freshness, projection, random, openManifest, sealManifest, MAX_MANIFEST} from './protocol.mjs';
import {decide, settings} from './policy.mjs';

function syncDirectory(path) {
  const fd = openSync(path, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export function atomic(path, name, bytes, {exclusive = false, mode = 0o600} = {}) {
  const temporary = join(path, '.tmp-' + random(16));
  const target = join(path, name);
  const fd = openSync(temporary, 'wx', mode);
  try {
    try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
    if (exclusive) linkSync(temporary, target);
    else renameSync(temporary, target);
    syncDirectory(path);
  } finally {
    rmSync(temporary, {force: true});
  }
}

function readFile(path, limit, optional = false) {
  try {
    check(statSync(path).size <= limit, 'File exceeds protocol limit');
    const bytes = readFileSync(path);
    check(bytes.length <= limit, 'File exceeds protocol limit');
    return bytes;
  } catch (err) {
    if (optional && err.code === 'ENOENT') return null;
    throw err;
  }
}

export function destination(path) {
  const blocks = join(path, 'blocks');
  return {
    readHead: () => readFile(join(path, 'manifest.json'), MAX_MANIFEST, true),
    readBlock: (hash, size) => readFile(join(blocks, hash), size),
    putBlock: (hash, bytes) => {
      try { atomic(blocks, hash, bytes, {exclusive: true, mode: 0o644}); }
      catch (err) {
        if (err.code !== 'EEXIST') throw err;
        check(readFile(join(blocks, hash), bytes.length).equals(Buffer.from(bytes)), 'Immutable block conflict');
      }
    },
    commit: (bytes, config, generation, head) => guardedCommit(path, bytes, config, generation, head),
    confirm: (config, generation, head) => guardedCommit(path, null, config, generation, head),
  };
}

export function initialize(work, dest, repo, witness, policy) {
  const config = {dataset: random(16), dest, repo, witness, policy: settings(policy)};
  // A new destination is mandatory. It cannot be a current Pages output directory.
  mkdirSync(dest, {mode: 0o700});
  mkdirSync(join(dest, 'blocks'), {mode: 0o755});
  mkdirSync(work, {mode: 0o700});
  atomic(work, 'config.json', encode(config), {exclusive: true});
  return {dataset: config.dataset};
}

const adapter = fileURLToPath(new URL('./p2.py', import.meta.url));

export function readSource(config, generation, after) {
  try {
    return JSON.parse(execFileSync('python3', [adapter, 'read', config.repo, config.witness || '', generation, after],
      {encoding: 'utf8', maxBuffer: 512 * 1048576, stdio: ['ignore', 'pipe', 'pipe']}));
  } catch {
    throw new Error('Could not read a stable P2 projection. Check the Repository and retry.');
  }
}

function guardedCommit(path, bytes, config, generation, head) {
  const expected = head === null ? '-' : createHash('sha256').update(head).digest('hex');
  // Keep the CLI locks alive in the process owning the rename, even if Node exits.
  const locks = process.env.KAKAO_P3_LOCK_FDS?.split(',').map(Number) ?? [];
  try {
    execFileSync('python3', [adapter, 'commit', config.repo, config.witness || '', generation,
      join(path, 'manifest.json'), expected], {input: bytes ?? '', stdio: ['pipe', 'pipe', 'pipe', ...locks]});
  } catch {
    throw new Error('Could not complete the guarded Manifest operation. Check P2 generation, witness and destination, then retry.');
  }
}

function sameProjection(actual, expected) {
  for (const key of Object.keys(expected)) {
    const a = actual[key], b = expected[key];
    if (Array.isArray(b)) {
      check(Array.isArray(a), 'Missing projection section');
      const keyOf = row => JSON.stringify([row.id, row.child, row.message, row.locale, row.source_ref,
        row.legacy_id, row.object_id]);
      const sorted = rows => rows.map(row => [keyOf(row), row]).sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0);
      check(isDeepStrictEqual(sorted(a), sorted(b)), 'Rebuilt projection differs from P2 snapshot');
    } else {
      check(a === b, 'Rebuilt projection watermark differs from P2 snapshot');
    }
  }
}

const manifestFile = (work, name) => readFile(join(work, name), MAX_MANIFEST, true);
const matches = (a, b) => a === b || (a !== null && b !== null && a.equals(b));
const materialize = (dest, bytes, secret, config) => consume(bytes, secret, config.dataset, dest.readBlock);
const statusFields = state => state ? {generation: state.generation, revision: state.revision, end: state.end,
  publishedAt: state.publishedAt} : null;

// CLI operations enter under the private workspace's process lock.
export async function run(work, config, secret, {command, trigger = 'auto', draft = false,
  now = Date.now(), source = readSource, dest = destination(config.dest)} = {}) {
  const cfg = settings(config.policy);
  const last = manifestFile(work, 'verified.json');
  const pending = manifestFile(work, 'pending.json');
  const head = dest.readHead();
  check(matches(head, last) || (pending && matches(head, pending)), 'Destination changed outside this publisher');
  let old = last ? await materialize(dest, last, secret, config) : null;
  if (command === 'verify' || command === 'rebuild') {
    check(head, 'Destination has no release');
    const result = await materialize(dest, head, secret, config);
    if (old) freshness(old.manifest, result.manifest, old.digest, result.digest);
    return command === 'verify' ? statusFields(result.manifest) : projection(result.view);
  }
  const writable = !draft && ['publish', 'checkpoint', 'delta'].includes(command);
  const readCurrent = () => source(config, old?.manifest.generation ?? 'bootstrap', old?.manifest.end ?? '0');
  let {batch, snapshot} = await readCurrent();
  if (pending) {
    const candidate = await openManifest(pending, secret, config.dataset);
    const exposed = matches(head, pending);
    const obsolete = candidate.generation !== batch.generation;
    if (!writable) return {last: statusFields(old?.manifest), pending: true, due: true,
      reason: obsolete ? 'generation-recovery' : 'interrupted-publication'};
    if (!obsolete) return finish(work, config, secret, dest, pending, old, head);
    try {
      if (exposed) {
        // Record an already visible revision without changing the public head.
        await finish(work, config, secret, dest, pending, old, head, {acknowledge: true});
        old = await materialize(dest, pending, secret, config);
      } else {
        check(matches(dest.readHead(), head), 'Destination changed during recovery');
        clearPending(work);
      }
      ({batch, snapshot} = await readCurrent());
      return await publishBatch(work, config, secret, {command, trigger, now, source, dest,
        old, head, batch, snapshot, writable, cfg, recovering: true});
    } catch (error) {
      throw new Error('Generation recovery incomplete. Retry publication. ' + error.message);
    }
  }
  return publishBatch(work, config, secret, {command, trigger, now, source, dest,
    old, head, batch, snapshot, writable, cfg, recovering: false});
}

async function publishBatch(work, config, secret, {command, trigger, now, source, dest,
  old, head, batch, snapshot, writable, cfg, recovering}) {
  const previous = old?.manifest;
  const generationChanged = Boolean(previous && previous.generation !== batch.generation);
  const changed = !previous || batch.generation !== previous.generation || batch.end !== previous.end;
  if (previous && batch.generation === previous.generation) {
    check(decimal(batch.end) >= decimal(previous.end), 'P2 watermark regressed');
    if (!changed) sameProjection(projection(old.view), snapshot);
  }
  const newMessages = changed ? batch.records.filter(row => row.section === 'object' && row.value.object.kind === 'message' &&
    !old?.view.bundles.has(row.value.object.id)).length : 0;
  const decision = generationChanged || recovering ? {due: true, reason: 'generation-recovery'} :
    decide({changed, newMessages, previousAt: previous?.publishedAt, now, trigger}, cfg);
  if (command === 'status') return {last: statusFields(previous), pending: changed, newMessages, ...decision};
  if (!decision.due) return {...decision, last: statusFields(previous), pending: changed};
  const deltaBytes = previous?.deltas.flatMap(s => s.blocks).reduce((n, b) => n + b.bytes, 0) ?? 0;
  let checkpoint = command === 'checkpoint' || batch.mode === 'snapshot' ||
    previous.deltas.length >= cfg.maxDeltas;
  const staged = new Map();
  const store = (id, bytes) => staged.set(id, bytes);
  let segment;
  if (!checkpoint) {
    segment = await encryptSegment(batch, config.dataset, secret, cfg.blockBytes, store);
    checkpoint = deltaBytes + segment.blocks.reduce((n, b) => n + b.bytes, 0) >= cfg.maxDeltaBytes;
  }
  if (checkpoint && command === 'delta' && !generationChanged && !recovering) throw new Error('A checkpoint is required by the current state or policy');
  if (checkpoint) {
    staged.clear();
    if (batch.mode !== 'snapshot') ({batch, snapshot} = await source(config, 'bootstrap', '0'));
    check(batch.mode === 'snapshot', 'P2 did not supply a complete checkpoint');
    if (previous?.generation === batch.generation) {
      check(decimal(batch.end) >= decimal(previous.end), 'P2 watermark regressed during checkpoint');
    }
    sameProjection(projection(applyBatch(null, batch)), snapshot);
    segment = await encryptSegment(batch, config.dataset, secret, cfg.blockBytes, store);
  }
  const revision = String(decimal(previous?.revision ?? '0') + 1n);
  const transitions = [...(previous?.transitions ?? [])];
  if (previous?.generation !== batch.generation) transitions.push({generation: batch.generation, revision});
  const manifest = {
    protocol: 1, dataset: config.dataset, generation: batch.generation, revision, end: batch.end,
    publishedAt: new Date(now).toISOString(), transitions,
    checkpoint: checkpoint ? segment : previous.checkpoint,
    deltas: checkpoint ? [] : [...previous.deltas, segment],
  };
  const bytes = Buffer.from(await sealManifest(manifest, secret));
  const read = (id, size) => staged.get(id) ?? dest.readBlock(id, size);
  const verified = await consume(bytes, secret, config.dataset, read, old);
  // Also reconstruct from the checkpoint, without the previous in-memory projection.
  const complete = await consume(bytes, secret, config.dataset, read);
  sameProjection(projection(verified.view), snapshot);
  sameProjection(projection(complete.view), snapshot);
  if (!writable) return {...statusFields(manifest), dryRun: true, kind: segment.kind,
    blocks: staged.size, cipherBytes: segment.blocks.reduce((n, b) => n + b.bytes, 0)};
  for (const [id, data] of staged) dest.putBlock(id, data);
  atomic(work, 'pending.json', bytes);
  return finish(work, config, secret, dest, bytes, old, head);
}

function clearPending(work) {
  rmSync(join(work, 'pending.json'));
  syncDirectory(work);
}

async function finish(work, config, secret, dest, bytes, old, head, {acknowledge = false} = {}) {
  const verified = await materialize(dest, bytes, secret, config);
  if (old) freshness(old.manifest, verified.manifest, old.digest, verified.digest);
  check(matches(dest.readHead(), head), 'Destination changed during publication');
  if (acknowledge) check(matches(head, bytes), 'Cannot acknowledge a hidden Manifest');
  else if (matches(head, bytes)) dest.confirm(config, verified.manifest.generation, head);
  else dest.commit(bytes, config, verified.manifest.generation, head);
  const actual = dest.readHead();
  check(matches(actual, bytes), 'Destination did not serve the committed Manifest');
  await materialize(dest, actual, secret, config);
  atomic(work, 'verified.json', bytes);
  clearPending(work);
  return {published: true, ...statusFields(verified.manifest)};
}
