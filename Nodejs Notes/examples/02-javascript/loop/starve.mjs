// file: loop/starve.mjs
const start = performance.now();
const ms = () => Math.round(performance.now() - start);
setTimeout(() => console.log(`timer due at 10 ms ran at ${ms()} ms`), 10);

const spin = (schedule) => { if (ms() < 200) schedule(() => spin(schedule)); };
spin(process.argv[2] === 'micro' ? queueMicrotask : setImmediate);
