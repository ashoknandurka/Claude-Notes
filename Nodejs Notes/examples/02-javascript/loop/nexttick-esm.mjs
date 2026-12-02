// file: loop/nexttick-esm.mjs
Promise.resolve().then(() => console.log('promise'));
process.nextTick(() => console.log('nextTick'));
