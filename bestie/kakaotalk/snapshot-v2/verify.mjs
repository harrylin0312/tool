import {check, consume, MAX_MANIFEST} from './protocol.mjs';

async function fetchBytes(path, max) {
  const response = await fetch(path, {cache: 'no-store', credentials: 'omit', redirect: 'error'});
  check(response.ok && response.body, '資料暫不可用');
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      check(size <= max, '資料大小超出限制');
      parts.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}

const params = new URLSearchParams(location.search);
const dataset = params.get('dataset');
const secret = location.hash.slice(1);
history.replaceState(null, '', location.pathname + location.search);
const button = document.querySelector('#verify');
const status = document.querySelector('#status');
let current = null;

button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    check(/^[a-f0-9]{32}$/.test(dataset) && /^[a-f0-9]{64}$/.test(secret), '缺少資料集或測試金鑰');
    const bytes = await fetchBytes('./manifest.json', MAX_MANIFEST);
    current = await consume(bytes, secret, dataset,
      (hash, length) => fetchBytes('./blocks/' + hash, length), current);
    status.textContent = `已驗證版本 ${current.manifest.revision}，水位 ${current.view.event_seq}，物件 ${current.view.bundles.size} 筆`;
  } catch {
    status.textContent = current
      ? `更新暫不可用，保留已驗證版本 ${current.manifest.revision}`
      : '快照驗證失敗，請確認測試金鑰與資料是否就緒';
  } finally {
    button.disabled = false;
  }
});
