// file: callbacks/promisify.mjs
import { promisify } from 'node:util';

function chargeCard(amount, cb) {              // error-first callback style
  setTimeout(() => {
    if (amount <= 0) return cb(new Error('invalid amount'));
    cb(null, { id: 'ch_1', amount });
  }, 5);
}
const chargeCardAsync = promisify(chargeCard);

console.log(await chargeCardAsync(500));
await chargeCardAsync(-1).catch((e) => console.log('rejected:', e.message));
