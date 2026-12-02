// file: events/event-target.mjs
const target = new EventTarget();
target.addEventListener('stock', (e) => console.log('EventTarget:', e.type, e.detail), { once: true });
target.dispatchEvent(new CustomEvent('stock', { detail: { sku: 'KB-1', left: 3 } }));
target.dispatchEvent(new CustomEvent('stock', { detail: 'ignored, once' }));

process.on('uncaughtException', (e) => console.log('listener error became uncaught:', e.message));
target.addEventListener('stock', () => { throw new Error('oops'); });
target.dispatchEvent(new Event('stock'));
console.log('dispatchEvent returned normally');
