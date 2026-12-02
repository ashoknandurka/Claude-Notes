// file: many-waits.mjs
import { setTimeout as sleep } from 'node:timers/promises';

// Pretend each call is a database query that takes 100 ms to answer.
const fakeDbQuery = async (id) => {
  await sleep(100);
  return { id };
};

const start = performance.now();
const orders = await Promise.all(
  Array.from({ length: 1000 }, (_, i) => fakeDbQuery(i)),
);
console.log(`${orders.length} queries in ${Math.round(performance.now() - start)} ms`);
