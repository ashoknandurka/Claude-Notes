// file: thread-pool.mjs
import { pbkdf2 } from 'node:crypto';
const start = performance.now();
for (let i = 1; i <= 8; i++) {
  pbkdf2('secret', 'salt', 600_000, 64, 'sha512', () => {
    console.log(`hash ${i}: ${Math.round((performance.now() - start) / 10) * 10} ms`);
  });
}
