# Node.js Interview: Top 30 Questions and Answers

> **Level:** software engineer with about 5 years of experience (React, TypeScript, Next.js, Node.js).
>
> **How to use this file:** read the question, answer it aloud in under two minutes, then compare. Each answer has:
>
> - **Say this first:** the 20 to 30 second answer to open with.
> - **Explain:** the detail that shows depth.
> - **Follow-up:** what the interviewer is likely to ask next.
>
> Code blocks starting with `// file:` are complete programs, run on Node 22 with the output shown below them. Other
> code blocks are excerpts that need a framework, database or surrounding code, and were not run.

---

## Table of contents

**Part A: Runtime internals**

- [Q1. Is Node.js single-threaded?](#q1)
- [Q2. How does the event loop work?](#q2)
- [Q3. In what order do nextTick, promises, timers and setImmediate run?](#q3)
- [Q4. What blocks the event loop, and how do you find and fix it?](#q4)
- [Q5. What is the libuv thread pool?](#q5)
- [Q6. Cluster, worker threads or child processes?](#q6)
- [Q7. CommonJS or ES modules?](#q7)

**Part B: Async programming and errors**

- [Q8. Compare the Promise combinators](#q8)
- [Q9. Run many async tasks with a concurrency limit](#q9)
- [Q10. How do you handle errors in a Node.js service?](#q10)
- [Q11. How do you implement timeouts and cancellation?](#q11)
- [Q12. How does EventEmitter work?](#q12)
- [Q13. What is AsyncLocalStorage?](#q13)

**Part C: Streams and binary data**

- [Q14. What are streams?](#q14)
- [Q15. What is backpressure?](#q15)
- [Q16. What is a Buffer?](#q16)

**Part D: APIs and security**

- [Q17. How does Express middleware work?](#q17)
- [Q18. How do you use TypeScript safely at API boundaries?](#q18)
- [Q19. Sessions or JWTs?](#q19)
- [Q20. How do you secure a Node.js API?](#q20)
- [Q21. Design pagination and idempotency](#q21)
- [Q22. Design a rate limiter](#q22)

**Part E: Data and scaling**

- [Q23. Connection pools, transactions and N+1](#q23)
- [Q24. How do you cache, and prevent a stampede?](#q24)
- [Q25. How do you build reliable background jobs?](#q25)
- [Q26. How do you scale WebSockets?](#q26)

**Part F: Production**

- [Q27. How do you shut down gracefully?](#q27)
- [Q28. How do you find a memory leak?](#q28)
- [Q29. How do you test a Node.js service?](#q29)
- [Q30. Scenario: p99 latency jumped from 100 ms to 4 s](#q30)

[Final revision checklist](#final-revision-checklist)

---

# Part A: Runtime internals

<a id="q1"></a>

## Q1. Is Node.js single-threaded?

**Say this first:** Your JavaScript runs on one main thread by default, but the Node.js process uses several threads.
V8 has threads for garbage collection and compilation, and libuv has a pool for some I/O and CPU work. Network I/O is
non-blocking through the operating system, so one thread can manage many connections.

**Explain:**

- **V8** compiles and runs JavaScript and manages the heap.
- **libuv** provides the event loop, async I/O and the thread pool.
- **Node.js core** connects them through APIs such as `fs`, `http` and `crypto`.
- Node suits I/O-heavy work: APIs, proxies, real-time apps and BFF layers. CPU-heavy work must leave the main thread.

**Follow-up: "Concurrency or parallelism?"** One event loop gives concurrency: many requests in progress, one piece of
JavaScript running at a time. Parallel JavaScript needs worker threads or more processes.

**Follow-up: "Can you still have race conditions?"** Yes. State can change across an `await`. Two requests can both
read a balance of 100, both await, then both write. Fix this in the database with an atomic update, lock or constraint.

---

<a id="q2"></a>

## Q2. How does the event loop work?

**Say this first:** It repeatedly goes through phases, and each phase has its own queue of callbacks. Between callbacks,
Node drains the `process.nextTick` queue and then the promise microtask queue.

**Explain:**

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Phase             │ What runs                                      │
╞═══════════════════╪════════════════════════════════════════════════╡
│ Timers            │ Expired setTimeout and setInterval callbacks   │
├───────────────────┼────────────────────────────────────────────────┤
│ Pending callbacks │ Some deferred system callbacks, such as        │
│                   │ certain TCP errors                             │
├───────────────────┼────────────────────────────────────────────────┤
│ Idle, prepare     │ Internal use only                              │
├───────────────────┼────────────────────────────────────────────────┤
│ Poll              │ Gets I/O events, runs their callbacks, may     │
│                   │ wait here                                      │
├───────────────────┼────────────────────────────────────────────────┤
│ Check             │ setImmediate callbacks                         │
├───────────────────┼────────────────────────────────────────────────┤
│ Close callbacks   │ Some close events, such as a destroyed socket  │
└───────────────────┴────────────────────────────────────────────────┘
```

- A timer delay is a **minimum**, not a guarantee. Busy JavaScript delays it.
- Poll waits only when nothing else is ready, and no longer than the next timer.
- When no active handles or requests remain, the process exits. `timer.unref()` stops a timer keeping it alive.

**Follow-up: "Is the event loop the same as in the browser?"** Both have tasks and microtasks, but browsers follow the
HTML specification and also schedule rendering. Phases, `nextTick` and `setImmediate` are Node.js concepts.

---

<a id="q3"></a>

## Q3. In what order do nextTick, promises, timers and setImmediate run?

**Say this first:** In CommonJS: synchronous code, then `nextTick`, then promise microtasks, then event loop phases.
Inside an I/O callback, `setImmediate` always runs before a zero-delay timer, because check follows poll.

```js
// file: q03.cjs
const fs = require('node:fs');

console.log('1 sync');
process.nextTick(() => console.log('3 nextTick'));
Promise.resolve().then(() => console.log('4 promise'));

fs.readFile(__filename, () => {
  setTimeout(() => console.log('7 timeout'), 0);
  setImmediate(() => console.log('6 immediate'));
  process.nextTick(() => console.log('5 nextTick in I/O'));
});

console.log('2 sync end');
```

```text
1 sync
2 sync end
3 nextTick
4 promise
5 nextTick in I/O
6 immediate
7 timeout
```

**Explain:** from the main module, the order of `setTimeout(fn, 0)` and `setImmediate(fn)` is **not guaranteed**. Say so
if asked. A recursive `nextTick` or microtask chain starves I/O, because those queues must empty before the loop moves on.

**Follow-up: "Does the order change in ES modules?"** Yes, at the top level. An ES module is evaluated as part of
promise processing, so promise callbacks queued there run before `nextTick`:

```js
// file: q03.mjs
process.nextTick(() => console.log('nextTick'));
Promise.resolve().then(() => console.log('promise'));
```

```text
promise
nextTick
```

---

<a id="q4"></a>

## Q4. What blocks the event loop, and how do you find and fix it?

**Say this first:** Any long synchronous work blocks it: CPU loops, huge `JSON.parse` calls, `*Sync` APIs, or a regex
with catastrophic backtracking. While it runs, no other request in that process makes progress.

**Explain:**

- **Detect:** monitor event loop delay with `perf_hooks.monitorEventLoopDelay`, and event loop utilization.
- **Locate:** capture a CPU profile with `node --cpu-prof` or the inspector, then read the flame graph.
- **Fix:** improve the algorithm, paginate, stream, split work into chunks, or move it to a worker or job queue.

```js
// file: q04.cjs
async function sumInChunks(items, chunkSize = 1000) {
  let total = 0;
  for (let i = 0; i < items.length; i += chunkSize) {
    for (const n of items.slice(i, i + chunkSize)) total += n;
    await new Promise((resolve) => setImmediate(resolve)); // let I/O run
  }
  return total;
}

setImmediate(() => console.log('other work ran'));
sumInChunks(Array(10_000).fill(1)).then((t) => console.log('total', t));
```

```text
other work ran
total 10000
```

**Follow-up: "Does marking a function `async` make it non-blocking?"** No. Code before the first `await` runs
synchronously, and CPU work after it still runs on the main thread. Awaiting an already resolved promise yields only
to microtasks, so it does not let I/O run.

---

<a id="q5"></a>

## Q5. What is the libuv thread pool?

**Say this first:** It is a pool of 4 threads by default, for work the OS cannot conveniently do asynchronously. It
serves most async `fs` calls, `dns.lookup`, some `crypto` functions and async `zlib`.

**Explain:**

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Uses the thread pool            │ Does not use it                  │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Most async fs operations        │ TCP and HTTP socket I/O          │
├─────────────────────────────────┼──────────────────────────────────┤
│ dns.lookup                      │ dns.resolve family (network      │
│                                 │ queries)                         │
├─────────────────────────────────┼──────────────────────────────────┤
│ crypto.pbkdf2, scrypt,          │ createHash().update(), which is  │
│ randomBytes (async forms)       │ synchronous                      │
├─────────────────────────────────┼──────────────────────────────────┤
│ zlib (async forms)              │ Timers                           │
└─────────────────────────────────┴──────────────────────────────────┘
```

- Change it with `UV_THREADPOOL_SIZE` (maximum 1024), set before the process starts.
- Pool tasks compete. Many password hashes can delay file reads, and `dns.lookup` too, which slows new connections.
- For CPU work, more threads than cores usually does not increase throughput.

**Follow-up: "Are database queries run in the pool?"** For pure JavaScript drivers such as `pg` and `mongodb`, queries
use sockets, so no. Native modules may use it. A database **connection pool** is a different thing.

---

<a id="q6"></a>

## Q6. Cluster, worker threads or child processes?

**Say this first:** Cluster runs several copies of a server to use more cores. Worker threads run CPU-heavy JavaScript
in parallel inside one process. Child processes run separate programs with strong isolation.

**Explain:**

```text
┌────────────┬──────────────────┬───────────────────┬────────────────┐
│ Aspect     │ Cluster          │ Worker threads    │ Child process  │
╞════════════╪══════════════════╪═══════════════════╪════════════════╡
│ Unit       │ Process          │ Thread            │ Process        │
├────────────┼──────────────────┼───────────────────┼────────────────┤
│ Memory     │ Separate         │ Separate heap,    │ Separate       │
│            │                  │ can share memory  │                │
├────────────┼──────────────────┼───────────────────┼────────────────┤
│ Use it for │ Scaling a server │ CPU-heavy         │ Other programs │
│            │                  │ JavaScript        │                │
├────────────┼──────────────────┼───────────────────┼────────────────┤
│ Isolation  │ High             │ Lower             │ High           │
└────────────┴──────────────────┴───────────────────┴────────────────┘
```

```js
// file: q06.cjs
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

function fib(n) {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

if (isMainThread) {
  const worker = new Worker(__filename, { workerData: 30 });
  worker.on('message', (result) => console.log('fib(30) =', result));
  worker.on('error', (err) => console.error(err));
} else {
  parentPort.postMessage(fib(workerData));
}
```

```text
fib(30) = 832040
```

**Follow-up: "Would you create a worker per request?"** No. Startup and memory cost are significant. Use a bounded pool
such as Piscina, with a queue limit.

**Follow-up: "Do you need cluster on Kubernetes?"** Usually not. Run one process per container and scale replicas.

---

<a id="q7"></a>

## Q7. CommonJS or ES modules?

**Say this first:** CommonJS uses `require` and loads synchronously. ES modules are the JavaScript standard, with
static imports, live bindings, top-level `await` and better tree shaking. I use ESM for new projects.

**Explain:**

```text
┌─────────────────┬────────────────────────┬─────────────────────────┐
│ Aspect          │ CommonJS               │ ES modules              │
╞═════════════════╪════════════════════════╪═════════════════════════╡
│ Syntax          │ require,               │ import, export          │
│                 │ module.exports         │                         │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Loading         │ Synchronous, at run    │ Parsed and linked       │
│                 │ time                   │ before evaluation       │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Exports         │ A value you receive    │ Live bindings           │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Selected by     │ .cjs or "type":        │ .mjs or "type":         │
│                 │ "commonjs"             │ "module"                │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ File path       │ __filename, __dirname  │ import.meta.filename,   │
│                 │                        │ import.meta.dirname     │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Relative paths  │ Extension optional     │ Extension required      │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Top-level await │ No                     │ Yes                     │
└─────────────────┴────────────────────────┴─────────────────────────┘
```

- Both cache modules, so module-level state acts as a singleton **per process and per resolved module**.
- A package shipped as both formats can be loaded twice, creating two instances (the dual package hazard).
- ESM can import CommonJS. Modern Node, including current Node 22, can also `require()` an ES module if its graph has
  no top-level `await`. Older versions throw `ERR_REQUIRE_ESM`, so use dynamic `import()`.

**Follow-up: "What happens with circular imports?"** CommonJS returns a partly filled `exports` object. ESM bindings
exist but throw a `ReferenceError` if a `let`, `const` or `class` is read before initialization. Fix it by extracting
the shared code to a third module.

---

# Part B: Async programming and errors

<a id="q8"></a>

## Q8. Compare the Promise combinators

**Say this first:** `all` needs every result and fails fast. `allSettled` collects every outcome. `race` follows the
first to settle. `any` takes the first success.

```text
┌────────────────────┬───────────────────────┬───────────────────────┐
│ Method             │ Fulfills when         │ Rejects when          │
╞════════════════════╪═══════════════════════╪═══════════════════════╡
│ Promise.all        │ All fulfill           │ Any rejects           │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Promise.allSettled │ All settle            │ Never, for rejected   │
│                    │                       │ inputs                │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Promise.race       │ First to settle       │ First to settle       │
│                    │ fulfills              │ rejects               │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Promise.any        │ Any fulfills          │ All reject            │
│                    │                       │ (AggregateError)      │
└────────────────────┴───────────────────────┴───────────────────────┘
```

```js
// file: q08.cjs
const ok = (v, ms) => new Promise((r) => setTimeout(r, ms, v));
const fail = (m, ms) => new Promise((_, rej) => setTimeout(() => rej(new Error(m)), ms));

async function main() {
  console.log(await Promise.all([ok('a', 50), ok('b', 10)])); // input order
  const settled = await Promise.allSettled([ok('a', 10), fail('x', 20)]);
  console.log(settled.map((r) => r.status));
  console.log(await Promise.any([fail('x', 10), ok('b', 50)]));
  await Promise.race([fail('fast failure', 10), ok('slow', 50)])
    .catch((e) => console.log(e.message));
}
main();
```

```text
[ 'a', 'b' ]
[ 'fulfilled', 'rejected' ]
b
fast failure
```

**Follow-up: "Does `Promise.all` cancel the others after a failure?"** No. They keep running. Pass an `AbortSignal` to
them if they should stop.

---

<a id="q9"></a>

## Q9. Run many async tasks with a concurrency limit

**Say this first:** A sequential loop is slow, and `Promise.all` over 10,000 items can exhaust sockets, memory or a rate
limit. I start a fixed number of runners that take the next item from a shared index.

```js
// file: q09.cjs
async function mapLimit(items, limit, fn) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('limit must be >= 1');
  const results = new Array(items.length);
  let next = 0;
  let failed = false;

  async function runner() {
    while (next < items.length && !failed) {
      const i = next++; // safe: no await between check and increment
      try {
        results[i] = await fn(items[i], i);
      } catch (err) {
        failed = true; // do not start new items
        throw err;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner));
  return results;
}

let active = 0;
let peak = 0;
mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
  peak = Math.max(peak, ++active);
  await new Promise((r) => setTimeout(r, 10));
  active--;
  return n * n;
}).then((r) => console.log(r, 'peak', peak));
```

```text
[ 1, 4, 9, 16, 25, 36 ] peak 2
```

**Explain:** results keep input order, and no new item starts after a failure. Items already running continue.

**Follow-up: "Why not batches with `Promise.all`?"** Each batch waits for its slowest item, so slots sit idle.

**Follow-up: "Why does `forEach(async ...)` not wait?"** `forEach` ignores returned promises. Use `for...of` with
`await`, or `map` with `Promise.all`.

---

<a id="q10"></a>

## Q10. How do you handle errors in a Node.js service?

**Say this first:** I separate operational errors from programmer errors. Operational errors, such as a timeout or
invalid input, are expected and handled. Programmer errors are bugs: log them, shut down and let the platform restart.

**Explain:**

- Throw `Error` subclasses with a stable code and status, and keep the original in `cause`.
- Handle errors centrally. Do not catch an error unless you can recover, translate it or add context.
- Never expose stack traces or SQL errors to clients.
- `uncaughtException` is for logging and controlled exit, **not** for continuing, since state may be corrupt.
- Since Node 15, an unhandled rejection crashes the process by default.

```js
// file: q10.cjs
class AppError extends Error {
  constructor(code, status, message, options) {
    super(message, options);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
  }
}

async function getUser() {
  try {
    throw new Error('connect ECONNREFUSED');
  } catch (cause) {
    throw new AppError('DB_UNAVAILABLE', 503, 'Try again later', { cause });
  }
}

getUser().catch((e) => console.log(e.code, e.status, '|', e.cause.message));
```

```text
DB_UNAVAILABLE 503 | connect ECONNREFUSED
```

**Follow-up: "Difference between `return promise` and `return await promise` in `try`?"** Only `return await` lets the
local `catch` handle the rejection.

---

<a id="q11"></a>

## Q11. How do you implement timeouts and cancellation?

**Say this first:** With `AbortSignal`. I pass a signal through the call chain, use `AbortSignal.timeout(ms)` for a
deadline, and `AbortSignal.any` to combine it with client disconnect.

```js
// file: q11.mjs
import { setTimeout as sleep } from 'node:timers/promises';

async function slowOperation(signal) {
  await sleep(5000, null, { signal });
  return 'done';
}

const manual = new AbortController();
const signal = AbortSignal.any([manual.signal, AbortSignal.timeout(50)]);
const keepAlive = setTimeout(() => {}, 1000);
try {
  await slowOperation(signal);
} catch (err) {
  console.log(err.name, '| reason:', signal.reason.name);
} finally {
  clearTimeout(keepAlive);
}
```

```text
AbortError | reason: TimeoutError
```

**Explain:**

- With `fetch`, the rejection is the signal's reason: `TimeoutError` for a timeout, `AbortError` for a plain `abort()`.
- Racing against a timer stops you **waiting**, but does not stop the work or release its resources.
- Retry only transient failures and idempotent operations, with a limit, exponential backoff and jitter.
- Nested retries multiply: three layers with three attempts each can make 27 calls. Retry at one layer.

**Follow-up: "What is a circuit breaker?"** After repeated failures it opens and fails fast, then allows a few trial
calls (half-open) before closing. It protects your resources and the struggling dependency.

---

<a id="q12"></a>

## Q12. How does EventEmitter work?

**Say this first:** It is an in-process publish and subscribe implementation. `emit` calls listeners
**synchronously**, in registration order.

```js
// file: q12.cjs
const { EventEmitter } = require('node:events');
const bus = new EventEmitter();

bus.on('order', (id) => console.log('listener 1', id));
bus.once('order', (id) => console.log('listener 2 (once)', id));

console.log('before');
bus.emit('order', 42);
bus.emit('order', 43);
console.log('after');

try {
  bus.emit('error', new Error('no error listener'));
} catch (err) {
  console.log('thrown:', err.message);
}
```

```text
before
listener 1 42
listener 2 (once) 42
listener 1 43
after
thrown: no error listener
```

**Explain:**

- An `error` event with no listener throws, which can crash the process.
- More than 10 listeners for one event prints a possible leak warning. Find the leak before raising the limit.
- `emit` does not await async listeners. Their rejections are unhandled unless you use `captureRejections` or catch.

**Follow-up: "Would you use it for order emails?"** Not if they must be sent. Events are lost on a crash and do not cross
processes. Use a durable queue ([Q25](#q25)).

---

<a id="q13"></a>

## Q13. What is AsyncLocalStorage?

**Say this first:** It keeps context for one async call chain, such as a request ID, without passing it through every
function. It is similar in purpose to thread-local storage.

```js
// file: q13.cjs
const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();

const log = (msg) => console.log(`[${context.getStore()?.requestId}] ${msg}`);

async function handle(ms) {
  log('start');
  await new Promise((r) => setTimeout(r, ms));
  log('end');
}

context.run({ requestId: 'req-1' }, () => handle(40));
context.run({ requestId: 'req-2' }, () => handle(10));
```

```text
[req-1] start
[req-2] start
[req-2] end
[req-1] end
```

**Explain:** use it for log correlation, tracing and tenant context. Avoid hiding business inputs in it. Some custom
thenables or callback pools lose context, which `AsyncResource` can restore.

**Follow-up: "Why not a global variable?"** Requests interleave at each `await`, so one would overwrite another's value.

---

# Part C: Streams and binary data

<a id="q14"></a>

## Q14. What are streams?

**Say this first:** Streams process data in chunks instead of loading it all into memory. The types are Readable,
Writable, Duplex and Transform. I connect them with `pipeline`, which handles errors and cleanup.

```js
// file: q14.mjs
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const upper = new Transform({
  transform(chunk, _encoding, done) {
    done(null, chunk.toString().toUpperCase());
  },
});

const out = [];
await pipeline(
  Readable.from(['hello ', 'streams']),
  upper,
  async (source) => {
    for await (const chunk of source) out.push(chunk.toString());
  },
);
console.log(out.join(''));
```

```text
HELLO STREAMS
```

**Explain:**

- Examples: `fs.createReadStream` (Readable), an HTTP response (Writable), a TCP socket (Duplex), gzip (Transform).
- Chunk boundaries do not match lines or records. Use `readline` or a streaming parser.
- A UTF-8 character can be split between chunks. Use `setEncoding('utf8')` or `StringDecoder`, not `chunk.toString()`,
  on arbitrary input. The example is safe only because its input is ASCII.

**Follow-up: "How would you import a 5 GB CSV?"** Stream it to object storage, then have a worker stream it through a
CSV parser, validate rows, insert in batches and save a checkpoint. Report bad rows, and make reruns idempotent.

---

<a id="q15"></a>

## Q15. What is backpressure?

**Say this first:** It slows a producer when the consumer cannot keep up. `write()` returns `false` when the buffer
reaches `highWaterMark`, and the producer should wait for `drain`. `pipe` and `pipeline` do this automatically.

```js
// file: q15.mjs
import { Writable } from 'node:stream';
import { once } from 'node:events';

const slow = new Writable({
  highWaterMark: 4, // bytes
  write(_chunk, _encoding, done) {
    setTimeout(done, 5);
  },
});

let waits = 0;
for (let i = 0; i < 6; i++) {
  if (!slow.write('ab')) {
    waits++;
    await once(slow, 'drain');
  }
}
slow.end();
await once(slow, 'finish');
console.log('paused for drain:', waits);
```

```text
paused for drain: 3
```

**Explain:** `highWaterMark` is a threshold, not a hard limit. Ignoring `false` still buffers the data, so memory grows
and the process may run out.

**Follow-up: "Why `pipeline` over `pipe`?"** If one stream fails, `pipe` does not destroy all the others or forward the
error, which can leak file descriptors. `pipeline` destroys them and reports one error.

---

<a id="q16"></a>

## Q16. What is a Buffer?

**Say this first:** A Buffer is a fixed-length sequence of bytes and a subclass of `Uint8Array`. Its data is stored
outside the main V8 heap, so it raises process memory without raising `heapUsed` much.

```js
// file: q16.cjs
const buf = Buffer.from('café');
console.log('café'.length, buf.length); // characters vs bytes

const view = buf.subarray(0, 1); // shares memory
view[0] = 'C'.charCodeAt(0);
console.log(buf.toString('utf8'));

console.log(Buffer.from('hi').toString('base64'));
```

```text
4 5
Café
aGk=
```

**Explain:**

- `Buffer.alloc` zero-fills. `allocUnsafe` is faster, but may expose old memory until it is fully overwritten.
- `subarray` shares memory. Use `Buffer.from(view)` for a copy.
- Use `Buffer.byteLength(str)` for `Content-Length`, not `str.length`.

**Follow-up: "Is Base64 encryption?"** No. It is an encoding anyone can reverse, and it adds about 33% to the size.

---

# Part D: APIs and security

<a id="q17"></a>

## Q17. How does Express middleware work?

**Say this first:** Middleware functions run in registration order. Each one responds, calls `next()` to continue, or
calls `next(err)` to jump to error middleware, which has four parameters and is registered last.

```ts
app.use(requestId);
app.use(express.json({ limit: '100kb' }));
app.use('/orders', authenticate, ordersRouter);

app.use((_req, res) => {
  res.status(404).json({ code: 'NOT_FOUND' });
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err); // too late to send JSON
  const known = err instanceof AppError;
  req.log.error({ err });
  res.status(known ? err.status : 500).json({ code: known ? err.code : 'INTERNAL' });
});
```

**Explain:**

- **Express 5** forwards rejected promises from handlers to error middleware. **Express 4** does not, so wrap handlers.
- Body-parser errors are not `AppError`. Map them (400, 413), or bad JSON returns 500.
- Neither version catches an error thrown later in a detached timer or event callback.
- Keep layers thin: route, controller, service, repository.

**Follow-up: "Express, Fastify or NestJS?"** Express has the largest ecosystem. Fastify adds schema validation, fast
serialization and plugin encapsulation. NestJS adds structure and dependency injection for larger teams.

**Follow-up: "Next.js API routes or a separate Node service?"** Next.js suits a BFF close to the UI. Choose a separate
service for WebSockets, long jobs, several clients, or independent scaling and ownership.

---

<a id="q18"></a>

## Q18. How do you use TypeScript safely at API boundaries?

**Say this first:** TypeScript types are erased at run time, so `req.body as User` checks nothing. I treat external data
as `unknown`, validate it with a schema such as Zod, and infer the type from the schema.

```ts
const CreateUser = z.object({
  email: z.string().email(),
  age: z.number().int().min(18),
});
type CreateUser = z.infer<typeof CreateUser>;

app.post('/users', async (req, res) => {
  const result = CreateUser.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ code: 'INVALID_INPUT', issues: result.error.issues });
  }
  const user = await users.create(result.data); // validated and typed
  res.status(201).json(toPublicUser(user));
});
```

**Explain:**

- Validate bodies, params, queries, headers, environment variables, queue messages and third-party responses.
- Map output explicitly (`toPublicUser`), so a new column such as `passwordHash` cannot leak.
- Enable `strict`, and consider `noUncheckedIndexedAccess`.
- Validation checks shape. Authorization and business rules still need their own checks.

**Follow-up: "`unknown` or `any`?"** `any` disables checking. `unknown` forces you to narrow before use.

---

<a id="q19"></a>

## Q19. Sessions or JWTs?

**Say this first:** Sessions keep state on the server and are easy to revoke. JWTs are verified without a lookup, but are
hard to revoke before they expire. For a first-party web app I prefer a session in an HttpOnly cookie. JWTs fit
service-to-service calls and several APIs sharing one identity provider.

```text
┌──────────────────┬────────────────────────┬────────────────────────┐
│ Aspect           │ Server session         │ JWT access token       │
╞══════════════════╪════════════════════════╪════════════════════════╡
│ State            │ In Redis or a database │ Inside the token       │
├──────────────────┼────────────────────────┼────────────────────────┤
│ Revocation       │ Delete the record      │ Wait for expiry, or    │
│                  │                        │ keep a denylist        │
├──────────────────┼────────────────────────┼────────────────────────┤
│ Per-request cost │ Store lookup           │ Signature check        │
├──────────────────┼────────────────────────┼────────────────────────┤
│ Data freshness   │ Current                │ As old as the token    │
└──────────────────┴────────────────────────┴────────────────────────┘
```

**Explain:**

- A signed JWT is readable by anyone who holds it. Put no secrets in the payload.
- Verify signature, an **allowed algorithm list**, issuer, audience and expiry.
- Use short-lived access tokens and rotating refresh tokens. Store refresh tokens hashed. Reuse of an old one suggests
  theft, so revoke that token family.
- Cookies: `HttpOnly`, `Secure`, `SameSite`, plus CSRF protection. Tokens in `localStorage` can be stolen through XSS.

**Follow-up: "Is HttpOnly full protection from XSS?"** No. Script cannot read the cookie, but can still send requests as
the user. You must also prevent XSS.

---

<a id="q20"></a>

## Q20. How do you secure a Node.js API?

**Say this first:** I work in layers: authenticate, authorize every object access, validate input, limit resources,
protect secrets, control dependencies and keep useful audit logs.

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Risk                        │ Defence                              │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Broken object access (IDOR) │ Filter by owner or tenant in the     │
│                             │ query                                │
├─────────────────────────────┼──────────────────────────────────────┤
│ SQL injection               │ Parameterized queries, allowlist for │
│                             │ identifiers                          │
├─────────────────────────────┼──────────────────────────────────────┤
│ NoSQL injection             │ Validate types, so {"$ne": null} is  │
│                             │ rejected                             │
├─────────────────────────────┼──────────────────────────────────────┤
│ SSRF                        │ Host allowlist, block private IPs,   │
│                             │ recheck redirects, egress rules      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Prototype pollution         │ Safe merge, reject __proto__, schema │
│                             │ allowlist                            │
├─────────────────────────────┼──────────────────────────────────────┤
│ Path traversal              │ Resolve the path and check it is     │
│                             │ inside the root                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Command injection           │ execFile or spawn with an argument   │
│                             │ array, no shell                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ ReDoS                       │ Limit input length, safe patterns,   │
│                             │ RE2                                  │
├─────────────────────────────┼──────────────────────────────────────┤
│ Password theft              │ Argon2id, scrypt or bcrypt           │
├─────────────────────────────┼──────────────────────────────────────┤
│ Supply chain                │ Lockfile, npm ci, audit, review      │
│                             │ install scripts                      │
└─────────────────────────────┴──────────────────────────────────────┘
```

```ts
// Unsafe: any signed-in user can read any order
await db.query('SELECT * FROM orders WHERE id = $1', [id]);

// Safe: the ownership rule is part of the query
await db.query('SELECT * FROM orders WHERE id = $1 AND user_id = $2', [id, userId]);
```

**Follow-up: "Does CORS protect an API?"** No. It controls which browser origins can read responses. Curl and servers
ignore it, so it does not replace authentication or CSRF protection.

**Follow-up: "Authentication or authorization? 401 or 403?"** Authentication is who you are: 401 when it is missing or
invalid. Authorization is what you may do: 403 when denied. A 404 can hide that the object exists.

---

<a id="q21"></a>

## Q21. Design pagination and idempotency

**Say this first:** I prefer cursor pagination for large or changing lists. For unsafe operations such as payments, I use
a client-generated idempotency key, so a retry returns the first result instead of repeating the effect.

```text
┌──────────────────────┬──────────────────────┬──────────────────────┐
│ Aspect               │ Offset               │ Cursor               │
╞══════════════════════╪══════════════════════╪══════════════════════╡
│ Deep pages           │ Slow, rows are       │ Fast with a matching │
│                      │ scanned and skipped  │ index                │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Rows added meanwhile │ Duplicates or gaps   │ Stable position      │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Jump to page N       │ Yes                  │ No                   │
└──────────────────────┴──────────────────────┴──────────────────────┘
```

```sql
-- index on (created_at DESC, id DESC); id breaks ties
SELECT id, created_at, total
FROM orders
WHERE (created_at, id) < ($1, $2)
ORDER BY created_at DESC, id DESC
LIMIT 21;   -- page size 20, the extra row shows whether there is a next page
```

**Explain the idempotency flow:**

1. The client sends `Idempotency-Key: <uuid>` and reuses it for every retry.
2. The server inserts (user, key, request hash) under a unique constraint, **before** doing the work.
3. On conflict: return the saved response if complete, or 409 if still in progress.
4. Same key with a different request hash: reject with 422.
5. Commit the business change and the saved response in one transaction. Expire old keys.

**Follow-up: "What if the work calls a payment provider?"** A local transaction cannot include it. Record a pending state
first, pass a stable idempotency key to the provider, and reconcile unfinished records.

**Follow-up: "Which HTTP methods are idempotent?"** GET, HEAD, PUT, DELETE and OPTIONS by definition. POST is not, and
PATCH is not guaranteed to be.

---

<a id="q22"></a>

## Q22. Design a rate limiter

**Say this first:** For one process, a token bucket in memory works. With several instances, the state goes in Redis and
the check-and-update must be atomic, usually through a Lua script.

```js
// file: q22.cjs
class TokenBucket {
  constructor(capacity, refillPerSecond, now = () => performance.now()) {
    this.capacity = capacity;
    this.rate = refillPerSecond;
    this.now = now;
    this.tokens = capacity;
    this.last = now();
  }

  take() {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 1000) * this.rate);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

let clock = 0; // fake clock makes the test deterministic
const bucket = new TokenBucket(2, 1, () => clock);
console.log(bucket.take(), bucket.take(), bucket.take());
clock += 1000;
console.log(bucket.take(), bucket.take());
```

```text
true true false
true false
```

**Explain:**

```text
┌─────────────────┬────────────────────────┬─────────────────────────┐
│ Algorithm       │ Strength               │ Weakness                │
╞═════════════════╪════════════════════════╪═════════════════════════╡
│ Fixed window    │ Simplest               │ Up to 2x burst at the   │
│                 │                        │ window edge             │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Sliding log     │ Exact                  │ Memory per request      │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Sliding counter │ Cheap, smooth          │ Approximate             │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Token bucket    │ Allows controlled      │ Two values to tune      │
│                 │ bursts                 │                         │
└─────────────────┴────────────────────────┴─────────────────────────┘
```

Return 429 with `Retry-After`. Key by user or API key where possible, because users can share an IP. Expire idle keys.

**Follow-up: "What if Redis is down?"** Decide per endpoint. General reads can fail open with a local fallback. Login
and other abuse-sensitive endpoints should fail closed, or use a strict local limit.

**Follow-up: "Can you trust `X-Forwarded-For`?"** Only from your own proxies. Configure Express `trust proxy` precisely,
or clients can forge the IP.

---

# Part E: Data and scaling

<a id="q23"></a>

## Q23. Connection pools, transactions and N+1

**Say this first:** A pool reuses a bounded number of database connections. A transaction must run on **one** checked-out
client, always released in `finally`. N+1 is one query for a list plus one per item, fixed with a join or a batch.

```ts
async function transfer(from: string, to: string, cents: number) {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error('INVALID_AMOUNT');
  if (from === to) throw new Error('SAME_ACCOUNT');

  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    // lock both rows in a fixed order to avoid deadlocks
    await client.query(
      'SELECT id FROM accounts WHERE id IN ($1, $2) ORDER BY id FOR UPDATE', [from, to]);
    const debit = await client.query(
      'UPDATE accounts SET cents = cents - $1 WHERE id = $2 AND cents >= $1', [cents, from]);
    if (debit.rowCount !== 1) throw new Error('INSUFFICIENT_FUNDS');
    const credit = await client.query(
      'UPDATE accounts SET cents = cents + $1 WHERE id = $2', [cents, to]);
    if (credit.rowCount !== 1) throw new Error('ACCOUNT_NOT_FOUND');
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch((e) => { broken = e; });
    throw err;
  } finally {
    client.release(broken); // an error here discards the connection
  }
}
```

```ts
// N+1: one query per order
for (const o of orders) o.items = await getItems(o.id);

// Batch: one query, then group by order_id in memory
const { rows } = await pool.query(
  'SELECT * FROM items WHERE order_id = ANY($1)', [orders.map((o) => o.id)]);
```

**Explain:** total connections = pool size × processes × replicas, and must stay below the database limit. A bigger pool
often makes an overloaded database slower. Set connection and statement timeouts.

**Follow-up: "What is wrong with `pool.query('BEGIN')`?"** Each `pool.query` can use a different connection, so the
statements may not be in the same transaction.

**Follow-up: "SQL or MongoDB?"** SQL for relations, constraints, joins and multi-row transactions. MongoDB for data
read and written together as documents. Decide from access patterns and consistency needs.

---

<a id="q24"></a>

## Q24. How do you cache, and prevent a stampede?

**Say this first:** My default is cache-aside: read the cache, on a miss read the database and store with a TTL, and
delete the key after a write. To prevent a stampede, I share one in-flight load between callers and add TTL jitter.

```js
// file: q24.cjs
const inFlight = new Map();

function singleFlight(key, load) {
  const existing = inFlight.get(key);
  if (existing) return existing;
  const promise = Promise.resolve()
    .then(load)
    .finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

let dbCalls = 0;
const loadUser = async () => {
  dbCalls++;
  await new Promise((r) => setTimeout(r, 10));
  return { id: 1 };
};

Promise.all(Array.from({ length: 100 }, () => singleFlight('user:1', loadUser)))
  .then((r) => console.log('callers', r.length, 'db calls', dbCalls));
```

```text
callers 100 db calls 1
```

**Explain:**

- This works per process. Across replicas, use a short Redis lock or stale-while-revalidate.
- Cache-aside has a race: a slow reader can store an old value after a writer deletes the key. A TTL limits the damage,
  and versioned keys or values can prevent it.
- Include every input that affects the result in the key, especially tenant, user and locale.
- In-memory caches need a size limit (LRU), or they become a leak.

**Follow-up: "Layers of caching?"** Browser, CDN, Next.js cache, process memory, Redis, database. Cache as close to
the user as correctness allows, and never put private responses in a shared cache.

---

<a id="q25"></a>

## Q25. How do you build reliable background jobs?

**Say this first:** I use a durable queue and assume **at-least-once** delivery, so consumers are idempotent. Retries
have a limit, backoff and jitter, and failures go to a dead-letter queue. To avoid losing events between the database
and the queue, I use the transactional outbox.

**Explain the dual-write problem:**

```ts
await db.createOrder(order);
await queue.publish('order.created', order); // a crash before this line loses the event
```

**The outbox fix:**

1. In one transaction, insert the order **and** a row in an `outbox` table.
2. A relay reads unpublished rows (`FOR UPDATE SKIP LOCKED`, or change data capture) and publishes them.
3. It marks each row as published. A crash before marking causes a duplicate, never a loss.
4. Consumers record processed event IDs in the same transaction as their own change, so duplicates are harmless.

```text
┌────────────────┬─────────────────────────────────────────────────┐
│ Tool           │ Best for                                        │
╞════════════════╪═════════════════════════════════════════════════╡
│ BullMQ (Redis) │ Jobs in a Node app: delays, retries, priorities │
├────────────────┼─────────────────────────────────────────────────┤
│ RabbitMQ       │ Flexible routing between services               │
├────────────────┼─────────────────────────────────────────────────┤
│ SQS            │ Managed queue with little operation work        │
├────────────────┼─────────────────────────────────────────────────┤
│ Kafka          │ High-volume event log, replay, many consumers   │
└────────────────┴─────────────────────────────────────────────────┘
```

**Follow-up: "Is exactly-once possible?"** Not for delivery across arbitrary systems. At-least-once delivery plus
idempotent processing gives an effectively-once result.

**Follow-up: "How do you monitor a queue?"** Age of the oldest job, depth, failure rate, retries and dead-letter count.
Age usually shows user impact better than depth.

---

<a id="q26"></a>

## Q26. How do you scale WebSockets?

**Say this first:** Each connection lives on one instance, so a message may reach an instance that does not hold the
recipient's socket. I connect instances through Redis Pub/Sub or a broker, and each forwards to its local sockets.

**Explain:**

- **Authentication:** check at the upgrade, verify `Origin`, and reauthorize long connections and room joins.
- **Heartbeats:** ping and pong, terminating dead connections.
- **Slow clients:** watch `bufferedAmount`, then drop, merge or disconnect.
- **Missed messages:** Redis Pub/Sub does not store them. Save messages with sequence numbers, so a reconnecting client
  can ask for everything after its last one.
- **Reconnection:** exponential backoff with jitter, or every client reconnects at once after a deploy.
- **Sticky sessions:** needed by Socket.IO when HTTP long polling is enabled. One established raw WebSocket stays on the
  same instance anyway.

**Follow-up: "WebSocket, SSE or polling?"** WebSocket for two-way traffic. SSE for server-to-client updates with
automatic reconnection over HTTP, such as notifications or AI token streaming. Polling when infrequent updates are fine.

---

# Part F: Production

<a id="q27"></a>

## Q27. How do you shut down gracefully?

**Say this first:** On `SIGTERM` I fail the readiness check, stop accepting connections, let current requests finish,
close workers and database pools, then exit. A hard deadline prevents hanging.

```js
// file: q27.cjs
const http = require('node:http');

const server = http.createServer((_req, res) => {
  setTimeout(() => {
    console.log('request finished');
    res.end('ok');
  }, 100);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(signal, 'received');
  setTimeout(() => process.exit(1), 10_000).unref(); // hard deadline

  await new Promise((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())));
  // then: await jobWorker.close(); await pool.end();
  console.log('closed cleanly');
}

process.on('SIGTERM', () => {
  shutdown('SIGTERM').catch((err) => {
    console.error(err);
    process.exit(1);
  });
});

// demonstration: send SIGTERM while a request is in progress
server.listen(0, () => {
  fetch(`http://localhost:${server.address().port}`, {
    headers: { connection: 'close' },
  }).catch(console.error);
  setTimeout(() => process.kill(process.pid, 'SIGTERM'), 50);
});
```

```text
SIGTERM received
request finished
closed cleanly
```

**Explain:**

- On Kubernetes, endpoint removal and `SIGTERM` happen concurrently. A short `preStop` delay avoids refused requests.
- Keep the deadline below `terminationGracePeriodSeconds` (30 seconds by default), counting the `preStop` time.
- `server.close()` does not end WebSockets. Close those yourself.
- In Docker, run `node` directly rather than `npm start`, so it receives signals. `SIGKILL` cannot be handled.

**Follow-up: "Liveness or readiness?"** Liveness failure restarts the container. Readiness failure stops traffic. Do not
check the database in liveness, or a database outage restarts every instance.

---

<a id="q28"></a>

## Q28. How do you find a memory leak?

**Say this first:** I confirm that memory keeps growing after garbage collection under steady load, then compare heap
snapshots and follow the retainer path to what keeps the objects alive.

**Explain:**

1. Check `process.memoryUsage()`. Growing `heapUsed` suggests JavaScript objects. Growing `external` or `arrayBuffers`
   suggests Buffers. Growing `rss` alone suggests native memory or fragmentation.
2. Reproduce under load with `node --inspect`.
3. Take a snapshot after warm-up, apply load, then take two more.
4. Use the Comparison view in DevTools. Look at growing constructors and their retainers.
5. Fix it, then repeat the same load test to prove it.

```ts
const cache = new Map();              // 1. cache with no size limit
app.use((req, _res, next) => {
  bus.on('update', () => use(req));   // 2. listener per request, never removed
  next();
});
setInterval(() => use(bigObject), 1000); // 3. timer that is never cleared
```

**Follow-up: "Is a snapshot safe in production?"** Be careful. It pauses the process, needs significant extra memory,
and contains secrets and user data. Drain the instance first and protect the file.

**Follow-up: "Will raising `--max-old-space-size` fix it?"** No, it delays the crash. It is useful when the real working
set is larger than the limit. Keep room under the container limit for Buffers, stacks and native memory.

---

<a id="q29"></a>

## Q29. How do you test a Node.js service?

**Say this first:** Unit tests for business logic, integration tests with the **real** database for most API behaviour,
and a few end-to-end tests for critical flows. I mock only what I do not control, such as payment providers.

```js
// file: q29.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

async function retry(fn, attempts) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts) throw err;
    }
  }
}

test('retries, then succeeds', async (t) => {
  let calls = 0;
  const fn = t.mock.fn(async () => {
    if (++calls < 3) throw new Error('temporary');
    return 'ok';
  });
  assert.equal(await retry(fn, 3), 'ok');
  assert.equal(fn.mock.callCount(), 3);
});

test('gives up with the last error', async () => {
  await assert.rejects(retry(async () => { throw new Error('down'); }, 2), /down/);
});
```

Output is the test report, so it is not shown: both tests pass.

**Explain:**

- Export the app without calling `listen`, so tests can start it on a random port.
- Use Testcontainers or Docker for the same database version as production.
- Isolate data per test, and use a fake clock instead of sleeping.
- Test the failures: timeouts, duplicate requests, concurrent updates, another user's object, invalid input.

**Follow-up: "Is 100% coverage the goal?"** No. Coverage shows lines that ran, not behaviour that was checked. Break the
code on purpose (mutation testing) and confirm that a test fails.

**Follow-up: "A test is flaky. What do you do?"** Find the shared state, timing, ordering or network cause. Automatic
retries hide real race conditions.

---

<a id="q30"></a>

## Q30. Scenario: p99 latency jumped from 100 ms to 4 s

**Say this first:** I assess impact and check recent changes. If a deploy matches the start time, I roll back first and
investigate after. Then I use metrics and traces to see whether time goes to CPU, waiting or a dependency.

**Explain:**

```text
┌──────────────────────┬──────────────────────┬──────────────────────┐
│ What you see         │ Likely cause         │ Next step            │
╞══════════════════════╪══════════════════════╪══════════════════════╡
│ High event loop      │ Blocking JavaScript  │ CPU profile          │
│ delay, CPU near one  │                      │                      │
│ core                 │                      │                      │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Normal CPU, long     │ Pool exhausted, slow │ pg_stat_activity,    │
│ pool wait            │ query, leaked client │ traces               │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ CPU high, frequent   │ Memory pressure or   │ GC trace, heap       │
│ long GC              │ leak                 │ comparison           │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ One slow span in     │ Dependency           │ Timeout, breaker,    │
│ traces               │                      │ fallback             │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Slow fs or DNS,      │ Thread pool          │ Find hashing, zlib   │
│ sockets fine         │ saturated            │ or fs load           │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ One endpoint slow    │ Query plan or        │ EXPLAIN, response    │
│                      │ payload change       │ size                 │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ One instance slow    │ Bad host or uneven   │ Drain and compare    │
│                      │ load                 │                      │
└──────────────────────┴──────────────────────┴──────────────────────┘
```

**How to structure the answer:**

1. **Impact:** which users, endpoints and regions, and since when?
2. **Mitigate:** roll back, disable a feature flag, shed load, or scale **if** the bottleneck is not the database.
3. **Diagnose:** rate, errors, duration and saturation, then traces, then a profile.
4. **Verify:** reproduce, fix, load test, release gradually.
5. **Prevent:** alert, regression test, blameless review.

**Follow-up: "Why p99 and not the average?"** The average hides a slow minority. A page making 20 calls has about an 18%
chance (1 − 0.99²⁰, if independent) that at least one is slower than p99.

**Follow-up: "Why can adding replicas make it worse?"** Each brings more database connections. If the database is the
bottleneck, contention rises.

---

## Final revision checklist

You should be able to explain each of these without notes:

- [ ] The event loop phases, and predict output order
- [ ] Why `async` does not make CPU work non-blocking
- [ ] Thread pool, worker threads and connection pool: three different things
- [ ] Write `mapLimit` and a token bucket from memory
- [ ] Operational and programmer errors, and why to exit after `uncaughtException`
- [ ] Backpressure, and why `pipeline` is safer than `pipe`
- [ ] Why TypeScript does not validate requests
- [ ] Session and JWT trade-offs, with revocation
- [ ] Cursor pagination and idempotency keys
- [ ] A transaction on one client, and N+1
- [ ] Stampede protection and the cache-aside race
- [ ] The outbox pattern and idempotent consumers
- [ ] Graceful shutdown on Kubernetes
- [ ] A structured answer to a latency or memory incident

**Interview tip:** for experience questions, use your own project: situation, decision, trade-off, measured result, and
what you would change now. Prepare one real story each for performance, an outage, security and a design disagreement.
