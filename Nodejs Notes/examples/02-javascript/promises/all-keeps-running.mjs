// file: promises/all-keeps-running.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const reserveStock = async () => { await sleep(30); console.log('stock reserved anyway'); };
const charge = async () => { await sleep(5); throw new Error('card declined'); };
try { await Promise.all([reserveStock(), charge()]); } catch (e) { console.log('checkout failed:', e.message); }
