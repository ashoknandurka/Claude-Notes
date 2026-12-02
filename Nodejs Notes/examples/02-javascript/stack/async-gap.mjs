// file: stack/async-gap.mjs
import { setTimeout as sleep } from 'node:timers/promises';
function viaTimer() { setTimeout(() => { report('timer callback', new Error('x')); }, 1); }
async function inner() { await sleep(5); throw new Error('x'); }
async function outer() { await inner(); }
const report = (label, e) =>
  console.log(label, '->', e.stack.split('\n').slice(1).map((l) => l.trim().split(' (')[0]).filter((l) => !l.includes('node:')).join(' | '));
viaTimer();
await outer().catch((e) => report('async functions', e));
