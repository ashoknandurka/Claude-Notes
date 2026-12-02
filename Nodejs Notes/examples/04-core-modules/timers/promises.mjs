// file: timers/promises.mjs
import { setTimeout as sleep, setInterval as every, scheduler } from 'node:timers/promises';

console.log(await sleep(10, 'value after 10 ms'));

let n = 0;
for await (const startedAt of every(20, Date.now())) {       // an async iterator of ticks
  console.log('poll', ++n);
  if (n === 3) break;                                          // break clears the interval
}

const t = performance.now();
await scheduler.wait(15);
await scheduler.yield();                                       // let other work run, like setImmediate
console.log('wait + yield took about', Math.round(performance.now() - t), 'ms');
