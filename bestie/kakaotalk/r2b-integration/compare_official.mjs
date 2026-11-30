/** Authenticate an existing encrypted snapshot in memory and compare old IDs. */
import { createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [encrypted, local, audit] = process.argv.slice(2);
if (!encrypted || !local || !audit) {
    throw Error('Usage: compare_official.mjs ENCRYPTED_HTML LOCAL_HTML PRIVATE_AUDIT < PRIVATE_LINK_FILE');
}
const token = readFileSync(0, 'utf8').trim().split('#').at(-1);
const key = Buffer.from(token, 'base64url');
if (key.length !== 32) throw Error('Expected an existing 32-byte snapshot key via stdin');
const envelope = readFileSync(encrypted, 'utf8').match(/const snapshot = \{ nonce: '([^']+)', ciphertext: '([^']+)' \};/);
if (!envelope) throw Error('Unsupported snapshot envelope');
const ciphertext = Buffer.from(envelope[2], 'base64');
let plaintext;
try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope[1], 'base64'));
    decipher.setAuthTag(ciphertext.subarray(-16));
    plaintext = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
} catch {
    throw Error('Snapshot authentication failed');
} finally {
    key.fill(0);
}
try {
    const script = fileURLToPath(new URL('./compare_official.py', import.meta.url));
    const result = spawnSync('python3', ['-B', script, local, audit], {
        input: plaintext, encoding: 'utf8', timeout: 30000,
    });
    if (result.status !== 0) throw Error('Comparison failed; check local input and select a new private audit path');
    process.stdout.write(result.stdout);
} finally {
    plaintext.fill(0);
}
