// file: demos/secrets.mjs
import { execFileSync } from 'node:child_process';
import { inspect } from 'node:util';
import { loadConfig } from '../src/config.js';

process.env.ACCESS_TOKEN_SECRET = 'q'.repeat(43);
const config = loadConfig();
console.log('logged config  :', inspect(config).includes('qqqq') ? 'LEAKS THE SECRET' : 'secret redacted');
console.log('JSON of config :', JSON.stringify(config).includes('qqqq') ? 'LEAKS THE SECRET' : 'secret redacted');

// Child processes inherit the whole environment by default.
const child = (env) => execFileSync(process.execPath, ['-e', 'console.log(process.env.ACCESS_TOKEN_SECRET ? "child sees the secret" : "child does not")'],
  { env, encoding: 'utf8' }).trim();
console.log('default env    :', child(undefined));
console.log('minimal env    :', child({ PATH: process.env.PATH }));

// Secrets in URLs end up in logs and error messages.
try { await fetch('http://user:p4ssw0rd@localhost:1/?api_key=sk_live_123'); }
catch (e) { console.log('fetch error    :', e.message.includes('sk_live') || e.cause?.message?.includes('sk_live') ? 'contains the key' : 'no key in message'); }
try { new URL('http://user:p4ssw0rd@localhost/?api_key=sk_live_123').searchParams.get('x').trim(); }
catch { console.log('URL.href       :', new URL('http://user:p4ssw0rd@localhost/?api_key=sk_live_123').href); }
