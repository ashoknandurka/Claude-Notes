// file: runtime/never-settles.mjs
console.log('before');
await new Promise(() => {});       // nothing will ever resolve this
console.log('after');
