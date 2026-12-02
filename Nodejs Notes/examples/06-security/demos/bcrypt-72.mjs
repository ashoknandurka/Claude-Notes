// file: demos/bcrypt-72.mjs
import bcrypt from 'bcryptjs';
import { hashPassword, verifyPassword } from '../src/lib/passwords.js';

const prefix = 'a'.repeat(72);
const stored = await bcrypt.hash(prefix + 'the real ending', 10);
console.log('bcrypt accepts a different ending:', await bcrypt.compare(prefix + 'ANYTHING', stored));

const argon = await hashPassword(prefix + 'the real ending');
console.log('argon2id accepts a different ending:', await verifyPassword(prefix + 'ANYTHING', argon));

let t = performance.now(); await bcrypt.hash('password', 10);
console.log('bcryptjs cost 10:', Math.round(performance.now() - t), 'ms (pure JavaScript: on the main thread)');
t = performance.now(); await hashPassword('password');
console.log('argon2id 19 MiB :', Math.round(performance.now() - t), 'ms (on the thread pool)');
