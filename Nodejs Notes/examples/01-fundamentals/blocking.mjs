// file: blocking.mjs
const start = performance.now();
const elapsed = () => `${Math.round(performance.now() - start)} ms`;

setTimeout(() => console.log(`timer asked for 10 ms, ran at ${elapsed()}`), 10);

// Synchronous work: nothing else can run until this loop ends.
const until = performance.now() + 500;
while (performance.now() < until) { /* busy */ }

console.log(`loop finished at ${elapsed()}`);
