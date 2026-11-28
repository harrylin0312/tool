import {readFileSync, realpathSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {atomic, initialize, run} from './publisher.mjs';
import {check, encode} from './protocol.mjs';

try {
  const [command, work, ...args] = process.argv.slice(2);
  const {values} = parseArgs({args, options: {
    repo: {type: 'string'}, witness: {type: 'string'}, dest: {type: 'string'}, policy: {type: 'string'},
    output: {type: 'string'}, trigger: {type: 'string'}, 'dry-run': {type: 'boolean'},
  }});
  let result;
  if (command === 'init') {
    check(values.repo && values.dest && Object.keys(values).every(k => ['repo', 'dest', 'witness', 'policy'].includes(k)),
      'init requires --repo and --dest and accepts --witness and --policy');
    result = initialize(work, resolve(values.dest), resolve(values.repo),
      values.witness ? resolve(values.witness) : null,
      values.policy ? JSON.parse(readFileSync(values.policy, 'utf8')) : {});
  } else {
    check(['status', 'checkpoint', 'delta', 'verify', 'rebuild', 'publish'].includes(command), 'Unknown command');
    const allowed = command === 'rebuild' ? ['output'] : command === 'verify' ? [] : ['trigger', 'dry-run'];
    check(Object.keys(values).every(k => allowed.includes(k)), 'Invalid option for this command');
    const config = JSON.parse(readFileSync(join(work, 'config.json'), 'utf8'));
    const secret = readFileSync(0, 'utf8').trim();
    check(/^[a-f0-9]{64}$/.test(secret), 'Provide a 32-byte hexadecimal test key through stdin');
    result = await run(work, config, secret, {command, draft: values['dry-run'],
      trigger: values.trigger ?? (['checkpoint', 'delta'].includes(command) ? 'manual' : 'auto')});
    if (command === 'rebuild') {
      check(values.output, 'rebuild requires a private --output path');
      const output = resolve(values.output);
      check(output !== config.dest && !output.startsWith(config.dest + '/'), 'Rebuilt data must stay outside the destination');
      const outputDir = dirname(output);
      const parent = realpathSync(outputDir);
      const dest = realpathSync(config.dest);
      check(parent !== dest && !parent.startsWith(dest + '/'), 'Rebuilt data must stay outside the destination');
      atomic(parent, basename(output), encode(result), {exclusive: true});
      result = {rebuilt: true, generation: result.generation, end: result.event_seq};
    }
  }
  console.log(JSON.stringify(result));
} catch (err) {
  console.error(err.name === 'Error' && !err.code ? err.message : 'Snapshot operation failed');
  process.exitCode = 1;
}
