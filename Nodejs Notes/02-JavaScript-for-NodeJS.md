# Chapter 2 — JavaScript for Node.js

> **Goal:** predict the order in which asynchronous code runs, write async code that fails safely, and understand what
> keeps memory alive. These are the language skills behind most production bugs in Node.js.
>
> **Prerequisites:** [Chapter 1](01-NodeJS-Fundamentals.md), especially
> [1.2 architecture](01-NodeJS-Fundamentals.md#12-nodejs-architecture) and
> [1.5 libuv](01-NodeJS-Fundamentals.md#15-libuv-and-its-role).
>
> **Code:** every block starting with `// file:` is in [examples/02-javascript/](examples/02-javascript/). Run commands
> from that folder. Outputs are from Node 26.14; differences in Node 24 are marked.

---

## Table of contents

- [2.1 Synchronous vs asynchronous programming](#21-synchronous-vs-asynchronous-programming)
- [2.2 Call stack and execution context](#22-call-stack-and-execution-context)
- [2.3 The event loop](#23-the-event-loop)
- [2.4 Microtasks and macrotasks](#24-microtasks-and-macrotasks)
- [2.5 Callback functions](#25-callback-functions)
- [2.6 Promises](#26-promises)
- [2.7 Async/await](#27-asyncawait)
- [2.8 Closures and scope](#28-closures-and-scope)
- [2.9 Error handling](#29-error-handling)
- [2.10 Memory management and garbage collection](#210-memory-management-and-garbage-collection)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 2.1 Synchronous vs asynchronous programming

### Introduction

- **Synchronous:** the next line waits until this one has finished and produced its result.
- **Asynchronous:** this line **starts** an operation. The next line runs immediately, and the result arrives later.

### Why it matters

The main thread serves every user. A synchronous wait in one request is a wait for all of them.

### How it works: three styles of the same file read

```js
// file: sync/three-ways.mjs
import { readFileSync, readFile } from 'node:fs';
import { readFile as readFileP } from 'node:fs/promises';
const file = new URL('./data.txt', import.meta.url);

console.log('1 sync     :', readFileSync(file, 'utf8').trim());

readFile(file, 'utf8', (err, text) => {
  if (err) throw err;
  console.log('4 callback :', text.trim());
  readFileP(file, 'utf8').then((t) => console.log('5 promise  :', t.trim()));
});
console.log('2 the callback version returned immediately');
console.log('3 end of the file');
```

```text
$ node sync/three-ways.mjs
1 sync     : hello
2 the callback version returned immediately
3 end of the file
4 callback : hello
5 promise  : hello
```

Line by line:

- `readFileSync` returns the text itself. The thread can do nothing else until it has it.
- `readFile` with a callback returns `undefined` at once. The text arrives as an argument, in a later turn of the event
  loop.
- `readFile` from `fs/promises` returns a **promise**: an object that stands for the future result.

### Code example: the cost in a server

A server has three routes. `/ping` does nothing. `/sync` and `/async` both hash a password with the same settings. We
measure how long `/ping` takes while each hash is running.

```js
// file: sync/server-block.mjs
import { pbkdf2, pbkdf2Sync } from 'node:crypto';
import http from 'node:http';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';

const ITER = 600_000;
if (!isMainThread) {
  // The server gets its own thread, so that the client's clock is not blocked too.
  const server = http.createServer((req, res) => {
    if (req.url === '/sync') {
      pbkdf2Sync('pw', 'salt', ITER, 64, 'sha512');
      return res.end('done');
    }
    if (req.url === '/async') {
      return pbkdf2('pw', 'salt', ITER, 64, 'sha512', () => res.end('done'));
    }
    res.end('pong');
  });
  server.listen(0, () => parentPort.postMessage(server.address().port));
} else {
  const worker = new Worker(new URL(import.meta.url));
  const port = await new Promise((resolve) => worker.once('message', resolve));
  const get = (path) => fetch(`http://localhost:${port}${path}`).then((r) => r.text());
  await Promise.all([get('/ping'), get('/ping')]);      // warm up two connections

  for (const kind of ['/sync', '/async']) {
    const heavy = get(kind);
    await new Promise((r) => setTimeout(r, 20));         // let it start
    const t = performance.now();
    await get('/ping');
    console.log(`/ping while ${kind.padEnd(6)} runs: ${Math.round(performance.now() - t)} ms`);
    await heavy;
  }
  await worker.terminate();
}
```

```text
$ node sync/server-block.mjs
/ping while /sync  runs: 434 ms
/ping while /async runs: 8 ms
```

The hash costs the same in both cases. What differs is **which thread pays**.

> The server runs in a worker thread because, in an earlier version with client and server on one thread, the result was
> 3 ms for both. The blocked thread could not start the client's clock either. **A program cannot reliably measure its
> own blocking from the thread that is blocked.**

### Comparison: five words that are often mixed up

```text
┌──────────────┬────────────────────────────────┬────────────────────┐
│ Term         │ Meaning                        │ Example            │
╞══════════════╪════════════════════════════════╪════════════════════╡
│ Synchronous  │ The result is ready when the   │ JSON.parse(text)   │
│              │ call returns                   │                    │
├──────────────┼────────────────────────────────┼────────────────────┤
│ Asynchronous │ The result arrives after the   │ fetch(url)         │
│              │ call returns                   │                    │
├──────────────┼────────────────────────────────┼────────────────────┤
│ Blocking     │ The thread can do nothing else │ readFileSync, a    │
│              │ meanwhile                      │ long loop          │
├──────────────┼────────────────────────────────┼────────────────────┤
│ Concurrent   │ Several tasks in progress,     │ 100 requests       │
│              │ taking turns                   │ waiting on a       │
│              │                                │ database           │
├──────────────┼────────────────────────────────┼────────────────────┤
│ Parallel     │ Several tasks executing at the │ Two hashes on two  │
│              │ same instant                   │ pool threads       │
└──────────────┴────────────────────────────────┴────────────────────┘
```

**Asynchronous does not mean "on another thread".** An `async` function with a long loop inside still blocks:

```js
async function slow() {                 // async changes nothing here
  for (let i = 0; i < 5e9; i++) {}      // still on the main thread, still blocking
}
```

### Real-world usage

Synchronous APIs are fine **before** the server accepts traffic (loading certificates at startup) and in CLI scripts. They
are not fine in request handlers, middleware, timers or event listeners of a server.

---

## 2.2 Call stack and execution context

### Introduction

An **execution context** is the record the engine creates to run a piece of code: its variables, its `this`, and a link
to the outer scope. The **call stack** is the pile of contexts currently in progress. The top one is running.

### Why it matters

The stack explains stack traces, "Maximum call stack size exceeded", lost `this`, and the most important async rule:
**a callback starts on an empty stack**, so the code that scheduled it is no longer there to catch its errors.

### How it works

```mermaid
flowchart LR
    subgraph s1["1"]
        a1["module"]
    end
    subgraph s2["2"]
        b2["checkout"] --- a2["module"]
    end
    subgraph s3["3"]
        c3["priceCart"] --- b3["checkout"] --- a3["module"]
    end
    subgraph s4["4"]
        d4["applyTax throws"] --- c4["priceCart"] --- b4["checkout"] --- a4["module"]
    end
    s1 --> s2 --> s3 --> s4
```

```js
// file: stack/trace.mjs
function checkout() { priceCart(); }
function priceCart() { applyTax(); }
function applyTax() { throw new Error('no tax rate for region'); }
try { checkout(); } catch (e) { console.log(e.stack.split('\n').slice(0, 4).join('\n')); }
```

```text
$ node stack/trace.mjs
Error: no tax rate for region
    at applyTax (file:///app/stack/trace.mjs:4:29)
    at priceCart (file:///app/stack/trace.mjs:3:24)
    at checkout (file:///app/stack/trace.mjs:2:23)
```

Read a stack trace from the top: where it was thrown, then who called it. The numbers are line and column. The stack
is recorded when the `Error` object is **created**, not when it is thrown.

### Creating a context: two phases

1. **Creation.** The engine finds the declarations in the scope. Function declarations are ready to call. `var` is set
   to `undefined`. `let`, `const` and `class` exist but cannot be used yet: this is the **temporal dead zone**.
2. **Execution.** Lines run in order, and variables get their values.

```js
// file: stack/hoisting.mjs
console.log(typeof declared);                  // function declarations are ready
console.log(v);                                // var exists, value undefined
try { console.log(l); } catch (e) { console.log(e.name + ':', e.message); }
function declared() {}
var v = 1;
let l = 2;
```

```text
$ node stack/hoisting.mjs
function
undefined
ReferenceError: Cannot access 'l' before initialization
```

### `this` depends on how a function is called

```js
// file: stack/this.mjs
class Cart {
  items = ['Keyboard'];
  count() { return this.items.length; }
  countArrow = () => this.items.length;
}
const cart = new Cart();
console.log('called on the object:', cart.count());
const { count, countArrow } = cart;
try { count(); } catch (e) { console.log('detached method  :', e.message); }
console.log('detached arrow   :', countArrow());
console.log('bound method     :', cart.count.bind(cart)());
```

```text
$ node stack/this.mjs
called on the object: 1
detached method  : Cannot read properties of undefined (reading 'items')
detached arrow   : 1
bound method     : 1
```

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Call                          │ Value of this                      │
╞═══════════════════════════════╪════════════════════════════════════╡
│ cart.count()                  │ cart                               │
├───────────────────────────────┼────────────────────────────────────┤
│ count() in strict mode or ESM │ undefined                          │
├───────────────────────────────┼────────────────────────────────────┤
│ new Cart()                    │ The new object                     │
├───────────────────────────────┼────────────────────────────────────┤
│ fn.call(x) or fn.bind(x)()    │ x                                  │
├───────────────────────────────┼────────────────────────────────────┤
│ Arrow function                │ That of the surrounding code,      │
│                               │ fixed forever                      │
└───────────────────────────────┴────────────────────────────────────┘
```

In Express, this is the classic bug: `router.get('/', controller.list)` passes the function **without** its object. Use
`(req, res) => controller.list(req, res)`, `bind`, an arrow property, or avoid classes with closures ([2.8](#28-closures-and-scope)).

### The stack is limited

```js
// file: stack/overflow.mjs
let depth = 0;
const recurse = () => { depth++; recurse(); };
try { recurse(); } catch (e) { console.log(e.name + ':', e.message, '| depth over 5000:', depth > 5000); }

// The same walk without using the call stack.
let node = null;
for (let i = 0; i < 1_000_000; i++) node = { next: node };
let count = 0;
for (let n = node; n; n = n.next) count++;
console.log('loop walked', count, 'levels');
```

```text
$ node stack/overflow.mjs
RangeError: Maximum call stack size exceeded | depth over 5000: true
loop walked 1000000 levels
```

The exact limit depends on the stack size and how big each frame is. In production this matters for **recursion over
user input**: deeply nested JSON or a category tree can crash a handler. Limit the depth, or use a loop. V8 does not
implement tail-call optimization.

### The stack after an async boundary

```js
// file: stack/async-gap.mjs
import { setTimeout as sleep } from 'node:timers/promises';
function viaTimer() { setTimeout(() => { report('timer callback', new Error('x')); }, 1); }
async function inner() { await sleep(5); throw new Error('x'); }
async function outer() { await inner(); }
const report = (label, e) =>
  console.log(label, '->', e.stack.split('\n').slice(1).map((l) => l.trim().split(' (')[0]).filter((l) => !l.includes('node:')).join(' | '));
viaTimer();
await outer().catch((e) => report('async functions', e));
```

```text
$ node stack/async-gap.mjs
timer callback -> at Timeout._onTimeout | at listOnTimeout | at process.processTimers
async functions -> at inner | at async outer | at async file:///app/stack/async-gap.mjs:9:1
```

In the timer, `viaTimer` does not appear: it returned long ago. With `async`/`await`, V8 rebuilds the chain and marks
those frames with `async`. This is a practical reason to prefer `await` over raw callbacks. The trace works only where
you `await` (or `return await`); a promise returned directly loses that frame.

---

## 2.3 The event loop

### Introduction

The **event loop** is the mechanism that decides **which callback runs next** once the stack is empty. This section gives
the working model. The exact phases inside libuv are in chapter 3.

### Why it matters

Every "why did this run first?" and "why is my server slow?" question comes back to it.

### How it works

```mermaid
flowchart TD
    a["Run the main module until the stack is empty"] --> b["Drain nextTick queue and microtasks"]
    b --> c{"Any callback ready?<br/>timer, I/O, immediate"}
    c -->|yes| d["Run ONE callback to completion"]
    d --> b
    c -->|"no, but work is pending"| e["Sleep until something is ready"]
    e --> c
    c -->|"no, nothing pending"| f["Exit"]
```

Three rules explain almost everything:

1. **Run to completion.** A callback is never interrupted by another callback.
2. **Microtasks drain between callbacks.** After each callback, `process.nextTick` and promise jobs all run before the
   next callback starts.
3. **Sleeping is free, running is not.** Waiting for I/O costs nothing; a long callback delays everything behind it.

```js
// file: loop/order.mjs
import { readFile } from 'node:fs';
readFile(import.meta.filename, () => {         // start inside an I/O callback
  console.log('1 sync');
  setTimeout(() => console.log('7 timeout'), 0);
  setImmediate(() => console.log('6 immediate'));
  Promise.resolve()
    .then(() => console.log('4 promise'))
    .then(() => console.log('5 promise, chained'));
  process.nextTick(() => console.log('3 nextTick'));
  console.log('2 sync end');
});
```

```text
$ node loop/order.mjs
1 sync
2 sync end
3 nextTick
4 promise
5 promise, chained
6 immediate
7 timeout
```

Line by line:

- `readFile` puts us **inside an I/O callback**, where the order of `setImmediate` and `setTimeout` is guaranteed.
- Both `console.log` calls outside callbacks run first: they are the current callback.
- When it ends, Node drains `nextTick` (3), then promise jobs (4). The `.then` in (4) queues (5), which **also** runs in
  the same drain.
- Then the loop moves on. After the I/O phase comes the "check" phase, which runs `setImmediate` (6). Timers are
  checked on the next turn (7).

**Outside an I/O callback, `setTimeout(0)` vs `setImmediate` is not guaranteed.** Six runs of the same script from a main
module on Node 24 printed `timeout` first once, and `immediate` first five times. Never depend on it.

Microtasks run between **individual** callbacks, even two timers that are due together:

```js
// file: loop/between.mjs
setTimeout(() => {
  console.log('timer A');
  Promise.resolve().then(() => console.log('  microtask from A'));
}, 1);
setTimeout(() => console.log('timer B'), 1);
```

```text
$ node loop/between.mjs
timer A
  microtask from A
timer B
```

### Timers are minimums

`setTimeout(fn, 10)` means "not before 10 ms". In [1.1](01-NodeJS-Fundamentals.md#11-what-is-nodejs), a 10 ms timer ran
after 503 ms because the thread was busy. Two more facts:

- A delay of 0 becomes 1 ms.
- The maximum is 2³¹ − 1 ms, about 24.8 days. Above that, Node warns (`TimeoutOverflowWarning`) and uses **1 ms**. A
  30-day token refresh written with `setTimeout` would fire immediately. Use a scheduler (chapter 8).

### Code example: keeping the loop responsive

If you must process a lot on the main thread, divide it and give the loop a turn between pieces.

```js
// file: loop/chunked.mjs
import { setImmediate as yieldToLoop } from 'node:timers/promises';
const work = (n) => { let x = 0; for (let i = 0; i < n; i++) x += Math.sqrt(i); return x; };
const N = 400, SIZE = 1_000_000;

async function run(label, shouldYield) {
  let last = performance.now(), worst = 0;
  const tick = setInterval(() => {
    const now = performance.now();
    worst = Math.max(worst, now - last - 10);
    last = now;
  }, 10);
  await new Promise((r) => setTimeout(r, 30));
  const t = performance.now();
  for (let i = 0; i < N; i++) {
    work(SIZE);
    if (shouldYield && i % 10 === 0) await yieldToLoop();
  }
  const total = performance.now() - t;
  await new Promise((r) => setTimeout(r, 30));
  clearInterval(tick);
  console.log(`${label}: total ${Math.round(total)} ms, worst timer delay ${Math.round(worst)} ms`);
}
await run('one block', false);
await run('yielding ', true);
```

```text
$ node loop/chunked.mjs
one block: total 1476 ms, worst timer delay 1476 ms
yielding : total 1479 ms, worst timer delay 28 ms
```

- `setImmediate` from `node:timers/promises` resolves in a later phase, so timers and I/O run in between.
- The total is the same. What improves is **how long others wait**: 28 ms rather than 1476 ms.
- Awaiting an already-resolved promise would **not** help, because it is a microtask ([2.4](#24-microtasks-and-macrotasks)).

### Real-world usage

Typical blockers in real APIs: `JSON.parse` of a large body, sorting or mapping large arrays, `*Sync` functions,
regular expressions with catastrophic backtracking, large template rendering. Chunk small ones, and move large ones to a worker thread (chapter 3) or a queue
(chapter 8). Measuring loop delay in production is in chapter 9.

### Comparison: browser and Node

```text
┌─────────────────────────────┬────────────────────────┬─────────────┐
│ Aspect                      │ Browser                │ Node.js     │
╞═════════════════════════════╪════════════════════════╪═════════════╡
│ Provided by                 │ The browser            │ libuv       │
├─────────────────────────────┼────────────────────────┼─────────────┤
│ Rendering                   │ Between tasks          │ None        │
├─────────────────────────────┼────────────────────────┼─────────────┤
│ setImmediate,               │ No                     │ Yes         │
│ process.nextTick            │                        │             │
├─────────────────────────────┼────────────────────────┼─────────────┤
│ Order of microtasks vs      │ Microtasks drain after │ The same    │
│ tasks                       │ each task              │             │
├─────────────────────────────┼────────────────────────┼─────────────┤
│ Cost of blocking            │ One frozen tab         │ All users   │
│                             │                        │ wait        │
└─────────────────────────────┴────────────────────────┴─────────────┘
```

---

## 2.4 Microtasks and macrotasks

### Introduction

- A **macrotask** (the specification says just "task") is a callback run by the event loop: timers, I/O, `setImmediate`.
- A **microtask** runs as soon as the current JavaScript finishes, **before** the loop continues: promise reactions, code
  after `await`, `queueMicrotask`.
- `process.nextTick` has its own queue, Node-only, normally drained just before microtasks.

### Why it matters

Microtasks let code run "right after this" without giving others a chance. That is useful, and dangerous in excess.

### How it works

```text
┌─────────────────────────┬─────────────────┬────────────────────────┐
│ Scheduled with          │ Queue           │ Runs                   │
╞═════════════════════════╪═════════════════╪════════════════════════╡
│ process.nextTick(fn)    │ nextTick        │ After the current      │
│                         │                 │ operation              │
├─────────────────────────┼─────────────────┼────────────────────────┤
│ promise.then, catch,    │ Microtask       │ After nextTick (usual  │
│ finally                 │                 │ case)                  │
├─────────────────────────┼─────────────────┼────────────────────────┤
│ await                   │ Microtask       │ Same as .then          │
├─────────────────────────┼─────────────────┼────────────────────────┤
│ queueMicrotask(fn)      │ Microtask       │ Same                   │
├─────────────────────────┼─────────────────┼────────────────────────┤
│ setTimeout, setInterval │ Timers          │ Timer phase, when due  │
│                         │ (macrotask)     │                        │
├─────────────────────────┼─────────────────┼────────────────────────┤
│ I/O callbacks           │ Poll            │ When data is ready     │
│                         │ (macrotask)     │                        │
├─────────────────────────┼─────────────────┼────────────────────────┤
│ setImmediate(fn)        │ Check           │ After the poll phase   │
│                         │ (macrotask)     │                        │
└─────────────────────────┴─────────────────┴────────────────────────┘
```

### The exception: nextTick vs promises at the top of an ES module

This two-line program has been answered confidently, and differently, in many articles:

```js
Promise.resolve().then(() => console.log('promise'));
process.nextTick(() => console.log('nextTick'));
```

We ran it in four situations, on both versions:

```text
┌──────────────────────────────────┬────────────────┬────────────────┐
│ Where the two lines are          │ Node 24        │ Node 26        │
╞══════════════════════════════════╪════════════════╪════════════════╡
│ CommonJS file, top level         │ nextTick first │ nextTick first │
├──────────────────────────────────┼────────────────┼────────────────┤
│ Inside a callback                │ nextTick first │ nextTick first │
├──────────────────────────────────┼────────────────┼────────────────┤
│ ES module, top level             │ promise first  │ nextTick first │
├──────────────────────────────────┼────────────────┼────────────────┤
│ ES module, after a top-level     │ promise first  │ promise first  │
│ await                            │                │                │
└──────────────────────────────────┴────────────────┴────────────────┘
```

The rule: **nextTick goes first, unless you are already inside a microtask.** Code after `await` runs as a microtask, so
the rest of the microtask queue finishes before nextTick gets its turn. In Node 24, entry ES modules are evaluated
asynchronously, so even plain top-level code is in that position. Node 26 evaluates them synchronously if
there is no top-level await (its stack traces show `evaluateSync`). Upgrading can therefore change the order. **Do not
write code that depends on it.**

### Starvation

Because the microtask queue is drained **completely**, a microtask that keeps scheduling microtasks stops the loop:

```js
// file: loop/starve.mjs
const start = performance.now();
const ms = () => Math.round(performance.now() - start);
setTimeout(() => console.log(`timer due at 10 ms ran at ${ms()} ms`), 10);

const spin = (schedule) => { if (ms() < 200) schedule(() => spin(schedule)); };
spin(process.argv[2] === 'micro' ? queueMicrotask : setImmediate);
```

```text
$ node loop/starve.mjs micro
timer due at 10 ms ran at 200 ms

$ node loop/starve.mjs macro
timer due at 10 ms ran at 12 ms
```

Each function call is tiny, yet with `queueMicrotask` the timer waited until the chain stopped. With `setImmediate`, the
loop gets a turn each time.

### Comparison: which to use

```text
┌──────────────────────────────────────────┬─────────────────────────┐
│ Need                                     │ Use                     │
╞══════════════════════════════════════════╪═════════════════════════╡
│ Run after the current code, before any   │ queueMicrotask          │
│ I/O                                      │                         │
├──────────────────────────────────────────┼─────────────────────────┤
│ Let I/O and timers run first             │ setImmediate            │
├──────────────────────────────────────────┼─────────────────────────┤
│ Delay                                    │ setTimeout              │
├──────────────────────────────────────────┼─────────────────────────┤
│ Emit an event after the caller can       │ process.nextTick or     │
│ attach listeners                         │ queueMicrotask          │
└──────────────────────────────────────────┴─────────────────────────┘
```

Node's documentation now recommends `queueMicrotask` over `process.nextTick` for most user code: it is portable and
easier to reason about. Node marks `nextTick` as **legacy**, not removed, and you will still meet it in libraries.

---

## 2.5 Callback functions

### Introduction

A **callback** is a function you pass to other code, which calls it later. Node's original APIs use the **error-first**
convention: `(err, result) => {}`.

### Why it matters

You rarely write new callback APIs, but events, streams, timers and older libraries all use them, and promises are built
on top.

### How it works: the error-first contract

1. The callback is the **last** parameter.
2. Its first argument is `null` on success, or an `Error`.
3. It is called **exactly once**.
4. It is always called **asynchronously**.

```js
readFile(path, 'utf8', (err, text) => {
  if (err) return handle(err);      // the return is essential
  use(text);
});
```

Forgetting `return` runs both paths. In a server, that typically ends as `ERR_HTTP_HEADERS_SENT`.

### Why rule 4 matters

A function that is sometimes synchronous surprises its callers:

```js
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
```

```text
$ node callbacks/zalgo.mjs
first call : ready = true
second call: ready = false
```

The same code sees different state depending on the cache. Fix: deliver the cached value later, with
`queueMicrotask(() => cb(null, cached))`. Promises do this automatically, which is one of their best properties.

### try/catch cannot reach into a callback

```js
// file: callbacks/trycatch.mjs
process.on('uncaughtException', (e) => { console.log('uncaughtException:', e.message); });
try {
  setTimeout(() => { throw new Error('thrown later'); }, 1);
  console.log('try block finished');
} catch {
  console.log('never reached');
}
```

```text
$ node callbacks/trycatch.mjs
try block finished
uncaughtException: thrown later
```

The `try` block finished and left the stack before the timer ran. The thrown error has no caller that can catch it, so it
becomes an **uncaught exception**, which normally ends the process.

### Callback hell and the way out

```js
getUser(id, (err, user) => {
  if (err) return done(err);
  getCart(user.id, (err, cart) => {
    if (err) return done(err);
    getPrices(cart.items, (err, prices) => {
      if (err) return done(err);
      done(null, total(cart, prices));
    });
  });
});
```

The nesting is ugly, but the deeper problem is **inversion of control**: you give your code to someone else and trust
them to call it once, with the right arguments, and not to swallow errors. A promise reverses that: they give **you** an
object, and it can settle only once.

Convert error-first functions with `util.promisify`:

```js
// file: callbacks/promisify.mjs
import { promisify } from 'node:util';

function chargeCard(amount, cb) {              // error-first callback style
  setTimeout(() => {
    if (amount <= 0) return cb(new Error('invalid amount'));
    cb(null, { id: 'ch_1', amount });
  }, 5);
}
const chargeCardAsync = promisify(chargeCard);

console.log(await chargeCardAsync(500));
await chargeCardAsync(-1).catch((e) => console.log('rejected:', e.message));
```

```text
$ node callbacks/promisify.mjs
{ id: 'ch_1', amount: 500 }
rejected: invalid amount
```

For methods, keep `this`: `promisify(client.get).bind(client)`.

### Comparison

```text
┌───────────────────┬────────────────┬──────────────┬────────────────┐
│ Aspect            │ Callback       │ Promise      │ async/await    │
╞═══════════════════╪════════════════╪══════════════╪════════════════╡
│ Result delivered  │ A function you │ An object    │ A variable     │
│ to                │ pass           │ you hold     │                │
├───────────────────┼────────────────┼──────────────┼────────────────┤
│ Called more than  │ Possible       │ Settles once │ Settles once   │
│ once?             │                │              │                │
├───────────────────┼────────────────┼──────────────┼────────────────┤
│ Error handling    │ err in each    │ .catch       │ try/catch      │
│                   │ callback       │              │                │
├───────────────────┼────────────────┼──────────────┼────────────────┤
│ Forgotten error   │ Silently lost  │ Process ends │ Process ends   │
│                   │                │ by default   │ by default     │
├───────────────────┼────────────────┼──────────────┼────────────────┤
│ Repeated values   │ Yes: events    │ No           │ for await...of │
└───────────────────┴────────────────┴──────────────┴────────────────┘
```

Callbacks remain right for things that happen **many times**: events, streams, intervals.

---

## 2.6 Promises

### Introduction

A **promise** is an object representing a result that may not be available yet. It is in one of three states.

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Fulfilled: resolve(value)
    Pending --> Rejected: reject(error) or throw
    Fulfilled --> [*]
    Rejected --> [*]
```

**Settled** means fulfilled or rejected. A settled promise never changes again. **Resolved** is different: it means the
fate is decided, possibly by following another promise that is still pending.

### Why it matters

Promises are the foundation of `async`/`await`, `fetch`, database drivers and almost every modern API.

### How it works: creating one

```js
// file: promises/executor.mjs
console.log('1 before');
const p = new Promise((resolve, reject) => {
  console.log('2 executor runs immediately');
  resolve('first');
  resolve('second');                           // ignored
  reject(new Error('also ignored'));
});
p.then((v) => console.log('4 then:', v));
console.log('3 after');
```

```text
$ node promises/executor.mjs
1 before
2 executor runs immediately
3 after
4 then: first
```

- The executor runs **synchronously**, during `new Promise`. A promise is therefore **eager**: creating it starts the
  work. It is not a recipe to run later. (Use a function that returns a promise for that.)
- Only the first `resolve` or `reject` counts.
- `.then` callbacks always run later, even if the promise is already settled.

### How it works: chaining

`.then` returns a **new** promise. What your callback does decides its fate:

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ The callback                 │ The new promise                     │
╞══════════════════════════════╪═════════════════════════════════════╡
│ Returns a value              │ Is fulfilled with it                │
├──────────────────────────────┼─────────────────────────────────────┤
│ Returns a promise            │ Follows that promise                │
├──────────────────────────────┼─────────────────────────────────────┤
│ Returns nothing              │ Is fulfilled with undefined         │
├──────────────────────────────┼─────────────────────────────────────┤
│ Throws                       │ Is rejected with the error          │
├──────────────────────────────┼─────────────────────────────────────┤
│ Is missing (for example      │ Passes the result through unchanged │
│ .then with no onRejected)    │                                     │
└──────────────────────────────┴─────────────────────────────────────┘
```

```js
// file: promises/chain.mjs
Promise.resolve(1)
  .then((n) => n + 1)                          // a value: passed on
  .then((n) => Promise.resolve(n * 10))        // a promise: waited for
  .then((n) => { n + 1; })                     // forgot to return
  .then((n) => { console.log('value:', n); throw new Error('boom'); })
  .then(() => console.log('skipped'))
  .catch((e) => { console.log('caught:', e.message); return 'recovered'; })
  .finally(() => 'ignored return value')
  .then((v) => console.log('after catch:', v));
```

```text
$ node promises/chain.mjs
value: undefined
caught: boom
after catch: recovered
```

- `(n) => { n + 1; }` has braces and no `return`, so the next step gets `undefined`. This is the most common chain bug.
- The throw skips `.then` steps until a `.catch`.
- `.catch` returns normally, so the chain **continues as fulfilled**. To keep failing, rethrow.
- The value returned by `.finally` is ignored. (If `finally` throws, that error does replace the result.)

### Combinators

```js
// file: promises/combinators.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const ok = (v, ms) => sleep(ms, v);
const bad = async (m, ms) => { await sleep(ms); throw new Error(m); };
const show = (label, p) => p.then(
  (v) => console.log(label, 'fulfilled', JSON.stringify(v)),
  (e) => console.log(label, 'rejected ', e.name, '|', e.message || e.errors?.length));

await show('all        ', Promise.all([ok('a', 20), ok('b', 10)]));
await show('all  (bad) ', Promise.all([ok('a', 20), bad('db down', 10)]));
await show('allSettled ', Promise.allSettled([ok('a', 5), bad('db down', 10)])
  .then((rs) => rs.map((r) => r.status)));
await show('race       ', Promise.race([ok('slow', 20), bad('fast error', 5)]));
await show('any        ', Promise.any([ok('slow', 20), bad('fast error', 5)]));
await show('any  (bad) ', Promise.any([bad('x', 5), bad('y', 5)]));
await show('all  empty ', Promise.all([]));
await show('any  empty ', Promise.any([]));
```

```text
$ node promises/combinators.mjs
all         fulfilled ["a","b"]
all  (bad)  rejected  Error | db down
allSettled  fulfilled ["fulfilled","rejected"]
race        rejected  Error | fast error
any         fulfilled "slow"
any  (bad)  rejected  AggregateError | All promises were rejected
all  empty  fulfilled []
any  empty  rejected  AggregateError | All promises were rejected
```

```text
┌────────────┬──────────────────┬────────────────┬───────────────────┐
│ Combinator │ Fulfills when    │ Rejects when   │ Use for           │
╞════════════╪══════════════════╪════════════════╪═══════════════════╡
│ all        │ All fulfill      │ The first      │ Everything is     │
│            │                  │ rejection      │ required          │
├────────────┼──────────────────┼────────────────┼───────────────────┤
│ allSettled │ All settle       │ Never          │ Partial results   │
│            │                  │                │ are fine          │
├────────────┼──────────────────┼────────────────┼───────────────────┤
│ race       │ The first to     │ The first to   │ First event wins  │
│            │ settle fulfills  │ settle rejects │                   │
├────────────┼──────────────────┼────────────────┼───────────────────┤
│ any        │ The first        │ All reject     │ Redundant sources │
│            │ fulfillment      │                │                   │
└────────────┴──────────────────┴────────────────┴───────────────────┘
```

Results keep **input order**, not completion order. **Combinators start nothing and cancel nothing:** the work began when
the promises were created.

```js
// file: promises/all-keeps-running.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const reserveStock = async () => { await sleep(30); console.log('stock reserved anyway'); };
const charge = async () => { await sleep(5); throw new Error('card declined'); };
try { await Promise.all([reserveStock(), charge()]); } catch (e) { console.log('checkout failed:', e.message); }
```

```text
$ node promises/all-keeps-running.mjs
checkout failed: card declined
stock reserved anyway
```

The user was told the checkout failed, then stock was reserved anyway. When tasks have **side effects**, run them in
sequence and compensate on failure, or pass an abort signal ([2.7](#27-asyncawait)). If you need to know how each ended
before responding, use `allSettled`.

### Real-world usage: limiting concurrency

`Promise.all(ids.map(fetchOrder))` with 10,000 ids starts 10,000 operations at once. That can exhaust sockets, memory, or
the other service's rate limit. Run a fixed number of workers instead:

```js
// file: promises/limit.mjs
import { setTimeout as sleep } from 'node:timers/promises';

export async function mapLimit(items, limit, fn) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('limit must be a positive integer');
  const results = new Array(items.length);
  let next = 0;
  let failed = false;

  async function worker() {
    while (next < items.length && !failed) {
      const i = next++;                        // no await between check and increment
      try {
        results[i] = await fn(items[i], i);
      } catch (err) {
        failed = true;                         // other workers stop taking items
        throw err;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

if (import.meta.main) {
  let active = 0, peak = 0;
  const query = async (id) => {
    peak = Math.max(peak, ++active);
    await sleep(20);
    active--;
    return id * 2;
  };
  const ids = Array.from({ length: 50 }, (_, i) => i);
  const t = performance.now();
  const out = await mapLimit(ids, 10, query);
  console.log({ peak, inOrder: out.every((v, i) => v === i * 2), ms: Math.round(performance.now() - t) });
}
```

```text
$ node promises/limit.mjs
{ peak: 10, inOrder: true, ms: 102 }
```

Line by line:

- `results` is allocated up front, and each result goes to its own index. So the order is kept.
- `next` is shared by all workers. `const i = next++` is safe without a lock, as there is **no `await`** between the check
  and the increment. Run-to-completion guarantees nobody gets in between.
- Each worker takes the next index as soon as it is free, so one slow item does not hold back the others. Processing in fixed
  batches of 10 would wait for the slowest of each batch.
- After a failure, `failed` stops other workers from taking new items. Items already in progress continue.
- 50 items, 10 at a time, 20 ms each: 5 rounds, about 100 ms.

Tests are in [promises/limit.test.mjs](examples/02-javascript/promises/limit.test.mjs). In production, the `p-limit` and
`p-map` packages do the same. The database pool is also a limit (chapter 7).

### Newer tools: withResolvers and try

```js
// file: promises/with-resolvers.mjs
import { EventEmitter } from 'node:events';
const job = new EventEmitter();
const { promise, resolve, reject } = Promise.withResolvers();
job.once('done', resolve);
job.once('error', reject);
setTimeout(() => job.emit('done', 'invoice.pdf'), 5);
console.log(await promise);

const parse = (text) => Promise.try(() => JSON.parse(text));   // sync throw becomes rejection
await parse('{bad').catch((e) => console.log('rejected:', e.name));
```

```text
$ node promises/with-resolvers.mjs
invoice.pdf
rejected: SyntaxError
```

- `Promise.withResolvers()` gives you the promise and its functions separately. It replaces the pattern of assigning
  `resolve` to an outer variable.
- `Promise.try(fn)` calls `fn` now and converts **synchronous** throws into rejections, so callers have one error path.

### Common mistakes

**The explicit constructor anti-pattern:**

```js
// WRONG: if getUser rejects, the outer promise stays pending forever
const load = (id) => new Promise((resolve) => {
  getUser(id).then((user) => resolve(user));
});

// RIGHT: it is already a promise
const load = (id) => getUser(id);
```

**An `async` executor:** `new Promise(async (resolve, reject) => {...})`. A throw inside it rejects a hidden promise, not
yours, so yours never settles and the process gets an unhandled rejection.

---

## 2.7 Async/await

### Introduction

`async`/`await` is syntax for using promises as if the code were sequential. An `async` function **always returns a
promise**. `await` pauses **that function** until a promise settles.

### Why it matters

It makes normal tools (loops, `try/catch`, `finally`, stack traces) work with asynchronous code. It also hides
concurrency, and new mistakes hide there.

### How it works

```js
// file: await/steps.mjs
async function f() {
  console.log('2 runs synchronously until the first await');
  await null;
  console.log('4 continuation is a microtask');
  return 'value';
}
console.log('1 before');
const p = f();
console.log('3 f() returned a promise:', p instanceof Promise);
console.log('5 resolved with', await p);
```

```text
$ node await/steps.mjs
1 before
2 runs synchronously until the first await
3 f() returned a promise: true
4 continuation is a microtask
5 resolved with value
```

1. Calling `f()` runs its body **immediately and synchronously**, up to the first `await`.
2. At `await`, the engine saves the function's state, and `f()` returns a pending promise to its caller.
3. When the awaited promise settles, the rest is queued as a **microtask**.
4. `return` fulfills the promise; `throw` rejects it.

```mermaid
sequenceDiagram
    participant C as Caller
    participant F as async f
    participant Q as Microtask queue
    C->>F: f()
    F->>F: run to first await
    F-->>C: pending promise
    F->>Q: queue continuation when ready
    Note over C: caller continues to the end
    Q->>F: resume after await
    F-->>C: promise fulfilled
```

`await` always yields at least once, even for a plain value, but only to the **microtask queue**. It does not let timers or I/O
run unless the awaited promise really waits for them.

### Sequential or together

```js
// file: await/sequential.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const getUser = () => sleep(100, 'user');
const getCart = () => sleep(100, 'cart');
const getOffers = () => sleep(100, 'offers');
const time = async (label, fn) => {
  const t = performance.now(); await fn();
  console.log(label, Math.round((performance.now() - t) / 10) * 10, 'ms');
};
await time('one after another:', async () => { await getUser(); await getCart(); await getOffers(); });
await time('together         :', () => Promise.all([getUser(), getCart(), getOffers()]));
```

```text
$ node await/sequential.mjs
one after another: 300 ms
together         : 100 ms
```

Rule: if B needs A's result, await in sequence. If they are independent, start them together with `Promise.all`.

### Trap 1: starting now, awaiting later

```js
// file: await/late-await.mjs
import { setTimeout as sleep } from 'node:timers/promises';
process.on('unhandledRejection', (e) => console.log('unhandledRejection:', e.message));
const fails = async () => { await sleep(5); throw new Error('offers service down'); };
try {
  const offers = fails();                      // started, nobody is listening yet
  await sleep(50);                             // rejects during this wait
  await offers;                                // too late
} catch (e) { console.log('caught later:', e.message); }
```

```text
$ node await/late-await.mjs
unhandledRejection: offers service down
caught later: offers service down
PromiseRejectionHandledWarning: Promise rejection was handled asynchronously (rejection id: 1)
```

The `try/catch` looks correct. But the promise rejected while we were awaiting **something else**, and at that moment
nobody was listening. Without the `process.on` handler, this would have **ended the process**. Use `Promise.all([a, b])`,
which attaches handlers to all of them at once.

### Trap 2: forEach ignores promises

```js
// file: await/foreach.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const save = async (id) => { await sleep(5); console.log('saved', id); };
[1, 2].forEach(async (id) => { await save(id); });
console.log('forEach says: all saved');
await sleep(30);
for (const id of [3, 4]) await save(id);
console.log('for...of says: all saved');
```

```text
$ node await/foreach.mjs
forEach says: all saved
saved 1
saved 2
saved 3
saved 4
for...of says: all saved
```

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Loop                       │ Behavior with async callbacks         │
╞════════════════════════════╪═══════════════════════════════════════╡
│ forEach                    │ Starts all, waits for none, loses     │
│                            │ errors                                │
├────────────────────────────┼───────────────────────────────────────┤
│ for...of with await        │ One at a time, in order               │
├────────────────────────────┼───────────────────────────────────────┤
│ Promise.all(items.map(fn)) │ All together, waits for all           │
├────────────────────────────┼───────────────────────────────────────┤
│ mapLimit(items, n, fn)     │ At most n together                    │
├────────────────────────────┼───────────────────────────────────────┤
│ filter, some, every with   │ Wrong: a promise is always truthy     │
│ async fn                   │                                       │
└────────────────────────────┴───────────────────────────────────────┘
```

### Trap 3: return vs return await

```js
// file: await/return-await.mjs
const fail = async () => { throw new Error('db down'); };
async function without() { try { return fail(); } catch { return 'handled'; } }
async function withAwait() { try { return await fail(); } catch { return 'handled'; } }
await without().then(console.log, (e) => console.log('without await: escaped,', e.message));
await withAwait().then((v) => console.log('with await   :', v));
```

```text
$ node await/return-await.mjs
without await: escaped, db down
with await   : handled
```

`return fail()` leaves the `try` block before the rejection happens. **Inside `try`, always `return await`.**

### Trap 4: races across await

```js
// file: await/race-condition.mjs
import { setTimeout as sleep } from 'node:timers/promises';
let stock = 1;
const readStock = async () => { await sleep(5); return stock; };
const writeStock = async (n) => { await sleep(5); stock = n; };

async function buy(user) {
  const current = await readStock();
  if (current < 1) return `${user}: sold out`;
  await writeStock(current - 1);               // the other request ran in between
  return `${user}: bought`;
}
console.log(await Promise.all([buy('Asha'), buy('Ravi')]), 'stock', stock);
```

```text
$ node await/race-condition.mjs
[ 'Asha: bought', 'Ravi: bought' ] stock 0
```

One item, two buyers. Both read 1 before either wrote 0. There was only one thread, but each `await` is a point where
**other code runs**. Anything you read before an `await` may be out of date after it.

The fix is to make check-and-change **one atomic operation** where the data lives:

```sql
UPDATE products SET stock = stock - 1 WHERE id = $1 AND stock >= 1;   -- 0 rows updated = sold out
```

An in-memory lock would work for one process only. Details are in
[PostgreSQL chapter 9](../postgreSQL/09-Transactions.md), and chapter 7 here.

### Cancellation and timeouts

Promises cannot be cancelled. A timeout made with `Promise.race` stops **waiting**, not **working**:

```js
// file: await/race-timeout.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const work = async () => { await sleep(40); console.log('work still finished after the timeout'); };
const timeout = sleep(10).then(() => { throw new Error('timed out'); });
await Promise.race([work(), timeout]).catch((e) => console.log(e.message));
```

```text
$ node await/race-timeout.mjs
timed out
work still finished after the timeout
```

Under load this is harmful: users give up and retry, while the abandoned work still consumes the database. Pass an
**AbortSignal** to the operation, so that it can actually stop:

```js
// file: await/cancel.mjs
import { setTimeout as sleep } from 'node:timers/promises';
async function slowReport({ signal }) {
  for (let page = 1; page <= 10; page++) {
    await sleep(20, undefined, { signal });    // rejects at once when aborted
    console.log('page', page);
  }
}
try {
  await slowReport({ signal: AbortSignal.timeout(50) });
} catch (e) { console.log(e.name, '| reason:', e.cause?.name); }

const user = new AbortController();
const signal = AbortSignal.any([user.signal, AbortSignal.timeout(5000)]);
setTimeout(() => user.abort(new Error('client disconnected')), 10);
try { await slowReport({ signal }); } catch (e) { console.log(e.name, '| reason:', e.cause?.message); }
```

```text
$ node await/cancel.mjs
page 1
page 2
AbortError | reason: TimeoutError
AbortError | reason: client disconnected
```

Line by line:

- `AbortSignal.timeout(50)` creates a signal that aborts by itself after 50 ms.
- `sleep(20, undefined, { signal })` supports signals: it rejects at once and clears its timer. `fetch`, `fs.readFile`,
  `events.once`, streams and `child_process` accept one too.
- `error.cause` holds the reason, so you can tell a timeout from a disconnected client.
- `AbortSignal.any([...])` combines signals: whichever aborts first.
- For your own CPU loops, call `signal.throwIfAborted()` at intervals.

### Async iteration

```js
// file: await/stream-loop.mjs
async function* pages() {                      // an async generator: one page at a time
  for (let page = 1; page <= 3; page++) {
    await new Promise((r) => setTimeout(r, 5));
    yield [page * 10, page * 10 + 1];
  }
}
for await (const rows of pages()) {
  console.log('page', rows);
  if (rows[0] === 20) break;                   // later pages are never fetched
}
```

```text
$ node await/stream-loop.mjs
page [ 10, 11 ]
page [ 20, 21 ]
```

`async function*` is an **async generator**: it produces values over time, on demand. `for await` asks for the next value
only after the body finishes, so the consumer controls the pace. `break` stops the generator and runs its `finally`
blocks. Real uses: paginated APIs, database cursors, reading files line by line. Streams are async iterables
too (chapter 3). `for await` is for **one source of many values**. Do not use it over an array of promises that are
already running: that recreates Trap 1.

---

## 2.8 Closures and scope

### Introduction

- **Scope** is the part of the code where a name is visible. JavaScript scope is **lexical**: decided by where the code
  is written, not by who calls it.
- A **closure** is a function together with the variables of the scope where it was created. It keeps access to them
  even after that scope has finished.

### Why it matters

Middleware factories, dependency injection, rate limiters, memoization and private state are all closures. So are many
memory leaks.

### How it works

When a name is used, the engine looks in the current scope, then outward, until it reaches the global scope.

```mermaid
flowchart LR
    f["returned function<br/>ip, n"] -->|not here? look outward| l["createLimiter scope<br/>max, hits"]
    l --> m["module scope<br/>login, signup"]
    m --> g["global scope<br/>console, Map"]
```

```text
┌──────────┬─────────────────────┬───────────────────────────────────┐
│ Scope    │ Created by          │ Holds                             │
╞══════════╪═════════════════════╪═══════════════════════════════════╡
│ Global   │ The process         │ globalThis, built-ins             │
├──────────┼─────────────────────┼───────────────────────────────────┤
│ Module   │ Each file           │ Top-level names: private to the   │
│          │                     │ file                              │
├──────────┼─────────────────────┼───────────────────────────────────┤
│ Function │ Each call           │ Parameters, var, let, const       │
├──────────┼─────────────────────┼───────────────────────────────────┤
│ Block    │ { }, for, if, catch │ let, const, class                 │
└──────────┴─────────────────────┴───────────────────────────────────┘
```

```js
// file: closures/counter.mjs
function createLimiter(max) {
  const hits = new Map();                      // private: reachable only through the closure
  return (ip) => {
    const n = (hits.get(ip) ?? 0) + 1;
    hits.set(ip, n);
    return n <= max;
  };
}
const login = createLimiter(2);
const signup = createLimiter(1);
console.log(login('10.0.0.1'), login('10.0.0.1'), login('10.0.0.1'));
console.log(signup('10.0.0.1'));               // separate state
```

```text
$ node closures/counter.mjs
true true false
true
```

Line by line:

- Each call to `createLimiter` creates a **new** scope, with its own `hits` and `max`.
- The returned arrow function refers to them, so they stay in memory after `createLimiter` returns.
- `login` and `signup` share code but not state. Nothing outside can touch `hits`: it is truly private.

> This limiter is for illustration. `hits` **never shrinks**, so it is also a memory leak: one entry for each IP ever
> seen. Chapter 5 builds a correct one.

### A closure captures variables, not values

```js
// file: closures/loop.mjs
for (var i = 0; i < 3; i++) setTimeout(() => console.log('var', i), 1);
for (let j = 0; j < 3; j++) setTimeout(() => console.log('let', j), 1);
```

```text
$ node closures/loop.mjs
var 3
var 3
var 3
let 0
let 1
let 2
```

`var i` is one variable shared by all three callbacks, and it is 3 when they run. `let j` creates a **new variable per
iteration**.

```js
// file: closures/stale.mjs
function createService() {
  let config = { currency: 'INR' };
  const snapshot = config.currency;            // copied once
  return {
    stale: () => snapshot,
    fresh: () => config.currency,              // read at call time
    reload: (next) => { config = next; },
  };
}
const s = createService();
s.reload({ currency: 'USD' });
console.log(s.stale(), s.fresh());
```

```text
$ node closures/stale.mjs
INR USD
```

`snapshot` copied the value at creation. `() => config.currency` reads the variable **when called**. React developers know the
same problem as a stale closure in `useEffect`. In a server it appears as configuration or a secret that "does not
reload".

### Real-world usage

**Middleware factory:** configuration is captured once, and used on every request.

```js
const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : res.status(403).json({ error: 'FORBIDDEN' });

app.delete('/products/:id', requireRole('admin'), removeProduct);
```

**Dependency injection:** `createProductsService(repository)` in
[1.10](01-NodeJS-Fundamentals.md#110-project-structure) is a closure over `repository`.

### Comparison: closure or class

```text
┌──────────────────┬─────────────────────┬───────────────────────────┐
│ Aspect           │ Factory + closure   │ Class                     │
╞══════════════════╪═════════════════════╪═══════════════════════════╡
│ Privacy          │ By scope            │ #private fields           │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ this problems    │ None                │ When methods are detached │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Memory per       │ New functions each  │ Methods shared on the     │
│ instance         │ time                │ prototype                 │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ instanceof,      │ No                  │ Yes                       │
│ inheritance      │                     │                           │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Good for         │ Services,           │ Many instances, errors,   │
│                  │ middleware, a few   │ domain types              │
│                  │ instances           │                           │
└──────────────────┴─────────────────────┴───────────────────────────┘
```

### Closures and memory

```js
// file: closures/retain.mjs      run: node --expose-gc closures/retain.mjs
const mb = () => { globalThis.gc(); return Math.round(process.memoryUsage().heapUsed / 2 ** 20); };
const makeReport = () => Array.from({ length: 200_000 }, (_, i) => ({ id: i, total: i * 2 }));

function leaky() {
  const report = makeReport();
  return () => report.length;                  // keeps all 200k rows
}
function lean() {
  const report = makeReport();
  const count = report.length;
  return () => count;                          // keeps one number
}
console.log('baseline', mb(), 'MB');
let f = leaky();
console.log('leaky   ', mb(), 'MB', f());
f = lean();
console.log('lean    ', mb(), 'MB', f());
```

```text
$ node --expose-gc closures/retain.mjs
baseline 4 MB
leaky    13 MB 200000
lean     4 MB 200000
```

Both functions return a number. The leaky one keeps 200,000 rows alive to compute it. **Extract what you need, and
capture only that.**

There is a subtler case. V8 stores captured variables in one **context per scope**, shared by every closure created in
it:

```js
// file: closures/shared-context.mjs      run: node --expose-gc closures/shared-context.mjs
const mb = () => { globalThis.gc(); return Math.round(process.memoryUsage().heapUsed / 2 ** 20); };
const rows = () => Array.from({ length: 200_000 }, (_, i) => ({ id: i, total: i * 2 }));

function separate() {
  const big = rows(); const name = 'report';
  void big.length;
  return () => name;
}
function shared() {
  const big = rows(); const name = 'report';
  const count = () => big.length;              // another closure captures big
  count();
  return () => name;                           // this one does not mention big
}
console.log('baseline      ', mb(), 'MB');
let f = separate();
console.log('no sibling    ', mb(), 'MB', f());
f = shared();
console.log('sibling closure', mb(), 'MB', f());
```

```text
$ node --expose-gc closures/shared-context.mjs
baseline       4 MB
no sibling     4 MB report
sibling closure 13 MB report
```

The returned function never mentions `big`. But its sibling `count` did, so `big` lives in the shared context, and the
returned function keeps that context alive. If a heap snapshot (chapter 9) shows a closure retaining something it does
not use, look for a sibling closure.

---

## 2.9 Error handling

### Introduction

Error handling is deciding, for each thing that can go wrong, **who knows enough to handle it**, and making sure that it gets
there with enough information. This section covers the language. Express error middleware is in chapter 5.

### Why it matters

Bad error handling either crashes the server for everyone, or hides failures until data is wrong.

### How it works: two kinds of errors

```text
┌───────────┬───────────────────────────┬────────────────────────────┐
│ Aspect    │ Operational error         │ Programmer error           │
╞═══════════╪═══════════════════════════╪════════════════════════════╡
│ What it   │ Expected failure of a     │ A bug                      │
│ is        │ correct program           │                            │
├───────────┼───────────────────────────┼────────────────────────────┤
│ Examples  │ Timeout, invalid input,   │ Reading a property of      │
│           │ duplicate email, card     │ undefined, wrong argument  │
│           │ declined                  │                            │
├───────────┼───────────────────────────┼────────────────────────────┤
│ State of  │ Known                     │ Unknown                    │
│ the       │                           │                            │
│ process   │                           │                            │
├───────────┼───────────────────────────┼────────────────────────────┤
│ Response  │ Handle: retry, 4xx,       │ Log, return 500 if         │
│           │ fallback                  │ possible; if it escapes    │
│           │                           │ every handler, exit and    │
│           │                           │ restart                    │
└───────────┴───────────────────────────┴────────────────────────────┘
```

```mermaid
flowchart TD
    a["An error is thrown"] --> b{"Can this function<br/>do something useful?"}
    b -->|yes| c["Handle: retry, default, clean up"]
    b -->|"no, but it can add context"| d["Wrap with cause, rethrow"]
    b -->|no| e["Do not catch: let it pass"]
    d --> f["Top-level handler:<br/>log once, map to a response"]
    e --> f
    f --> g{"Operational?"}
    g -->|yes| h["Specific 4xx or 5xx"]
    g -->|no| i["Generic 500 and alert"]
```

### Code example: error classes with a cause

```js
// file: errors/cause.mjs
class AppError extends Error {
  constructor(message, { code, isOperational = true, ...options } = {}) {
    super(message, options);                   // options.cause is set by Error itself
    this.name = new.target.name;
    this.code = code;
    this.isOperational = isOperational;
  }
}
class PaymentError extends AppError {}

async function callGateway() {
  throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
}
async function pay() {
  try { await callGateway(); } catch (err) {
    throw new PaymentError('Could not charge the card', { code: 'GATEWAY_DOWN', cause: err });
  }
}
try { await pay(); } catch (e) {
  console.log(e.name, '|', e.code, '|', e.message);
  console.log('caused by:', e.cause.code, '|', e.cause.message);
  console.log(e instanceof PaymentError, e instanceof AppError, e instanceof Error);
  console.log('JSON of a plain Error:', JSON.stringify(new Error('lost')));
}
```

```text
$ node errors/cause.mjs
PaymentError | GATEWAY_DOWN | Could not charge the card
caused by: ECONNREFUSED | connect ECONNREFUSED
true true true
JSON of a plain Error: {}
```

Line by line:

- `super(message, options)`: `Error` accepts `{ cause }`, preserving the original error instead of losing it.
- `new.target.name` is the class actually constructed, so subclasses get the right `name`. (If you minify server code,
  set it as a string, since minifiers rename classes.)
- `code` is for **programs**; `message` is for **people**. Never compare messages: they change between versions.
- `isOperational` marks expected failures, for the top-level handler.
- `JSON.stringify(error)` gives `{}`, because `message` and `stack` are not enumerable. Loggers need an error serializer;
  `pino` has one for the `err` key.

**Throw only Error objects.** `throw 'failed'` has no stack and no `cause`.

### finally: cleanup that always runs

```js
// file: errors/finally.mjs
const pool = { used: 0, acquire() { this.used++; return { release: () => { this.used--; } }; } };
async function query(fail) {
  const conn = pool.acquire();
  try { if (fail) throw new Error('syntax error'); return 'rows'; }
  finally { conn.release(); }                  // runs on success, error and return
}
console.log(await query(false), 'in use:', pool.used);
await query(true).catch((e) => console.log(e.message, '| in use:', pool.used));
const bad = () => { try { throw new Error('real problem'); } finally { return 'hidden'; } };
console.log('return in finally swallows the error:', bad());
```

```text
$ node errors/finally.mjs
rows in use: 0
syntax error | in use: 0
return in finally swallows the error: hidden
```

Releasing a database connection in `finally` is essential. One forgotten path leaks a connection, and after enough
failures the pool is empty and the API hangs. **Never `return` or `throw` inside `finally`:** it replaces the real error.

Newer syntax does the same declaratively. `await using` calls `[Symbol.asyncDispose]` when the block ends, in reverse order:

```js
// file: errors/using.mjs
function acquire(name) {
  console.log('acquire', name);
  return { name, async [Symbol.asyncDispose]() { console.log('release', name); } };
}
async function transfer() {
  await using conn = acquire('connection');
  await using lock = acquire('lock');
  throw new Error('insufficient funds');
}
await transfer().catch((e) => console.log('caught', e.message));
```

```text
$ node errors/using.mjs
acquire connection
acquire lock
release lock
release connection
caught insufficient funds
```

It ran without flags on both Node 24 and 26. For older versions, TypeScript can compile it.

### Where errors come from

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Source                          │ Caught by                        │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Synchronous code                │ try/catch                        │
├─────────────────────────────────┼──────────────────────────────────┤
│ Awaited promise                 │ try/catch                        │
├─────────────────────────────────┼──────────────────────────────────┤
│ Promise not awaited             │ .catch on that promise           │
├─────────────────────────────────┼──────────────────────────────────┤
│ Callback API                    │ The err argument                 │
├─────────────────────────────────┼──────────────────────────────────┤
│ EventEmitter, stream            │ An 'error' listener (or          │
│                                 │ pipeline)                        │
├─────────────────────────────────┼──────────────────────────────────┤
│ Throw inside a timer or event   │ try/catch inside that callback   │
│ callback                        │                                  │
└─────────────────────────────────┴──────────────────────────────────┘
```

Emitters have a special rule: an `'error'` event with **no listener** throws.

```js
// file: errors/emitter.mjs
import { EventEmitter } from 'node:events';
const a = new EventEmitter();
a.on('error', (e) => console.log('handled:', e.message));
a.emit('error', new Error('socket closed'));
try { new EventEmitter().emit('error', new Error('nobody listens')); } catch (e) { console.log('thrown:', e.message); }
```

```text
$ node errors/emitter.mjs
handled: socket closed
thrown: nobody listens
```

Here `emit` was inside our `try`. In production it is usually called by Node internals, so it becomes an uncaught exception.
A database pool without an `'error'` listener can crash your server when an idle connection drops.

### Last line of defense

`uncaughtException` and `unhandledRejection` mean that an error escaped every handler. The state of the process is unknown:
locks may be held, transactions open, caches half-updated. **Log, stop accepting work, exit, and let the process manager
restart.**

```js
// file: errors/fatal.mjs
import http from 'node:http';
const server = http.createServer((_req, res) => res.end('ok')).listen(0);
let closing = false;
function fatal(kind, err) {
  console.error(`fatal ${kind}: ${err?.message ?? err}`);
  process.exitCode = 1;
  if (closing) return;
  closing = true;
  server.close(() => console.error('drained, exiting'));
  setTimeout(() => process.exit(1), 5000).unref();   // do not hang forever
}
process.on('uncaughtException', (e) => fatal('uncaughtException', e));
process.on('unhandledRejection', (e) => fatal('unhandledRejection', e));
setTimeout(() => { null.price; }, 20);               // a bug
```

```text
$ node errors/fatal.mjs
fatal uncaughtException: Cannot read properties of null (reading 'price')
drained, exiting

$ echo $?
1
```

- `closing` prevents running shutdown twice.
- `setTimeout(...).unref()` forces the exit if connections do not drain, without itself keeping the process alive.
- **Never** use these handlers to continue as if nothing happened. The full shutdown procedure is in chapter 9.

### Comparison: throw or return a result

```text
┌────────────────┬─────────────────────┬─────────────────────────────┐
│ Aspect         │ throw               │ Return a result object      │
╞════════════════╪═════════════════════╪═════════════════════════════╡
│ Example        │ throw new           │ { ok: false, reason:        │
│                │ NotFound()          │ 'SOLD_OUT' }                │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Forgetting to  │ Reaches the         │ May go unnoticed            │
│ handle it      │ top-level handler   │ (TypeScript helps)          │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Visible in the │ No                  │ Yes                         │
│ type           │                     │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Good for       │ Failures the caller │ Expected outcomes of a      │
│                │ cannot fix          │ business rule               │
└────────────────┴─────────────────────┴─────────────────────────────┘
```

A practical mix: return results for expected business outcomes ("coupon expired"), and throw for everything else.

---

## 2.10 Memory management and garbage collection

### Introduction

You never free memory in JavaScript. The **garbage collector (GC)** finds objects that can no longer be reached, and
reclaims them. Heap size and limits were covered in [1.4](01-NodeJS-Fundamentals.md#14-the-v8-javascript-engine); here is
what keeps objects alive, and what collection costs.

### Why it matters

A server runs for weeks. A leak of 1 KB per request at 100 requests per second is about 8 GB per day. And each collection uses CPU,
partly pausing your code.

### How it works: values and references

```js
// file: memory/values.mjs
const a = { qty: 1 };
const b = a;                                   // copies the reference
const shallow = { ...a, tags: ['x'] };
const copy = { ...shallow };                   // tags is still shared
const deep = structuredClone(shallow);
b.qty = 5; copy.tags.push('y');
console.log(a.qty, shallow.tags, deep.tags);
```

```text
$ node memory/values.mjs
5 [ 'x', 'y' ] [ 'x' ]
```

- `b = a` copies the **reference**. There is one object.
- `{ ...shallow }` copies one level. `tags` is still shared, so pushing to the copy changed the original.
- `structuredClone` copies deeply. It rejects functions and loses prototypes, and it costs time on large objects.

The classic server bug: returning an object **from a cache** and then modifying it. Every later request sees the change.

### How it works: reachability

An object is alive if it can be reached from a **root**: globals, module variables, the current stack, pending timers,
open handles. Otherwise it is garbage. Two objects that refer to each other but are unreachable **are** collected.

```mermaid
flowchart LR
    r["Roots:<br/>globals, modules, stack, timers, sockets"] --> a["module cache Map"]
    a --> b["cart object"]
    b --> c["items"]
    r --> t["setInterval callback"] --> k["captured report"]
    x["old order"] --> y["old items"]
    y --> x
```

`old order` and `old items` have no path from a root, so they can be collected, despite their cycle.

### How it works: generations

Most objects die young: a request's parsed body, its query result. V8 exploits this.

```text
┌──────────────┬────────────────────┬────────────────────────────────┐
│ Part of the  │ Holds              │ Collected by                   │
│ heap         │                    │                                │
╞══════════════╪════════════════════╪════════════════════════════════╡
│ New space    │ New objects        │ Scavenge (minor GC): frequent  │
│              │                    │ and short. Copies survivors    │
├──────────────┼────────────────────┼────────────────────────────────┤
│ Old space    │ Objects that       │ Mark-sweep-compact (major GC): │
│              │ survived two       │ rarer, more work               │
│              │ scavenges          │                                │
├──────────────┼────────────────────┼────────────────────────────────┤
│ Large object │ Objects too large  │ With major GC                  │
│ space        │ to move            │                                │
└──────────────┴────────────────────┴────────────────────────────────┘
```

A scavenge costs time in proportion to what **survives**, not to what is garbage. That is why short-lived objects are cheap.
Major GC does much of its marking concurrently or in small steps, but still has pauses.

```js
// file: memory/gc-events.mjs
import { PerformanceObserver, constants } from 'node:perf_hooks';
const names = { [constants.NODE_PERFORMANCE_GC_MINOR]: 'minor (scavenge)',
  [constants.NODE_PERFORMANCE_GC_MAJOR]: 'major (mark-sweep-compact)',
  [constants.NODE_PERFORMANCE_GC_INCREMENTAL]: 'incremental step',
  [constants.NODE_PERFORMANCE_GC_WEAKCB]: 'weak callbacks' };
const seen = {};
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) {
    const s = (seen[names[e.detail.kind] ?? e.detail.kind] ??= { count: 0, maxMs: 0 });
    s.count++; s.maxMs = Math.max(s.maxMs, e.duration);
  }
}).observe({ entryTypes: ['gc'] });

let keep = [];
for (let round = 0; round < 60; round++) {
  for (let i = 0; i < 100_000; i++) { const tmp = { i, s: 'x' + i }; if (i % 20 === 0) keep.push(tmp); }
  if (round % 30 === 29) keep = [];
  await new Promise((r) => setImmediate(r));
}
await new Promise((r) => setTimeout(r, 20));
for (const [k, v] of Object.entries(seen)) console.log(k.padEnd(27), 'count', v.count, 'longest', v.maxMs.toFixed(1), 'ms');
```

```text
$ node memory/gc-events.mjs
minor (scavenge)            count 44 longest 5.1 ms
incremental step            count 1 longest 0.4 ms
major (mark-sweep-compact)  count 1 longest 8.2 ms
```

The program created 6 million short-lived objects. 44 minor collections handled almost all of it. Use the same
`PerformanceObserver` to report GC time in production, or run `node --trace-gc`.

### What keeps memory alive by mistake

```text
┌────────────────┬─────────────────────┬─────────────────────────────┐
│ Cause          │ Example             │ Fix                         │
╞════════════════╪═════════════════════╪═════════════════════════════╡
│ Unbounded      │ Map keyed by user   │ Size limit and TTL          │
│ cache          │ id                  │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Listeners not  │ emitter.on in each  │ once, off, or { signal }    │
│ removed        │ request             │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Timers not     │ setInterval per     │ clearInterval on close      │
│ cleared        │ connection          │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Closures       │ Callback capturing  │ Capture only what is needed │
│                │ a large object      │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Module-level   │ Collecting logs or  │ Flush and reset             │
│ arrays         │ metrics             │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Promises that  │ Waiting without a   │ AbortSignal.timeout         │
│ never settle   │ timeout             │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Small piece of │ buf.subarray(0, 10) │ Buffer.from(buf.subarray(0, │
│ a large Buffer │ keeps it all        │ 10))                        │
└────────────────┴─────────────────────┴─────────────────────────────┘
```

When live data reaches the limit, the process aborts. [memory/oom.mjs](examples/02-javascript/memory/oom.mjs) fills a Map
with a 64 MB limit:

```text
$ node --max-old-space-size=64 memory/oom.mjs
... Mark-Compact (reduce) 62.2 (63.9) -> 62.2 (63.9) MB ...
FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory

$ echo $?
134
```

`62.2 -> 62.2` is the signature of a leak: a full collection freed **nothing**. `try/catch` cannot catch this, and no
`exit` handlers run. Raising the limit only delays it. Finding leaks with heap snapshots is in chapter 9.

### Code example: a bounded cache

```js
// file: memory/lru.mjs
export class LruCache {
  #map = new Map();                            // a Map remembers insertion order
  constructor(max, ttlMs, now = Date.now) {
    if (!Number.isInteger(max) || max < 1) throw new RangeError('max must be a positive integer');
    this.max = max; this.ttlMs = ttlMs; this.now = now;
  }
  get size() { return this.#map.size; }
  get(key) {
    const hit = this.#map.get(key);
    if (!hit) return undefined;
    this.#map.delete(key);
    if (hit.expires <= this.now()) return undefined;
    this.#map.set(key, hit);                   // move to the newest position
    return hit.value;
  }
  set(key, value) {
    this.#map.delete(key);
    if (this.#map.size >= this.max) this.#map.delete(this.#map.keys().next().value);
    this.#map.set(key, { value, expires: this.now() + this.ttlMs });
  }
}
```

Line by line:

- A `Map` iterates in insertion order, so its **first** key is the oldest.
- `get` deletes and re-inserts the entry, moving it to the newest position. This makes it **least recently used (LRU)**.
- `set` deletes the key first. Otherwise, updating an existing key in a full cache would evict an innocent one.
- `now` is injectable, so that tests control time instead of sleeping.
- Expired entries are removed when read, and others by the size limit. So memory is always bounded by `max` entries. It
  bounds the **count**, not bytes: large values need a size-aware library such as `lru-cache`.

Tests are in [memory/lru.test.mjs](examples/02-javascript/memory/lru.test.mjs).

### WeakMap and WeakRef

A `WeakMap` does not keep its keys alive. When the key is collected, the entry goes too.

```js
// file: memory/weakmap.mjs      run: node --expose-gc memory/weakmap.mjs
const mb = () => { globalThis.gc(); return Math.round(process.memoryUsage().heapUsed / 2 ** 20); };
for (const Type of [Map, WeakMap]) {
  const meta = new Type();
  for (let i = 0; i < 300_000; i++) meta.set({ id: i }, { seenAt: i });
  await new Promise((r) => setImmediate(r));
  console.log(Type.name.padEnd(8), mb(), 'MB', meta.has({}));
}
```

```text
$ node --expose-gc memory/weakmap.mjs
Map      36 MB false
WeakMap  12 MB false
```

All 300,000 keys are unreachable from anywhere else. The `Map` keeps them; the `WeakMap` lets them go. (12 MB is above the
usual 4 MB baseline: the table itself does not necessarily shrink at once.)

```text
┌──────────────────────┬──────────────────┬──────────────────────────┐
│ Type                 │ Key              │ Use for                  │
╞══════════════════════╪══════════════════╪══════════════════════════╡
│ Map                  │ Anything, kept   │ Normal lookups; you      │
│                      │ alive            │ remove entries           │
├──────────────────────┼──────────────────┼──────────────────────────┤
│ WeakMap              │ Objects, held    │ Attaching data to an     │
│                      │ weakly           │ object you do not own    │
│                      │                  │ (req, socket)            │
├──────────────────────┼──────────────────┼──────────────────────────┤
│ WeakSet              │ Objects, held    │ Marking objects as seen  │
│                      │ weakly           │                          │
├──────────────────────┼──────────────────┼──────────────────────────┤
│ WeakRef              │ One object, held │ Rare; check deref() each │
│                      │ weakly           │ time                     │
├──────────────────────┼──────────────────┼──────────────────────────┤
│ FinalizationRegistry │ Callback after   │ Rare; may never run      │
│                      │ collection       │                          │
└──────────────────────┴──────────────────┴──────────────────────────┘
```

A `WeakMap` is **not** a cache for string ids, since strings cannot be weakly held. Use an LRU there. Never depend on
`FinalizationRegistry` for closing files or connections. Use `finally` or `using`.

### Real-world usage

1. Do not tune the GC first. Find out **who allocates** and **who retains**.
2. Stream large data instead of loading all of it (chapter 3).
3. Select only the columns and rows that you need.
4. Watch heap used **after** GC over days. A sawtooth with a flat bottom is healthy; a rising bottom is a leak.

---

## Best practices

1. **Never block the loop.** Chunk with `setImmediate`, or move work off the thread.
2. **Await or return every promise.** Enable the `no-floating-promises` lint rule.
3. **Independent work together, dependent work in sequence**, and always **bounded**.
4. **`return await` inside `try`.**
5. **Give every external call a timeout** with `AbortSignal`.
6. **Treat each `await` as a point where shared state can change.** Make check-and-change atomic in the database.
7. **Throw `Error` subclasses** with `code` and `cause`. Catch only where you can act or add context.
8. **Log an error once**, at the top.
9. **Release resources in `finally`** or with `await using`.
10. **Bound every cache, queue and list** that lives longer than a request.
11. **Do not depend on the order** of `setTimeout(0)` vs `setImmediate`, or of `nextTick` vs promises.

---

## Common mistakes

```text
┌───────────────────────────────┬──────────────────┬─────────────────┐
│ Mistake                       │ Result           │ Fix             │
╞═══════════════════════════════╪══════════════════╪═════════════════╡
│ Thinking async moves work to  │ Blocked loop     │ Worker or       │
│ a thread                      │                  │ chunking        │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ async callback in forEach     │ Not awaited,     │ for...of or     │
│                               │ errors lost      │ Promise.all     │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Starting a promise, awaiting  │ Unhandled        │ Promise.all     │
│ it later                      │ rejection        │                 │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ return promise inside try     │ catch is skipped │ return await    │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Promise.all over 10,000 items │ Exhausted        │ mapLimit        │
│                               │ sockets          │                 │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Promise.race as a timeout     │ Work continues   │ AbortSignal     │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Assuming Promise.all cancels  │ Partial side     │ Sequence or     │
│ the rest                      │ effects          │ signal          │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Braces without return in      │ undefined        │ Return the      │
│ .then                         │                  │ value           │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ new Promise around a promise  │ Lost rejections  │ Return the      │
│                               │                  │ promise         │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Reading, awaiting, then       │ Overselling      │ Atomic update   │
│ writing                       │                  │                 │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Passing controller.method     │ this is          │ Arrow or bind   │
│                               │ undefined        │                 │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ try/catch around a timer      │ Uncaught         │ Catch inside    │
│                               │ exception        │                 │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ No 'error' listener           │ Crash            │ Add one, or     │
│                               │                  │ pipeline        │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ return in finally             │ Hidden error     │ Only clean up   │
│                               │                  │ there           │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Continuing after              │ Corrupt state    │ Log, drain,     │
│ uncaughtException             │                  │ exit            │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ setTimeout above 24.8 days    │ Fires after 1 ms │ Use a scheduler │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Modifying a cached object     │ All users see it │ Clone or freeze │
├───────────────────────────────┼──────────────────┼─────────────────┤
│ Map used as a cache with no   │ Out of memory    │ LRU with TTL    │
│ limit                         │                  │                 │
└───────────────────────────────┴──────────────────┴─────────────────┘
```

---

## Key takeaways

- JavaScript callbacks **run to completion**. Concurrency comes from what happens between them.
- Order: current code, then **nextTick and microtasks**, then **one** callback from the loop, then microtasks again.
- `await` yields to **microtasks**, not to I/O. To let the loop run, use `setImmediate`.
- A promise is **eager** and settles **once**. Combinators neither start nor cancel work.
- An `async` function runs synchronously **until its first `await`**.
- A single thread does **not** prevent race conditions across `await`.
- A closure captures **variables**, not values, and keeps them alive.
- **Operational** errors are handled; **programmer** errors that escape end the process.
- Objects live as long as they are **reachable from a root**. A leak is an unintended path from one.
- Short-lived garbage is cheap. Long-lived, growing data is the problem.

---

## Practical exercises

**1. Predict the order.**

```js
setTimeout(() => console.log('A'), 0);
console.log('B');
const f = async () => { console.log('C'); await null; console.log('D'); };
f().then(() => console.log('E'));
queueMicrotask(() => console.log('F'));
console.log('G');
```

<details>
<summary>Solution</summary>

`B C G D F E A`. `C` is synchronous, before the first `await`. The microtask queue then holds D's continuation and `F`.
Running `D` completes `f`, which queues `E` **behind** `F`. The timer is last.

</details>

**2. Why does this server stop responding?**

```js
async function waitForJob(job) {
  while (!job.done) await Promise.resolve();
}
```

<details>
<summary>Solution</summary>

Each `await` of a resolved promise is a microtask, so the queue never empties and the loop never reaches I/O or timers.
`job.done` therefore can never change if it is set by I/O. Use an event or a promise from the job. If you must poll,
wait with a real timer: `await sleep(100)`.

</details>

**3. Find three bugs.**

```js
async function checkout(req, res) {
  try {
    const payment = charge(req.body);
    const stock = await reserveStock(req.body.items);
    req.body.items.forEach(async (item) => { await audit(item); });
    return buildReceipt(await payment, stock);
  } catch (err) {
    res.status(500).json({ error: err });
  }
}
```

<details>
<summary>Solution</summary>

1. `payment` is started early. If it rejects while stock is being reserved, that is an unhandled rejection. Also,
   if stock fails, the card may be charged anyway. Reserve first, then charge.
2. `forEach` with an async callback: audits are not awaited, and their errors are unhandled rejections.
3. `{ error: err }` serializes to `{}`, so the client learns nothing and nothing is logged. Log the error and send a
   code and a safe message.

Also: if `buildReceipt` returns a promise, it needs `return await`; and on success no response is sent here.

</details>

**4. Deduplicate concurrent loads.** If 100 requests miss the cache at once, the database should get one query. Write
`once(key, load)`.

<details>
<summary>Solution</summary>

```js
const inflight = new Map();

function once(key, load) {
  if (inflight.has(key)) return inflight.get(key);
  const p = Promise.try(load).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
```

There is no `await` between `has` and `set`, so two callers cannot both miss. `Promise.try` turns a synchronous throw into
a rejection. `finally` removes the entry on failure too, or one error would be remembered forever. Verified: three concurrent calls ran
`load` once, and a synchronous throw left the map empty.

</details>

**5. Where is the leak?**

```js
app.get('/events', (req, res) => {
  const user = loadBigProfile(req);
  bus.on('order', (o) => { if (o.userId === user.id) res.write(`data: ${o.id}\n\n`); });
});
```

<details>
<summary>Solution</summary>

The listener is never removed. After the client disconnects, `bus` still references the closure, which retains `user`,
`req` and `res`. Extract the id and remove the listener:

```js
const userId = loadBigProfile(req).id;
const onOrder = (o) => { if (o.userId === userId) res.write(`data: ${o.id}\n\n`); };
bus.on('order', onOrder);
res.on('close', () => bus.off('order', onOrder));
```

</details>

**6. Improve `mapLimit`.** Add support for an `AbortSignal`, so that no new items start after an abort. Write the test
first.

<details>
<summary>Hint</summary>

Accept `{ signal }`, and call `signal?.throwIfAborted()` at the start of each loop in `worker`, inside the `try`. Test:
abort after the second item starts, and assert both the rejection and the number of started items.

</details>

**7. Investigate.** Run `node --trace-gc memory/gc-events.mjs`. Find a scavenge and a mark-sweep. Which is longer, and
how much did each free? Then change `i % 20` to `i % 2`, and explain what happens to the scavenges.

<details>
<summary>Solution</summary>

More objects survive, so scavenges have more to copy and become longer, and more memory is promoted to old space, leading to
more major collections. Scavenge cost follows survivors, not garbage. In our run, the longest scavenge grew from 5.6 ms to
45.9 ms, and major collections went from 1 to 3.

</details>

---

## Related files

- Previous: [01-NodeJS-Fundamentals.md](01-NodeJS-Fundamentals.md)
- [00-README.md](00-README.md): roadmap
- [examples/02-javascript/](examples/02-javascript/): all code from this chapter; `sh run-all.sh` runs it
- Next: [03-NodeJS-Internals.md](03-NodeJS-Internals.md): loop phases, thread pool, workers, cluster, streams, backpressure

## Sources

- [Node.js: The event loop, timers, and process.nextTick()](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick)
- [Node.js 26: process.nextTick and queueMicrotask](https://nodejs.org/docs/latest-v26.x/api/process.html#when-to-use-queuemicrotask-vs-processnexttick)
- [Node.js 26: Errors](https://nodejs.org/docs/latest-v26.x/api/errors.html)
- [MDN: Using promises](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Using_promises)
- [MDN: AbortSignal](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal)
- [V8: Trash talk, the Orinoco garbage collector](https://v8.dev/blog/trash-talk)
- [V8: Faster async functions and promises](https://v8.dev/blog/fast-async)
