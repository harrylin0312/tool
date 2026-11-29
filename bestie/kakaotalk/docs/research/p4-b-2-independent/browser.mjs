import {readFileSync, writeFileSync, unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

const [root, engine] = process.argv.slice(2);
if (!root || !['chromium', 'webkit'].includes(engine))
  throw Error('Specify an isolated candidate bestie/kakaotalk directory and chromium or webkit');
const tests = resolve(root, 'reader-v2/tests');
const harness = readFileSync(resolve(tests, 'remediation-browser.mjs'), 'utf8');
const boundary = harness.indexOf("\ntry{\n  if(suite==='stress')");
if (boundary < 0) throw Error('Unexpected candidate fixture harness');
const generated = resolve(tests, 'p4b2-independent-' + process.pid + '.mjs');

async function cases() {
  const openVerified = async (ctx, label, revision) => {
    const page = await ctx.newPage();
    await page.goto(url(label));
    await verified(page, revision);
    return page;
  };
  const verified = (page, revision) => page.waitForFunction(n =>
    document.querySelector('#status')?.textContent === '已驗證版本 ' + n, revision);
  const refresh = async page => {
    await page.locator('[data-panel=settings]').click();
    await page.locator('#refreshData').click();
  };
  const change = (page, field) => page.evaluate(({dataset, field}) => new Promise((resolve, reject) => {
    const request = indexedDB.open('kakao-reader-v2-cipher-cache');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('datasets', field ? 'readwrite' : 'readonly');
      const store = tx.objectStore('datasets');
      const get = store.get(dataset);
      get.onsuccess = () => {
        if (field) {
          get.result[field] = null;
          store.put(get.result, dataset);
        }
      };
      tx.oncomplete = () => {
        db.close();
        const record = get.result;
        resolve({
          ...record,
          envelope: record.envelope && [...record.envelope],
          blocks: record.blocks && [...record.blocks].map(([hash, bytes]) => [hash, [...bytes]])
        });
      };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), {dataset, field});
  const dialog = async (page, accept) => {
    const response = page.waitForEvent('dialog').then(async prompt => {
      const message = prompt.message();
      await (accept ? prompt.accept() : prompt.dismiss());
      assert.match(message, /失去.*本機版本下界.*已認證的舊版本/);
    });
    await Promise.all([response, page.locator('#status').click()]);
  };
  const run = async (name, body) => {
    const ctx = await browser.newContext(options);
    try {
      await body(ctx);
      report(name, 'PASS');
    } finally {
      await ctx.close();
    }
  };

  try {
    release = await fixture(750);
    await run('P4B1-QA-01 forward repair preserves floor', async ctx => {
      release.head = release.heads[2];
      const base = await openVerified(ctx, 'blocks-before', 3);
      const original = await change(base, 'blocks');
      release.head = release.heads[1];
      const stale = await ctx.newPage();
      const request = stale.waitForRequest(req => req.url().endsWith('/manifest.json'));
      await stale.goto(url('blocks-old-origin'));
      await request;
      await state(stale, '無法驗證資料');
      assert.deepEqual(await change(base), {...original, blocks:null});
      release.head = release.heads[3];
      await Promise.all([
        openVerified(ctx, 'blocks-new-a', 4),
        openVerified(ctx, 'blocks-new-b', 4)
      ]);
      const repaired = await change(base);
      assert.equal(repaired.digest, await sha(release.head));
      const blocks = new Map(repaired.blocks);
      for (const {hash, bytes} of [release.versions[3].checkpoint, ...release.versions[3].deltas]
        .flatMap(segment => segment.blocks)) {
        assert.equal(blocks.get(hash).length, bytes);
        assert.equal(await sha(Uint8Array.from(blocks.get(hash))), hash);
      }
    });

    await run('P4B1-QA-02 cancellation and stale confirmation', async ctx => {
      release.head = release.heads[2];
      const base = await openVerified(ctx, 'envelope-before', 3);
      await change(base, 'envelope');
      const first = await ctx.newPage();
      await first.goto(url('envelope-first'));
      await state(first, '點此恢復');
      const selected = await change(base);
      await dialog(first, false);
      assert.deepEqual(await change(base), selected);
      const second = await ctx.newPage();
      await second.goto(url('envelope-second'));
      await state(second, '點此恢復');
      const latestSelection = await change(base);
      await dialog(second, false);
      await dialog(first, true);
      await first.getByText('快取已更動，請重試', {exact:true}).waitFor();
      assert.deepEqual(await change(base), latestSelection);
      report('RECOVERY-SELECTION', 'PASS', '另一分頁取消後，原頁須先手動更新才能重新選定記錄');
      await refresh(first);
      await state(first, '點此恢復');
      release.head = release.heads[3];
      await dialog(first, true);
      await verified(first, 4);
      const newRecord = await change(base);
      await dialog(second, true);
      await second.getByText('快取已更動，請重試', {exact:true}).waitFor();
      assert.deepEqual(await change(base), newRecord);
    });

    for (const trigger of ['manual', 'online']) {
      await run('P4B1-QA-03 ' + trigger, async ctx => {
        release.head = release.heads[0];
        const page = await openVerified(ctx, 'index-' + trigger, 1);
        await page.locator('[data-panel=search]').click();
        await page.locator('#query').fill('唯一舊段 QA');
        await page.locator('#results .content').click();
        await page.locator('#latest').evaluate(button => {
          window.qaLabels = [];
          new MutationObserver(() => window.qaLabels.push(button.innerText))
            .observe(button, {childList:true, subtree:true});
        });
        for (const version of [2, 3]) {
          const digest = await sha(release.heads[version - 1]);
          const events = [['102', id('message', 751)], ['103', id('message', 752)]].slice(0, version - 1);
          indexes.set(digest + '.bin', await sealArrivals({
            dataset, digest, manifest:release.versions[version - 1]
          }, secret, {version:1, start:'101', events}));
        }
        const second = await sha(release.heads[1]) + '.bin';
        let unblock;
        indexGates.set(second, new Promise(resolve => { unblock = resolve; }));
        try {
          const request = page.waitForRequest(req => req.url().endsWith(second));
          release.head = release.heads[1];
          await renew(page);
          await request;
          await verified(page, 2);
          release.head = release.heads[2];
          const before = requests.filter(req => req.url.endsWith('/manifest.json')).length;
          await (trigger === 'manual' ? refresh(page) : renew(page));
          await verified(page, 3);
          await tick(650);
          const badgeBeforeRelease = await page.locator('#latest').innerText();
          assert.ok(['', '2 則新訊息'].includes(badgeBeforeRelease));
          assert.equal(requests.filter(req => req.url.endsWith('/manifest.json')).length, before + 1);
          unblock();
          await page.getByText('2 則新訊息', {exact:true}).waitFor({timeout:5000});
          await tick(200);
          assert.equal(await page.locator('#status').innerText(), '已驗證版本 3');
          assert.equal(await page.locator('#latest span').innerText(), '2 則新訊息');
          const labels = await page.evaluate(() => window.qaLabels.filter(Boolean));
          assert.deepEqual(labels, ['2 則新訊息']);
          report('INDEX-BADGE-' + trigger, 'PASS', {beforeRelease:badgeBeforeRelease, afterRelease:labels[0]});
          await page.locator('#latest').click();
          await page.locator('#latest').waitFor({state:'hidden'});
        } finally {
          unblock();
          indexGates.delete(second);
        }
      });
    }
  } finally {
    await browser.close();
    data.close();
    front.close();
    rmSync(temp, {recursive:true, force:true});
  }
}

writeFileSync(generated, harness.slice(0, boundary) + '\nawait (' + cases.toString() + ')();\n', {flag:'wx'});
try {
  const result = spawnSync(process.execPath, [generated, 'independent', engine], {stdio:'inherit'});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  unlinkSync(generated);
}
