// file: loop/nexttick-tla.mjs
await null;                                    // top-level await
Promise.resolve().then(() => console.log('promise'));
process.nextTick(() => console.log('nextTick'));
