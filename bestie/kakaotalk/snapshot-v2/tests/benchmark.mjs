import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {consume, encryptSegment, random} from '../protocol.mjs';
import {destination, initialize, readSource, run} from '../publisher.mjs';

const fixture = fileURLToPath(new URL('./fixture.py', import.meta.url));
const sizes = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [100, 2000, 10000];
for (const size of sizes) {
  const root = mkdtempSync(join(tmpdir(), 'kakao-p3-bench-'));
  try {
    const work = join(root, 'work'), path = join(root, 'data'), repo = join(root, 'repo');
    execFileSync('python3', [fixture, repo, 'initial', String(size)]);
    initialize(work, path, repo, null);
    const config = JSON.parse(readFileSync(join(work, 'config.json')));
    const target = destination(path);
    const secret = random(32);
    const publish = () => run(work, config, secret, {command: 'publish', trigger: 'manual'});
    const encryptTime = async batch => {
      const start = performance.now();
      await encryptSegment(batch, config.dataset, secret, config.policy.blockBytes, () => {});
      return +(performance.now() - start).toFixed(2);
    };
    const full = readSource(config, 'bootstrap', '0');
    const fullTime = await encryptTime(full.batch);
    const first = await publish();
    const get = async previous => {
      const bytes = target.readHead();
      let downloaded = bytes.length;
      const view = await consume(bytes, secret, config.dataset, (id, size) => {
        downloaded += size;
        return target.readBlock(id, size);
      }, previous);
      return {view, downloaded};
    };
    const prior = await get(null);
    execFileSync('python3', [fixture, repo, 'B', String(size + 10)]);
    const delta = readSource(config, first.generation, first.end);
    const deltaTime = await encryptTime(delta.batch);
    await publish();
    const incremental = await get(prior.view);
    const fresh = await get(null);
    const {checkpoint, deltas: [tail]} = incremental.view.manifest;
    const stat = (segment, ms) => {
      const raw = segment.blocks.reduce((n, b) => n + b.raw, 0);
      const encrypted = segment.blocks.reduce((n, b) => n + b.bytes, 0);
      return {blocks: segment.blocks.length, raw, encrypted, gzipPct: +((encrypted - segment.blocks.length * 60) * 100 / raw).toFixed(2), ms};
    };
    console.log(JSON.stringify({syntheticCount: size,
      checkpoint: stat(checkpoint, fullTime), delta: stat(tail, deltaTime),
      firstDownload: prior.downloaded, freshAfterDelta: fresh.downloaded, incrementalDownload: incremental.downloaded}));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}
