// file: callbacks/zalgo.mjs
import { readFile } from 'node:fs';
const cache = new Map();

// WRONG: sometimes synchronous, sometimes asynchronous
function getFile(path, cb) {
  if (cache.has(path)) return cb(null, cache.get(path));
  readFile(path, 'utf8', (err, text) => {
    if (err) return cb(err);
    cache.set(path, text);
    cb(null, text);
  });
}
function demo(label, done) {
  let ready = false;
  getFile(import.meta.filename, () => { console.log(label, 'ready =', ready); done?.(); });
  ready = true;
}
demo('first call :', () => setTimeout(() => demo('second call:'), 5));
