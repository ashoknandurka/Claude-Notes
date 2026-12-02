// file: util/debuglog.mjs
import { debuglog } from 'node:util';
const log = debuglog('shop');                     // silent unless NODE_DEBUG includes "shop"
log('cache miss for %s', 'product:7');
console.log('enabled:', log.enabled);
