// file: modules/missing-export.mjs
console.log('never printed');
import { decrement } from './live.mjs';
