# Chapter 1 — Node.js Fundamentals

> **Goal:** understand what Node.js is made of, how a JavaScript file becomes a running process, how modules and
> packages work, and how to lay out a project. You will finish with a small, tested API that has no dependencies.
>
> **Prerequisites:** JavaScript, and the setup from [00-README § 7](00-README.md#7-set-up-your-machine).
>
> **Code:** every block that starts with `// file:` is in [examples/01-fundamentals/](examples/01-fundamentals/).
> Run commands from that folder. Outputs are from Node 26.14 on a 12-core Linux machine.

---

## Table of contents

- [1.1 What is Node.js?](#11-what-is-nodejs)
- [1.2 Node.js architecture](#12-nodejs-architecture)
- [1.3 Node.js vs browser JavaScript](#13-nodejs-vs-browser-javascript)
- [1.4 The V8 JavaScript engine](#14-the-v8-javascript-engine)
- [1.5 libuv and its role](#15-libuv-and-its-role)
- [1.6 The Node.js runtime](#16-the-nodejs-runtime)
- [1.7 Global objects and built-in modules](#17-global-objects-and-built-in-modules)
- [1.8 CommonJS vs ES modules](#18-commonjs-vs-es-modules)
- [1.9 npm, npx and package.json](#19-npm-npx-and-packagejson)
- [1.10 Project structure](#110-project-structure)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 1.1 What is Node.js?

### Introduction

**Node.js is a program that runs JavaScript outside the browser.** When you type `node app.js`, the operating system
starts an executable called `node`. It reads your file, compiles and runs the JavaScript in it, and gives that
JavaScript access to files, the network, processes and cryptography.

The precise term is **JavaScript runtime**: a JavaScript engine plus everything code needs to do useful work.

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Node.js is                │ Node.js is not                         │
╞═══════════════════════════╪════════════════════════════════════════╡
│ A runtime (an executable  │ A programming language: the language   │
│ program)                  │ is JavaScript                          │
├───────────────────────────┼────────────────────────────────────────┤
│ A set of built-in modules │ A framework: Express and Fastify are   │
│ (fs, http, crypto and     │ frameworks that run on it              │
│ others)                   │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ Event-driven, with        │ Entirely single-threaded: only your    │
│ non-blocking I/O          │ JavaScript runs on one thread by       │
│                           │ default                                │
└───────────────────────────┴────────────────────────────────────────┘
```

### Why it matters

A typical API request spends most of its time **waiting**: for the database, for another service, for a file. A
traditional server gives each request a thread, and that thread sits idle during the wait. Each thread costs memory
for its stack, and the operating system must switch between them.

Node.js takes a different approach: **do not wait**. Start the operation, continue with other requests, and come back
when the result arrives.

```mermaid
sequenceDiagram
    participant A as Request A
    participant N as Node main thread
    participant D as Database
    participant B as Request B
    A->>N: GET /orders/1
    N->>D: query for A
    Note over N: free while the database works
    B->>N: GET /orders/2
    N->>D: query for B
    D-->>N: result for A
    N-->>A: 200 OK
    D-->>N: result for B
    N-->>B: 200 OK
```

### How it works: 1000 waits, one thread

```js
// file: many-waits.mjs
import { setTimeout as sleep } from 'node:timers/promises';

// Pretend each call is a database query that takes 100 ms to answer.
const fakeDbQuery = async (id) => {
  await sleep(100);
  return { id };
};

const start = performance.now();
const orders = await Promise.all(
  Array.from({ length: 1000 }, (_, i) => fakeDbQuery(i)),
);
console.log(`${orders.length} queries in ${Math.round(performance.now() - start)} ms`);
```

```text
$ node many-waits.mjs
1000 queries in 115 ms
```

Line by line:

- `import { setTimeout as sleep } from 'node:timers/promises'` imports a timer that returns a promise.
- `await sleep(100)` pauses **this function**, not the thread. The thread is free for other work.
- `Array.from({ length: 1000 }, ...)` calls `fakeDbQuery` 1000 times. Each call starts a timer and returns a pending
  promise.
- `Promise.all(...)` waits until all of them finish.
- One after another, the waits would add up to 100 seconds. Because they overlap, the total is about 115 ms.

This is **concurrency**: many tasks in progress at once. It is not **parallelism**, because at any instant one piece of
your JavaScript is executing. [Chapter 3](00-README.md#1-files-and-status) covers the difference in depth.

> A real database does not answer 1000 simultaneous queries in the time of one. Connection pools and the database's
> own capacity become the limit (chapter 7).

### The other side: CPU work blocks everything

```js
// file: blocking.mjs
const start = performance.now();
const elapsed = () => `${Math.round(performance.now() - start)} ms`;

setTimeout(() => console.log(`timer asked for 10 ms, ran at ${elapsed()}`), 10);

// Synchronous work: nothing else can run until this loop ends.
const until = performance.now() + 500;
while (performance.now() < until) { /* busy */ }

console.log(`loop finished at ${elapsed()}`);
```

```text
$ node blocking.mjs
loop finished at 500 ms
timer asked for 10 ms, ran at 503 ms
```

The timer was due after 10 ms, but its callback could not run while the loop occupied the thread. In a server, **every
user** would have waited those 500 ms. This is the most important rule of Node.js: **do not block the main thread.**

### A first server

```js
// file: hello-server.mjs
import http from 'node:http';

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ method: req.method, url: req.url, pid: process.pid }));
});

server.listen(3000, () => {
  console.log('listening on http://localhost:3000');
});
```

```text
$ node hello-server.mjs
listening on http://localhost:3000
```

Line by line:

- `import http from 'node:http'` loads the built-in HTTP module. `node:` says it is built in, not from npm.
- `http.createServer(callback)` creates a server object. The callback will run **once per request**.
- `req` is a readable stream with the request's method, URL, headers and body. `res` is a writable stream.
- `res.writeHead(200, {...})` sets the status and headers.
- `res.end(...)` sends the body and finishes. Without it, the client waits.
- `server.listen(3000, callback)` asks the operating system for port 3000. The callback runs when it is ready.
- The file ends, but the process stays alive, because a listening server is pending work ([1.6](#16-the-nodejs-runtime)).

### Real-world usage: when to choose Node.js

```text
┌─────────────────────────┬────────┬─────────────────────────────────┐
│ Workload                │ Fit    │ Reason                          │
╞═════════════════════════╪════════╪═════════════════════════════════╡
│ REST and GraphQL APIs   │ Strong │ Mostly waiting on databases and │
│                         │        │ services                        │
├─────────────────────────┼────────┼─────────────────────────────────┤
│ Backend-for-frontend,   │ Strong │ Combines many network calls     │
│ API gateway             │        │                                 │
├─────────────────────────┼────────┼─────────────────────────────────┤
│ Real-time (chat,        │ Strong │ Many open, mostly idle          │
│ notifications)          │        │ connections                     │
├─────────────────────────┼────────┼─────────────────────────────────┤
│ Server-side rendering   │ Strong │ Same language and components;   │
│ (Next.js)               │        │ watch render CPU time           │
├─────────────────────────┼────────┼─────────────────────────────────┤
│ Streaming and file      │ Strong │ Data moves in chunks, with low  │
│ uploads                 │        │ memory                          │
├─────────────────────────┼────────┼─────────────────────────────────┤
│ CLI and build tools     │ Good   │ Easy to distribute through npm  │
├─────────────────────────┼────────┼─────────────────────────────────┤
│ Image or video          │ Mixed  │ Fine if native code or workers  │
│ processing              │        │ do the CPU work                 │
├─────────────────────────┼────────┼─────────────────────────────────┤
│ Heavy numeric           │ Weak   │ Python, C++, Rust, Go or Java   │
│ computing, ML training  │        │ fit better                      │
└─────────────────────────┴────────┴─────────────────────────────────┘
```

### Comparison with other backends

```text
┌───────────────┬────────────────┬──────────────────┬────────────────┐
│ Aspect        │ Node.js        │ Java (Spring     │ Go             │
│               │                │ MVC)             │                │
╞═══════════════╪════════════════╪══════════════════╪════════════════╡
│ Unit per      │ Callback or    │ Platform or      │ Goroutine      │
│ request       │ async function │ virtual thread   │                │
├───────────────┼────────────────┼──────────────────┼────────────────┤
│ Default       │ One thread     │ Many threads     │ All cores      │
│ parallelism   │                │                  │                │
│ of your code  │                │                  │                │
├───────────────┼────────────────┼──────────────────┼────────────────┤
│ Waiting style │ async / await  │ Blocking code;   │ Blocking code; │
│               │                │ the thread parks │ the goroutine  │
│               │                │                  │ parks          │
├───────────────┼────────────────┼──────────────────┼────────────────┤
│ CPU-heavy     │ Move to a      │ Runs on a pool   │ Runs on        │
│ work          │ worker         │ thread           │ another core   │
├───────────────┼────────────────┼──────────────────┼────────────────┤
│ Shared-memory │ Rare: only     │ Yes, needs locks │ Yes, needs     │
│ races         │ across await   │                  │ locks or       │
│               │ points         │                  │ channels       │
└───────────────┴────────────────┴──────────────────┴────────────────┘
```

"Rare" does not mean "none". If two requests both read stock = 1, then both `await`, then both write stock = 0, you
have oversold. The single thread does not protect you across an `await`. The fix belongs in the database; see
[PostgreSQL transactions](../postgreSQL/09-Transactions.md).

---

## 1.2 Node.js architecture

### Introduction

Node.js is several projects assembled into one executable. Your code uses the JavaScript API at the top; each lower
layer is closer to the operating system.

### Why it matters

When something is slow or broken, knowing the layer tells you which tool to use. High CPU in your functions is a V8
profiling question. Slow file reads while hashing passwords is a libuv thread pool question.

### Architecture

```mermaid
flowchart TB
    app["Your code and npm packages"]
    api["Node.js JavaScript API: fs, http, crypto, stream, events"]
    bind["C++ bindings"]
    subgraph native["Native libraries"]
        v8["V8<br/>runs JavaScript"]
        uv["libuv<br/>event loop, thread pool"]
        other["OpenSSL, llhttp, c-ares, zlib"]
    end
    os["Operating system: files, sockets, threads, processes"]
    app --> api --> bind
    app --> v8
    bind --> uv
    bind --> other
    uv --> os
```

```text
┌────────────┬─────────────┬─────────────────────────────────────────┐
│ Layer      │ Language    │ Job                                     │
╞════════════╪═════════════╪═════════════════════════════════════════╡
│ JavaScript │ JavaScript  │ The modules you import; validates       │
│ API        │             │ arguments, creates promises             │
├────────────┼─────────────┼─────────────────────────────────────────┤
│ C++        │ C++         │ Connect JavaScript functions to native  │
│ bindings   │             │ code                                    │
├────────────┼─────────────┼─────────────────────────────────────────┤
│ V8         │ C++         │ Compiles and runs JavaScript, manages   │
│            │             │ its memory                              │
├────────────┼─────────────┼─────────────────────────────────────────┤
│ libuv      │ C           │ Event loop, non-blocking I/O, thread    │
│            │             │ pool                                    │
├────────────┼─────────────┼─────────────────────────────────────────┤
│ llhttp     │ C           │ Parses HTTP/1 messages                  │
│            │ (generated  │                                         │
│            │ from        │                                         │
│            │ TypeScript) │                                         │
├────────────┼─────────────┼─────────────────────────────────────────┤
│ OpenSSL    │ C           │ TLS and cryptography                    │
├────────────┼─────────────┼─────────────────────────────────────────┤
│ c-ares     │ C           │ DNS queries for dns.resolve*()          │
├────────────┼─────────────┼─────────────────────────────────────────┤
│ zlib,      │ C           │ Compression                             │
│ brotli,    │             │                                         │
│ zstd       │             │                                         │
├────────────┼─────────────┼─────────────────────────────────────────┤
│ undici     │ JavaScript  │ The HTTP client behind fetch()          │
└────────────┴─────────────┴─────────────────────────────────────────┘
```

You can see the bundled versions:

```js
// file: layers.mjs
const { node, v8, uv, openssl, zlib, llhttp, ares, undici, modules } = process.versions;
console.log({ node, v8, uv, openssl, zlib, llhttp, ares, undici, modules });
console.log(process.platform, process.arch);
```

```text
$ node layers.mjs
{
  node: '26.14.0',
  v8: '14.6.202.34-node.58',
  uv: '1.52.1',
  openssl: '3.5.9',
  zlib: '1.3.2.1-motley-9f9f52c',
  llhttp: '9.4.4',
  ares: '1.34.9',
  undici: '8.12.4',
  modules: '147'
}
linux x64
```

`modules` is the **ABI version**. A native addon compiled for one ABI version does not load in another, which is why
changing the Node major version can produce a `NODE_MODULE_VERSION` error. Reinstall or `npm rebuild` to fix it.
(Addons built with **Node-API** are ABI-stable and avoid this.)

### How it works: following one file read

```mermaid
sequenceDiagram
    participant JS as Your JavaScript (main thread)
    participant FS as fs module and binding
    participant UV as libuv
    participant T as Pool thread
    participant OS as Operating system
    JS->>FS: readFile(path)
    FS->>UV: submit file operation
    FS-->>JS: pending promise
    Note over JS: keeps running other code
    UV->>T: give the job to a thread
    T->>OS: open and read (blocking, on this thread)
    OS-->>T: bytes
    T-->>UV: done
    UV-->>FS: completion callback, on the main thread
    FS-->>JS: promise resolves
```

1. `readFile` validates its arguments and asks the C++ binding to start the operation.
2. You get a pending promise immediately.
3. libuv hands the work to a pool thread.
4. That thread makes ordinary **blocking** system calls. Only the pool thread waits. (`readFile` from `fs/promises`
   really does this several times: open, get size, read chunks, close.)
5. On completion, libuv queues a callback for the event loop.
6. The main thread runs it, the promise resolves, and the code after `await` continues.

**Network I/O is different.** Sockets do not use the thread pool. See [1.5](#15-libuv-and-its-role).

---

## 1.3 Node.js vs browser JavaScript

### Introduction

The **language** is the same: both follow the ECMAScript specification. The **host environment** differs: the objects
around the language that connect it to the outside world.

### Why it matters

As a full stack engineer you write both daily, and some code (validation schemas, formatters, types) runs in both. You
need to know which parts are portable.

### Code example: check what exists

```js
// file: compare-globals.mjs
const names = [
  'window', 'document', 'XMLHttpRequest', 'alert',           // browser only
  'process', 'Buffer', 'setImmediate', 'global',             // Node only
  'globalThis', 'fetch', 'URL', 'AbortController',           // both
  'WebSocket', 'crypto', 'structuredClone', 'ReadableStream',
  'navigator', 'queueMicrotask',
];
for (const name of names) console.log(name.padEnd(16), name in globalThis);
```

```text
$ node compare-globals.mjs
window           false
document         false
XMLHttpRequest   false
alert            false
process          true
Buffer           true
setImmediate     true
global           true
globalThis       true
fetch            true
URL              true
AbortController  true
WebSocket        true
crypto           true
structuredClone  true
ReadableStream   true
navigator        true
queueMicrotask   true
```

Node now implements many web-standard APIs, so more code is portable than in the past. Note that `navigator` exists in
Node, so **`typeof navigator !== 'undefined'` no longer detects a browser**. Use `typeof window !== 'undefined'` or, better,
check for the exact feature you need. `WebSocket` is a **client** only; a WebSocket server needs a library (chapter 8).

### Comparison

```text
┌──────────────┬───────────────────────┬─────────────────────────────┐
│ Aspect       │ Browser               │ Node.js                     │
╞══════════════╪═══════════════════════╪═════════════════════════════╡
│ Purpose      │ User interfaces       │ Servers, tools, scripts     │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Global       │ window (or self in    │ global; globalThis works in │
│ object       │ workers)              │ both                        │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ DOM          │ Yes                   │ No                          │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ File system  │ Very limited, with    │ Full access of the OS user  │
│              │ user permission       │                             │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Network      │ HTTP, WebSocket;      │ Raw TCP, UDP, HTTP server   │
│              │ restricted by CORS    │ and client; no CORS         │
│              │                       │ enforcement                 │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Modules      │ ES modules, bundled   │ ES modules and CommonJS     │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Trust        │ Untrusted code in a   │ Trusted code, no sandbox by │
│              │ sandbox               │ default                     │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Engine       │ Chosen by each user   │ Chosen by you               │
│ version      │                       │                             │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Lifetime     │ One page visit        │ Weeks: small leaks add up   │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Users per    │ One                   │ Thousands at once           │
│ process      │                       │                             │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Timer return │ A number              │ A Timeout object            │
│ value        │                       │                             │
└──────────────┴───────────────────────┴─────────────────────────────┘
```

Three consequences for the server:

**1. CORS does not protect your server.** Browsers enforce CORS to protect their users. `curl`, Postman and other
servers ignore it. Your API needs its own authentication (chapter 6).

**2. Module-level state is shared by all users.** This common habit from React code is a data leak in a server:

```js
// WRONG: one variable for every user of this process
let currentUser;

async function handler(req, res) {
  currentUser = await findUser(req.headers.authorization);
  const cart = await findCart();        // another request may change currentUser here
  sendJson(res, 200, { user: currentUser, cart });   // may be someone else's data
}
```

Keep per-request data in local variables, on `req`, or in `AsyncLocalStorage` (chapter 4).

**3. A crash affects everyone.** An uncaught error in a browser breaks one tab. In Node it ends the process, along with
every request in progress.

---

## 1.4 The V8 JavaScript engine

### Introduction

**V8** is Google's JavaScript and WebAssembly engine, written in C++ and also used in Chrome. It parses JavaScript,
compiles it, runs it, and manages the memory of JavaScript objects. V8 knows nothing about files or sockets.

### Why it matters

V8 determines which language features you have, how fast CPU-bound code runs, and how much memory your process can use.

### How it works: from source to machine code

```mermaid
flowchart LR
    src["Source text"] --> parse["Parser"]
    parse --> ast["AST"]
    ast --> ign["Ignition<br/>bytecode interpreter"]
    ign -->|warm| spark["Sparkplug<br/>baseline code"]
    spark -->|hotter| mag["Maglev<br/>quick optimization"]
    mag -->|hottest| turbo["TurboFan<br/>full optimization"]
    mag -.->|wrong assumption| ign
    turbo -.->|wrong assumption| ign
```

1. **Parse.** Source text becomes an abstract syntax tree (AST). V8 parses most functions **lazily**: a quick check
   first, and a full parse only when the function is called.
2. **Ignition** turns the AST into bytecode and interprets it. This starts quickly and runs slowly.
3. While running, V8 collects **type feedback**: "`price` was always a small integer here".
4. **Sparkplug** quickly compiles warm bytecode to machine code, without optimizing.
5. **Maglev** and then **TurboFan** produce optimized code based on the feedback.
6. If an assumption turns out wrong (a string arrives where numbers were expected), V8 **deoptimizes**: it discards the
   fast code and returns to the lower tiers.

Compiling while the program runs is called **just-in-time (JIT)** compilation. It is why a long-running server gets
faster after its first requests, and why benchmarks need a warm-up.

### How it works: hidden classes and inline caches

JavaScript objects can change at any time, so finding a property could need a hash lookup each time. V8 avoids this by
giving every object a **hidden class** (V8 calls it a **Map**; papers call it a shape): a description of which
properties exist and where they are stored. Objects built the same way share one.

```js
// file: hidden-classes.cjs   run: node --allow-natives-syntax hidden-classes.cjs
const a = { id: 1, price: 10 };
const b = { id: 2, price: 20 };
const c = { price: 30, id: 3 };          // same keys, different order
const d = { id: 4, price: 40 };
d.discount = 5;                           // key added later

console.log('a and b share a shape:', %HaveSameMap(a, b));
console.log('a and c share a shape:', %HaveSameMap(a, c));
console.log('a and d share a shape:', %HaveSameMap(a, d));
```

```text
$ node --allow-natives-syntax hidden-classes.cjs
a and b share a shape: true
a and c share a shape: false
a and d share a shape: false
```

`%HaveSameMap` is a V8 debugging function, available only with `--allow-natives-syntax`. Never use it in production.

Where code reads `item.price`, V8 remembers the shape it saw and the property's location. This is an **inline cache**.

```text
┌─────────────┬──────────────────────────┬──────────────────────────┐
│ State       │ Shapes seen at one place │ Speed                    │
╞═════════════╪══════════════════════════╪══════════════════════════╡
│ Monomorphic │ 1                        │ Fastest                  │
├─────────────┼──────────────────────────┼──────────────────────────┤
│ Polymorphic │ 2 to 4                   │ Fast                     │
├─────────────┼──────────────────────────┼──────────────────────────┤
│ Megamorphic │ More than 4              │ Slower: a general lookup │
└─────────────┴──────────────────────────┴──────────────────────────┘
```

[shapes-bench.mjs](examples/01-fundamentals/shapes-bench.mjs) sums `price` over 2 million objects, first all with one
shape, then with ten:

```text
$ node shapes-bench.mjs
one shape : 10.8 ms
ten shapes: 19.2 ms
```

### Real-world usage

Keep that result in proportion: the gap is about 8 ms per **two million** reads. One database round trip costs
more than you would ever save in a normal handler. Writing objects consistently is a good habit, but restructure code
for shapes only when a CPU profile points at it (chapter 9).

### Memory: the V8 heap

V8 stores JavaScript objects in the **heap** and frees unreachable ones with a **garbage collector**. The heap has a
maximum size. `Buffer` contents live **outside** it.

```js
// file: heap.mjs
import v8 from 'node:v8';
const mb = (n) => Math.round(n / 1024 / 1024) + ' MB';

console.log('old-space limit:', mb(v8.getHeapStatistics().heap_size_limit));
const report = (label) => {
  const m = process.memoryUsage();
  console.log(label, '| rss', mb(m.rss), '| heapUsed', mb(m.heapUsed), '| external', mb(m.external));
};
report('start        ');
const objects = Array.from({ length: 500_000 }, (_, i) => ({ id: i }));
report('500k objects ');
const buf = Buffer.alloc(100 * 1024 * 1024, 1);
report('100 MB buffer');
console.log(objects.length, buf.length);
```

```text
$ node heap.mjs
old-space limit: 2144 MB
start         | rss 46 MB | heapUsed 5 MB | external 2 MB
500k objects  | rss 92 MB | heapUsed 24 MB | external 2 MB
100 MB buffer | rss 192 MB | heapUsed 24 MB | external 102 MB
```

```text
┌──────────────┬─────────────────────────────────────────────────────┐
│ Field        │ Meaning                                             │
╞══════════════╪═════════════════════════════════════════════════════╡
│ rss          │ Resident set size: all physical memory of the       │
│              │ process. Container limits apply to about this       │
├──────────────┼─────────────────────────────────────────────────────┤
│ heapTotal    │ Heap memory V8 has reserved                         │
├──────────────┼─────────────────────────────────────────────────────┤
│ heapUsed     │ Heap memory in use, including garbage not yet       │
│              │ collected                                           │
├──────────────┼─────────────────────────────────────────────────────┤
│ external     │ Memory outside the heap that JavaScript objects     │
│              │ own, including Buffers                              │
├──────────────┼─────────────────────────────────────────────────────┤
│ arrayBuffers │ The part of external used by ArrayBuffers and       │
│              │ Buffers                                             │
└──────────────┴─────────────────────────────────────────────────────┘
```

The limit printed by `heap_size_limit` depends on machine memory, architecture and version, so **check it** rather than
assuming. When live objects exceed it, the process aborts with `JavaScript heap out of memory`. Change it with
`node --max-old-space-size=1024 app.js` (in MB). In a container, set it below the container's memory limit, leaving
room for buffers, thread stacks and native memory. Garbage collection itself is in chapter 2, leaks in chapter 9.

---

## 1.5 libuv and its role

### Introduction

**libuv** is a C library that gives Node.js its event loop and one API for asynchronous I/O on every operating system.
It was written for Node.js.

### Why it matters

Each operating system offers a different mechanism for "tell me when any of these sockets is ready". libuv hides that,
and adds a thread pool for operations that have no portable non-blocking version.

```text
┌────────────┬──────────────────────────────────────┐
│ System     │ Mechanism libuv uses for network I/O │
╞════════════╪══════════════════════════════════════╡
│ Linux      │ epoll                                │
├────────────┼──────────────────────────────────────┤
│ macOS, BSD │ kqueue                               │
├────────────┼──────────────────────────────────────┤
│ Windows    │ IOCP (I/O completion ports)          │
└────────────┴──────────────────────────────────────┘
```

### How it works: two ways to not block

```mermaid
flowchart TB
    js["Main thread: JavaScript and event loop"]
    js -->|"TCP, UDP, HTTP, pipes"| kernel["Kernel readiness: epoll, kqueue, IOCP<br/>no thread per connection"]
    js -->|"files, dns.lookup, some crypto, zlib"| pool["Thread pool<br/>4 threads by default"]
    kernel -->|ready| q["Event loop runs the callback"]
    pool -->|done| q
    q --> js
```

**Way 1: ask the kernel (network).** The main thread registers sockets with the kernel, and sleeps only when it has
nothing to do. The kernel reports which sockets are ready. One thread can watch tens of thousands of connections.

**Way 2: use the thread pool.** Regular files do not work well with readiness notifications, and hashing is real CPU
work. libuv runs these on pool threads.

```text
┌─────────────────────────────────────┬──────────────────────────────┐
│ Uses the thread pool                │ Does not use it              │
╞═════════════════════════════════════╪══════════════════════════════╡
│ fs: all async operations except     │ net, http, https sockets     │
│ fs.watch                            │                              │
├─────────────────────────────────────┼──────────────────────────────┤
│ dns.lookup() (the default for http  │ dns.resolve*() (c-ares,      │
│ and most drivers)                   │ network)                     │
├─────────────────────────────────────┼──────────────────────────────┤
│ crypto: async pbkdf2, scrypt,       │ crypto hashing with          │
│ randomBytes, generateKeyPair        │ createHash().update() (main  │
│                                     │ thread)                      │
├─────────────────────────────────────┼──────────────────────────────┤
│ zlib: async compression and zlib    │ setTimeout, setImmediate     │
│ streams                             │                              │
├─────────────────────────────────────┼──────────────────────────────┤
│ Some native addons (for example     │ fs.*Sync and crypto.*Sync    │
│ bcrypt)                             │ (main thread, blocking)      │
└─────────────────────────────────────┴──────────────────────────────┘
```

### Code example: seeing the pool

```js
// file: thread-pool.mjs
import { pbkdf2 } from 'node:crypto';
const start = performance.now();
for (let i = 1; i <= 8; i++) {
  pbkdf2('secret', 'salt', 600_000, 64, 'sha512', () => {
    console.log(`hash ${i}: ${Math.round((performance.now() - start) / 10) * 10} ms`);
  });
}
```

Each call hashes a password with 600,000 iterations. There are 8 calls.

```text
$ UV_THREADPOOL_SIZE=1 node thread-pool.mjs     (last line)
hash 8: 3520 ms

$ UV_THREADPOOL_SIZE=4 node thread-pool.mjs     (the default size)
hash 1: 370 ms
hash 4: 370 ms
hash 2: 370 ms
hash 3: 370 ms
hash 5: 670 ms
hash 8: 670 ms
hash 6: 670 ms
hash 7: 680 ms

$ UV_THREADPOOL_SIZE=8 node thread-pool.mjs     (last four lines)
hash 7: 450 ms
hash 4: 460 ms
hash 5: 480 ms
hash 6: 480 ms
```

With 4 threads, the first four finish together and the next four wait for a free thread. This is **parallelism**: four
hashes really execute at the same instant, on four cores. Within a group, the completion order is not guaranteed.

### Real-world usage: pool starvation

The pool is **shared**. Slow hashing delays unrelated file reads and DNS lookups:

```js
// file: pool-starvation.mjs
import { pbkdf2 } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const start = performance.now();
const ms = () => `${Math.round(performance.now() - start)} ms`;

const hashes = Number(process.argv[2]);
for (let i = 0; i < hashes; i++) pbkdf2('secret', 'salt', 600_000, 64, 'sha512', () => {});

await readFile(new URL('./layers.mjs', import.meta.url));
console.log(`with ${hashes} hashes running, a tiny file read took ${ms()}`);
process.exit(0);
```

```text
$ node pool-starvation.mjs 0
with 0 hashes running, a tiny file read took 1 ms

$ node pool-starvation.mjs 4
with 4 hashes running, a tiny file read took 283 ms
```

In production: a login rush runs many password hashes, then **outgoing HTTP calls** look slow too, because their
`dns.lookup()` waits in the same queue. CPU-profiling your JavaScript shows nothing, as the main thread is idle.

Options, in order:

1. **Limit** concurrent expensive work: rate-limit the login route.
2. **Raise the pool size** (maximum 1024) when tasks mostly wait on disk or DNS. For CPU work, more threads than cores
   does not help. Set `UV_THREADPOOL_SIZE` in the environment before Node starts, in the Dockerfile or service file.
3. **Reuse connections** (keep-alive), so that fewer DNS lookups are needed.
4. **Move** heavy CPU work to worker threads or another service (chapter 3).

### Comparison: V8 vs libuv

```text
┌────────────────┬────────────────────┬──────────────────────────────┐
│ Question       │ V8                 │ libuv                        │
╞════════════════╪════════════════════╪══════════════════════════════╡
│ What is it?    │ JavaScript engine  │ Asynchronous I/O library     │
├────────────────┼────────────────────┼──────────────────────────────┤
│ Language       │ C++                │ C                            │
├────────────────┼────────────────────┼──────────────────────────────┤
│ Runs your      │ Yes                │ No: it triggers callbacks,   │
│ JavaScript?    │                    │ V8 runs them                 │
├────────────────┼────────────────────┼──────────────────────────────┤
│ Manages        │ Heap, garbage      │ Event loop, sockets, timers, │
│                │ collection, call   │ thread pool                  │
│                │ stack, promise     │                              │
│                │ jobs               │                              │
├────────────────┼────────────────────┼──────────────────────────────┤
│ Also used in   │ Chrome, Deno       │ Julia, Neovim and others     │
└────────────────┴────────────────────┴──────────────────────────────┘
```

**Promises belong to V8, not libuv.** V8 keeps the microtask queue, and Node decides when to drain it. That is why
promise callbacks run between libuv callbacks; see chapter 2.

---

## 1.6 The Node.js runtime

### Introduction

The **runtime** is everything together: V8, libuv, the built-in modules, and the code that starts, runs and ends a
process.

### How it works: the life of a process

```mermaid
flowchart TD
    a["node app.js"] --> b["Read flags and environment, start V8 and libuv"]
    b --> c["Resolve and load app.js and its imports"]
    c --> d["Run the top-level code"]
    d --> e{"Pending work?<br/>timers, sockets, file operations"}
    e -->|yes| f["Event loop: wait for events, run callbacks"]
    f --> e
    e -->|no| g["beforeExit event"]
    g --> h{"New work scheduled?"}
    h -->|yes| f
    h -->|no| i["exit event, then the process ends"]
```

```js
// file: runtime/lifecycle.mjs
console.log('1 module code starts');
process.on('beforeExit', () => console.log('4 beforeExit: the event loop is empty'));
process.on('exit', (code) => console.log('5 exit with code', code));
setTimeout(() => console.log('3 timer callback'), 20);
console.log('2 module code ends, timer keeps the process alive');
```

```text
$ node runtime/lifecycle.mjs
1 module code starts
2 module code ends, timer keeps the process alive
3 timer callback
4 beforeExit: the event loop is empty
5 exit with code 0
```

**Why does a server keep running but a script ends?** Node exits when no **referenced** work remains. A listening
server, an open socket and a timer are referenced. `unref()` says "do not stay alive only for this":

```js
// file: runtime/unref.mjs
const t = setInterval(() => console.log('refresh cache'), 60_000);
t.unref();                         // this timer no longer keeps the process alive
console.log('script done; active resources:', process.getActiveResourcesInfo());
```

```text
$ node runtime/unref.mjs
script done; active resources: []
```

The process exits at once, although the interval was never cleared. `process.getActiveResourcesInfo()` is useful for
the opposite problem: finding out what keeps a script or test run from exiting. A pending **promise** alone does not
keep a process alive:

```js
// file: runtime/never-settles.mjs
console.log('before');
await new Promise(() => {});       // nothing will ever resolve this
console.log('after');
```

```text
$ node runtime/never-settles.mjs
before
Warning: Detected unsettled top-level await at .../never-settles.mjs:3
await new Promise(() => {});       // nothing will ever resolve this
^

$ echo $?
13
```

### Exit codes and fatal errors

An unhandled promise rejection ends the process (the default since Node 15):

```js
// file: runtime/unhandled.mjs
process.on('exit', (code) => console.log('exit code', code));
async function chargeCard() { throw new Error('card declined'); }
chargeCard();                      // no await, no catch
setTimeout(() => console.log('this never prints'), 50);
```

```text
$ node runtime/unhandled.mjs
exit code 1
file:///app/runtime/unhandled.mjs:3
async function chargeCard() { throw new Error('card declined'); }
                                    ^
Error: card declined
    at chargeCard (file:///app/runtime/unhandled.mjs:3:37)
    ...
```

```text
┌───────┬────────────────────────────────────────────────────────────┐
│ Code  │ Meaning                                                    │
╞═══════╪════════════════════════════════════════════════════════════╡
│ 0     │ Success                                                    │
├───────┼────────────────────────────────────────────────────────────┤
│ 1     │ Uncaught exception or unhandled rejection                  │
├───────┼────────────────────────────────────────────────────────────┤
│ 9     │ Invalid command-line argument                              │
├───────┼────────────────────────────────────────────────────────────┤
│ 13    │ Top-level await never settled                              │
├───────┼────────────────────────────────────────────────────────────┤
│ 128 + │ Killed by signal n: 130 = SIGINT (Ctrl+C), 137 = SIGKILL   │
│ n     │ (often out of memory in a container), 143 = SIGTERM        │
└───────┴────────────────────────────────────────────────────────────┘
```

**`process.exit()` vs `process.exitCode`.** `process.exit(1)` stops immediately and can lose log output that is still
being written to a pipe. Setting `process.exitCode = 1` lets Node finish its work and then exit with that code. Prefer
the second in scripts.

### Running TypeScript directly

Node runs `.ts` files by **stripping types**: it replaces type annotations with spaces and runs the rest. It is on by
default in Node 24 and 26.

```ts
// file: runtime/order.ts
interface OrderLine { sku: string; qty: number; priceInCents: number }

const total = (lines: OrderLine[]): number =>
  lines.reduce((sum, l) => sum + l.qty * l.priceInCents, 0);

console.log(total([{ sku: 'KB-1', qty: 2, priceInCents: 4999 }]));
```

```text
$ node runtime/order.ts
9998
```

Two limits. First, it **does not check types**. The file below contains a type error and runs anyway:

```ts
// file: runtime/not-checked.ts
const qty: number = 'three';       // a type error, but Node does not check types
console.log(qty);
```

```text
$ node runtime/not-checked.ts
three
```

Second, only **erasable** syntax works. An `enum` generates JavaScript, so it cannot simply be removed:

```text
$ node runtime/enum.ts
SyntaxError [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]: TypeScript enum is not supported in strip-only mode
```

Keep running `tsc --noEmit` in CI. Setup is in chapter 11.

### Useful flags

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Flag                      │ Use                                    │
╞═══════════════════════════╪════════════════════════════════════════╡
│ --watch                   │ Restart when files change; replaces    │
│                           │ nodemon for most projects              │
├───────────────────────────┼────────────────────────────────────────┤
│ --env-file=.env           │ Load variables; fails if the file is   │
│                           │ missing                                │
├───────────────────────────┼────────────────────────────────────────┤
│ --env-file-if-exists=.env │ The same, but the file is optional     │
├───────────────────────────┼────────────────────────────────────────┤
│ --test                    │ Run the built-in test runner           │
├───────────────────────────┼────────────────────────────────────────┤
│ --run name                │ Run a package.json script without      │
│                           │ npm's startup cost; skips pre and post │
│                           │ scripts                                │
├───────────────────────────┼────────────────────────────────────────┤
│ --inspect                 │ Open a debugger port. Never expose it  │
│                           │ publicly: it allows running any code   │
├───────────────────────────┼────────────────────────────────────────┤
│ --max-old-space-size=N    │ V8 old-space limit in MB               │
├───────────────────────────┼────────────────────────────────────────┤
│ --permission              │ Deny files, network, child processes   │
│                           │ and more unless allowed                │
├───────────────────────────┼────────────────────────────────────────┤
│ --trace-warnings          │ Show the stack trace of warnings       │
├───────────────────────────┼────────────────────────────────────────┤
│ --enable-source-maps      │ Map stack traces back to the original  │
│                           │ source                                 │
└───────────────────────────┴────────────────────────────────────────┘
```

### Environment variables

```js
// file: runtime/env.mjs
const { PORT, LOG_LEVEL } = process.env;
console.log({ PORT, typeofPort: typeof PORT, LOG_LEVEL });

process.env.DEBUG = false;         // stored as the string 'false'
console.log(typeof process.env.DEBUG, '| truthy:', Boolean(process.env.DEBUG));
```

```text
$ node --env-file=runtime/demo.env runtime/env.mjs
{ PORT: '4000', typeofPort: 'string', LOG_LEVEL: 'debug' }
string | truthy: true

$ PORT=9999 node --env-file=runtime/demo.env runtime/env.mjs
{ PORT: '9999', typeofPort: 'string', LOG_LEVEL: 'debug' }
string | truthy: true
```

Three lessons: values are **always strings**; the string `'false'` is **truthy**, so compare with `=== 'true'`; and
the **real environment wins** over the env file. Validate configuration once at startup ([1.10](#110-project-structure)).

### The permission model

By default, any package you install can do whatever your OS user can. With `--permission`, Node denies by default:

```text
$ node --permission runtime/read-secret.mjs
Error: Access to this API has been restricted. Use --allow-fs-read to manage permissions.
  code: 'ERR_ACCESS_DENIED',
  permission: 'FileSystemRead',
  resource: '/etc/hostname'
```

The flags include `--allow-fs-read=path`, `--allow-fs-write=path`, `--allow-child-process`, `--allow-worker` and, for
the network, `--allow-net` (experimental; Node 26 has it, Node 24 does not recognize it). Treat it as a safety layer for trusted code. The Node documentation says it does not protect
against malicious code, so containers and least-privilege users are still needed.

### Releases: which version to use

```text
┌─────────┬────────────────────────────────┬─────────────┐
│ Version │ Status on 1 Dec 2026           │ End of life │
╞═════════╪════════════════════════════════╪═════════════╡
│ 20      │ End of life: upgrade           │ 30 Apr 2026 │
├─────────┼────────────────────────────────┼─────────────┤
│ 22      │ Maintenance LTS                │ 30 Apr 2027 │
├─────────┼────────────────────────────────┼─────────────┤
│ 24      │ Maintenance LTS                │ 30 Apr 2028 │
├─────────┼────────────────────────────────┼─────────────┤
│ 25      │ End of life                    │ 1 Jun 2026  │
├─────────┼────────────────────────────────┼─────────────┤
│ 26      │ Active LTS: use for production │ 30 Apr 2029 │
├─────────┼────────────────────────────────┼─────────────┤
│ 27      │ Alpha: for testing only        │ 30 Apr 2030 │
└─────────┴────────────────────────────────┴─────────────┘
```

The schedule changed with Node 27. **Before:** two majors a year, and only even numbers became LTS. **Now:** one major
each April, every major becomes LTS in October, and an alpha phase precedes it. The old rule "odd versions are never
LTS" does not apply from 27 onward.

Upgrade within your LTS line regularly for security fixes, and plan the next major upgrade before end of life.

---

## 1.7 Global objects and built-in modules

### Introduction

Some things are available everywhere without importing: these are **globals**. Everything else comes from **modules**:
built-in, local, or installed from npm.

### Globals worth knowing

```text
┌───────────────────┬─────────────────┬──────────────────────────────┐
│ Global            │ Purpose         │ Note                         │
╞═══════════════════╪═════════════════╪══════════════════════════════╡
│ globalThis        │ The global      │ Works in browsers too        │
│                   │ object          │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ process           │ Info and        │ Arguments, env, signals,     │
│                   │ control of this │ memory                       │
│                   │ process         │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Buffer            │ Binary data     │ A subclass of Uint8Array     │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ console           │ Logging         │ Use a structured logger in   │
│                   │                 │ services                     │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ setTimeout,       │ Timers          │ Return objects with unref()  │
│ setInterval,      │                 │                              │
│ setImmediate      │                 │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ queueMicrotask    │ Schedule a      │ Ch 2                         │
│                   │ microtask       │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ structuredClone   │ Deep copy       │ Handles Date, Map, Set; not  │
│                   │                 │ functions                    │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ fetch, Request,   │ HTTP client     │ Always set a timeout         │
│ Response, Headers │                 │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ AbortController,  │ Cancellation    │ AbortSignal.timeout(ms)      │
│ AbortSignal       │                 │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ URL,              │ URL handling    │ Replace the legacy           │
│ URLSearchParams,  │                 │ url.parse()                  │
│ URLPattern        │                 │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ crypto            │ Web Crypto      │ crypto.randomUUID()          │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ performance       │ Precise clock   │ Use for durations, not       │
│                   │                 │ Date.now()                   │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ WebSocket         │ Client          │ Server needs a library       │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Temporal          │ Modern dates    │ Enabled by default in Node   │
│                   │ and times       │ 26, not in 24                │
└───────────────────┴─────────────────┴──────────────────────────────┘
```

`localStorage` is not a drop-in replacement for the browser's: on Node 26 it is unavailable unless you pass
`--localstorage-file`. It would be shared by all users of the process anyway, so do not use it in servers.

### Not really globals

`require`, `module`, `exports`, `__filename` and `__dirname` look global but are **parameters** given to each CommonJS
module ([1.8](#18-commonjs-vs-es-modules)). They do not exist in ES modules.

### Built-in modules

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Group           │ Modules                                          │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Files and paths │ fs, fs/promises, path, url                       │
├─────────────────┼──────────────────────────────────────────────────┤
│ Network         │ http, https, http2, net, tls, dns                │
├─────────────────┼──────────────────────────────────────────────────┤
│ Data            │ stream, buffer, zlib, crypto, sqlite             │
├─────────────────┼──────────────────────────────────────────────────┤
│ Process and     │ process, child_process, worker_threads, cluster, │
│ parallelism     │ os                                               │
├─────────────────┼──────────────────────────────────────────────────┤
│ Async and       │ events, timers, timers/promises, async_hooks     │
│ events          │                                                  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Tooling         │ test, assert, util, inspector, perf_hooks, v8,   │
│                 │ module                                           │
└─────────────────┴──────────────────────────────────────────────────┘
```

Chapter 4 covers the important ones with use cases.

**Always use the `node:` prefix.** It makes clear that the module is built in, prevents confusion with an npm package of
a similar name, and is **required** for newer modules:

```text
require('node:test')     works
require('test')          Error: MODULE_NOT_FOUND
require('node:sqlite')   works
require('sqlite')        Error: MODULE_NOT_FOUND
```

### Common mistakes

- **Writing to `globalThis`** to share data. It hides dependencies and breaks tests. Export a module instead.
- **`new Buffer(size)`** is deprecated and unsafe. Use `Buffer.alloc(size)` or `Buffer.from(data)`.
- **`fetch` without a timeout.** Use `fetch(url, { signal: AbortSignal.timeout(5000) })`.
- **Measuring with `Date.now()`.** The system clock can be adjusted; `performance.now()` only moves forward.

---

## 1.8 CommonJS vs ES modules

### Introduction

A **module** is a file with its own scope that exports some values and imports others. Node supports two systems:

- **CommonJS (CJS):** `require()` and `module.exports`. Created for server-side JavaScript in 2009.
- **ES modules (ESM):** `import` and `export`. Part of the JavaScript language since ES2015. **Use this for new code.**

### Why it matters

You will meet both: older code and packages are CJS, modern ones are ESM. Many confusing errors ("Cannot use import
statement outside a module", "named export not found") come from mixing them without knowing the rules.

### How Node decides which one a file is

```mermaid
flowchart TD
    f["A file to load"] --> e{"Extension?"}
    e -->|".mjs"| esm["ES module"]
    e -->|".cjs"| cjs["CommonJS"]
    e -->|".js"| p{"type in the nearest package.json?"}
    p -->|"module"| esm
    p -->|"commonjs"| cjs
    p -->|"missing"| d["Syntax detection: if it only<br/>parses as ESM, treat it as ESM"]
    d --> esm
    d --> cjs
```

Always set `"type"` explicitly. Then nobody has to guess, and Node skips the detection step. TypeScript follows the same
rules with `.ts`, `.mts` and `.cts`.

### How CommonJS works

Node wraps each CommonJS file in a function and calls it:

```js
(function (exports, require, module, __filename, __dirname) {
  // your file's code is here
});
```

This wrapper is why top-level variables stay private to the file, and where the "fake globals" come from:

```js
// file: modules/wrapper.cjs
console.log('arguments passed to this module:', arguments.length);
console.log(typeof exports, typeof require, typeof module, typeof __filename, typeof __dirname);
console.log('exports === module.exports:', exports === module.exports);
console.log('this === module.exports:', this === module.exports);
```

```text
$ node modules/wrapper.cjs
arguments passed to this module: 5
object function object string string
exports === module.exports: true
this === module.exports: true
```

`require(x)` does five things:

1. **Resolve** `x` to an absolute file name.
2. **Check the cache.** If it was already loaded, return the cached `module.exports`.
3. **Create** a module object and put it in the cache, **before** running the code.
4. **Run** the wrapped code synchronously.
5. **Return** `module.exports`.

**Consequence 1: code runs once per process, and exported primitives are copies.**

```js
// file: modules/counter.cjs
console.log('counter.cjs is being evaluated');
let count = 0;
module.exports = { count, increment: () => ++count, read: () => count };
```

```js
// file: modules/use-counter.cjs
const a = require('./counter.cjs');
const b = require('./counter.cjs');
a.increment();
console.log('same object:', a === b);
console.log('copied value:', a.count, '| real value:', b.read());
```

```text
$ node modules/use-counter.cjs
counter.cjs is being evaluated
same object: true
copied value: 0 | real value: 1
```

The file ran once, though it was required twice. `a.count` stayed 0, because the object literal copied the number when
it was created.

**Consequence 2: reassigning `exports` does nothing.** `exports` is a local variable that starts out pointing at
`module.exports`. Reassigning it only moves the local variable.

```js
// file: modules/exports-trap.cjs
exports = { pay() {} };            // only rebinds the local variable
console.log('what require() would return:', module.exports);
```

```text
$ node modules/exports-trap.cjs
what require() would return: {}
```

**Consequence 3: cycles give you a half-finished module.** Step 3 caches the module before it runs, so a circular
`require` returns whatever has been exported so far.

```js
// file: modules/cycle-cjs/orders.cjs
const users = require('./users.cjs');
module.exports = { createOrder: () => 'order for ' + users.findUser() };
```

```js
// file: modules/cycle-cjs/users.cjs
const { createOrder } = require('./orders.cjs');   // orders.cjs has not finished yet
console.log('inside users.cjs, createOrder is', createOrder);
module.exports = { findUser: () => 'Asha' };
```

```text
$ node modules/cycle-cjs/orders.cjs
inside users.cjs, createOrder is undefined
Warning: Accessing non-existent property 'createOrder' of module exports inside circular dependency
```

`orders` requires `users`, which requires the unfinished `orders` and gets an empty object. Fix cycles by moving the
shared code to a third module, or by having one side receive the other as a parameter (dependency injection).

### How ES modules work

ESM loading has three phases:

```mermaid
flowchart LR
    a["1. Construct<br/>find and parse every file<br/>in the import graph"] --> b["2. Link<br/>connect every import<br/>to an export"]
    b --> c["3. Evaluate<br/>run code, dependencies first"]
```

Because linking happens **before any code runs**, `import` statements must be static, and they are effectively hoisted:

```js
// file: modules/hoisted.mjs
console.log('this line is first in the file');
import './dep.mjs';
```

```text
$ node modules/hoisted.mjs
dep.mjs ran
this line is first in the file
```

A wrong import name fails before anything executes:

```js
// file: modules/missing-export.mjs
console.log('never printed');
import { decrement } from './live.mjs';
```

```text
$ node modules/missing-export.mjs
SyntaxError: The requested module './live.mjs' does not provide an export named 'decrement'
```

This static structure is also what lets bundlers remove unused exports (**tree shaking**).

**Imports are live bindings**, not copies, and are read-only for the importer:

```js
// file: modules/live.mjs
export let count = 0;
export const increment = () => { count++; };
```

```js
// file: modules/use-live.mjs
import { count, increment } from './live.mjs';
increment();
console.log('live binding:', count);
try { count = 99; } catch (e) { console.log(e.name + ':', e.message); }
```

```text
$ node modules/use-live.mjs
live binding: 1
TypeError: Assignment to constant variable.
```

Compare with the CommonJS counter above, where the copied value stayed 0.

**ESM equivalents of the CommonJS helpers:**

```js
// file: modules/esm-meta.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
console.log('file:', path.basename(import.meta.filename), '| dir:', path.basename(import.meta.dirname));
console.log('main:', import.meta.main);
console.log('typeof require:', typeof require, '| this:', this);
const require2 = createRequire(import.meta.url);
console.log('createRequire works:', require2('./counter.cjs').read());
const { default: pkg } = await import('./data.json', { with: { type: 'json' } });
console.log('json:', pkg);
```

```text
$ node modules/esm-meta.mjs
file: esm-meta.mjs | dir: modules
main: true
typeof require: undefined | this: undefined
counter.cjs is being evaluated
createRequire works: 0
json: { currency: 'INR' }
```

Line by line:

- `import.meta.filename` and `import.meta.dirname` replace `__filename` and `__dirname`. The older
  `fileURLToPath(import.meta.url)` recipe is no longer needed.
- `import.meta.main` is true when this file was started directly. It replaces `require.main === module`.
- `createRequire` builds a `require` function for the cases that still need one.
- `with { type: 'json' }` is mandatory when importing JSON.

**Relative imports need the full file name.** ESM does not guess extensions or `index.js`:

```text
$ node modules/no-ext.mjs          (contains: import './dep';)
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/app/modules/dep'
```

### Mixing the two

**ESM importing CommonJS:** the default import is `module.exports`. Named imports work only when Node can detect the
names by scanning the source, without running it.

```js
// file: modules/named.cjs
exports.read = () => 42;           // a pattern Node can detect without running the file
```

```js
// file: modules/interop.mjs
import { read } from './named.cjs';          // detected by static analysis
import counter from './counter.cjs';         // default import = module.exports
console.log('named import:', read());
console.log('default import:', Object.keys(counter));

const ns = await import('./counter.cjs');
console.log('names detected in counter.cjs:', Object.keys(ns));
```

```text
$ node modules/interop.mjs
counter.cjs is being evaluated
named import: 42
default import: [ 'count', 'increment', 'read' ]
names detected in counter.cjs: [ 'count', 'default', 'module.exports' ]
```

In `counter.cjs`, the scanner found `count` but stopped at `increment: () => ++count`, as it does not understand that
form. So `import { read } from './counter.cjs'` fails with `Named export 'read' not found`. The fix is always
the same: `import pkg from './counter.cjs'; const { read } = pkg;`

**CommonJS requiring ESM:** this works in current versions **unless** the module graph uses top-level await.

```js
// file: modules/interop.cjs
const live = require('./live.mjs');         // require() of an ES module
console.log('named export through require:', typeof live.increment);
try {
  require('./with-tla.mjs');
} catch (e) {
  console.log(e.code);
}
import('./with-tla.mjs').then((m) => console.log('import() works:', m.settings));
```

```text
$ node modules/interop.cjs
named export through require: function
ERR_REQUIRE_ASYNC_MODULE
import() works: { theme: 'dark' }
```

`require()` is synchronous, so it cannot wait for a top-level `await`. Dynamic `import()` returns a promise and works
everywhere. Articles that say "you can never require an ES module" (`ERR_REQUIRE_ESM`) describe older versions.

### How imports are resolved

```text
┌────────────┬──────────────────┬────────────────────────────────────┐
│ Specifier  │ Example          │ Resolved to                        │
╞════════════╪══════════════════╪════════════════════════════════════╡
│ Built-in   │ node:fs          │ Inside the Node executable         │
├────────────┼──────────────────┼────────────────────────────────────┤
│ Relative   │ ./cart.js        │ Relative to the importing file     │
├────────────┼──────────────────┼────────────────────────────────────┤
│ Bare       │ express          │ node_modules, searching upward     │
│            │                  │ folder by folder                   │
├────────────┼──────────────────┼────────────────────────────────────┤
│ Subpath    │ #config          │ The "imports" field of your        │
│ import     │                  │ package.json                       │
├────────────┼──────────────────┼────────────────────────────────────┤
│ File URL   │ file:///app/a.js │ That file (ESM only)               │
└────────────┴──────────────────┴────────────────────────────────────┘
```

For a bare name, Node looks in `./node_modules`, then `../node_modules`, and so on to the root. If the package has an
**`exports`** field, only the listed paths can be imported. Here, a small package sits in
[modules/pkg/node_modules/price-utils](examples/01-fundamentals/modules/pkg/node_modules/price-utils/package.json):

```json
{
  "name": "price-utils",
  "version": "1.0.0",
  "type": "module",
  "exports": {
    ".": "./index.js",
    "./tax": "./tax.js"
  }
}
```

```js
// file: modules/pkg/app.mjs
import { format } from 'price-utils';
import { addTax } from 'price-utils/tax';
console.log(format(addTax(10_000)));
await import('price-utils/internal/rates.js').catch((e) => console.log(e.code));
```

```text
$ node modules/pkg/app.mjs
₹118.00
ERR_PACKAGE_PATH_NOT_EXPORTED
```

The internal file exists, but is not part of the public API. Package authors use this to refactor internals safely.
`exports` can also select files by condition, such as `"types"`, `"import"` and `"require"`.

### Comparison

```text
┌──────────────────┬───────────────────────┬─────────────────────────┐
│ Feature          │ CommonJS              │ ES modules              │
╞══════════════════╪═══════════════════════╪═════════════════════════╡
│ Syntax           │ require /             │ import / export         │
│                  │ module.exports        │                         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Loading          │ Synchronous           │ Can be asynchronous     │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ When resolved    │ At run time, line by  │ Before any code runs    │
│                  │ line                  │                         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Conditional      │ require() anywhere    │ await import()          │
│ loading          │                       │                         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Exported values  │ Whatever object you   │ Live, read-only         │
│                  │ assign                │ bindings                │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Top-level await  │ No                    │ Yes                     │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Strict mode      │ Only with 'use        │ Always                  │
│                  │ strict'               │                         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ File extension   │ Optional              │ Required                │
│ in paths         │                       │                         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Top-level this   │ module.exports        │ undefined               │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Path helpers     │ __filename, __dirname │ import.meta.filename,   │
│                  │                       │ import.meta.dirname     │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Tree shaking     │ Difficult             │ Designed for it         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Cycles           │ Partial exports,      │ Live bindings; may      │
│                  │ undefined values      │ throw if used before    │
│                  │                       │ initialization          │
└──────────────────┴───────────────────────┴─────────────────────────┘
```

### Real-world usage: which to choose

- **New service or library:** ESM with `"type": "module"`.
- **Existing CommonJS service:** stay, unless you have a reason to change. Convert file by file using `.mjs` or at a
  major refactor. Since `require(esm)` works, ESM-only dependencies rarely force a migration.
- **Publishing a library:** ESM-only is now reasonable, if you avoid top-level await. Publishing both formats risks the
  **dual package hazard**: two copies loaded at once, with separate state and failing `instanceof` checks.

---

## 1.9 npm, npx and package.json

### Introduction

- **npm** is three things: a public **registry** of packages, a command-line **tool**, and the company behind it (owned
  by GitHub).
- **package.json** describes your project: its name, dependencies, scripts and settings.
- **package-lock.json** records the exact version, source and hash of every package in the tree.
- **npx** runs a command from a package, downloading it temporarily if needed.

### Why it matters

Most of the code in a production Node app is dependencies. Managing them well decides whether builds are reproducible
and whether a compromised package reaches your servers.

### package.json, field by field

```json
{
  "name": "shop-api",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=24" },
  "imports": { "#config": "./src/config/env.js" },
  "scripts": { "start": "node src/server.js", "test": "node --test" },
  "dependencies": { "express": "^5.3.0" },
  "devDependencies": { "typescript": "~7.0.0" },
  "overrides": { "some-transitive-package": "2.0.1" }
}
```

```text
┌──────────────┬─────────────────────────────────────────────────────┐
│ Field        │ Meaning                                             │
╞══════════════╪═════════════════════════════════════════════════════╡
│ name,        │ Identity; required for publishing                   │
│ version      │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ private      │ true prevents accidental publishing. Set it for     │
│              │ every application                                   │
├──────────────┼─────────────────────────────────────────────────────┤
│ type         │ "module" or "commonjs": how .js files are treated   │
├──────────────┼─────────────────────────────────────────────────────┤
│ exports      │ Public entry points (libraries). Preferred over     │
│              │ main                                                │
├──────────────┼─────────────────────────────────────────────────────┤
│ main         │ Older single entry point                            │
├──────────────┼─────────────────────────────────────────────────────┤
│ imports      │ Private aliases that start with #                   │
├──────────────┼─────────────────────────────────────────────────────┤
│ engines      │ Supported Node versions. Only a warning unless      │
│              │ engine-strict is on                                 │
├──────────────┼─────────────────────────────────────────────────────┤
│ scripts      │ Commands for npm run                                │
├──────────────┼─────────────────────────────────────────────────────┤
│ bin          │ Commands that the package installs                  │
├──────────────┼─────────────────────────────────────────────────────┤
│ files        │ What to include when publishing                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ workspaces   │ Folders of packages in a monorepo                   │
├──────────────┼─────────────────────────────────────────────────────┤
│ overrides    │ Force a version deep in the tree, for example a     │
│              │ security fix                                        │
├──────────────┼─────────────────────────────────────────────────────┤
│ allowScripts │ Which dependencies may run install scripts          │
└──────────────┴─────────────────────────────────────────────────────┘
```

`npm init -y` writes `"type": "commonjs"` (npm 11 output), so change it to `"module"` for new projects.

### Types of dependencies

```text
┌──────────────────────┬─────────────────────┬───────────────────────┐
│ Type                 │ Installed when      │ Use for               │
╞══════════════════════╪═════════════════════╪═══════════════════════╡
│ dependencies         │ Always              │ Needed at run time:   │
│                      │                     │ express, pg           │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ devDependencies      │ Not with npm ci     │ Tests, TypeScript,    │
│                      │ --omit=dev          │ ESLint                │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ peerDependencies     │ Automatically,      │ Plugins: "I work with │
│                      │ shared with the     │ your copy of React"   │
│                      │ host project        │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ optionalDependencies │ If possible;        │ Platform-specific     │
│                      │ failure is ignored  │ binaries              │
└──────────────────────┴─────────────────────┴───────────────────────┘
```

### Semantic versioning

A version is **MAJOR.MINOR.PATCH**: breaking changes, new compatible features, compatible fixes. A **range** in
package.json says what you accept. These were computed with npm's own `semver` package:

```text
┌────────┬──────────────────────────────────────────────────────┐
│ Range  │ Means                                                │
╞════════╪══════════════════════════════════════════════════════╡
│ 5.1.0  │ Exactly 5.1.0                                        │
├────────┼──────────────────────────────────────────────────────┤
│ ^5.1.0 │ >=5.1.0 <6.0.0 (the default when you npm install)    │
├────────┼──────────────────────────────────────────────────────┤
│ ~5.1.0 │ >=5.1.0 <5.2.0                                       │
├────────┼──────────────────────────────────────────────────────┤
│ 5.x    │ >=5.0.0 <6.0.0                                       │
├────────┼──────────────────────────────────────────────────────┤
│ ^0.3.1 │ >=0.3.1 <0.4.0 (below 1.0, minor counts as breaking) │
├────────┼──────────────────────────────────────────────────────┤
│ ^0.0.3 │ Exactly 0.0.3 (>=0.0.3 <0.0.4)                       │
├────────┼──────────────────────────────────────────────────────┤
│ *      │ Anything                                             │
└────────┴──────────────────────────────────────────────────────┘
```

Pre-releases are excluded from ordinary ranges: `6.0.0-beta.1` does **not** satisfy `>=5.0.0`.

Semver is a promise by humans, not a guarantee. The **lock file** is what protects you.

### How npm install works

```mermaid
flowchart TD
    a["npm install"] --> b["Read package.json and the lock file"]
    b --> c["Build the ideal dependency tree"]
    c --> d["Download missing tarballs, verify integrity hashes"]
    d --> e["Place packages in node_modules, hoisting shared ones"]
    e --> f["Run install scripts that are allowed"]
    f --> g["Update the lock file"]
```

**Hoisting:** npm puts a package as high in the tree as possible. If two packages need incompatible versions, one copy is
nested. A side effect is **phantom dependencies**: your code can import a package you never declared because another
package brought it. It breaks when that package drops it. Declare everything you import. (pnpm's layout prevents this.)

### npm install vs npm ci

```text
┌───────────────────┬──────────────────────────┬─────────────────────┐
│ Behavior          │ npm install              │ npm ci              │
╞═══════════════════╪══════════════════════════╪═════════════════════╡
│ Lock file         │ Reads it, may change it  │ Reads it, never     │
│                   │                          │ changes it          │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ If it disagrees   │ Updates the lock file    │ Fails               │
│ with package.json │                          │                     │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ node_modules      │ Updated in place         │ Deleted and         │
│                   │                          │ recreated           │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Use for           │ Adding and updating      │ CI, Docker,         │
│                   │ packages                 │ production          │
└───────────────────┴──────────────────────────┴─────────────────────┘
```

A real failure, after editing package.json by hand without updating the lock file:

```text
$ npm ci
npm error code EUSAGE
npm error
npm error `npm ci` can only install packages when your package.json and package-lock.json
npm error or npm-shrinkwrap.json are in sync. Please update your lock file with `npm install`
npm error before continuing.
npm error
npm error Invalid: lock file's semver@7.8.6 does not satisfy semver@6.3.2
```

That failure is the feature: CI refuses to install something you did not test.

### Scripts

`npm run build` also runs `prebuild` and `postbuild` if they exist. `npm start` and `npm test` need no `run`. Pass
arguments after `--`, as in `npm test -- --watch`. Scripts see `node_modules/.bin` in their `PATH`, so `"lint": "eslint ."`
needs no global install.

### npx

- `npx eslint .` runs your project's installed copy.
- `npx create-vite@latest my-app` downloads to a cache, and runs it without adding it to your project.
- If it must download, it asks first. `npx --no -- eslint .` refuses to download, which is right for CI.

npx runs **code from the internet with your permissions**. Check the spelling: attackers register misspelled names
(**typosquatting**). Prefer devDependencies over global installs, so that everyone has the same version.

### Security: install scripts changed in npm 12

Packages can define `preinstall`, `install` and `postinstall` scripts, and malicious packages have used them to steal
credentials at install time. **npm 12** blocks dependencies' install scripts by default. npm 11 (bundled with
Node 24 and 26) still runs them, with a warning. The same local test package on each:

```text
npm 11.21.3: the postinstall script RAN
npm warn install-scripts 1 package has install scripts not yet covered by allowScripts:
npm warn install-scripts   dep@1.0.0 (postinstall: echo RAN > /tmp/ran)

npm 12.2.3: the postinstall script did NOT run, and the install still succeeded
npm warn install-scripts 1 package had install scripts blocked because they are not covered by allowScripts:
npm warn install-scripts   dep@1.0.0 (postinstall: echo RAN > /tmp/ran)
```

To allow a package you trust, such as a native addon that must compile:

```bash
npm install-scripts ls              # review what is pending
npm install-scripts approve <pkg>   # record it in allowScripts in package.json
npm rebuild                         # run the approved scripts now
```

Commit `allowScripts`, so that CI uses the same decision. In the test above, a plain `npm install` after approval
did not run the script, as the package was already installed; `npm rebuild` did.

More protection:

- Commit the lock file, and use `npm ci`.
- Set `min-release-age` (in days) in `.npmrc`, to avoid versions published hours ago. Many malicious releases are found
  quickly. It was unset by default in the npm 12.2.3 we tested.
- Run `npm audit`, and judge whether each finding is reachable in your app. Avoid `npm audit fix --force`, which may
  install breaking major versions.
- Before adding a package, ask whether a built-in does the job.

### Built-ins that replace common packages

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Package                     │ Built-in alternative                 │
╞═════════════════════════════╪══════════════════════════════════════╡
│ dotenv                      │ --env-file, process.loadEnvFile()    │
├─────────────────────────────┼──────────────────────────────────────┤
│ nodemon                     │ --watch                              │
├─────────────────────────────┼──────────────────────────────────────┤
│ node-fetch, and axios for   │ fetch                                │
│ simple cases                │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ uuid (v4)                   │ crypto.randomUUID()                  │
├─────────────────────────────┼──────────────────────────────────────┤
│ rimraf                      │ fs.rm(path, { recursive: true,       │
│                             │ force: true })                       │
├─────────────────────────────┼──────────────────────────────────────┤
│ mkdirp                      │ fs.mkdir(path, { recursive: true })  │
├─────────────────────────────┼──────────────────────────────────────┤
│ glob (simple cases)         │ fs.glob()                            │
├─────────────────────────────┼──────────────────────────────────────┤
│ chalk (simple cases)        │ util.styleText()                     │
├─────────────────────────────┼──────────────────────────────────────┤
│ minimist (simple cases)     │ util.parseArgs()                     │
├─────────────────────────────┼──────────────────────────────────────┤
│ Jest or Mocha (many         │ node:test and node:assert            │
│ projects)                   │                                      │
└─────────────────────────────┴──────────────────────────────────────┘
```

### Workspaces (monorepos)

```json
{ "private": true, "workspaces": ["packages/*", "apps/*"] }
```

One `npm install` at the root installs everything and links local packages with symbolic links:

```text
$ ls -l node_modules/@shop
api    -> ../../apps/api
shared -> ../../packages/shared
```

Run a script in one workspace with `npm run test -w @shop/api`.

### Comparison of package managers

```text
┌──────────────┬───────────────────┬────────────────┬────────────────┐
│ Aspect       │ npm               │ pnpm           │ Yarn (modern)  │
╞══════════════╪═══════════════════╪════════════════╪════════════════╡
│ Comes with   │ Yes               │ No             │ No             │
│ Node         │                   │                │                │
├──────────────┼───────────────────┼────────────────┼────────────────┤
│ Storage      │ A copy per        │ Shared store   │ Shared cache,  │
│              │ project           │ with hard      │ optional       │
│              │                   │ links          │ Plug'n'Play    │
├──────────────┼───────────────────┼────────────────┼────────────────┤
│ Phantom      │ Possible          │ Prevented by   │ Prevented with │
│ dependencies │                   │ default        │ Plug'n'Play    │
├──────────────┼───────────────────┼────────────────┼────────────────┤
│ Lock file    │ package-lock.json │ pnpm-lock.yaml │ yarn.lock      │
├──────────────┼───────────────────┼────────────────┼────────────────┤
│ Good for     │ Most projects, no │ Monorepos,     │ Teams that     │
│              │ setup             │ saving disk    │ already use it │
└──────────────┴───────────────────┴────────────────┴────────────────┘
```

Use one per repository, with one lock file. **Corepack** is no longer bundled (the Node 24 Docker image has it, the Node 26 image does
not), so install pnpm or Yarn explicitly, and pin its version.

---

## 1.10 Project structure

### Introduction

Project structure is how files are grouped and which may depend on which. Node.js enforces nothing here.

### Why it matters

A clear structure answers "where does this go?" and lets you test business rules without HTTP or a database.

### How it works: layers

```mermaid
flowchart LR
    client["Client"] --> routes["routes<br/>HTTP in and out"]
    routes --> service["service<br/>business rules"]
    service --> repo["repository<br/>data access"]
    repo --> db[("Database")]
```

```text
┌────────────┬────────────────────────────┬───────────────────────┐
│ Layer      │ Knows about                │ Must not know about   │
╞════════════╪════════════════════════════╪═══════════════════════╡
│ routes     │ Requests, status codes     │ SQL, database drivers │
├────────────┼────────────────────────────┼───────────────────────┤
│ service    │ Business rules, validation │ req, res, SQL         │
├────────────┼────────────────────────────┼───────────────────────┤
│ repository │ Queries, rows              │ HTTP, business rules  │
├────────────┼────────────────────────────┼───────────────────────┤
│ config     │ Environment variables      │ Everything else       │
├────────────┼────────────────────────────┼───────────────────────┤
│ app        │ How the parts connect      │ Ports, signals        │
├────────────┼────────────────────────────┼───────────────────────┤
│ server     │ Ports, signals, startup    │ Business rules        │
└────────────┴────────────────────────────┴───────────────────────┘
```

### Code example: a complete small API

[examples/01-fundamentals/shop-api](examples/01-fundamentals/shop-api/) uses no dependencies, so that you see every part.
Express, in chapter 5, replaces the routing and body parsing.

```text
shop-api/
├── package.json
├── .env.example                  names of the variables, no secrets
├── .gitignore                    node_modules, .env, coverage
├── src/
│   ├── server.js                 process: port and signals
│   ├── app.js                    builds the app, no side effects
│   ├── config/
│   │   └── env.js                reads and validates the environment
│   ├── products/                 one folder per feature
│   │   ├── products.routes.js
│   │   ├── products.service.js
│   │   └── products.repository.js
│   └── shared/
│       ├── errors.js
│       └── http.js
└── test/
    ├── config.test.js
    └── products.test.js
```

**Configuration: validate once, fail at startup.**

```js
// file: src/config/env.js
export function readPort(raw = '3000') {
  const port = Number(raw);
  // Number('') is 0, so a blank value must be rejected explicitly.
  if (raw.trim() === '' || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be an integer from 0 to 65535, got "${raw}"`);
  }
  return port;
}

export const config = Object.freeze({
  port: readPort(process.env.PORT),
  nodeEnv: process.env.NODE_ENV ?? 'development',
});
```

`Number('')` is `0`, and port 0 means "any free port". Without the blank check, an empty `PORT=` would start the server
on a **random port** with no error. `readPort` is a separate exported function so that a test can call it directly.

```text
$ PORT= node src/server.js
Error: PORT must be an integer from 0 to 65535, got ""
```

**Errors: a class that carries the HTTP status.**

```js
// file: src/shared/errors.js
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}
export const notFound = (message) => new HttpError(404, 'NOT_FOUND', message);
export const badRequest = (message) => new HttpError(400, 'BAD_REQUEST', message);
```

**HTTP helpers: read a body with a size limit.**

```js
// file: src/shared/http.js
import { HttpError, badRequest } from '#shared/errors';

const MAX_BODY_BYTES = 100 * 1024;

export async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    // Keep reading but stop storing: leaving this loop early would destroy the
    // request stream and leave the keep-alive connection unusable.
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw new HttpError(413, 'TOO_LARGE', 'Body is too large');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw badRequest('Body must be valid JSON');
  }
}

export function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
```

- `for await (const chunk of req)` reads the request stream chunk by chunk.
- The limit matters: without it, one client could fill your memory.
- `Buffer.concat` joins the bytes **before** decoding. Decoding each chunk separately could cut a multi-byte character
  such as ₹ in half.
- The comment records a **real bug from the first version of this code**. It threw inside the loop, which
  destroys the request stream. The client received its 413, but the **next** request on the same keep-alive connection
  hung, then failed with `ECONNRESET` after about 6 seconds. An unrelated test exposed it.
- The trade-off: the server still reads the rest of an oversized upload, though it does not store it. A reverse proxy
  with a body limit in front is the usual production answer.

**Repository: data access.** It is in memory here, but the methods are `async`, so a database version can replace it
without changing the service.

```js
// file: src/products/products.repository.js
export function createProductsRepository() {
  const rows = new Map([
    [1, { id: 1, name: 'Keyboard', priceInCents: 4999 }],
    [2, { id: 2, name: 'Mouse', priceInCents: 1999 }],
  ]);
  let nextId = 3;

  return {
    async findAll() { return [...rows.values()]; },
    async findById(id) { return rows.get(id) ?? null; },
    async insert(data) {
      const row = { id: nextId++, ...data };
      rows.set(row.id, row);
      return row;
    },
  };
}
```

**Service: business rules, with no HTTP objects.**

```js
// file: src/products/products.service.js
import { badRequest, notFound } from '#shared/errors';

export function createProductsService(repository) {
  return {
    list: () => repository.findAll(),

    async get(id) {
      const product = await repository.findById(id);
      if (!product) throw notFound(`Product ${id} does not exist`);
      return product;
    },

    async create(input) {
      const { name, priceInCents } = input ?? {};
      if (typeof name !== 'string' || name.trim() === '') {
        throw badRequest('name is required');
      }
      if (!Number.isInteger(priceInCents) || priceInCents < 0) {
        throw badRequest('priceInCents must be a non-negative integer');
      }
      return repository.insert({ name: name.trim(), priceInCents });
    },
  };
}
```

- The repository is a **parameter**, not an import. Tests can pass a fake. This is dependency injection ([section 13.6](13-Backend-Architecture-and-Design-Patterns.md#136-dependency-injection)).
- `input ?? {}` handles the valid JSON body `null`, which would otherwise crash the destructuring.
- Only `name` and `priceInCents` are copied, so a client cannot set `id` or other fields (**mass assignment**).
- One simplification: the error helpers carry HTTP status codes, so the service knows a little about HTTP. Chapter 13
  shows the stricter version.

**Routes: translate between HTTP and the service.**

```js
// file: src/products/products.routes.js
import { readJson, sendJson } from '#shared/http';

export function createProductsRoutes(service) {
  return [
    {
      method: 'GET',
      pattern: /^\/products$/,
      handler: async (_req, res) => sendJson(res, 200, await service.list()),
    },
    {
      method: 'GET',
      pattern: /^\/products\/(\d+)$/,
      handler: async (_req, res, [id]) => sendJson(res, 200, await service.get(Number(id))),
    },
    {
      method: 'POST',
      pattern: /^\/products$/,
      handler: async (req, res) => sendJson(res, 201, await service.create(await readJson(req))),
    },
  ];
}
```

**App: connect the parts.**

```js
// file: src/app.js
import http from 'node:http';
import { HttpError, notFound } from '#shared/errors';
import { sendJson } from '#shared/http';
import { createProductsRepository } from './products/products.repository.js';
import { createProductsRoutes } from './products/products.routes.js';
import { createProductsService } from './products/products.service.js';

export function createApp({ repository = createProductsRepository(), log = console.error } = {}) {
  const routes = createProductsRoutes(createProductsService(repository));

  return http.createServer(async (req, res) => {
    try {
      const path = req.url.split('?', 1)[0];
      for (const route of routes) {
        const match = route.method === req.method && route.pattern.exec(path);
        if (match) return await route.handler(req, res, match.slice(1));
      }
      throw notFound(`No route for ${req.method} ${path}`);
    } catch (err) {
      const known = err instanceof HttpError;
      if (!known) log(err);
      if (res.headersSent) return res.destroy();
      sendJson(res, known ? err.status : 500, {
        error: known ? err.code : 'INTERNAL',
        message: known ? err.message : 'Something went wrong',
      });
    }
  });
}
```

- `return await route.handler(...)` needs the `await`. Without it, a rejected promise would escape the `try/catch`.
- Unknown errors are logged in full but the client sees a generic message, so internal details do not leak.
- `if (res.headersSent)` handles an error after the response started: a status can no longer be sent.
- `createApp` does not listen on a port. Tests can create as many as they like.

**Server: the process.**

```js
// file: src/server.js
import { config } from '#config';
import { createApp } from './app.js';

const server = createApp();

server.on('error', (err) => {
  console.error(`server error: ${err.message}`);
  process.exit(1);
});

server.listen(config.port, () => {
  console.log(`shop-api (${config.nodeEnv}) listening on port ${server.address().port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    console.log(`${signal} received, closing`);
    server.close(() => console.log('closed'));
  });
}
```

- The `error` listener handles a port in use. Without it, an unhandled `error` event crashes with a stack trace.
- `server.close()` stops accepting connections and lets current requests finish. The complete version, with a deadline
  and database cleanup, is in chapter 9.

### Run it

```text
$ PORT=3999 npm start
shop-api (development) listening on port 3999

GET  /products                                        200 [{"id":1,"name":"Keyboard",...},...]
GET  /products/2                                      200 {"id":2,"name":"Mouse","priceInCents":1999}
POST /products {"name":"Monitor","priceInCents":19900} 201 {"id":3,"name":"Monitor","priceInCents":19900}
POST /products {"name":                               400 {"error":"BAD_REQUEST","message":"Body must be valid JSON"}
GET  /products/99                                     404 {"error":"NOT_FOUND","message":"Product 99 does not exist"}

$ PORT=3999 node src/server.js        (while the first is running)
server error: listen EADDRINUSE: address already in use :::3999

$ kill -TERM <pid>
SIGTERM received, closing
closed
```

```text
$ npm test
ℹ tests 17
ℹ pass 17
ℹ fail 0
```

### How one request travels through it

```mermaid
sequenceDiagram
    participant C as Client
    participant A as app.js
    participant R as routes
    participant S as service
    participant P as repository
    C->>A: GET /products/99
    A->>A: match method and path
    A->>R: handler(req, res, ["99"])
    R->>S: get(99)
    S->>P: findById(99)
    P-->>S: null
    S-->>A: throws HttpError 404 (through the handler)
    A-->>C: 404 JSON
```

### Comparison: by type or by feature

```text
┌──────────────────────┬─────────────────────────┬───────────────────┐
│ Aspect               │ By type (controllers/,  │ By feature        │
│                      │ services/)              │ (products/,       │
│                      │                         │ orders/)          │
╞══════════════════════╪═════════════════════════╪═══════════════════╡
│ Finding one feature  │ Spread over several     │ In one folder     │
│                      │ folders                 │                   │
├──────────────────────┼─────────────────────────┼───────────────────┤
│ Small app (about 5   │ Simple and familiar     │ Fine              │
│ features)            │                         │                   │
├──────────────────────┼─────────────────────────┼───────────────────┤
│ Large app            │ Folders with many files │ Scales well       │
├──────────────────────┼─────────────────────────┼───────────────────┤
│ Team ownership       │ Difficult               │ A team owns a     │
│                      │                         │ folder            │
├──────────────────────┼─────────────────────────┼───────────────────┤
│ Extracting a service │ Hard                    │ Easier            │
│ later                │                         │                   │
└──────────────────────┴─────────────────────────┴───────────────────┘
```

**Recommendation:** by feature, with a small `shared` folder. [Chapter 13](13-Backend-Architecture-and-Design-Patterns.md#131-architecture-what-it-is-for) develops this further.

---

## Best practices

1. **Run an LTS version** and pin it: `.nvmrc`, `engines`, and the Docker image tag.
2. **Never block the main thread** in a server. No `*Sync` calls while handling requests.
3. **Use ESM** with an explicit `"type"`, and the `node:` prefix.
4. **Commit the lock file** and use `npm ci` outside development.
5. **Validate configuration at startup**, in one file. Do not read `process.env` across the codebase.
6. **Separate `app` from `server`**, so that tests need no fixed port.
7. **Keep per-request data out of module scope.**
8. **Handle every promise**: await it, return it, or attach a `catch`.
9. **Set limits on everything external**: body size, timeouts, concurrency.
10. **Prefer built-ins** before adding a dependency.

---

## Common mistakes

```text
┌──────────────────────────┬─────────────────┬───────────────────────┐
│ Mistake                  │ Result          │ Fix                   │
╞══════════════════════════╪═════════════════╪═══════════════════════╡
│ Synchronous or CPU-heavy │ All requests    │ Async API, worker     │
│ work in a handler        │ wait            │ thread or queue       │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ Believing all async work │ Wrong tuning    │ Network uses the      │
│ uses the thread pool     │                 │ kernel; files and     │
│                          │                 │ some crypto use the   │
│                          │                 │ pool                  │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ More pool threads than   │ No gain         │ Limit concurrency or  │
│ cores, for CPU work      │                 │ use more instances    │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ User data in a module    │ Data leaks      │ Local variables or    │
│ variable                 │ between users   │ AsyncLocalStorage     │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ Treating an env flag as  │ 'false' is      │ Compare with ===      │
│ a boolean                │ truthy          │ 'true'                │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ Converting PORT with     │ '' becomes 0, a │ Validate              │
│ Number() and no checks   │ random port     │                       │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ exports = {...}          │ Nothing is      │ module.exports =      │
│                          │ exported        │ {...}                 │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ import './dep' in ESM    │ Module not      │ Include the extension │
│                          │ found           │                       │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ Circular imports         │ undefined       │ Extract shared code   │
│                          │ values          │ or inject it          │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ Forgotten await          │ Crash on        │ A no-floating-        │
│                          │ rejection       │ promises lint rule    │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ npm install in CI        │ Untested        │ npm ci                │
│                          │ versions        │                       │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ Committing .env          │ Leaked secrets  │ .gitignore, and       │
│                          │                 │ rotate what leaked    │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ process.exit() after     │ Lost output     │ process.exitCode      │
│ logging                  │                 │                       │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ Assuming node checks     │ Type errors     │ tsc --noEmit in CI    │
│ types in .ts files       │ reach           │                       │
│                          │ production      │                       │
├──────────────────────────┼─────────────────┼───────────────────────┤
│ Running an end-of-life   │ No security     │ Upgrade to LTS        │
│ version                  │ fixes           │                       │
└──────────────────────────┴─────────────────┴───────────────────────┘
```

---

## Key takeaways

- **Node.js = V8 + libuv + built-in modules**, in one executable. It is a runtime, not a language or a framework.
- Your JavaScript runs on **one main thread**. Node gets concurrency by **not waiting**.
- **Network I/O** uses the kernel's notifications. **Files, `dns.lookup`, some crypto and zlib** use a **shared pool of 4
  threads**.
- **V8** compiles hot code using assumptions about types. Consistent object shapes help, but measure first.
- A process lives while **referenced work** remains. An unhandled rejection ends it.
- **CommonJS** runs line by line, caches exports and copies values. **ESM** links before running and has live bindings.
- `require()` can load ESM **without top-level await**. `import()` always works.
- The **lock file** makes builds reproducible. `npm ci` enforces it.
- npm 12 **blocks install scripts** by default; npm 11 only warns.
- Node **strips** TypeScript types but does not **check** them.
- From Node 27, there is one major release a year and **every** one becomes LTS.
- Separate **routes, service and repository**, and **app from server**.

---

## Practical exercises

**1. Predict the output.** Write down the order before running it as an `.mjs` file.

```js
import { readFile } from 'node:fs/promises';

console.log('A');
readFile(import.meta.filename).then(() => console.log('B'));
setTimeout(() => console.log('C'), 1000);
console.log('D');
```

<details>
<summary>Solution</summary>

`A`, `D`, `B`, `C`. The synchronous lines run first. The file read goes to the pool and finishes long before the 1-second
timer. (Without such a large gap, the order of a file read and a timer would not be guaranteed.)

</details>

**2. Which resource?** For each, name what does the waiting or the work: main thread, kernel, or thread pool.
(a) `fs.readFileSync` (b) a PostgreSQL query over TCP (c) async `crypto.scrypt` (d) `JSON.parse` of 50 MB
(e) `fetch('https://api.example.com')`

<details>
<summary>Solution</summary>

(a) Main thread, blocked. (b) Kernel notifications for the socket; the database server does the work. (c) Thread pool.
(d) Main thread, blocked. (e) Both: `dns.lookup` uses the pool, then the socket uses the kernel. TLS and parsing of the
response run on the main thread.

</details>

**3. Explain a production incident.** During a sale, logins rise sharply. Unrelated endpoints that call a payment API
slow down too. The main thread is mostly idle. What do you suspect, and how do you confirm it?

<details>
<summary>Solution</summary>

Thread pool starvation: password hashing occupies all pool threads, and the payment calls wait for `dns.lookup`. Confirm
by reproducing with a load test, then changing one factor: raise `UV_THREADPOOL_SIZE`, or stop the login load, and see
whether payment latency recovers. Fix with rate limiting on login and connection reuse for the payment API, or by moving
hashing elsewhere.

</details>

**4. Fix the module.** Why does `require('./tax.cjs').addTax` give `undefined`?

```js
// file: tax.cjs
exports = { addTax: (cents) => Math.round(cents * 1.18) };
```

<details>
<summary>Solution</summary>

`exports = ...` rebinds a local variable, while `require` returns `module.exports`. Write `module.exports = { addTax: ... }`
or `exports.addTax = ...`.

</details>

**5. Convert to ESM.** Rewrite this without `require` or `__dirname`.

```js
const path = require('path');
const fs = require('fs');
const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
module.exports = config;
```

<details>
<summary>Solution</summary>

```js
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const file = path.join(import.meta.dirname, 'config.json');
export default JSON.parse(await readFile(file, 'utf8'));
```

Or, shorter: `import config from './config.json' with { type: 'json' }; export default config;`. The shorter one has no
top-level await, so a CommonJS file can also `require` it. The first cannot be required.

</details>

**6. Semver.** Which of 4.2.0, 4.1.9, 5.0.0, 4.1.2 satisfy `~4.1.3`? And `^4.1.3`?

<details>
<summary>Solution</summary>

`~4.1.3` means `>=4.1.3 <4.2.0`: only 4.1.9. `^4.1.3` means `>=4.1.3 <5.0.0`: 4.2.0 and 4.1.9.

</details>

**7. Extend shop-api.** Add `DELETE /products/:id`: 204 on success and 404 if the product does not exist. Add tests for
both. Which files change?

<details>
<summary>Solution</summary>

Three source files, one per layer, plus the test. `app.js` does not change.

```js
// products.repository.js
async remove(id) { return rows.delete(id); },

// products.service.js
async remove(id) {
  if (!(await repository.remove(id))) throw notFound(`Product ${id} does not exist`);
},

// products.routes.js
{
  method: 'DELETE',
  pattern: /^\/products\/(\d+)$/,
  handler: async (_req, res, [id]) => {
    await service.remove(Number(id));
    res.writeHead(204).end();          // 204 must not have a body
  },
},

// products.test.js
test('deletes a product once', async () => {
  const del = () => fetch(`${base}/products/2`, { method: 'DELETE' });
  assert.equal((await del()).status, 204);
  assert.equal((await del()).status, 404);
});
```

</details>

**8. Audit a work project.** Find its Node version, module type, lock file, whether CI uses `npm ci`, and which
dependencies in your `package.json` a built-in could replace.

---

## Related files

- [00-README.md](00-README.md): roadmap and setup
- [examples/01-fundamentals/](examples/01-fundamentals/): all code from this chapter
- Next: [02-JavaScript-for-NodeJS.md](02-JavaScript-for-NodeJS.md): the event loop, promises, async/await, errors and memory
- [PostgreSQL with Node.js](../postgreSQL/13-PostgreSQL-with-Node.js.md): the same layers, with a real database

## Sources

- [Node.js 26 documentation](https://nodejs.org/docs/latest-v26.x/api/)
- [Node.js release schedule data](https://github.com/nodejs/Release/blob/main/schedule.json)
- [Evolving the Node.js release schedule](https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule)
- [libuv design overview](https://docs.libuv.org/en/v1.x/design.html)
- [V8 blog](https://v8.dev/blog)
- [Upcoming breaking changes for npm v12](https://github.blog/changelog/2026-06-09-upcoming-breaking-changes-for-npm-v12/)
