// file: await/cancel.mjs
import { setTimeout as sleep } from 'node:timers/promises';
async function slowReport({ signal }) {
  for (let page = 1; page <= 10; page++) {
    await sleep(20, undefined, { signal });    // rejects at once when aborted
    console.log('page', page);
  }
}
try {
  await slowReport({ signal: AbortSignal.timeout(50) });
} catch (e) { console.log(e.name, '| reason:', e.cause?.name); }

const user = new AbortController();
const signal = AbortSignal.any([user.signal, AbortSignal.timeout(5000)]);
setTimeout(() => user.abort(new Error('client disconnected')), 10);
try { await slowReport({ signal }); } catch (e) { console.log(e.name, '| reason:', e.cause?.message); }
