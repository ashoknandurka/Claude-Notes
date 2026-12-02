// file: compare-globals.mjs
const names = [
  'window', 'document', 'XMLHttpRequest', 'alert',           // browser only
  'process', 'Buffer', 'setImmediate', 'global',             // Node only
  'globalThis', 'fetch', 'URL', 'AbortController',           // both
  'WebSocket', 'crypto', 'structuredClone', 'ReadableStream',
  'navigator', 'queueMicrotask',
];
for (const name of names) console.log(name.padEnd(16), name in globalThis);
