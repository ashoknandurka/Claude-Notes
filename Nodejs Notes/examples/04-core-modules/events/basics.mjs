// file: events/basics.mjs
import { EventEmitter } from 'node:events';
const orders = new EventEmitter();

orders.on('placed', (o) => console.log('1 email for', o.id));
orders.once('placed', (o) => console.log('2 first order bonus for', o.id));
orders.prependListener('placed', () => console.log('0 runs first: prepended'));

console.log('before emit');
const hadListeners = orders.emit('placed', { id: 'A1' });
console.log('after emit (listeners ran synchronously):', hadListeners);
orders.emit('placed', { id: 'A2' });
console.log('nobody listens to "cancelled":', orders.emit('cancelled', {}));
