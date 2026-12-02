# Chapter 14 — Node.js Cheat Sheet

> **Goal:** the whole handbook on a few pages: commands, flags, defaults, snippets, checklists and decision tables, each with a link to
> the section that explains it. Use it to look something up quickly, to review before a design discussion, or to check a pull request.
>
> **How to use it:** every row is a reminder, not an explanation. The **More** column gives the section that explains it: `9.6` is
> chapter 9, section 6 (the [file list](00-README.md#1-files-and-status) has every chapter). Snippets and tables link directly. The
> [README](00-README.md) also has a [topic index](00-README.md#5-where-each-topic-is-explained) and a
> [glossary of easily confused terms](00-README.md#8-terms-that-are-often-confused); they are not repeated here.
>
> **Code:** [examples/14-cheat-sheet/](examples/14-cheat-sheet/). Every snippet on this page is a file there, and
> `sh run-all.sh` runs them all and checks that each listed flag and npm command exists. Results are identical on Node 24.23 and 26.14
> (npm 11.21).

---

## Table of contents

- [14.1 Commands and flags](#141-commands-and-flags)
- [14.2 Defaults worth knowing](#142-defaults-worth-knowing)
- [14.3 Event loop and async](#143-event-loop-and-async)
- [14.4 Modules](#144-modules)
- [14.5 Core modules](#145-core-modules)
- [14.6 Express 5](#146-express-5)
- [14.7 Security](#147-security)
- [14.8 Databases](#148-databases)
- [14.9 Queues, caching and reliability](#149-queues-caching-and-reliability)
- [14.10 Performance and debugging](#1410-performance-and-debugging)
- [14.11 Testing and code quality](#1411-testing-and-code-quality)
- [14.12 TypeScript](#1412-typescript)
- [14.13 Production](#1413-production)
- [14.14 Architecture and patterns](#1414-architecture-and-patterns)
- [14.15 Decision tables](#1415-decision-tables)
- [Best practices: the short list](#best-practices-the-short-list)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises: self-check](#practical-exercises-self-check)
- [Related files](#related-files)

---

## 14.1 Commands and flags

### node

```text
┌──────────────────────────────────┬─────────────────────────┬───────┐
│ Command                          │ Does                    │ More  │
╞══════════════════════════════════╪═════════════════════════╪═══════╡
│ node --watch src/server.js       │ Restart on file changes │ 1.6   │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --env-file-if-exists=.env   │ Load .env if present;   │ 1.6   │
│ app.js                           │ real env vars win       │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --run test                  │ Run a package.json      │ 1.9,  │
│                                  │ script, faster than npm │ 12.5  │
│                                  │ run; does not forward   │       │
│                                  │ signals                 │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --test                      │ Run tests: *.test.*,    │ 10.6  │
│                                  │ *-test.*, *_test.*,     │       │
│                                  │ test-*.*, test.* and    │       │
│                                  │ everything under test/  │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --test --test-only /        │ Run focused tests       │ 10.6  │
│ --test-name-pattern=x            │                         │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --test                      │ Coverage report         │ 10.7  │
│ --experimental-test-coverage     │                         │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node src/app.ts                  │ Run TypeScript directly │ 11.2  │
│                                  │ (type stripping);       │       │
│                                  │ --no-strip-types to     │       │
│                                  │ disable                 │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --inspect / --inspect-brk   │ Debugger on             │ 10.9  │
│ app.js                           │ 127.0.0.1:9229 (brk:    │       │
│                                  │ pause on first line)    │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --cpu-prof / --heap-prof    │ Write a CPU or          │ 9.3   │
│ app.js                           │ allocation profile on   │       │
│                                  │ exit                    │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node                             │ Heap snapshot on kill   │ 9.4   │
│ --heapsnapshot-signal=SIGUSR2    │ -USR2                   │       │
│ app.js                           │                         │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node                             │ Snapshot automatically  │ 9.4   │
│ --heapsnapshot-near-heap-limit=2 │ before a heap OOM       │       │
│ app.js                           │                         │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --report-on-signal app.js   │ Diagnostic report on    │ 12.10 │
│                                  │ kill -USR2 (contains    │       │
│                                  │ env vars)               │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --report-on-fatalerror /    │ Report when the process │ 12.10 │
│ --report-uncaught-exception      │ dies                    │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --max-old-space-size=192    │ Heap limit in MB; keep  │ 12.10 │
│ app.js                           │ below the container     │       │
│                                  │ limit                   │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --enable-source-maps        │ Stack traces point to   │ 1.6   │
│ dist/app.js                      │ the original source     │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --permission                │ Deny file,              │ 1.6   │
│ --allow-fs-read=./data app.js    │ child-process and       │       │
│                                  │ worker access by        │       │
│                                  │ default                 │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --trace-warnings app.js     │ Stack trace for each    │ 1.6   │
│                                  │ warning                 │       │
├──────────────────────────────────┼─────────────────────────┼───────┤
│ node --check file.js             │ Syntax check without    │ -     │
│                                  │ running                 │       │
└──────────────────────────────────┴─────────────────────────┴───────┘
```

`kill -USR1 <pid>` starts the inspector in a process that was started without `--inspect`
([section 12.10](12-Production-and-Deployment.md#1210-production-troubleshooting)).

### npm

```text
┌───────────────────────────┬────────────────────────────────┬───────┐
│ Command                   │ Does                           │ More  │
╞═══════════════════════════╪════════════════════════════════╪═══════╡
│ npm ci                    │ Clean install exactly from     │ 1.9   │
│                           │ package-lock.json; use in CI   │       │
│                           │ and Docker                     │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm ci --omit=dev         │ Production dependencies only   │ 12.3  │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm install pkg@1.2.3     │ Add a dependency at an exact   │ 1.9   │
│ --save-exact              │ version                        │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm outdated / npm update │ What is behind; update within  │ 10.12 │
│                           │ ranges                         │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm audit --omit=dev      │ Known vulnerabilities in what  │ 10.12 │
│ --audit-level=high        │ ships                          │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm ls pkg / npm explain  │ Why a package is installed     │ 10.12 │
│ pkg                       │                                │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm query ":attr(scripts, │ Find packages with install     │ 1.9   │
│ [postinstall])"           │ scripts                        │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm pkg set               │ Edit package.json from the     │ -     │
│ scripts.lint="eslint ."   │ shell                          │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm exec -- tool / npx    │ Run a package binary           │ 1.9   │
│ tool                      │                                │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm dedupe / npm prune    │ Remove duplicates and          │ 10.12 │
│                           │ extraneous packages            │       │
├───────────────────────────┼────────────────────────────────┼───────┤
│ npm pack --dry-run / npm  │ Inspect, version and publish a │ -     │
│ version patch / npm       │ package                        │       │
│ publish                   │                                │       │
└───────────────────────────┴────────────────────────────────┴───────┘
```

npm 12 turns install scripts off by default; allow them per package when one really needs a build step
([section 1.9](01-NodeJS-Fundamentals.md#19-npm-npx-and-packagejson)).

---

## 14.2 Defaults worth knowing

[snippets/defaults.cjs](examples/14-cheat-sheet/snippets/defaults.cjs), the same on Node 24 and 26:

```text
{
  node: 'v26.14.0',
  'server.keepAliveTimeout': 5000,
  'server.headersTimeout': 60000,
  'server.requestTimeout': 300000,
  'http.maxHeaderSize': 16384,
  'globalAgent.keepAlive': true,
  'events.defaultMaxListeners': 10,
  'Error.stackTraceLimit': 10,
  UV_THREADPOOL_SIZE: 'unset: 4 threads'
}
(node:526) TimeoutOverflowWarning: 2160000000 does not fit into a 32-bit signed integer.
Timeout duration was set to 1.
(Use `node --trace-warnings ...` to show where the warning was created)
a "25-day" timer fired after 1 ms
```

```text
┌──────────────────┬─────────────┬───────────────────────────────────┐
│ Default          │ Value       │ Why it matters                    │
╞══════════════════╪═════════════╪═══════════════════════════════════╡
│ keepAliveTimeout │ 5 s         │ Behind a load balancer, set it    │
│                  │             │ longer than the balancer's idle   │
│                  │             │ timeout, or requests fail with    │
│                  │             │ 502 (9.6)                         │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ requestTimeout   │ 300 s       │ Whole request including body;     │
│                  │             │ lower it for APIs                 │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ Thread pool      │ 4 threads   │ fs, dns.lookup, crypto, zlib      │
│                  │             │ share it (3.4);                   │
│                  │             │ UV_THREADPOOL_SIZE, set before    │
│                  │             │ start                             │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ Longest timer    │ 2^31-1 ms,  │ Longer values fire after 1 ms,    │
│                  │ about 24.8  │ with only a warning. Use a        │
│                  │ days        │ scheduler (8.5)                   │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ Max listeners    │ 10 per      │ A warning above it usually means  │
│                  │ event       │ a listener leak (9.4)             │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ Heap limit       │ From the    │ In small containers it can exceed │
│                  │ container's │ the container (12.10)             │
│                  │ memory      │                                   │
│                  │ limit       │                                   │
│                  │ (about half │                                   │
│                  │ above 1 GB) │                                   │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ Docker stop      │ 10 s        │ Then SIGKILL. Kubernetes: 30 s    │
│ grace            │             │ (12.9)                            │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ Unhandled        │ Process     │ Since Node 15 (1.6)               │
│ rejection        │ exits with  │                                   │
│                  │ code 1      │                                   │
└──────────────────┴─────────────┴───────────────────────────────────┘
```

---

## 14.3 Event loop and async

### Run order

[snippets/event-loop.cjs](examples/14-cheat-sheet/snippets/event-loop.cjs), inside an I/O callback:

```js
// file: snippets/event-loop.cjs   Run order inside an I/O callback (CommonJS, so the start is not inside a module evaluation).
const fs = require('node:fs');

fs.readFile(__filename, () => {
  setTimeout(() => console.log('5 setTimeout 0'), 0);
  setImmediate(() => console.log('4 setImmediate'));
  Promise.resolve().then(() => console.log('3 promise'));
  process.nextTick(() => console.log('2 nextTick'));
  console.log('1 sync');
});
```

```text
1 sync
2 nextTick
3 promise
4 setImmediate
5 setTimeout 0
```

Synchronous code, then **all** `process.nextTick` callbacks, then **all** promise reactions, then the next phase. Inside an I/O callback,
`setImmediate` (check phase) always runs before `setTimeout(0)` (timers phase, next iteration); at the top of the main module the order of
those two is not guaranteed. Details: [2.4](02-JavaScript-for-NodeJS.md#24-microtasks-and-macrotasks),
[3.2](03-NodeJS-Internals.md#32-event-loop-phases).

### Async toolkit

[snippets/async.mjs](examples/14-cheat-sheet/snippets/async.mjs):

```js
// file: snippets/async.mjs   Promise combinators, timeouts, cancellation, events as promises.
import { once } from 'node:events';
import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';

const ok = (v, ms) => sleep(ms).then(() => v);
const fail = (msg, ms) => sleep(ms).then(() => { throw new Error(msg); });

console.log('all       ', await Promise.all([ok('a', 10), ok('b', 5)]));
console.log('allSettled', (await Promise.allSettled([ok('a', 5), fail('x', 5)])).map((r) => r.status));
console.log('any       ', await Promise.any([fail('x', 1), ok('b', 5)]));
console.log('race      ', await Promise.race([ok('slow', 50), ok('fast', 5)]));

// Timeout any fetch-like operation that accepts a signal.
try {
  await sleep(1_000, null, { signal: AbortSignal.timeout(20) });
} catch (err) { console.log('timeout   ', err.name); }

// Cancel from outside, e.g. when the client disconnects.
const controller = new AbortController();
setTimeout(() => controller.abort(new Error('client went away')), 10);
try { await sleep(1_000, null, { signal: controller.signal }); } catch (err) { console.log('abort     ', err.message); }

// A promise you resolve later.
const { promise, resolve } = Promise.withResolvers();
setTimeout(() => resolve('done'), 5);
console.log('resolvers ', await promise);

// Sync throw and async rejection handled the same way.
console.log('try       ', await Promise.try(() => { throw new Error('sync'); }).catch((e) => e.message));

// Wait for one event.
const ee = new EventEmitter();
setTimeout(() => ee.emit('ready', 42), 5);
console.log('once      ', await once(ee, 'ready'));

// Limit concurrency without a library: N workers pull from one iterator.
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  const it = items.entries();
  await Promise.all(Array.from({ length: limit }, async () => {
    for (const [i, item] of it) results[i] = await fn(item);
  }));
  return results;
}
let running = 0, peak = 0;
const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
  peak = Math.max(peak, ++running); await sleep(5); running--; return n * 10;
});
console.log('mapLimit  ', out, 'peak concurrency', peak);
```

```text
all        [ 'a', 'b' ]
allSettled [ 'fulfilled', 'rejected' ]
any        b
race       fast
timeout    AbortError
abort      The operation was aborted
resolvers  done
try        sync
once       [ 42 ]
mapLimit   [ 10, 20, 30, 40, 50, 60 ] peak concurrency 2
```

```text
┌───────────────┬─────────────────────────┬──────────────────────────┐
│ Need          │ Use                     │ Not                      │
╞═══════════════╪═════════════════════════╪══════════════════════════╡
│ Several       │ Promise.all (fails      │ await in a loop: runs    │
│ independent   │ fast)                   │ them one by one          │
│ operations    │                         │                          │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Every result, │ Promise.allSettled      │ Promise.all plus catch   │
│ even failures │                         │ on each                  │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ First success │ Promise.any             │ Promise.race (first to   │
│               │                         │ settle, even a failure)  │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ A time limit  │ AbortSignal.timeout(ms) │ Promise.race with        │
│               │ passed as signal        │ setTimeout: the work     │
│               │                         │ keeps running            │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Many items,   │ Workers pulling from    │ Promise.all over 10,000  │
│ limited       │ one iterator (above),   │ items                    │
│ concurrency   │ or p-limit              │                          │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Sleep         │ await setTimeout(ms)    │ new Promise(r =>         │
│               │ from                    │ setTimeout(r, ms)), fine │
│               │ node:timers/promises    │ but longer               │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Callback API  │ util.promisify, or the  │ Wrapping by hand each    │
│ to promise    │ API's promises version  │ time                     │
└───────────────┴─────────────────────────┴──────────────────────────┘
```

Rules: always `await` or return a promise (no floating promises, [11.10](11-TypeScript-with-NodeJS.md#1110-type-aware-linting));
never `async` callbacks in `forEach`; CPU work over a few milliseconds goes to a worker thread
([3.7](03-NodeJS-Internals.md#37-worker-threads)).

---

## 14.4 Modules

```text
┌───────────┬──────────────────────────────────┬─────────────────────┐
│ Topic     │ ES modules                       │ CommonJS            │
╞═══════════╪══════════════════════════════════╪═════════════════════╡
│ Syntax    │ import / export                  │ require /           │
│           │                                  │ module.exports      │
├───────────┼──────────────────────────────────┼─────────────────────┤
│ Enabled   │ "type": "module", or .mjs        │ Default, or .cjs    │
│ by        │                                  │                     │
├───────────┼──────────────────────────────────┼─────────────────────┤
│ Loading   │ Asynchronous, static analysis,   │ Synchronous         │
│           │ top-level await                  │                     │
├───────────┼──────────────────────────────────┼─────────────────────┤
│ This      │ import.meta.dirname,             │ __dirname,          │
│ file's    │ import.meta.filename             │ __filename          │
│ path      │                                  │                     │
├───────────┼──────────────────────────────────┼─────────────────────┤
│ Load the  │ import cjs works (default =      │ require(esm) works  │
│ other     │ module.exports)                  │ on Node 24+ (no     │
│ kind      │                                  │ top-level await in  │
│           │                                  │ it)                 │
├───────────┼──────────────────────────────────┼─────────────────────┤
│ JSON      │ import data from './x.json' with │ require('./x.json') │
│           │ { type: 'json' }                 │                     │
├───────────┼──────────────────────────────────┼─────────────────────┤
│ Cache key │ Resolved URL (a query string     │ Resolved path       │
│           │ makes a new instance)            │                     │
└───────────┴──────────────────────────────────┴─────────────────────┘
```

[snippets/modules.cjs](examples/14-cheat-sheet/snippets/modules.cjs) loads an ES module with `require`:

```text
require(esm) hello cjs | default: esm default
__dirname    snippets
```

- **Prefix built-ins with `node:`** (`node:fs`), which cannot be shadowed by a package.
- **`exports` in package.json** controls what a package exposes; `imports` gives private aliases (`#lib/errors`).
- **Dual packages** (separate ESM and CommonJS builds) can load twice with separate state
  ([13.8](13-Backend-Architecture-and-Design-Patterns.md#138-the-singleton-pattern)).
- Details: [1.8](01-NodeJS-Fundamentals.md#18-commonjs-vs-es-modules).

---

## 14.5 Core modules

[snippets/core.mjs](examples/14-cheat-sheet/snippets/core.mjs):

```js
// file: snippets/core.mjs   The core-module calls used most often.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { parseArgs, styleText, inspect } from 'node:util';
import { AsyncLocalStorage } from 'node:async_hooks';

// Paths: this file's folder, without __dirname.
console.log('dirname    ', path.basename(import.meta.dirname), path.basename(import.meta.filename));

// Files: promises API; a temp folder that is always removed.
const dir = await mkdtemp(path.join(tmpdir(), 'cheat-'));
try {
  const file = path.join(dir, 'orders.json');
  await writeFile(file, JSON.stringify({ orders: 3 }));
  console.log('readFile   ', JSON.parse(await readFile(file, 'utf8')));
  // Streams: pipeline handles backpressure and errors, and closes everything.
  await pipeline(createReadStream(file), createGzip(), createWriteStream(`${file}.gz`));
  console.log('gzip bytes ', (await readFile(`${file}.gz`)).length > 0);
} finally {
  await rm(dir, { recursive: true, force: true });
}

// Crypto: ids, tokens, hashes, constant-time comparison.
console.log('uuid       ', randomUUID().length, '| token', randomBytes(32).toString('base64url').length, 'chars');
console.log('sha256     ', createHash('sha256').update('hello').digest('hex').slice(0, 16));
const a = Buffer.from('secret-a'), b = Buffer.from('secret-a');
console.log('timingSafe ', a.length === b.length && timingSafeEqual(a, b));

// CLI arguments without a library.
const { values, positionals } = parseArgs({
  args: ['--port', '8080', '--verbose', 'serve'], allowPositionals: true,
  options: { port: { type: 'string', short: 'p' }, verbose: { type: 'boolean' } },
});
console.log('parseArgs  ', values, positionals);

// Request context without passing it through every call.
const als = new AsyncLocalStorage();
await als.run({ requestId: 'r-1' }, async () => {
  await new Promise((r) => setTimeout(r, 1));
  console.log('ALS        ', als.getStore());
});

console.log('inspect    ', inspect({ a: { b: { c: { d: 1 } } } }, { depth: 0 }));
// styleText skips the colour codes when stdout is not a terminal (piped, in CI, in a container log).
console.log('styleText  ', JSON.stringify(styleText('green', 'ok')), JSON.stringify(styleText('green', 'ok', { validateStream: false })));
```

```text
dirname     snippets core.mjs
readFile    { orders: 3 }
gzip bytes  true
uuid        36 | token 43 chars
sha256      2cf24dba5fb0a30e
timingSafe  true
parseArgs   [Object: null prototype] { port: '8080', verbose: true } [ 'serve' ]
ALS         { requestId: 'r-1' }
inspect     { a: [Object] }
styleText   "ok" "\u001b[32mok\u001b[39m"
```

`styleText` leaves out the colour codes when output is not a terminal (piped, CI, container logs); `validateStream: false` forces them.

```text
┌────────────────┬───────────────────────────────────────────┬───────┐
│ Need           │ Module and API                            │ More  │
╞════════════════╪═══════════════════════════════════════════╪═══════╡
│ Read or write  │ node:fs/promises readFile, writeFile,     │ 4.2   │
│ files          │ mkdir, rm, stat                           │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Large files,   │ node:fs streams + node:stream/promises    │ 3.10, │
│ transforms     │ pipeline                                  │ 4.6   │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Paths          │ node:path join, resolve, basename;        │ 4.3   │
│                │ import.meta.dirname                       │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ HTTP server    │ node:http createServer, or Express        │ 4.4   │
├────────────────┼───────────────────────────────────────────┼───────┤
│ HTTP client    │ fetch (built in) with AbortSignal.timeout │ 4.4   │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Events         │ node:events EventEmitter, once, on        │ 4.5   │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Binary data    │ Buffer; base64url for tokens              │ 4.7   │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Ids, tokens,   │ node:crypto randomUUID, randomBytes,      │ 4.8   │
│ hashes         │ createHash, timingSafeEqual               │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Passwords      │ crypto.argon2 (Argon2id) or scrypt        │ 6.2   │
├────────────────┼───────────────────────────────────────────┼───────┤
│ CLI arguments  │ node:util parseArgs                       │ 4.10  │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Debug output   │ node:util inspect, styleText              │ 4.11  │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Timers as      │ node:timers/promises setTimeout,          │ 4.12  │
│ promises       │ setInterval                               │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Compression    │ node:zlib gzip, brotli, zstd              │ 4.13  │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Request        │ node:async_hooks AsyncLocalStorage        │ 4.14  │
│ context        │                                           │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ CPU-heavy work │ node:worker_threads Worker                │ 3.7   │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Other programs │ node:child_process execFile, spawn (never │ 3.6   │
│                │ exec with user input)                     │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Tests          │ node:test, node:assert/strict             │ 10.6  │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Embedded SQL   │ node:sqlite DatabaseSync                  │ 13.4  │
│ database       │                                           │       │
└────────────────┴───────────────────────────────────────────┴───────┘
```

---

## 14.6 Express 5

[snippets/express-app.mjs](examples/14-cheat-sheet/snippets/express-app.mjs), tested in
[test/express-app.test.js](examples/14-cheat-sheet/test/express-app.test.js):

```js
// file: snippets/express-app.mjs   An Express 5 skeleton: validation, async errors, 404, error handler.
import express from 'express';
import { z } from 'zod';

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const createProduct = z.object({ name: z.string().min(1), priceCents: z.number().int().positive() });
const validate = (schema) => (req, res, next) => { req.body = schema.parse(req.body); next(); };

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const products = new Map();
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.post('/products', validate(createProduct), (req, res) => {
    const product = { id: String(products.size + 1), ...req.body };
    products.set(product.id, product);
    res.status(201).location(`/products/${product.id}`).json(product);
  });
  // Express 5: a rejected promise from an async handler goes to the error handler. No try/catch needed.
  app.get('/products/:id', async (req, res) => {
    const product = products.get(req.params.id);
    if (!product) throw new HttpError(404, 'not_found', 'Product not found');
    res.json(product);
  });

  app.use((req, res) => res.status(404).json({ error: 'not_found' }));
  // Four parameters: Express recognizes an error handler by its length.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'invalid_request', issues: err.issues });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
    console.error(err);
    res.status(500).json({ error: 'internal' });
  });
  return app;
}
```

```text
┌─────────────┬───────────────────────────────────────────────┬──────┐
│ Remember    │ Detail                                        │ More │
╞═════════════╪═══════════════════════════════════════════════╪══════╡
│ Middleware  │ Parsers, request id, logging, security,       │ 5.4  │
│ order       │ routes, 404, error handler last               │      │
│ matters     │                                               │      │
├─────────────┼───────────────────────────────────────────────┼──────┤
│ Async       │ Express 5 forwards rejected promises to the   │ 5.7  │
│ errors      │ error handler                                 │      │
├─────────────┼───────────────────────────────────────────────┼──────┤
│ Error       │ Exactly four parameters (err, req, res, next) │ 5.7  │
│ handler     │                                               │      │
├─────────────┼───────────────────────────────────────────────┼──────┤
│ req.query   │ A getter in Express 5: read-only; validate    │ 5.9  │
│             │ into a new object                             │      │
├─────────────┼───────────────────────────────────────────────┼──────┤
│ Path syntax │ Express 5: /*splat and {/:optional}; no regex │ 5.6  │
│             │ characters in strings                         │      │
├─────────────┼───────────────────────────────────────────────┼──────┤
│ Body limit  │ express.json({ limit }) to bound request size │ 5.5  │
├─────────────┼───────────────────────────────────────────────┼──────┤
│ trust proxy │ Set to the real number of proxies, or clients │ 12.8 │
│             │ can fake their IP                             │      │
├─────────────┼───────────────────────────────────────────────┼──────┤
│ app vs      │ createApp() returns the app; server.js        │ 5.14 │
│ server      │ listens. Tests use the app                    │      │
└─────────────┴───────────────────────────────────────────────┴──────┘
```

### Status codes

```text
┌─────────┬─────────────────────────────────┬────────────────────────┐
│ Code    │ Meaning                         │ Typical case           │
╞═════════╪═════════════════════════════════╪════════════════════════╡
│ 200 /   │ OK / created (with Location) /  │ GET / POST / DELETE    │
│ 201 /   │ no body                         │                        │
│ 204     │                                 │                        │
├─────────┼─────────────────────────────────┼────────────────────────┤
│ 400     │ Malformed or invalid input      │ Schema validation      │
│         │                                 │ failed                 │
├─────────┼─────────────────────────────────┼────────────────────────┤
│ 401 /   │ Not authenticated /             │ Missing token / wrong  │
│ 403     │ authenticated but not allowed   │ role                   │
├─────────┼─────────────────────────────────┼────────────────────────┤
│ 404     │ Not found, or not yours         │ Another user's order   │
│         │                                 │ (6.7)                  │
├─────────┼─────────────────────────────────┼────────────────────────┤
│ 409     │ Conflict with current state     │ Out of stock,          │
│         │                                 │ duplicate, version     │
│         │                                 │ mismatch               │
├─────────┼─────────────────────────────────┼────────────────────────┤
│ 413 /   │ Body too large / unsupported    │ Upload limits          │
│ 415     │ type                            │                        │
├─────────┼─────────────────────────────────┼────────────────────────┤
│ 422     │ Well-formed but breaks a        │ Unknown product in an  │
│         │ business rule                   │ order                  │
├─────────┼─────────────────────────────────┼────────────────────────┤
│ 429     │ Too many requests, with         │ Rate limit             │
│         │ Retry-After                     │                        │
├─────────┼─────────────────────────────────┼────────────────────────┤
│ 500 /   │ Bug / bad upstream / not ready  │ Shutdown sends 503 on  │
│ 502 /   │ / upstream timeout              │ readiness              │
│ 503 /   │                                 │                        │
│ 504     │                                 │                        │
└─────────┴─────────────────────────────────┴────────────────────────┘
```

---

## 14.7 Security

```text
┌───────────────┬────────────────────────────────────────────┬───────┐
│ Area          │ Checklist                                  │ More  │
╞═══════════════╪════════════════════════════════════════════╪═══════╡
│ Passwords     │ Argon2id; same response and timing for     │ 6.2   │
│               │ unknown user and wrong password            │       │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Sessions      │ HttpOnly, Secure, SameSite cookies;        │ 6.3   │
│               │ regenerate id at login                     │       │
├───────────────┼────────────────────────────────────────────┼───────┤
│ JWT           │ Short-lived; pin algorithm, issuer,        │ 6.4,  │
│               │ audience; refresh tokens rotated and       │ 6.5   │
│               │ revocable                                  │       │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Authorization │ On every route; scope queries to the user; │ 6.7   │
│               │ default deny                               │       │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Input         │ Validate every body, query and param with  │ 5.9   │
│               │ a schema; allow-list fields                │       │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Injection     │ Parameterized SQL; schemas against NoSQL   │ 6.12  │
│               │ operators; no exec with input              │       │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Browser       │ CORS allow-list; CSRF protection for       │ 6.9 - │
│               │ cookie auth; CSP via Helmet                │ 6.13  │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Abuse         │ Rate limits per IP and per account; body   │ 6.14  │
│               │ size limits                                │       │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Secrets       │ Validated at startup; files from a secret  │ 6.15, │
│               │ manager; never logged or in images         │ 12.8  │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Dependencies  │ npm ci, npm audit in CI, install scripts   │ 10.12 │
│               │ off, review new packages                   │       │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Runtime       │ Non-root, read-only filesystem, no         │ 12.3, │
│               │ capabilities, supported LTS                │ 12.8  │
├───────────────┼────────────────────────────────────────────┼───────┤
│ Errors        │ Generic 500 to clients, details in logs    │ 12.2  │
│               │ with a request id                          │       │
└───────────────┴────────────────────────────────────────────┴───────┘
```

---

## 14.8 Databases

### PostgreSQL with pg

```js
// From examples/07-databases/src/pg/pool.js and transaction.js (section 7.7, 7.8)
const pool = new pg.Pool({
  connectionString, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000,
  statement_timeout: 10_000, idle_in_transaction_session_timeout: 30_000, application_name: 'shop-api',
});
pool.on('error', (err) => log.error(err));             // or an idle connection error crashes the process

const client = await pool.connect();                   // a transaction needs ONE client
try {
  await client.query('BEGIN');
  await client.query('UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1', [qty, id]);
  await client.query('COMMIT');
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  throw err;
} finally {
  client.release();                                    // always, or the pool slowly runs out
}
```

```text
┌───────────────────────────────────┬─────────────────────────┬──────┐
│ Rule                              │ Why                     │ More │
╞═══════════════════════════════════╪═════════════════════════╪══════╡
│ Parameters ($1), never string     │ SQL injection           │ 6.12 │
│ concatenation                     │                         │      │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ Pool size x instances <=          │ Too many connections    │ 7.7, │
│ max_connections minus headroom    │ refuse new ones         │ 9.7  │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ One client per transaction;       │ Each pool.query may use │ 7.8  │
│ pool.query never for BEGIN        │ a different connection  │      │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ Check and change in one statement │ No lost updates under   │ 7.8  │
│ (WHERE stock >= $1)               │ concurrency             │      │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ Retry the whole transaction on    │ Serialization failures  │ 7.8  │
│ 40001 and 40P01                   │ and deadlocks are       │      │
│                                   │ expected                │      │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ No transaction across a network   │ Locks held for seconds  │ 13.5 │
│ call                              │                         │      │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ Migrations: versioned,            │ Old and new code run    │ 7.9  │
│ append-only, backward compatible  │ together during deploys │      │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ Index what you filter and sort    │ Full scans grow with    │ 7.12 │
│ by; check with EXPLAIN            │ the table               │      │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ Keyset pagination for large or    │ OFFSET gets slower and  │ 5.10 │
│ live data                         │ skips or repeats rows   │      │
├───────────────────────────────────┼─────────────────────────┼──────┤
│ Money as integer cents;           │ Rounding errors; time   │ 7.6  │
│ timestamps as timestamptz         │ zones                   │      │
└───────────────────────────────────┴─────────────────────────┴──────┘
```

### MongoDB with Mongoose

```text
┌────────────────────────────────────┬────────────────────────┬──────┐
│ Rule                               │ Why                    │ More │
╞════════════════════════════════════╪════════════════════════╪══════╡
│ Embed what is read together;       │ 16 MB document limit,  │ 7.3  │
│ reference what grows without limit │ write amplification    │      │
├────────────────────────────────────┼────────────────────────┼──────┤
│ Indexes match query shape          │ ESR rule; check with   │ 7.4  │
│ (equality, sort, range)            │ explain()              │      │
├────────────────────────────────────┼────────────────────────┼──────┤
│ lean() for read-only queries       │ Plain objects, much    │ 7.3  │
│                                    │ less memory            │      │
├────────────────────────────────────┼────────────────────────┼──────┤
│ sanitizeFilter, or schemas,        │ NoSQL injection        │ 6.12 │
│ against $ operators in input       │                        │      │
├────────────────────────────────────┼────────────────────────┼──────┤
│ Transactions need a replica set    │ Standalone servers     │ 7.8  │
│                                    │ reject them            │      │
└────────────────────────────────────┴────────────────────────┴──────┘
```

---

## 14.9 Queues, caching and reliability

```text
┌─────────────┬──────────────────┬────────────────────────────┬──────┐
│ Tool        │ Use for          │ Remember                   │ More │
╞═════════════╪══════════════════╪════════════════════════════╪══════╡
│ BullMQ +    │ Background jobs, │ Idempotent jobs; attempts  │ 8.3  │
│ Redis       │ retries, delays, │ with backoff; graceful     │ -    │
│             │ schedules        │ worker close               │ 8.5  │
├─────────────┼──────────────────┼────────────────────────────┼──────┤
│ Cache-aside │ Expensive reads  │ TTL plus jitter; delete on │ 8.6, │
│ with Redis  │                  │ write; stampede protection │ 8.7  │
├─────────────┼──────────────────┼────────────────────────────┼──────┤
│ WebSockets  │ Two-way,         │ Heartbeats; backpressure;  │ 8.8  │
│ (ws)        │ low-latency      │ auth at upgrade            │      │
├─────────────┼──────────────────┼────────────────────────────┼──────┤
│ Server-Sent │ Server-to-client │ Clean up subscriptions on  │ 8.9  │
│ Events      │ updates over     │ close                      │      │
│             │ HTTP             │                            │      │
├─────────────┼──────────────────┼────────────────────────────┼──────┤
│ Idempotency │ Safe retries of  │ Store key + response; same │ 8.12 │
│ keys        │ POST             │ key returns same result    │      │
├─────────────┼──────────────────┼────────────────────────────┼──────┤
│ Retries     │ Transient        │ Exponential backoff +      │ 8.13 │
│             │ failures         │ jitter; only idempotent    │      │
│             │                  │ operations                 │      │
├─────────────┼──────────────────┼────────────────────────────┼──────┤
│ Circuit     │ Failing          │ Fail fast while open;      │ 8.14 │
│ breaker     │ dependencies     │ probe in half-open         │      │
├─────────────┼──────────────────┼────────────────────────────┼──────┤
│ Outbox      │ Events that must │ Write event in the same    │ 8.11 │
│             │ not be lost      │ transaction; relay         │      │
│             │                  │ publishes                  │      │
└─────────────┴──────────────────┴────────────────────────────┴──────┘
```

---

## 14.10 Performance and debugging

```text
┌─────────────────────┬──────────────────────────────────────┬───────┐
│ Symptom             │ First tool                           │ More  │
╞═════════════════════╪══════════════════════════════════════╪═══════╡
│ Slow responses, CPU │ --cpu-prof, flame graph; event loop  │ 9.3   │
│ high                │ delay metric                         │       │
├─────────────────────┼──────────────────────────────────────┼───────┤
│ Slow responses, CPU │ Timing per downstream call; pool     │ 9.1,  │
│ low                 │ wait time; EXPLAIN                   │ 7.12  │
├─────────────────────┼──────────────────────────────────────┼───────┤
│ Requests stall for  │ Event loop blocked:                  │ 9.2   │
│ everyone            │ monitorEventLoopDelay, profile       │       │
├─────────────────────┼──────────────────────────────────────┼───────┤
│ Memory grows until  │ Two heap snapshots, compare; look at │ 9.4   │
│ restart             │ retainers                            │       │
├─────────────────────┼──────────────────────────────────────┼───────┤
│ Errors under load   │ Load shedding, pool and timeout      │ 9.8   │
│                     │ settings, autocannon                 │       │
├─────────────────────┼──────────────────────────────────────┼───────┤
│ Works locally,      │ Exit code, OOMKilled, diagnostic     │ 12.10 │
│ fails in production │ report                               │       │
└─────────────────────┴──────────────────────────────────────┴───────┘
```

- **Measure before and after** with a load test (`autocannon`) and the same data ([9.1](09-Performance-and-Scalability.md#91-performance-optimization-measure-first)).
- **Scale out** with stateless instances behind a load balancer; one process per container ([9.5](09-Performance-and-Scalability.md#95-horizontal-vs-vertical-scaling)).
- **Health**: liveness says "restart me", readiness says "send me traffic"; never check dependencies in liveness ([9.9](09-Performance-and-Scalability.md#99-health-checks)).
- **Logs**: JSON to stdout, a request id on every line, secrets redacted ([9.11](09-Performance-and-Scalability.md#911-logging)).
- **Metrics**: rate, errors, duration per route; event loop delay; heap; pool usage ([9.12](09-Performance-and-Scalability.md#912-monitoring)).

---

## 14.11 Testing and code quality

[test/express-app.test.js](examples/14-cheat-sheet/test/express-app.test.js):

```js
// file: test/express-app.test.js   node:test + fetch against a real server on a random port.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../snippets/express-app.mjs';

let server, base;
before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

test('creates and reads a product', async () => {
  const res = await post('/products', JSON.stringify({ name: 'Keyboard', priceCents: 8999 }));
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('location'), '/products/1');
  assert.deepEqual(await (await fetch(`${base}/products/1`)).json(), { id: '1', name: 'Keyboard', priceCents: 8999 });
});

test('errors become status codes', async () => {
  assert.equal((await post('/products', JSON.stringify({ name: '' }))).status, 400);
  assert.equal((await post('/products', '{not json')).status, 400);
  assert.equal((await fetch(`${base}/products/99`)).status, 404);
  assert.equal((await fetch(`${base}/nope`)).status, 404);
});

test('mock a function and fake timers', (t) => {
  const send = t.mock.fn(() => 'sent');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  setTimeout(() => send('alice'), 1_000);
  t.mock.timers.tick(999);
  assert.equal(send.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.deepEqual(send.mock.calls[0].arguments, ['alice']);
});
```

```text
┌───────────────────────┬───────────────────────────────────┬────────┐
│ Practice              │ Detail                            │ More   │
╞═══════════════════════╪═══════════════════════════════════╪════════╡
│ Test pyramid          │ Many unit tests, fewer            │ 10.1   │
│                       │ integration, few end-to-end       │        │
├───────────────────────┼───────────────────────────────────┼────────┤
│ Inject dependencies   │ Fakes as parameters, not module   │ 10.3   │
│                       │ mocks                             │        │
├───────────────────────┼───────────────────────────────────┼────────┤
│ Real databases in     │ Containers; a schema or database  │ 10.4   │
│ integration tests     │ per test file                     │        │
├───────────────────────┼───────────────────────────────────┼────────┤
│ Test the HTTP layer   │ listen(0), fetch or Supertest     │ 10.5   │
│ against a real server │                                   │        │
├───────────────────────┼───────────────────────────────────┼────────┤
│ Fake time             │ t.mock.timers, or inject a clock  │ 10.3   │
├───────────────────────┼───────────────────────────────────┼────────┤
│ Coverage is a floor,  │ Lines run, not lines checked      │ 10.7   │
│ not a goal            │                                   │        │
├───────────────────────┼───────────────────────────────────┼────────┤
│ Mutation testing      │ Change the code; a good test      │ 10.8   │
│                       │ suite fails                       │        │
├───────────────────────┼───────────────────────────────────┼────────┤
│ Lint and format in CI │ ESLint (type-aware for            │ 10.10, │
│                       │ TypeScript), Prettier             │ 11.10  │
└───────────────────────┴───────────────────────────────────┴────────┘
```

---

## 14.12 TypeScript

```jsonc
// From examples/11-typescript/tsconfig.json (section 11.3): checking only; Node runs the .ts files.
{
  "compilerOptions": {
    "target": "es2024", "module": "nodenext", "lib": ["es2024"], "types": ["node"],
    "strict": true, "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true,
    "erasableSyntaxOnly": true, "verbatimModuleSyntax": true, "allowImportingTsExtensions": true,
    "noEmit": true, "skipLibCheck": true
  }
}
```

```text
┌────────────────────┬───────────────────────────────────────┬───────┐
│ Remember           │ Detail                                │ More  │
╞════════════════════╪═══════════════════════════════════════╪═══════╡
│ TypeScript 7 (tsc) │ typescript-eslint still needs the     │ 11.2  │
│ checks about 6x    │ TypeScript 6 API package              │       │
│ faster than 6      │                                       │       │
├────────────────────┼───────────────────────────────────────┼───────┤
│ types: ["node"]    │ TypeScript 6+ includes no @types      │ 11.3  │
│                    │ packages unless listed                │       │
├────────────────────┼───────────────────────────────────────┼───────┤
│ Type stripping     │ No enum, namespace or parameter       │ 11.2  │
│                    │ properties; import type for types     │       │
├────────────────────┼───────────────────────────────────────┼───────┤
│ Types from schemas │ z.infer at every boundary: body, env, │ 11.7  │
│                    │ rows, other services                  │       │
├────────────────────┼───────────────────────────────────────┼───────┤
│ unknown, then      │ Not any; catch (err: unknown)         │ 11.9  │
│ narrow             │                                       │       │
├────────────────────┼───────────────────────────────────────┼───────┤
│ Type-check in CI   │ Tests run with stripping and ignore   │ 11.11 │
│ separately         │ type errors                           │       │
└────────────────────┴───────────────────────────────────────┴───────┘
```

---

## 14.13 Production

```dockerfile
# From examples/12-production/Dockerfile (section 12.3), shortened
FROM node:26.14.0-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:26.14.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
CMD ["node", "src/server.js"]
```

```text
┌──────────────────────────────────┬──────────────────────────┬──────┐
│ Rule                             │ Why                      │ More │
╞══════════════════════════════════╪══════════════════════════╪══════╡
│ Validate configuration at        │ Bad deploys never become │ 12.1 │
│ startup; distinct exit code      │ healthy                  │      │
├──────────────────────────────────┼──────────────────────────┼──────┤
│ NODE_ENV=production in the image │ Express otherwise sends  │ 12.2 │
│                                  │ stack traces to clients  │      │
├──────────────────────────────────┼──────────────────────────┼──────┤
│ Exec-form CMD, never npm start   │ Only then does SIGTERM   │ 12.5 │
│                                  │ reach Node               │      │
├──────────────────────────────────┼──────────────────────────┼──────┤
│ Handle SIGTERM: readiness off,   │ No failed requests       │ 9.10 │
│ delay, close, exit               │ during deploys           │      │
├──────────────────────────────────┼──────────────────────────┼──────┤
│ Grace period > shutdown deadline │ Or SIGKILL arrives       │ 12.9 │
│ > slowest request + readiness    │ mid-shutdown             │      │
│ delay                            │                          │      │
├──────────────────────────────────┼──────────────────────────┼──────┤
│ Build once per commit, tag with  │ The tested image is the  │ 12.4 │
│ the commit                       │ deployed image           │      │
├──────────────────────────────────┼──────────────────────────┼──────┤
│ Rolling, blue-green or canary;   │ Zero downtime; old and   │ 12.6 │
│ backward-compatible changes      │ new run together         │      │
├──────────────────────────────────┼──────────────────────────┼──────┤
│ Secrets as files, not env vars   │ Visible in docker        │ 12.8 │
│ or build args                    │ inspect and docker       │      │
│                                  │ history                  │      │
├──────────────────────────────────┼──────────────────────────┼──────┤
│ Logs to stdout with the version; │ Find which release       │ 12.7 │
│ rotation by the platform         │ failed                   │      │
└──────────────────────────────────┴──────────────────────────┴──────┘
```

### Exit codes

```text
┌──────────────┬─────────────────────────────────────────────────────┐
│ Exit         │ Meaning                                             │
╞══════════════╪═════════════════════════════════════════════════════╡
│ 0            │ Clean exit                                          │
├──────────────┼─────────────────────────────────────────────────────┤
│ 1            │ Uncaught exception or unhandled rejection           │
├──────────────┼─────────────────────────────────────────────────────┤
│ 78           │ Invalid configuration (convention used in chapter   │
│              │ 12)                                                 │
├──────────────┼─────────────────────────────────────────────────────┤
│ 134 or 139   │ V8 heap exhausted (139 measured here on Node 24 and │
│              │ 26)                                                 │
├──────────────┼─────────────────────────────────────────────────────┤
│ 137 +        │ Container memory limit hit                          │
│ OOMKilled    │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ 137 without  │ SIGKILL after the grace period                      │
│ OOMKilled    │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ 143          │ SIGTERM with no handler                             │
└──────────────┴─────────────────────────────────────────────────────┘
```

---

## 14.14 Architecture and patterns

```text
┌────────────┬──────────────────────────────────────────────┬────────┐
│ Pattern    │ One line                                     │ More   │
╞════════════╪══════════════════════════════════════════════╪════════╡
│ Layers     │ Controller (HTTP) -> service (use case) ->   │ 13.3   │
│            │ domain (rules) and repository (data)         │        │
├────────────┼──────────────────────────────────────────────┼────────┤
│ MVC        │ Controller translates; view (presenter)      │ 13.2   │
│            │ decides the response shape                   │        │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Repository │ Domain-shaped data access; one contract test │ 13.4,  │
│            │ for every implementation                     │ 7.11   │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Service    │ One method per use case; owns the            │ 13.5   │
│ layer      │ transaction boundary                         │        │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Dependency │ Pass collaborators in; wire them in one      │ 13.6   │
│ injection  │ composition root                             │        │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Factory    │ createX(config) picks the implementation     │ 13.7   │
│            │ once, at startup                             │        │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Singleton  │ Module state is shared, but not always       │ 13.8   │
│            │ single; prefer the composition root          │        │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Strategy   │ Registry of interchangeable functions        │ 13.9   │
│            │ instead of a growing switch                  │        │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Observer   │ Publish after commit; subscribers cannot     │ 13.10, │
│            │ break the publisher                          │ 4.5    │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Middleware │ next() chains around HTTP and use cases;     │ 13.11, │
│            │ steps form an onion                          │ 5.4    │
├────────────┼──────────────────────────────────────────────┼────────┤
│ Modular    │ Modules by feature with public APIs;         │ 13.12  │
│ monolith   │ boundaries enforced by a test                │        │
└────────────┴──────────────────────────────────────────────┴────────┘
```

---

## 14.15 Decision tables

```text
┌────────────────┬───────────────────────────────────────────┬───────┐
│ Question       │ Answer                                    │ More  │
╞════════════════╪═══════════════════════════════════════════╪═══════╡
│ Worker thread, │ CPU work: worker; another program: child  │ 3.8   │
│ child process  │ process; more cores: more containers      │       │
│ or cluster?    │ (cluster rarely)                          │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Sessions or    │ Browser app on your domain: sessions;     │ 6.6   │
│ JWT?           │ many services or third parties: short JWT │       │
│                │ + refresh                                 │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ PostgreSQL or  │ Relations, transactions, reporting:       │ 7.1   │
│ MongoDB?       │ PostgreSQL; document-shaped, flexible     │       │
│                │ data: MongoDB                             │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ ORM or SQL?    │ Prisma for productivity and types; pg for │ 7.10  │
│                │ full control and complex SQL              │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Event, queue   │ Need the result now: call; must survive a │ 8.1   │
│ or direct      │ crash: queue; several reactions: event    │       │
│ call?          │                                           │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ WebSockets or  │ Two-way: WebSockets; server-to-client     │ 8.9   │
│ SSE?           │ only: SSE                                 │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Cache it?      │ Read often, change rarely, staleness      │ 8.6   │
│                │ acceptable; measure the hit rate          │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Scale up or    │ Out, with stateless instances; up for     │ 9.5   │
│ out?           │ databases first                           │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Jest, Vitest   │ New project, no build: node:test; Vite or │ 10.6  │
│ or node:test?  │ TypeScript-heavy: Vitest; existing: keep  │       │
│                │ Jest                                      │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Run .ts        │ Develop and test with stripping; compile  │ 11.2  │
│ directly or    │ for production if startup or tooling      │       │
│ compile?       │ needs it                                  │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Deployment     │ Default rolling; blue-green for instant   │ 12.6  │
│ strategy?      │ rollback; canary for risky changes        │       │
├────────────────┼───────────────────────────────────────────┼───────┤
│ Monolith or    │ Modular monolith first; extract for team, │ 13.12 │
│ microservices? │ scaling or isolation reasons              │       │
└────────────────┴───────────────────────────────────────────┴───────┘
```

---

## Best practices: the short list

1. **Never block the event loop**: async I/O, workers for CPU, limits on input size.
2. **Validate everything at the edge**: requests, environment, responses of other services.
3. **Handle every promise**; let unexpected errors crash, and let a supervisor restart.
4. **Authenticate and authorize every route**; scope every query to the user.
5. **Parameterize queries; keep transactions short** and off the network.
6. **Make operations idempotent** before adding retries.
7. **Measure before optimizing**, and after.
8. **Test behaviour through the public interface**, with real databases for integration tests.
9. **Strict TypeScript, types from schemas**, type-check in CI.
10. **One image per commit, exec-form CMD, graceful shutdown, zero-downtime deploys.**
11. **Organize by feature, inject dependencies**, enforce boundaries with tests.
12. **Logs, metrics and health checks from day one**, with a request id and the version.

---

## Common mistakes

```text
┌──────────────────────────────┬──────────────────────────────┬──────┐
│ Mistake                      │ Fix                          │ More │
╞══════════════════════════════╪══════════════════════════════╪══════╡
│ await inside a loop for      │ Promise.all, or a            │ 14.3 │
│ independent work             │ concurrency limit            │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ async callback in forEach    │ for...of with await, or      │ 2.7  │
│                              │ Promise.all with map         │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ Synchronous crypto or JSON   │ Worker thread, streaming,    │ 9.2  │
│ on large input in a handler  │ size limits                  │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ Missing return after         │ return                       │ 5.5  │
│ res.send in middleware       │ res.status(...).json(...)    │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ pool.query('BEGIN')          │ One client for the whole     │ 7.8  │
│                              │ transaction                  │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ Secrets in logs, URLs, env   │ Redaction; files; minimal    │ 6.15 │
│ vars of child processes      │ env                          │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ Comparing secrets with ===   │ timingSafeEqual on           │ 4.8  │
│                              │ equal-length buffers         │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ CMD npm start in Docker      │ CMD ["node",                 │ 12.5 │
│                              │ "src/server.js"]             │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ NODE_ENV unset in production │ Set it in the image; own     │ 12.2 │
│                              │ error handler                │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ Timers longer than 24.8 days │ A scheduler or a stored due  │ 14.2 │
│                              │ date                         │      │
├──────────────────────────────┼──────────────────────────────┼──────┤
│ Module-level state in tests  │ Create per test; inject      │ 13.8 │
└──────────────────────────────┴──────────────────────────────┴──────┘
```

---

## Key takeaways

- **The runtime**: one JavaScript thread, an event loop, a thread pool of 4 and the kernel's async I/O. Everything else follows from not
  blocking that thread.
- **The API**: Express 5 with schemas at the edge, async errors handled centrally, security on every route.
- **The data**: pooled connections, short transactions, parameterized queries, migrations that old and new code both survive.
- **The system**: idempotent operations, queues for work that must not be lost, caches you can measure, events after commit.
- **The craft**: tests that fail when the code is wrong (mutation-tested), strict types, enforced boundaries.
- **Production**: validated configuration, small non-root images, signals that reach the process, deploys without downtime, and the
  tools to ask a running process what is wrong.

---

## Practical exercises: self-check

Answer without looking, then follow the link to check.

1. Inside an I/O callback, in which order do `setTimeout(0)`, `setImmediate`, `process.nextTick` and `Promise.then` run?
   ([3.2](03-NodeJS-Internals.md#32-event-loop-phases))
2. Why does `Promise.race([work(), timeout(1000)])` not stop the work, and what does?
   ([14.3](#143-event-loop-and-async))
3. Which operations use the libuv thread pool, and what happens when four slow ones run at once?
   ([3.4](03-NodeJS-Internals.md#34-the-thread-pool))
4. Your API is behind a load balancer with a 60-second idle timeout and returns occasional 502s. Which Node setting do you change?
   ([9.6](09-Performance-and-Scalability.md#96-load-balancing))
5. Why is `pool.query('BEGIN')` followed by `pool.query('UPDATE …')` not a transaction?
   ([7.8](07-Database-Integration.md#78-transactions))
6. A refresh token is used twice. What should the server do? ([6.5](06-Authentication-and-Security.md#65-access-tokens-and-refresh-tokens))
7. A job charges a card and then crashes before marking itself done. What makes the retry safe?
   ([8.12](08-Advanced-Backend-Concepts.md#812-idempotency))
8. Memory grows by 50 MB an hour. What do you collect, and how do you compare it?
   ([9.4](09-Performance-and-Scalability.md#94-memory-leaks-and-heap-snapshots))
9. All tests pass and coverage is 95%. How do you find out whether the tests would catch a bug?
   ([10.8](10-Testing-and-Code-Quality.md#108-mutation-testing-are-the-tests-any-good))
10. Why does a TypeScript `enum` fail when Node runs the file directly? ([11.2](11-TypeScript-with-NodeJS.md#112-setting-up-typescript))
11. `docker stop` takes exactly 10 seconds and the container exits with 137. What is the likely cause?
    ([12.5](12-Production-and-Deployment.md#125-process-management))
12. Why must an `order.placed` event be published after the commit, and what if it must never be lost?
    ([13.10](13-Backend-Architecture-and-Design-Patterns.md#1310-the-observer-pattern))

---

## Related files

- Previous: [13-Backend-Architecture-and-Design-Patterns.md](13-Backend-Architecture-and-Design-Patterns.md)
- [00-README.md](00-README.md): roadmap, topic index, glossary, setup
- [examples/14-cheat-sheet/](examples/14-cheat-sheet/): every snippet on this page; `sh run-all.sh`
- Official documentation: [Node.js 26 API](https://nodejs.org/docs/latest-v26.x/api/), [Express 5](https://expressjs.com/en/5x/api.html),
  [npm CLI](https://docs.npmjs.com/cli/)
