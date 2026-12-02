// file: runtime/unhandled.mjs
process.on('exit', (code) => console.log('exit code', code));
async function chargeCard() { throw new Error('card declined'); }
chargeCard();                      // no await, no catch
setTimeout(() => console.log('this never prints'), 50);
