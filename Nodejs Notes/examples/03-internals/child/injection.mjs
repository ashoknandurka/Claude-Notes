// file: child/injection.mjs
import { exec, execFile } from 'node:child_process';
import { promisify } from 'node:util';
const fromUser = 'photo.jpg; echo HACKED';          // a "file name" sent by a client

const a = await promisify(exec)(`echo resizing ${fromUser}`);
console.log('exec     ->', JSON.stringify(a.stdout));

const b = await promisify(execFile)('echo', ['resizing', fromUser]);
console.log('execFile ->', JSON.stringify(b.stdout));
