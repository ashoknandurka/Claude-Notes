// file: modules/use-live.mjs
import { count, increment } from './live.mjs';
increment();
console.log('live binding:', count);
try { count = 99; } catch (e) { console.log(e.name + ':', e.message); }
