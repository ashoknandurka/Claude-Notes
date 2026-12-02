// file: errors/emitter.mjs
import { EventEmitter } from 'node:events';
const a = new EventEmitter();
a.on('error', (e) => console.log('handled:', e.message));
a.emit('error', new Error('socket closed'));
try { new EventEmitter().emit('error', new Error('nobody listens')); } catch (e) { console.log('thrown:', e.message); }
