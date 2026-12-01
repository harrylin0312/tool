/** Authenticate an existing encrypted snapshot in memory and compare old IDs. */
import { createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [encrypted, local, audit, option, bookmarks, dataset, ...extra] = process.argv.slice(2);
if (!encrypted || !local || !audit || extra.length ||
    (option !== undefined && (option !== '--bookmarks' || !bookmarks || !/^[a-f0-9]{32}$/.test(dataset ?? '')))) {
    throw Error('Usage: compare_official.mjs ENCRYPTED_HTML LOCAL_HTML PRIVATE_AUDIT [--bookmarks PRIVATE_EXPORT DATASET] < PRIVATE_LINK_FILE');
}
const privateLink = readFileSync(0, 'utf8').trim();
const token = privateLink.split('#').at(-1);
const bookmarkArgs = [];
if (option) {
    let official;
    try { official = new URL(privateLink); }
    catch { throw Error('Expected a valid full HTTPS legacy link'); }
    if (official.protocol !== 'https:' || official.username || official.password || !official.hash) {
        throw Error('Expected the full HTTPS legacy link from the same origin and path as the export');
    }
    bookmarkArgs.push(bookmarks, dataset, official.origin, official.pathname.replace(/index\.html$/, ''));
}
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
    const result = spawnSync('python3', ['-B', script, local, audit, ...bookmarkArgs], {
        input: plaintext, encoding: 'utf8', timeout: 30000,
    });
    if (result.status !== 0) throw Error('Comparison failed; check local input and select a new private audit path');
    process.stdout.write(result.stdout);
} finally {
    plaintext.fill(0);
}
