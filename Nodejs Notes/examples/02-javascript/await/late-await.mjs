// file: await/late-await.mjs
import { setTimeout as sleep } from 'node:timers/promises';
process.on('unhandledRejection', (e) => console.log('unhandledRejection:', e.message));
const fails = async () => { await sleep(5); throw new Error('offers service down'); };
try {
  const offers = fails();                      // started, nobody is listening yet
  await sleep(50);                             // rejects during this wait
  await offers;                                // too late
} catch (e) { console.log('caught later:', e.message); }
