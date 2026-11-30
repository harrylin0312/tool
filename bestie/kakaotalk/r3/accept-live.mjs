import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [product, state, targetPath, gatePath] = process.argv.slice(2);
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const config = JSON.parse(readFileSync(join(state, 'settings.json'), 'utf8'));
const target = JSON.parse(readFileSync(targetPath, 'utf8'));
const origin = `https://localhost:${config.port}`;
const runEnv = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
const url = execFileSync('node', [join(product, 'live-v2/manage.mjs'), 'url', state],
    { encoding: 'utf8', env: runEnv }).trim();
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const service = spawn('python3', ['-B', join(product, 'live-v2/worker.py'), 'serve', state],
    { stdio: ['ignore', 'pipe', 'ignore'], env: runEnv });
const logs = [];
let carry = '';
service.stdout.on('data', chunk => {
    carry += chunk;
    const lines = carry.split('\n');
    carry = lines.pop();
    for (const line of lines) logs.push(JSON.parse(line));
});
try {
    for (let attempt=0; !logs.some(row=>row.stage==='listening'); attempt++) {
        if (attempt>=120 || service.exitCode!==null) throw Error('Isolated Live failed to listen');
        await delay(50);
    }
    const context = await browser.newContext({
        ignoreHTTPSErrors:true,
        httpCredentials:{ username:'reader', password:readFileSync(join(state,'access.key'),'utf8').trim() },
    });
    const page = await context.newPage();
    let documentLoads = 0;
    page.on('framenavigated', frame => { if (frame===page.mainFrame()) documentLoads++; });
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await page.getByText(target.body, {exact:true}).first().waitFor({timeout:15000});
    const message = page.locator(`article[id="m-${target.id}"]`);
    assert.equal(await message.locator('.translation').textContent(), '翻譯尚未完成');
    const before = await (await context.request.get(origin+'/health')).json();
    const initialLoads = documentLoads;
    const started = performance.now();
    writeFileSync(gatePath, '', { flag:'wx', mode:0o600 });
    await message.locator('.translation').filter({hasNotText:'翻譯尚未完成'}).waitFor({timeout:90000});
    const after = await (await context.request.get(origin+'/health')).json();
    assert(BigInt(after.revision)>BigInt(before.revision));
    assert.equal(documentLoads, initialLoads);
    assert(logs.some(row=>row.stage==='translation'&&row.translation==='written'));
    assert(logs.some(row=>row.stage==='sse'&&row.clients>0));
    console.log(JSON.stringify({realOriginal:true,appleTranslation:true,updatedBySSE:true,
        pageReloads:documentLoads-initialLoads,beforeRevision:before.revision,afterRevision:after.revision,
        capture:after.capture,elapsedMs:Math.round(performance.now()-started)}));
} catch {
    console.error(JSON.stringify({stage:'acceptance-failed',logStages:logs.map(row=>row.stage),
        translator:logs.filter(row=>row.stage==='translation').map(row=>row.translation)}));
    process.exitCode=1;
} finally {
    await browser.close();
    if (service.exitCode===null&&service.signalCode===null) {
        const stopped = once(service,'exit');
        service.kill();
        await stopped;
    }
}
