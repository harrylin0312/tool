import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

const translator=process.argv[2];
assert(translator,'Pass the absolute path to the compiled Apple translator');
const input=[
  '정유지님 유지 님이 유디디랑 유디!',
  '현 상태를 유지해야 합니다.',
  '유지보수 및 유지 비용',
  '유디온냐 유디언니가!',
  '정유지 https://example.test/유디',
  '유디디디와 유'+('디'.repeat(20))+'온냐',
  '정유지 정유지',
  'YUDI YUDIDI',
  '응 YUDI https://example.test/YUDI',
  '和YUDIDIDI一起 yudi123 id-yudi-42 Uyudi YUDI@例子.測試 mail-YUDI@example.test https://example.test/YUDI YUDI.example',
  '유디디렉터 및 상태 유지',
];
const output=execFileSync(translator,{input:input.join('\n'),encoding:'utf8',timeout:45000})
  .replace(/\n$/,'').split('\n');
assert.equal(output.length,input.length);
for(const term of ['鄭有智','有智','yudidi','yudi'])assert(output[0].includes(term),term);
assert.equal((output[0].match(/有智/g)??[]).length,2);
for(const line of output.slice(1,3))assert(!line.includes('有智'));
assert.equal((output[3].match(/yudi/g)??[]).length,2);
assert(!output[3].includes('yudidi'));
assert(output[4].includes('鄭有智')&&output[4].includes('https://example.test/유디'));
assert(output[5].includes('yudididi')&&output[5].includes('yu'+'di'.repeat(20)));
assert.equal((output[6].match(/鄭有智/g)??[]).length,2);
assert.equal(output[7],'yudi yudidi');
assert(output[8].includes('yudi')&&output[8].includes('https://example.test/YUDI'));
assert.equal(output[9],'和yudididi一起 yudi123 id-yudi-42 Uyudi YUDI@例子.測試 mail-YUDI@example.test https://example.test/YUDI YUDI.example');
assert(!output[10].includes('yudi')&&!output[10].includes('有智'));
console.log('PASS Apple terminology (11 lines)');
