import {readFileSync, writeFileSync, unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join, resolve} from 'node:path';

const [rootArg, engine = 'chromium', mode = 'checks'] = process.argv.slice(2);
if (!rootArg) throw Error('Specify a writable, isolated bestie/kakaotalk directory from git archive');
const tests = join(resolve(rootArg), 'reader-v2', 'tests');
const upstream = readFileSync(join(tests, 'remediation-browser.mjs'), 'utf8');
const boundary = upstream.indexOf("\ntry{\n  if(suite==='stress')");
if (boundary < 0) throw Error('Unexpected fixture harness revision');
const fixture = upstream.slice(0, boundary)
  .replace('const indexes=new Map();', 'const indexes=new Map(); let eventGate=null;')
  .replace("const block=path.split('/').at(-1);", "if(eventGate&&path.includes('/events/'))await eventGate;\n  const block=path.split('/').at(-1);");
const generated = join(tests, 'independent-' + process.pid + '.mjs');
const source = mode === 'perf'
  ? upstream.replace('console.log(JSON.stringify({count,summary,scroll:', 'console.log(JSON.stringify({count,groups,raw:{scroll,step,increment,search},summary,scroll:')
  : fixture + '\n' + readFileSync(new URL('./browser-cases.txt', import.meta.url), 'utf8');
writeFileSync(generated, source, {flag:'wx'});
try {
  const result = spawnSync(process.execPath, [generated, mode === 'perf' ? 'perf' : 'independent', engine], {stdio:'inherit'});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  unlinkSync(generated);
}
