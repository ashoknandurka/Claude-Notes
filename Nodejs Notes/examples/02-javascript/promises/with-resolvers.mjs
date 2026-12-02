// file: promises/with-resolvers.mjs
import { EventEmitter } from 'node:events';
const job = new EventEmitter();
const { promise, resolve, reject } = Promise.withResolvers();
job.once('done', resolve);
job.once('error', reject);
setTimeout(() => job.emit('done', 'invoice.pdf'), 5);
console.log(await promise);

const parse = (text) => Promise.try(() => JSON.parse(text));   // sync throw becomes rejection
await parse('{bad').catch((e) => console.log('rejected:', e.name));
