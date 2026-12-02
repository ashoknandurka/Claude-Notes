// file: modules/esm-meta.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
console.log('file:', path.basename(import.meta.filename), '| dir:', path.basename(import.meta.dirname));
console.log('main:', import.meta.main);
console.log('typeof require:', typeof require, '| this:', this);
const require2 = createRequire(import.meta.url);
console.log('createRequire works:', require2('./counter.cjs').read());
const { default: pkg } = await import('./data.json', { with: { type: 'json' } });
console.log('json:', pkg);
