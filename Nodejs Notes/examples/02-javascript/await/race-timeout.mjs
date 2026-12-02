// file: await/race-timeout.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const work = async () => { await sleep(40); console.log('work still finished after the timeout'); };
const timeout = sleep(10).then(() => { throw new Error('timed out'); });
await Promise.race([work(), timeout]).catch((e) => console.log(e.message));
