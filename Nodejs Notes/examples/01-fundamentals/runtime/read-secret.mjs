// file: runtime/read-secret.mjs
import { readFileSync } from 'node:fs';
console.log(readFileSync('/etc/hostname', 'utf8').length > 0 ? 'read it' : 'empty');
