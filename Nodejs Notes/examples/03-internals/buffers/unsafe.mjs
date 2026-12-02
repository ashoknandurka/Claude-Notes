// file: buffers/unsafe.mjs
// Fill a pool with "secrets", drop them, then look at new unsafe memory.
let leaked = false;
for (let round = 0; round < 200 && !leaked; round++) {
  let old = Array.from({ length: 200 }, () => Buffer.allocUnsafeSlow(4000).fill('s3cr3t-'));
  old = null;
  globalThis.gc?.();
  for (let i = 0; i < 200 && !leaked; i++) leaked = Buffer.allocUnsafeSlow(4000).includes('s3cr3t');
}
console.log('unsafe memory contained old data:', leaked);
console.log('Buffer.alloc is all zeros       :', Buffer.alloc(4000).every((x) => x === 0));
