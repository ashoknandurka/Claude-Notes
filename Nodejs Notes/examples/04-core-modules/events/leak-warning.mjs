// file: events/leak-warning.mjs
import { EventEmitter } from 'node:events';
const bus = new EventEmitter();
process.on('warning', (w) => console.log(w.name, '|', w.message.split('.')[0]));
for (let request = 0; request < 12; request++) bus.on('price-changed', () => {});   // one per request
await new Promise((r) => setTimeout(r, 10));
console.log('listeners now:', bus.listenerCount('price-changed'));
