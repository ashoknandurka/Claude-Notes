// file: events/throwing.mjs
import { EventEmitter } from 'node:events';
const orders = new EventEmitter();
orders.on('placed', () => { throw new Error('email service down'); });
orders.on('placed', () => console.log('stock listener'));          // never runs

try { orders.emit('placed', { id: 'A1' }); }
catch (e) { console.log('the emitter caller got:', e.message); }

process.on('unhandledRejection', (e) => console.log('unhandledRejection:', e.message));
const asyncOrders = new EventEmitter();
asyncOrders.on('placed', async () => { throw new Error('async listener failed'); });
asyncOrders.emit('placed');
console.log('emit returned normally');
await new Promise((r) => setTimeout(r, 10));

const safe = new EventEmitter({ captureRejections: true });
safe.on('placed', async () => { throw new Error('captured'); });
safe.on('error', (e) => console.log('captureRejections sent it to "error":', e.message));
safe.emit('placed');
