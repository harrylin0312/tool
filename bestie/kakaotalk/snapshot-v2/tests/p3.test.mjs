import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {applyBatch, consume, decode, encode, openManifest, projection, random, sealManifest, sha} from '../protocol.mjs';
import {destination, initialize, readSource, run} from '../publisher.mjs';
import {decide, settings} from '../policy.mjs';

const fixture = fileURLToPath(new URL('./fixture.py', import.meta.url));
const cli = fileURLToPath(new URL('../cli.py', import.meta.url));
const repoCore = fileURLToPath(new URL('../../native-v2', import.meta.url));
const BIG = '9223372036854775807';
function setup(t, policy = {}, count = 0) {
  const root = mkdtempSync(join(tmpdir(), 'kakao-p3-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const work = join(root, 'work'), data = join(root, 'isolated'), repo = join(root, 'repo');
  const key = random(32);
  const update = (stage, n = 0) => execFileSync('python3', [fixture, repo, stage, String(n)]);
  update('initial', count);
  initialize(work, data, repo, null, policy);
  const config = JSON.parse(readFileSync(join(work, 'config.json')));
  const dest = destination(data);
  const release = options => run(work, config, key, {command: 'publish', trigger: 'manual', ...options});
  const get = (bytes = dest.readHead(), previous, read = dest.readBlock) =>
    consume(bytes, key, config.dataset, read, previous);
  return {root, work, data, repo, config, key, dest, update, release, get};
}

test('checkpoint and delta rebuild frozen P2 view with decimal 64-bit values', async t => {
  const f = setup(t);
  const draft = await f.release({draft: true});
  assert.equal(draft.kind, 'checkpoint');
  assert.equal(f.dest.readHead(), null);
  await f.release();
  const first = await f.get();
  assert.equal(first.manifest.revision, '1');
  assert.ok(BigInt(first.view.event_seq) > 2n ** 53n);
  f.update('B', 2);
  await f.release();
  const reads = [];
  const second = await f.get(f.dest.readHead(), first, (hash, bytes) => {
    reads.push(hash);
    return f.dest.readBlock(hash, bytes);
  });
  assert.deepEqual(reads, second.manifest.deltas[0].blocks.map(b => b.hash));
  assert.deepEqual(second.manifest.checkpoint, first.manifest.checkpoint);
  assert.deepEqual(projection(second.view), projection((await f.get()).view));
  // The publisher independently compared the whole rebuilt view to the frozen P2 Snapshot.
  const view = projection(second.view);
  const msg = view.objects.find(o => o.native_id === BIG);
  assert.equal(msg.data.body, '原文 B');
  assert.equal(view.thread_members.find(row => row.message === msg.id).thread_native, '44');
  assert.equal(view.replies.find(row => row.child === msg.id).target_native, '1');
  assert.equal(view.translations.find(row => row.message === msg.id).text, '新版譯文');
  assert.ok(view.legacy_assertions.some(row => row.legacy_id === 'old-1' && row.object_id === msg.id));
  assert.deepEqual(view.legacy, readSource(f.config, 'bootstrap', '0').snapshot.legacy);
  assert.doesNotMatch(JSON.stringify(view), /NEVER-RELEASE|private-source/);
  assert.equal((await f.release()).reason, 'no-changes');
  assert.equal((await f.get()).manifest.revision, '2');
});

test('reject wrong key, wrong dataset and authenticated-envelope tampering', async t => {
  const f = setup(t);
  await f.release();
  const bytes = f.dest.readHead();
  await assert.rejects(openManifest(bytes, random(32), f.config.dataset), /authentication/);
  await assert.rejects(openManifest(bytes, f.key, random(16)), /authentication/);
  const envelope = decode(bytes);
  const plain = JSON.parse(atob(envelope.body));
  plain.revision = '100';
  envelope.body = btoa(JSON.stringify(plain));
  await assert.rejects(f.get(encode(envelope)), /authentication/);
});

test('reject corrupt ciphertext, nonce and tag even when the manifest hash is recomputed', async t => {
  const f = setup(t);
  await f.release();
  const clean = await f.get();
  const original = clean.manifest.checkpoint.blocks[0];
  for (const offset of [32, 44, original.bytes - 1]) {
    const changed = Uint8Array.from(f.dest.readBlock(original.hash, original.bytes));
    changed[offset] ^= 1;
    await assert.rejects(f.get(f.dest.readHead(), null, () => changed), /integrity/);
    const manifest = structuredClone(clean.manifest);
    manifest.checkpoint.blocks[0].hash = await sha(changed);
    await assert.rejects(f.get(await sealManifest(manifest, f.key), null, () => changed),
      {name: 'OperationError'});
  }
});

test('reject sequence gaps, swapped blocks and cross-generation ciphertext', async t => {
  const f = setup(t, {blockBytes: 262144}, 1800);
  await f.release();
  const original = await f.get();
  assert.ok(original.manifest.checkpoint.blocks.length > 1);
  const swapped = structuredClone(original.manifest);
  swapped.checkpoint.blocks.reverse();
  await assert.rejects(f.get(await sealManifest(swapped, f.key)), {name: 'OperationError'});
  f.update('B');
  await f.release();
  const next = (await f.get()).manifest;
  for (const mutate of [
    m => {m.deltas[0].start = '0';},
    m => {m.deltas = [];},
    m => {m.deltas[0].generation = random(16);},
    m => {m.checkpoint.kind = 'delta';},
  ]) {
    const broken = structuredClone(next);
    mutate(broken);
    await assert.rejects(f.get(await sealManifest(broken, f.key)));
  }
  const relabeled = structuredClone(original.manifest);
  relabeled.generation = relabeled.checkpoint.generation = relabeled.transitions[0].generation = random(16);
  await assert.rejects(f.get(await sealManifest(relabeled, f.key)), {name: 'OperationError'});
});

test('partial destination preserves verified consumer version and downloads only missed deltas on retry', async t => {
  const f = setup(t);
  await f.release();
  const trusted = await f.get();
  const older = f.dest.readHead();
  f.update('B');
  await f.release();
  const newer = f.dest.readHead();
  let visible = trusted;
  await assert.rejects(async () => {
    visible = await f.get(newer, visible, () => { throw new Error('404 from CDN'); });
  }, /404/);
  assert.equal(visible, trusted);
  visible = await f.get(newer, visible);
  assert.equal(visible.manifest.revision, '2');
  await assert.rejects(f.get(older, visible), /Stale/);
  const fork = structuredClone(visible.manifest);
  fork.publishedAt = new Date(0).toISOString();
  await assert.rejects(f.get(await sealManifest(fork, f.key), visible), /diverged/);
  fork.revision = '3';
  fork.end = fork.checkpoint.end;
  fork.deltas = [];
  await assert.rejects(f.get(await sealManifest(fork, f.key), visible), /Stale watermark/);
});

test('compaction and real Repository restore publish complete checkpoints with generation ancestry', async t => {
  const f = setup(t, {maxDeltas: 1});
  const backup = join(f.root, 'backup');
  const core = (...args) => execFileSync('python3', ['-m', 'core', ...args], {cwd: repoCore});
  core('backup', '--repo', f.repo, '--output', backup);
  await f.release();
  const first = await f.get();
  f.update('B');
  await f.release();
  f.update('C');
  await f.release();
  const compacted = await f.get();
  assert.equal(compacted.manifest.deltas.length, 0);
  assert.notEqual(compacted.manifest.checkpoint.id, first.manifest.checkpoint.id);
  core('restore', '--repo', f.repo, '--backup', backup);
  await f.release();
  const restored = await f.get(f.dest.readHead(), first);
  assert.equal(restored.manifest.end, '0');
  assert.notEqual(restored.manifest.generation, first.manifest.generation);
  assert.equal(restored.manifest.transitions.length, 2);
  assert.equal(restored.manifest.deltas.length, 0);
  const unrelated = structuredClone(restored.manifest);
  unrelated.transitions = [{generation: unrelated.generation, revision: '1'}];
  await assert.rejects(f.get(await sealManifest(unrelated, f.key), first), /history diverged/);
});

test('failed publication keeps local watermark and resumes exact pending manifest', async t => {
  const f = setup(t);
  await assert.rejects(f.release({dest: {...f.dest, commit: () => {throw Error('offline');}}}), /offline/);
  assert.equal(f.dest.readHead(), null);
  const pending = readFileSync(join(f.work, 'pending.json'));
  assert.equal(existsSync(join(f.work, 'verified.json')), false);
  // Simulate interruption after replacing the destination head but before local success.
  await assert.rejects(f.release({dest: {...f.dest, commit: (...args) => {
    f.dest.commit(...args);
    throw Error('interrupted');
  }}}), /interrupted/);
  assert.deepEqual(f.dest.readHead(), pending);
  assert.equal(existsSync(join(f.work, 'verified.json')), false);
  assert.equal((await f.release()).revision, '1');
  assert.equal(existsSync(join(f.work, 'pending.json')), false);
  assert.deepEqual(readFileSync(join(f.work, 'verified.json')), pending);
});

test('readback failures leave pending state and verify retry', async t => {
  const f = setup(t);
  let committed = false;
  await assert.rejects(f.release({dest: {...f.dest, commit: (...args) => {
    f.dest.commit(...args);
    committed = true;
  }, readBlock: (...args) => {
    if (committed) throw Error('missing served block');
    return f.dest.readBlock(...args);
  }}}), /missing served block/);
  assert.equal(existsSync(join(f.work, 'verified.json')), false);
  assert.equal((await f.release()).revision, '1');
});

test('empty whole-set replacement clears history and bookmarks without modifying the old view', () => {
  const view = applyBatch(null, {schema_version: '2', mode: 'snapshot', generation: 'test', end: '10',
    replace_legacy_and_mappings: true, records: [
      {section: 'legacy', value: {id: 'legacy-1'}},
      {section: 'mapping', value: {legacy_id: 'bookmark'}},
    ]});
  const next = applyBatch(view, {schema_version: '2', mode: 'delta', generation: 'test',
    start: '10', end: '20', replace_legacy_and_mappings: true, records: []});
  assert.equal(view.legacy.length, 1);
  assert.equal(view.legacy_assertions.length, 1);
  assert.deepEqual(next.legacy, []);
  assert.deepEqual(next.legacy_assertions, []);
});

test('compressed byte threshold requires a checkpoint and dry-run cannot replace destination', async t => {
  const f = setup(t, {maxDeltaBytes: 1});
  await f.release();
  const head = f.dest.readHead();
  f.update('B');
  await assert.rejects(f.release({command: 'delta'}), /checkpoint is required/);
  assert.equal((await f.release({draft: true})).kind, 'checkpoint');
  assert.deepEqual(f.dest.readHead(), head);
  await f.release();
  assert.equal((await f.get()).manifest.deltas.length, 0);
});

test('scheduled and early publishing boundaries, and manual/shutdown override', () => {
  const cfg = settings();
  const input = {changed: true, newMessages: 100, previousAt: new Date(0).toISOString()};
  const at = (minutes, override = {}) => decide({...input, ...override, now: minutes * 60000}, cfg);
  assert.equal(at(14.999).due, false);
  assert.equal(at(15).reason, 'message-threshold');
  assert.equal(at(29.999, {newMessages: 99}).due, false);
  assert.equal(at(30, {newMessages: 0}).reason, 'scheduled');
  assert.equal(at(0, {trigger: 'manual'}).due, true);
  assert.equal(at(0, {trigger: 'shutdown'}).due, true);
  assert.equal(at(100, {changed: false, trigger: 'manual'}).due, false);
});

test('CLI locks exclude concurrent processes and allow retry after exit', {timeout: 15000}, async t => {
  const f = setup(t);
  const args = ['publish', '--trigger', 'manual', '--work', f.work];
  const first = spawn('python3', [cli, ...args], {stdio: ['pipe', 'ignore', 'pipe']});
  t.after(() => first.kill());
  let busy = false;
  // The first CLI waits for its complete stdin key while holding the workspace lock.
  for (let i = 0; i < 40 && !busy; i++) {
    await new Promise(resolve => setTimeout(resolve, 25));
    try { execFileSync('python3', [cli, ...args], {input: f.key, stdio: ['pipe', 'pipe', 'pipe']}); }
    catch (err) { busy = /workspace is busy/.test(String(err.stderr)); }
  }
  assert.ok(busy);
  first.stdin.end(f.key);
  assert.deepEqual(await once(first, 'exit'), [0, null]);
  const runCli = (...command) => JSON.parse(execFileSync('python3', [cli, ...command, '--work', f.work],
    {input: f.key, encoding: 'utf8'}));
  assert.equal(runCli('publish', '--trigger', 'manual').reason, 'no-changes');
  assert.equal(runCli('verify').revision, '1');
  const path = join(f.root, 'rebuild.json');
  assert.equal(runCli('rebuild', '--output', path).rebuilt, true);
  assert.ok(JSON.parse(readFileSync(path)).objects.some(row => row.native_id === BIG));
});

test('actual Chromium Web Crypto retains the visible release during a partial update',
  {skip: !process.env.KAKAO_TEST_CHROME, timeout: 30000}, async t => {
    const {createServer} = await import('node:http');
    const f = setup(t);
    await f.release();
    let unavailable = new Set();
    const files = new Set(['verify.html', 'verify.mjs', 'protocol.mjs']);
    const server = createServer((req, res) => {
      const path = new URL(req.url, 'http://localhost').pathname.slice(1);
      try {
        assert.ok(!unavailable.has(path));
        if (files.has(path)) {
          res.setHeader('Content-Type', path.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript');
          res.end(readFileSync(new URL('../' + path, import.meta.url)));
        } else if (path === 'manifest.json' || /^blocks\/[0-9a-f]{64}$/.test(path)) {
          res.end(readFileSync(join(f.data, path)));
        } else {
          res.writeHead(404).end();
        }
      } catch {
        res.writeHead(404).end();
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());

    const browser = spawn(process.env.KAKAO_TEST_CHROME, ['--headless', '--remote-debugging-pipe', '--no-first-run',
      '--disable-background-networking', '--disable-extensions', '--no-default-browser-check',
      '--user-data-dir=' + join(f.root, 'chrome'), 'about:blank'],
    {stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']});
    t.after(async () => { if (browser.exitCode === null && browser.signalCode === null) {
      browser.kill();
      await once(browser, 'exit');
    } });
    const waiting = new Map();
    let next = 0, buffered = '';
    const rejectAll = err => {
      for (const {reject} of waiting.values()) reject(err);
      waiting.clear();
    };
    browser.on('error', rejectAll);
    browser.on('exit', () => rejectAll(Error('Chromium exited')));
    browser.stdio[3].on('error', rejectAll);
    browser.stdio[4].setEncoding('utf8').on('data', data => {
      const messages = (buffered + data).split('\0');
      buffered = messages.pop();
      for (const raw of messages) {
        const reply = JSON.parse(raw), request = waiting.get(reply.id);
        if (!request) continue;
        waiting.delete(reply.id);
        if (reply.error) request.reject(Error(reply.error.message));
        else request.resolve(reply.result);
      }
    });
    function call(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        const id = ++next;
        waiting.set(id, {resolve, reject});
        browser.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0');
      });
    }
    const version = await call('Browser.getVersion');
    t.diagnostic(version.product);
    const {targetId} = await call('Target.createTarget', {url: 'about:blank'});
    const {sessionId} = await call('Target.attachToTarget', {targetId, flatten: true});
    const evalJS = async expression => (await call('Runtime.evaluate', {expression, returnByValue: true}, sessionId)).result.value;
    const waitForStatus = async text => {
      for (let i = 0; i < 120; i++) {
        const value = await evalJS("document.readyState === 'complete' ? document.querySelector('#status')?.textContent : ''");
        if (value?.includes(text)) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.fail('Browser did not report: ' + text);
    };
    const port = server.address().port;
    await call('Page.navigate', {url: `http://127.0.0.1:${port}/verify.html?dataset=${f.config.dataset}#${f.key}`}, sessionId);
    await waitForStatus('等待驗證');
    const click = () => evalJS("document.querySelector('#verify').click()");
    await click();
    await waitForStatus('已驗證版本 1');
    assert.equal(await evalJS('location.hash'), '');
    f.update('B');
    await f.release();
    const nextManifest = (await f.get()).manifest;
    unavailable = new Set(nextManifest.deltas[0].blocks.map(b => 'blocks/' + b.hash));
    await click();
    await waitForStatus('保留已驗證版本 1');
    unavailable.clear();
    await click();
    await waitForStatus('已驗證版本 2');
  });

function backupP2(f) {
  const path = join(f.root, 'backup');
  execFileSync('python3', ['-m', 'core', 'backup', '--repo', f.repo, '--output', path], {cwd: repoCore});
  return () => JSON.parse(execFileSync('python3',
    ['-m', 'core', 'restore', '--repo', f.repo, '--backup', path], {cwd: repoCore})).generation;
}

const interrupted = (f, exposed, ...rest) => f.release({dest: {...f.dest, commit: (...args) => {
  if (exposed) f.dest.commit(...args);
  throw Error('interrupted');
}}, ...rest});

for (const exposed of [false, true]) {
  test(`old pending ${exposed ? 'already exposed' : 'never exposed'} recovers in one publish`, async t => {
    const f = setup(t);
    const restore = backupP2(f);
    await f.release();
    const first = await f.get();
    f.update('B');
    await assert.rejects(interrupted(f, exposed), /interrupted/);
    const previous = await f.get();
    const generation = restore();
    const result = await f.release({trigger: 'auto'});
    assert.equal(result.generation, generation);
    assert.equal(result.revision, exposed ? '3' : '2');
    const {manifest, view} = await f.get(f.dest.readHead(), previous);
    assert.equal(manifest.deltas.length, 0);
    assert.equal(manifest.transitions[0].generation, first.manifest.generation);
    assert.equal(view.event_seq, '0');
    assert.equal(projection(view).objects.find(row => row.native_id === BIG).data.body, '原文 A');
  });
}

test('an unexposed first pending is replaced with current generation revision 1', async t => {
  const f = setup(t);
  const restore = backupP2(f);
  await assert.rejects(interrupted(f, false), /interrupted/);
  const obsolete = await openManifest(readFileSync(join(f.work, 'pending.json')), f.key, f.config.dataset);
  const generation = restore();
  const plan = await f.release({command: 'status'});
  assert.equal(plan.reason, 'generation-recovery');
  assert.equal(f.dest.readHead(), null);
  const result = await f.release({trigger: 'auto'});
  assert.equal(result.generation, generation);
  assert.equal(result.revision, '1');
  assert.notEqual(result.generation, obsolete.generation);
  assert.deepEqual((await f.get()).manifest.transitions, [{generation, revision: '1'}]);
});

test('verified-equals-pending cleanup is idempotent and read-only commands preserve pending', async t => {
  const f = setup(t);
  const restore = backupP2(f);
  await f.release();
  const path = join(f.work, 'pending.json');
  const verified = f.dest.readHead();
  const {writeFileSync} = await import('node:fs');
  writeFileSync(path, verified);
  assert.equal((await f.release()).revision, '1');
  assert.equal(existsSync(path), false);
  writeFileSync(path, verified);
  const generation = restore();
  for (const command of ['status', 'publish', 'verify', 'rebuild']) {
    await f.release({command, draft: command === 'publish'});
    assert.deepEqual(f.dest.readHead(), verified);
    assert.deepEqual(readFileSync(path), verified);
  }
  assert.equal((await f.release({trigger: 'auto'})).generation, generation);
  assert.equal((await f.get()).manifest.revision, '2');
});

test('interrupted recovery retains exposed history through another restore', async t => {
  const f = setup(t);
  const restore = backupP2(f);
  await f.release();
  f.update('B');
  await assert.rejects(interrupted(f, true), /interrupted/);
  const exposed = await f.get();
  const middle = restore();
  await assert.rejects(interrupted(f, true), /Generation recovery incomplete/);
  const partial = await f.get();
  assert.equal(partial.manifest.revision, '3');
  assert.equal(partial.manifest.generation, middle);
  const latest = restore();
  const result = await f.release({trigger: 'auto'});
  assert.equal(result.revision, '4');
  assert.equal(result.generation, latest);
  const newest = await f.get(f.dest.readHead(), exposed);
  assert.deepEqual(newest.manifest.transitions.map(x => x.revision), ['1', '3', '4']);
});

test('failed P2 witness verification and unknown destination preserve pending and verified', async t => {
  const f = setup(t);
  const {renameSync, writeFileSync} = await import('node:fs');
  await f.release();
  const first = f.dest.readHead();
  f.update('B');
  await assert.rejects(interrupted(f, false), /interrupted/);
  const pendingPath = join(f.work, 'pending.json');
  const pending = readFileSync(pendingPath);
  const witness = f.repo + '.witness';
  renameSync(witness, witness + '.moved');
  await assert.rejects(f.release(), /Could not read a stable P2 projection/);
  assert.deepEqual(f.dest.readHead(), first);
  assert.deepEqual(readFileSync(pendingPath), pending);
  renameSync(witness + '.moved', witness);
  const manifest = (await f.get()).manifest;
  manifest.publishedAt = new Date(0).toISOString();
  const unknown = await sealManifest(manifest, f.key);
  writeFileSync(join(f.data, 'manifest.json'), unknown);
  await assert.rejects(f.release(), /Destination changed/);
  assert.deepEqual(f.dest.readHead(), Buffer.from(unknown));
  assert.deepEqual(readFileSync(pendingPath), pending);
  assert.deepEqual(readFileSync(join(f.work, 'verified.json')), first);
});

test('restore between source read and public commit rejects old pending without exposing it', async t => {
  const f = setup(t);
  const restore = backupP2(f);
  await f.release();
  const first = f.dest.readHead();
  f.update('B');
  let generation;
  const dest = {...f.dest, commit: (...args) => {
    generation = restore();
    f.dest.commit(...args);
  }};
  await assert.rejects(f.release({dest}), /guarded Manifest/);
  assert.deepEqual(f.dest.readHead(), first);
  assert.equal((await f.release({trigger: 'auto'})).generation, generation);
  assert.equal((await f.get()).manifest.revision, '2');
});

test('real restore process is refused while the guarded atomic replace holds the P2 witness', async t => {
  const f = setup(t);
  const restore = backupP2(f);
  const adapter = fileURLToPath(new URL('../p2.py', import.meta.url));
  // Pause the real adapter at its rename and start a separate Repository.restore process.
  const probe = `
import os, runpy, subprocess, sys
from pathlib import Path
script, repo, head, backup, core, generation = sys.argv[1:]
replace = os.replace
def pause(src, dest):
    if Path(dest) == Path(head):
        result = subprocess.run([sys.executable, "-m", "core", "restore", "--repo", repo, "--backup", backup],
                                cwd=core, capture_output=True, text=True)
        assert result.returncode and "witness is busy" in result.stderr, result
    replace(src, dest)
os.replace = pause
sys.argv = [script, "commit", repo, "", generation, head, "-"]
runpy.run_path(script, run_name="__main__")
`;
  const dest = {...f.dest, commit: (bytes, config, generation) => {
    execFileSync('python3', ['-c', probe, adapter, config.repo, join(f.data, 'manifest.json'),
      join(f.root, 'backup'), repoCore, generation], {input: bytes});
  }};
  const first = await f.release({dest});
  assert.equal(first.revision, '1');
  assert.notEqual(restore(), first.generation);
  assert.equal((await f.release({trigger: 'auto'})).revision, '2');
});
