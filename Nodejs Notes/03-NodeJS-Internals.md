# Chapter 3 — Node.js Internals

> **Goal:** know what happens between a byte arriving on a socket and your handler running, which thread does each piece of
> work, and how to choose between async I/O, the thread pool, worker threads and processes. Then move large data
> without running out of memory.
>
> **Prerequisites:** [libuv](01-NodeJS-Fundamentals.md#15-libuv-and-its-role) from chapter 1, and
> [the event loop](02-JavaScript-for-NodeJS.md#23-the-event-loop) and
> [microtasks](02-JavaScript-for-NodeJS.md#24-microtasks-and-macrotasks) from chapter 2.
>
> **Code:** blocks starting with `// file:` are in [examples/03-internals/](examples/03-internals/). Run commands from that
> folder. Outputs are from Node 26.14 on a 12-core Linux machine. Timings vary; compare the pattern.

---

## Table of contents

- [3.1 How Node.js handles requests](#31-how-nodejs-handles-requests)
- [3.2 Event loop phases](#32-event-loop-phases)
- [3.3 Non-blocking I/O](#33-non-blocking-io)
- [3.4 The thread pool](#34-the-thread-pool)
- [3.5 CPU-bound vs I/O-bound operations](#35-cpu-bound-vs-io-bound-operations)
- [3.6 process and child_process](#36-process-and-child_process)
- [3.7 Worker threads](#37-worker-threads)
- [3.8 Cluster, and worker threads vs cluster](#38-cluster-and-worker-threads-vs-cluster)
- [3.9 Buffers](#39-buffers)
- [3.10 Streams](#310-streams)
- [3.11 Backpressure](#311-backpressure)
- [3.12 How Node.js handles concurrency](#312-how-nodejs-handles-concurrency)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 3.1 How Node.js handles requests

### Introduction

An HTTP request is not one event. It is a series: a connection, some headers, zero or more body chunks, a response, a close.
Your handler starts **after the headers and before the body**.

### Why it matters

Slow clients, upload limits, timeouts, abandoned requests and keep-alive problems all come from this sequence.

### How it works

```mermaid
sequenceDiagram
    participant C as Client
    participant K as Kernel
    participant L as libuv loop
    participant P as llhttp parser
    participant H as Your handler
    C->>K: TCP handshake
    K-->>L: listening socket is readable
    L->>L: accept, "connection" event
    C->>K: request line and headers
    K-->>L: socket is readable
    L->>P: bytes
    P->>H: headers complete: "request" event
    C->>K: body bytes
    K-->>L: socket is readable
    L->>P: bytes
    P->>H: "data" event on req
    H->>K: res.end(): write to socket
    K-->>C: response
```

1. The kernel completes the TCP handshake and queues the connection, even while your JavaScript is busy.
2. In the poll phase, libuv sees that the listening socket is ready and accepts it.
3. When bytes arrive, libuv reads them and passes them to **llhttp**, the HTTP parser.
4. When the headers are complete, Node creates `req` and `res`, and emits `request`.
5. Body bytes are delivered through `req`, a readable stream.
6. `res.end()` hands the response to the kernel, which sends it when it can.

### Code example: a slow client, step by step

```js
// file: requests/lifecycle.mjs
import http from 'node:http';
import net from 'node:net';
const t0 = performance.now();
const log = (m) => console.log(String(Math.round((performance.now() - t0) / 50) * 50).padStart(4), 'ms', m);

const server = http.createServer(async (req, res) => {
  log(`request event: ${req.method} ${req.url}, body not here yet`);
  let bytes = 0;
  for await (const chunk of req) { bytes += chunk.length; log(`body chunk: ${chunk.length} bytes`); }
  log(`body complete: ${bytes} bytes`);
  res.on('finish', () => log('finish: response handed to the OS'));
  res.on('close', () => log('close: this exchange is over'));
  res.end('ok');
});
server.on('connection', () => log('connection event: TCP accepted'));
await new Promise((r) => server.listen(0, r));

const socket = net.connect(server.address().port);     // a slow client, by hand
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(100); socket.write('POST /orders HTTP/1.1\r\nHost: x\r\n');
await wait(100); socket.write('Content-Length: 10\r\n\r\n');
await wait(100); socket.write('hello');
await wait(100); socket.write('world');
await wait(100); socket.destroy(); server.close();
```

```text
$ node requests/lifecycle.mjs
   0 ms connection event: TCP accepted
 200 ms request event: POST /orders, body not here yet
 300 ms body chunk: 5 bytes
 400 ms body chunk: 5 bytes
 400 ms body complete: 10 bytes
 450 ms finish: response handed to the OS
 450 ms close: this exchange is over
```

Line by line:

- The client writes the request in four pieces, 100 ms apart. Times are rounded to 50 ms.
- At 100 ms only part of the headers had arrived. Nothing is emitted: the parser keeps the partial data.
- At 200 ms the headers are complete, so the handler runs. The body has not been sent yet.
- **`finish`** means the response was handed to the operating system, **not** that the client received it.
- **`close`** means this request/response is over, for good or bad. It is the event to use for cleanup.

During the 400 ms that this request took, the main thread was almost entirely free.

### Real-world usage: timeouts

A client that sends one byte per second costs you a socket for a long time (a **Slowloris** attack). Node has limits:

```text
┌──────────────────────┬──────────┬──────────────────────────────────┐
│ Setting              │ Default  │ Limits                           │
│                      │ here     │                                  │
╞══════════════════════╪══════════╪══════════════════════════════════╡
│ headersTimeout       │ 60 s     │ Time to receive all the headers  │
├──────────────────────┼──────────┼──────────────────────────────────┤
│ requestTimeout       │ 300 s    │ Time to receive the whole        │
│                      │          │ request                          │
├──────────────────────┼──────────┼──────────────────────────────────┤
│ keepAliveTimeout     │ 5 s      │ Idle time before closing a       │
│                      │          │ kept-alive connection            │
├──────────────────────┼──────────┼──────────────────────────────────┤
│ maxRequestsPerSocket │ 0 (no    │ Requests on one connection       │
│                      │ limit)   │                                  │
├──────────────────────┼──────────┼──────────────────────────────────┤
│ server.setTimeout    │ None     │ Socket inactivity                │
└──────────────────────┴──────────┴──────────────────────────────────┘
```

None of them limits **your handler's** time. Use `AbortSignal.timeout`
([chapter 2](02-JavaScript-for-NodeJS.md#27-asyncawait)).

**The load balancer race.** If a load balancer keeps idle connections for 60 s but Node closes them after 5 s, sometimes the
balancer sends a request just as Node closes. Users see rare 502 errors. Set `keepAliveTimeout` **higher** than the
balancer's idle timeout, for example `server.keepAliveTimeout = 65_000` for a 60 s balancer.

### Keep-alive

```js
// file: requests/keepalive.mjs
import http from 'node:http';
let connections = 0;
const server = http.createServer((_req, res) => res.end('ok'));
server.on('connection', () => connections++);
await new Promise((r) => server.listen(0, r));
const get = (agent) => new Promise((resolve, reject) => {
  http.get({ port: server.address().port, agent }, (res) => res.resume().on('end', resolve)).on('error', reject);
});
for (const [label, agent] of [['keepAlive: false', new http.Agent({ keepAlive: false })],
  ['keepAlive: true ', new http.Agent({ keepAlive: true })]]) {
  connections = 0;
  for (let i = 0; i < 20; i++) { await get(agent); await new Promise((r) => setImmediate(r)); }
  console.log(label, '20 requests used', connections, 'connections');
  agent.destroy();
}
server.close();
console.log({ requestTimeout: server.requestTimeout, headersTimeout: server.headersTimeout,
  keepAliveTimeout: server.keepAliveTimeout, maxRequestsPerSocket: server.maxRequestsPerSocket });
```

```text
$ node requests/keepalive.mjs
keepAlive: false 20 requests used 20 connections
keepAlive: true  20 requests used 1 connections
{
  requestTimeout: 300000,
  headersTimeout: 60000,
  keepAliveTimeout: 5000,
  maxRequestsPerSocket: 0
}
```

Every new connection costs a TCP round trip, a TLS handshake for HTTPS, and usually a DNS lookup on the thread pool. The global
agent and `fetch` reuse connections. Creating a **new agent per request** silently disables that.

### Stop working when the client leaves

```js
// file: requests/disconnect.mjs
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
const server = http.createServer(async (_req, res) => {
  const gone = new AbortController();
  res.on('close', () => { if (!res.writableFinished) gone.abort(); });
  try {
    for (let step = 1; step <= 5; step++) {
      await sleep(40, undefined, { signal: gone.signal });
      console.log('report step', step);
    }
    res.end('report');
  } catch (e) { console.log('stopped:', e.name); }
});
await new Promise((r) => server.listen(0, r));
await fetch(`http://localhost:${server.address().port}`, { signal: AbortSignal.timeout(100) })
  .catch((e) => console.log('client:', e.name));
await sleep(100);
server.close();
```

```text
$ node requests/disconnect.mjs
report step 1
client: TimeoutError
stopped: AbortError
```

- `res` emits `close` in every case. `res.writableFinished` is false if the response was not completely sent.
- The controller's signal goes to whatever the handler is waiting for. Without it, steps 2 to 5 would run for nobody.
- Do this for expensive reads. For **writes** such as payments, usually finish anyway, and make the operation idempotent
  (chapter 8).

---

## 3.2 Event loop phases

### Introduction

[Chapter 2](02-JavaScript-for-NodeJS.md#23-the-event-loop) gave the model: one callback, then microtasks, repeat. Here are
the **phases** that decide which callback is next.

### Why it matters

It explains `setImmediate` vs `setTimeout`, why a busy phase delays the others, and what "event loop lag" measures.

### How it works

This is the order in the source of libuv 1.52, the version bundled with Node 24 and 26 here:

```mermaid
flowchart TD
    start["Before the loop:<br/>run timers that are due"] --> pend
    pend["pending: some deferred I/O callbacks"] --> idle["idle, prepare: internal"]
    idle --> poll["poll: wait for I/O, run its callbacks"]
    poll --> check["check: setImmediate"]
    check --> close["close: handle close callbacks"]
    close --> timers["timers: due setTimeout, setInterval"]
    timers --> alive{"Anything left?"}
    alive -->|yes| pend
    alive -->|no| exit["Exit the loop"]
```

> **Older diagrams start with timers.** libuv changed this: timers run once before the loop, then **after** poll, check and
> close in each iteration. Because the loop is a circle, code rarely notices. But it is why articles differ, and why order
> between a timer and other callbacks in the first iterations should not be relied on.

```text
┌───────────┬──────────────────────────┬─────────────────────────────┐
│ Phase     │ Runs                     │ Note                        │
╞═══════════╪══════════════════════════╪═════════════════════════════╡
│ pending   │ Deferred I/O callbacks   │ For example some TCP errors │
├───────────┼──────────────────────────┼─────────────────────────────┤
│ idle,     │ Node internals           │ Not for user code           │
│ prepare   │                          │                             │
├───────────┼──────────────────────────┼─────────────────────────────┤
│ poll      │ Almost all I/O callbacks │ The only place where the    │
│           │                          │ loop sleeps                 │
├───────────┼──────────────────────────┼─────────────────────────────┤
│ check     │ setImmediate             │ Right after poll            │
├───────────┼──────────────────────────┼─────────────────────────────┤
│ close     │ Callbacks of closing     │ For example a destroyed     │
│           │ handles                  │ socket                      │
├───────────┼──────────────────────────┼─────────────────────────────┤
│ timers    │ Timers whose time has    │ Earliest first              │
│           │ come                     │                             │
└───────────┴──────────────────────────┴─────────────────────────────┘
```

**How long does poll sleep?** Not at all if immediates are waiting or nothing is alive. Otherwise until the nearest timer is
due, or until I/O arrives, or indefinitely if there is no timer.

### Code example

```js
// file: loop/phases.cjs
const fs = require('node:fs');
const net = require('node:net');
const server = net.createServer(() => {}).listen(0, () => {
  const socket = net.connect(server.address().port, () => {
    socket.on('close', () => console.log('close  : socket handle closed'));
    fs.readFile(__filename, () => {
      console.log('poll   : I/O callback');
      setTimeout(() => console.log('timers : setTimeout'), 1);
      setImmediate(() => console.log('check  : setImmediate'));
      socket.destroy();
      process.nextTick(() => console.log('-      : nextTick, before the loop continues'));

      const end = Date.now() + 5;              // make sure that the timer is already due
      while (Date.now() < end);
      server.close();
    });
  });
});
```

```text
$ node loop/phases.cjs
poll   : I/O callback
-      : nextTick, before the loop continues
check  : setImmediate
close  : socket handle closed
timers : setTimeout
```

Line by line:

- We start in a file callback, so the loop is in the poll phase.
- The busy loop makes sure the 1 ms timer is **already due**, so the result shows phase order and not timing. This printed
  the same order in 20 runs of 20, on both versions.
- nextTick runs first, because it is not a phase: it is drained between callbacks.
- Then check, close and timers, in the order of the diagram. Even a timer that is due waits for its phase.

> An earlier version of this example used `server.close(callback)` for the close phase, and it printed **before**
> nextTick. For a server without connections, Node emits that event itself instead of using libuv's close phase. Not
> everything called "close" belongs to the phase.

### Measuring the loop

Two built-in measurements, both cheap enough for production:

- **Event loop delay:** how late callbacks run.
- **Event loop utilization (ELU):** the fraction of time the loop is running code and not sleeping in poll.

```js
// file: loop/delay.mjs
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
const block = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
const h = monitorEventLoopDelay({ resolution: 10 });

async function measure(label, blockMs) {
  h.enable(); h.reset();
  const elu0 = performance.eventLoopUtilization();
  for (let i = 0; i < 10; i++) { block(blockMs); await new Promise((r) => setTimeout(r, 50)); }
  const elu = performance.eventLoopUtilization(elu0).utilization;
  h.disable();
  console.log(label, '| p50', Math.round(h.percentile(50) / 1e6), 'ms | max', Math.round(h.max / 1e6), 'ms | utilization', elu.toFixed(2));
}
await measure('idle          ', 0);
await measure('block 5 ms    ', 5);
await measure('block 100 ms  ', 100);
```

```text
$ node loop/delay.mjs
idle           | p50 10 ms | max 10 ms | utilization 0.01
block 5 ms     | p50 10 ms | max 15 ms | utilization 0.10
block 100 ms   | p50 10 ms | max 112 ms | utilization 0.67
```

- `monitorEventLoopDelay` uses a native timer, every 10 ms here. Its values **include** that interval: 10 ms means no
  delay. Values are in nanoseconds, so we divide by 1e6.
- With 100 ms blocks, the **median looks perfect**. Only the maximum shows the problem. Watch p99 and max, never the average.
- Utilization 0.67 is 100 ms of work in every 150 ms. Near 1.0, there is no spare capacity.

Alerts and dashboards using these are in chapter 9.

### Common misunderstandings

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Claim                    │ Reality                                 │
╞══════════════════════════╪═════════════════════════════════════════╡
│ setTimeout(fn, 0) runs   │ After 1 ms at the earliest, in the      │
│ immediately              │ timers phase                            │
├──────────────────────────┼─────────────────────────────────────────┤
│ setImmediate is faster   │ It runs in another phase; order depends │
│ than setTimeout          │ on where you call it                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Each phase runs one      │ It runs all its ready callbacks, up to  │
│ callback                 │ a limit                                 │
├──────────────────────────┼─────────────────────────────────────────┤
│ Promises have a phase    │ They run between callbacks, outside the │
│                          │ phases                                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ The loop runs on its own │ It runs on the main thread, the same    │
│ thread                   │ one as your code                        │
└──────────────────────────┴─────────────────────────────────────────┘
```

---

## 3.3 Non-blocking I/O

### Introduction

- **Blocking I/O:** the system call returns when the data is ready. The thread sleeps until then.
- **Non-blocking I/O:** the call returns at once, perhaps saying "nothing yet" (`EAGAIN`).
- **I/O multiplexing** (`epoll`, `kqueue`): one call waits for **many** sockets and reports which are ready.

### Why it matters

This is what allows one thread to serve thousands of connections. It is also why files are different.

### How it works

```mermaid
sequenceDiagram
    participant M as Main thread
    participant E as epoll
    participant S1 as Socket A
    participant S2 as Socket B
    M->>E: watch A and B
    M->>E: epoll_wait (sleep)
    S2-->>E: data arrived
    E-->>M: B is ready
    M->>S2: read without waiting
    Note over M: run B's callback and microtasks
    M->>E: epoll_wait (sleep)
    S1-->>E: data arrived
    E-->>M: A is ready
```

In plain JavaScript terms, the poll phase does this:

```js
// Pseudocode: what libuv does on Linux
while (alive) {
  const ready = epollWait(timeoutUntilNextTimer);   // the only place that sleeps
  for (const socket of ready) {
    const bytes = readNonBlocking(socket);          // never waits: data is there
    runCallback(socket.onData, bytes);              // your JavaScript
    drainNextTicksAndMicrotasks();
  }
}
```

```js
// file: nonblocking/readiness.mjs
import net from 'node:net';
const log = [];
const server = net.createServer((socket) => {
  socket.on('data', (d) => log.push(`${socket.name ??= 'client ' + d[0]} sent ${d.length} byte(s)`));
});
await new Promise((r) => server.listen(0, r));
const clients = await Promise.all([1, 2, 3].map((id) => new Promise((resolve) => {
  const c = net.connect(server.address().port, () => resolve({ id, c }));
})));
for (const [i, ms] of [[2, 30], [0, 60], [1, 90], [0, 120]]) {
  setTimeout(() => clients[i].c.write(Buffer.from([clients[i].id])), ms);
}
setTimeout(() => { console.log(log.join('\n')); clients.forEach(({ c }) => c.destroy()); server.close(); }, 200);
```

```text
$ node nonblocking/readiness.mjs
client 3 sent 1 byte(s)
client 1 sent 1 byte(s)
client 2 sent 1 byte(s)
client 1 sent 1 byte(s)
```

The server never asked "has client 1 sent something?". It reacts to whoever is ready, in the order of arrival.

How many threads does this need? On Linux, `/proc/self/task` has one entry per thread:

```js
// file: pool/sockets.mjs
// 500 sockets waiting at once, and the number of threads does not change.
import { readdirSync } from 'node:fs';
import net from 'node:net';
const threads = () => readdirSync('/proc/self/task').length;
const server = net.createServer(() => {});
await new Promise((r) => server.listen(0, r));
await new Promise((resolve) => net.connect(server.address().port, resolve));
const before = threads();
let open = 0;
await Promise.all(Array.from({ length: 500 }, () => new Promise((resolve) => {
  net.connect(server.address().port, () => { open++; resolve(); });
})));
console.log({ open, threadsBefore: before, threadsAfter: threads() });
process.exit(0);
```

```text
$ node pool/sockets.mjs
{ open: 500, threadsBefore: 11, threadsAfter: 11 }
```

500 more open connections, and **zero** more threads.

### Why files are different

`epoll` reports when a read would not block. A regular file is always reported as "ready", although the read may wait for the disk.
So libuv sends file operations to the **thread pool**. (Linux has a newer interface, `io_uring`, that can do files
asynchronously. Our thread count in [3.4](#34-the-thread-pool) shows that the pool is still what is used by default.)

### Comparison

```text
┌───────────────────────────┬─────────────────┬──────────────────────┐
│ Model                     │ Threads for     │ Used by              │
│                           │ 10,000 idle     │                      │
│                           │ connections     │                      │
╞═══════════════════════════╪═════════════════╪══════════════════════╡
│ Blocking, one thread per  │ 10,000          │ Classic Apache,      │
│ connection                │                 │ classic Java servers │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Readiness (epoll, kqueue) │ 1               │ Node.js, nginx       │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Lightweight threads over  │ A few OS        │ Go, Java virtual     │
│ readiness                 │ threads         │ threads              │
└───────────────────────────┴─────────────────┴──────────────────────┘
```

Cost is not zero: each connection uses some memory and a **file descriptor**. Check `ulimit -n`. If it is exceeded, accepting
connections and opening files fail with `EMFILE`.

---

## 3.4 The thread pool

[Section 1.5](01-NodeJS-Fundamentals.md#15-libuv-and-its-role) covers what uses the pool, its size, and starvation.
Here is how it works inside.

### How it works

```mermaid
flowchart LR
    js["Main thread"] -->|"1. submit work"| q["Shared FIFO queue"]
    q --> t1["Thread 1"]
    q --> t2["Thread 2"]
    q --> t3["Thread 3"]
    q --> t4["Thread 4"]
    t1 -->|"2. done: wake the loop"| d["Finished list"]
    t2 --> d
    t3 --> d
    t4 --> d
    d -->|"3. callback in poll phase"| js
```

1. The main thread puts a job in one queue and continues.
2. An idle thread takes it and runs **C or C++ code**, never your JavaScript.
3. When done, it signals the loop, which wakes from poll and runs your callback **on the main thread**.

There is one queue for the whole process. Worker threads **share** the same pool. Adding workers does not add pool threads.

```js
// file: pool/who-runs.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
const threads = () => readdirSync('/proc/self/task').length;
console.log('threads at start         :', threads());
await readFile(import.meta.filename);
console.log('after the first fs call  :', threads());
const names = readdirSync('/proc/self/task').map((t) => readFileSync(`/proc/self/task/${t}/comm`, 'utf8').trim());
console.log(Object.entries(Object.groupBy(names, (n) => n)).map(([n, l]) => `${n} x${l.length}`).join(', '));
```

```text
$ node pool/who-runs.mjs
threads at start         : 7
after the first fs call  : 11
node-MainThread x1, DelayedTaskSche x1, node-V8Worker x4, SignalInspector x1, libuv-worker x4
```

The four libuv threads are created **on first use**. So `process.env.UV_THREADPOOL_SIZE = ...` inside your code may work or
be ignored, depending on whether anything used the pool before. Set it outside the process.

A "single-threaded" Node process had 7 threads before doing anything. The V8 workers help with compilation and garbage
collection. **Only `node-MainThread` runs your JavaScript.**

### Comparison: thread pool vs worker threads

```text
┌──────────────────┬──────────────────────────┬──────────────────────┐
│ Aspect           │ libuv thread pool        │ Worker threads       │
╞══════════════════╪══════════════════════════╪══════════════════════╡
│ Runs             │ Native code of Node and  │ Your JavaScript      │
│                  │ addons                   │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Started by       │ Node, automatically      │ You                  │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Size             │ 4 by default             │ As many as you       │
│                  │                          │ create               │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Own V8 and event │ No                       │ Yes                  │
│ loop             │                          │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Memory per       │ Small                    │ Several MB           │
│ thread           │                          │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Use for          │ Happens by itself        │ CPU-heavy JavaScript │
└──────────────────┴──────────────────────────┴──────────────────────┘
```

---

## 3.5 CPU-bound vs I/O-bound operations

### Introduction

- **I/O-bound:** most of the time is spent **waiting** for something outside: disk, network, database.
- **CPU-bound:** most of the time is spent **computing**.

### Why it matters

They need opposite solutions. More concurrency helps I/O-bound work, and does nothing for CPU-bound work on one thread.

### How it works: measure, do not guess

```js
// file: bound/classify.mjs
import { pbkdf2 } from 'node:crypto';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';

async function classify(label, fn) {
  const cpu0 = process.cpuUsage(), elu0 = performance.eventLoopUtilization(), t0 = performance.now();
  await fn();
  const wall = performance.now() - t0;
  const cpu = process.cpuUsage(cpu0);
  const cpuMs = (cpu.user + cpu.system) / 1000;
  const elu = performance.eventLoopUtilization(elu0).utilization;
  console.log(label.padEnd(22), `wall ${Math.round(wall)} ms | CPU ${Math.round(cpuMs)} ms | main thread busy ${Math.round(elu * 100)}%`);
}
await sleep(50);
await classify('I/O-bound (wait)', () => sleep(300));
await classify('CPU on main thread', async () => { await null; let x = 0; for (let i = 0; i < 4e8; i++) x += i; return x; });
await classify('CPU on the pool', () => promisify(pbkdf2)('pw', 'salt', 600_000, 64, 'sha512'));
```

```text
$ node bound/classify.mjs
I/O-bound (wait)       wall 301 ms | CPU 2 ms | main thread busy 0%
CPU on main thread     wall 1075 ms | CPU 1082 ms | main thread busy 100%
CPU on the pool        wall 441 ms | CPU 441 ms | main thread busy 0%
```

Three numbers identify the kind of work:

```text
┌──────────────┬────────┬─────────────┬──────────────────────────────┐
│ Wall time vs │ Main   │ Meaning     │ What to do                   │
│ CPU time     │ thread │             │                              │
╞══════════════╪════════╪═════════════╪══════════════════════════════╡
│ Wall much    │ Idle   │ Waiting     │ More concurrency; make the   │
│ larger       │        │             │ dependency faster            │
├──────────────┼────────┼─────────────┼──────────────────────────────┤
│ Similar      │ Busy   │ CPU in your │ Optimize, worker thread,     │
│              │        │ JavaScript  │ queue                        │
├──────────────┼────────┼─────────────┼──────────────────────────────┤
│ Similar      │ Idle   │ CPU on the  │ Limit concurrency, pool      │
│              │        │ pool        │ size, more instances         │
└──────────────┴────────┴─────────────┴──────────────────────────────┘
```

`process.cpuUsage()` counts the CPU time of **all** threads of the process. ELU measures only the main thread. You need both.

### Code example: hidden CPU work

A regular expression can be CPU-bound on tiny input:

```js
// file: bound/regex.mjs
const bad = /^(\w+\s?)+$/;
const good = /^\w+(\s\w+)*\s?$/;
const ms = (re, s) => { const t = performance.now(); re.test(s); return (performance.now() - t).toFixed(1); };
for (let i = 0; i < 50; i++) { bad.test('aaaaaaaaaaaa!'); good.test('aaaaaaaaaaaa!'); }   // warm up

for (const n of [22, 24, 26, 28]) {
  const input = 'a'.repeat(n) + '!';
  console.log(`${n} characters | bad ${ms(bad, input)} ms | good ${ms(good, input)} ms`);
}
```

```text
$ node bound/regex.mjs
22 characters | bad 51.8 ms | good 0.0 ms
24 characters | bad 224.8 ms | good 0.0 ms
26 characters | bad 854.0 ms | good 0.0 ms
28 characters | bad 3371.2 ms | good 0.0 ms
```

Each 2 extra characters multiply the time by 4. A 28-character input blocks the server for over 3 seconds. `(\w+\s?)+` is
**ambiguous**: there are exponentially many ways to divide `aaaa` into groups, and the engine tries them all before failing.
In the good version each character can match in only one way. This attack is called **ReDoS**. Limit input
length before matching, avoid nested repetition, and lint with `eslint-plugin-regexp` or a ReDoS checker.

### Real-world usage

```text
┌───────────────────────────┬─────────────┬──────────────────────────┐
│ Work                      │ Kind        │ Good approach            │
╞═══════════════════════════╪═════════════╪══════════════════════════╡
│ Database query, HTTP call │ I/O         │ await, bounded           │
│                           │             │ concurrency              │
├───────────────────────────┼─────────────┼──────────────────────────┤
│ Reading files             │ I/O (pool)  │ Async fs, streams        │
├───────────────────────────┼─────────────┼──────────────────────────┤
│ Password hashing          │ CPU (pool)  │ Async API, rate limit    │
├───────────────────────────┼─────────────┼──────────────────────────┤
│ JSON.parse of a large     │ CPU (main)  │ Limit body size; worker  │
│ body                      │             │                          │
├───────────────────────────┼─────────────┼──────────────────────────┤
│ Image resize with sharp   │ CPU (native │ Async API; queue for     │
│                           │ threads)    │ bulk                     │
├───────────────────────────┼─────────────┼──────────────────────────┤
│ PDF generation, large CSV │ CPU (main)  │ Worker or queue          │
│ or Excel                  │             │                          │
├───────────────────────────┼─────────────┼──────────────────────────┤
│ Server-side rendering     │ CPU (main)  │ Cache; several processes │
├───────────────────────────┼─────────────┼──────────────────────────┤
│ Sorting or joining        │ CPU (main)  │ Let the database do it   │
│ 100,000 rows in JS        │             │                          │
└───────────────────────────┴─────────────┴──────────────────────────┘
```

---

## 3.6 process and child_process

### Introduction

- A **process** is a running program with its own memory. The `process` object describes the current one.
- **`child_process`** starts other programs.

### Why it matters

Use a child process to run an existing program (ffmpeg, git, pg_dump) or to isolate risky work: a crash there does not affect
your server.

### The process object

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ Member                       │ Use                                 │
╞══════════════════════════════╪═════════════════════════════════════╡
│ process.env                  │ Configuration (strings)             │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.argv                 │ Command-line arguments; parse with  │
│                              │ util.parseArgs                      │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.pid, ppid            │ Process id and parent's id          │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.cwd()                │ Current directory; not the folder   │
│                              │ of your file                        │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.memoryUsage()        │ Memory, see 1.4                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.cpuUsage(),          │ CPU time, peak memory               │
│ resourceUsage()              │                                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.hrtime.bigint()      │ Precise clock in nanoseconds        │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.on('SIGTERM')        │ Shutdown request                    │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.exitCode             │ Exit code when finished             │
├──────────────────────────────┼─────────────────────────────────────┤
│ process.stdin, stdout,       │ Streams                             │
│ stderr                       │                                     │
└──────────────────────────────┴─────────────────────────────────────┘
```

`process.exit()` does not wait for pipes. Writing 2,000,000 bytes and then exiting, with the output piped to `wc -c`:

```text
$ node -e "process.stdout.write('x'.repeat(2e6)); process.exit()" | wc -c
131072
```

Over 90% of the output was lost. Use `process.exitCode` and let the process end by itself.

**Signals** are messages from the operating system:

```text
┌─────────┬─────────────────────────────────────────────┬────────────┐
│ Signal  │ Sent by                                     │ Can be     │
│         │                                             │ handled?   │
╞═════════╪═════════════════════════════════════════════╪════════════╡
│ SIGINT  │ Ctrl+C                                      │ Yes        │
├─────────┼─────────────────────────────────────────────┼────────────┤
│ SIGTERM │ Docker, Kubernetes, systemd: "please stop"  │ Yes        │
├─────────┼─────────────────────────────────────────────┼────────────┤
│ SIGKILL │ kill -9, out-of-memory killer, after a      │ No         │
│         │ grace period                                │            │
├─────────┼─────────────────────────────────────────────┼────────────┤
│ SIGHUP  │ Closed terminal                             │ Yes        │
├─────────┼─────────────────────────────────────────────┼────────────┤
│ SIGUSR1 │ Reserved by Node to start the inspector     │ Better not │
└─────────┴─────────────────────────────────────────────┴────────────┘
```

### The four functions of child_process

```text
┌──────────┬────────┬───────────────────┬────────────────────────────┐
│ Function │ Shell? │ Output            │ Use for                    │
╞══════════╪════════╪═══════════════════╪════════════════════════════╡
│ spawn    │ No     │ Streams           │ Large output or            │
│          │        │                   │ long-running programs      │
├──────────┼────────┼───────────────────┼────────────────────────────┤
│ execFile │ No     │ Buffered, with a  │ Short commands             │
│          │        │ limit             │                            │
├──────────┼────────┼───────────────────┼────────────────────────────┤
│ exec     │ Yes    │ Buffered, with a  │ Fixed commands that need   │
│          │        │ limit             │ shell features             │
├──────────┼────────┼───────────────────┼────────────────────────────┤
│ fork     │ No     │ Streams and       │ Another Node.js script     │
│          │        │ messages          │                            │
└──────────┴────────┴───────────────────┴────────────────────────────┘
```

Each also has a `Sync` version (except `fork`), which **blocks the main thread**: only for scripts.

### Code example: execFile

```js
// file: child/exec-file.mjs
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
const { stdout } = await run(process.execPath, ['-p', '1 + 1']);
console.log('output:', stdout.trim());

await run(process.execPath, ['-e', 'console.error("bad input"); process.exit(3)'])
  .catch((e) => console.log('exit code', e.code, '| stderr', e.stderr.trim()));
await run(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], { timeout: 200 })
  .catch((e) => console.log('timeout: killed', e.killed, '| signal', e.signal));
await run(process.execPath, ['-e', 'console.log("x".repeat(2e6))'])
  .catch((e) => console.log('too much output:', e.code));
```

```text
$ node child/exec-file.mjs
output: 2
exit code 3 | stderr bad input
timeout: killed true | signal SIGTERM
too much output: ERR_CHILD_PROCESS_STDIO_MAXBUFFER
```

- A non-zero exit code rejects the promise. `code`, `stdout` and `stderr` are on the error.
- `timeout` kills a program that hangs. Always set it.
- Output is limited to 1 MiB by default. For more, use `spawn` and stream it.

### Security: never build a shell command from user input

```js
// file: child/injection.mjs
import { exec, execFile } from 'node:child_process';
import { promisify } from 'node:util';
const fromUser = 'photo.jpg; echo HACKED';          // a "file name" sent by a client

const a = await promisify(exec)(`echo resizing ${fromUser}`);
console.log('exec     ->', JSON.stringify(a.stdout));

const b = await promisify(execFile)('echo', ['resizing', fromUser]);
console.log('execFile ->', JSON.stringify(b.stdout));
```

```text
$ node child/injection.mjs
exec     -> "resizing photo.jpg\nHACKED\n"
execFile -> "resizing photo.jpg; echo HACKED\n"
```

`exec` gives the string to a shell, which treats `;` as "next command". The attacker ran their own program. `execFile`
passes arguments as a **list**, and no shell reads them. Two more precautions: a value beginning with `-` may be read as an
**option** by the program (put `--` before it if supported), and never pass `shell: true` with user data.

### Code example: spawn and streaming output

```js
// file: child/spawn-stream.mjs
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const child = spawn(process.execPath, ['-e', 'for (let i = 0; i < 1e5; i++) console.log("line", i)'],
  { stdio: ['ignore', 'pipe', 'inherit'] });
const closed = once(child, 'close');                  // also rejects if the program cannot start
let bytes = 0, chunks = 0;
for await (const chunk of child.stdout) { bytes += chunk.length; chunks++; }
const [code, signal] = await closed;
console.log({ code, signal, bytes, manyChunks: chunks > 5 });

try { await once(spawn('no-such-program'), 'close'); } catch (e) { console.log('spawn failed:', e.code); }
```

```text
$ node child/spawn-stream.mjs
{ code: 0, signal: null, bytes: 1088890, manyChunks: true }
spawn failed: ENOENT
```

- `stdio: ['ignore', 'pipe', 'inherit']` sets stdin, stdout and stderr: none, readable by us, shown in our terminal.
- `once(child, 'close')` is called **before** reading, so that the event cannot be missed. It rejects on `error`, which
  happens if the program does not exist.
- **`exit` vs `close`:** `exit` means the process ended, but its output may still be arriving. `close` means the output is
  complete too. Use `close`.
- If you `pipe` a stream you must read it. A full pipe **blocks the child**.

### Code example: fork and messages

```js
// file: child/fork-parent.mjs
import { fork } from 'node:child_process';
import { once } from 'node:events';
const child = fork(new URL('./fork-child.mjs', import.meta.url));
child.send({ orderId: 42 });
const [msg] = await once(child, 'message');
console.log('parent', process.pid !== msg.pid, msg.text);
child.disconnect();                                   // lets the child exit
console.log('exit', (await once(child, 'exit'))[0]);
```

```js
// file: child/fork-child.mjs
process.on('message', ({ orderId }) => {
  process.send({ pid: process.pid, text: `invoice for order ${orderId}` });
});
```

```text
$ node child/fork-parent.mjs
parent true invoice for order 42
exit 0
```

`fork` starts Node with a message channel (**IPC**). Messages are serialized as JSON by default, so dates become strings and
functions disappear. The open channel keeps the child alive, and `disconnect()` closes it.

### Code example: signals

```js
// file: child/signals.mjs
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const code = `process.on('SIGTERM', () => { console.log('  cleaning up'); process.exit(0); });
setInterval(() => {}, 1000); console.log('  ready');`;
for (const signal of ['SIGTERM', 'SIGKILL']) {
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const out = [];
  child.stdout.on('data', (d) => out.push(d));
  await once(child.stdout, 'data');
  child.kill(signal);
  const [exit, sig] = await once(child, 'close');
  console.log(signal, '-> exit', exit, 'signal', sig);
  console.log(Buffer.concat(out).toString().trimEnd());
}
```

```text
$ node child/signals.mjs
SIGTERM -> exit 0 signal null
  ready
  cleaning up
SIGKILL -> exit null signal SIGKILL
  ready
```

SIGTERM let the child clean up. SIGKILL did not: no handler, no `finally`, no flushing. Children are **not** stopped
automatically when the parent dies, so stop them in your shutdown code.

### Comparison: process vs thread

```text
┌─────────────────┬─────────────────────┬────────────────────────────┐
│ Aspect          │ Process             │ Thread                     │
╞═════════════════╪═════════════════════╪════════════════════════════╡
│ Memory          │ Own address space   │ Shared within the process  │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ Communication   │ Messages, pipes,    │ Messages or shared memory  │
│                 │ sockets             │                            │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ A crash affects │ Only itself         │ Possibly the whole process │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ Start time here │ 51 ms               │ 27 ms                      │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ Memory here     │ 46 MB               │ 9 MB more                  │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ In Node.js      │ child_process,      │ worker_threads, thread     │
│                 │ cluster             │ pool                       │
└─────────────────┴─────────────────────┴────────────────────────────┘
```

The numbers come from [child/memory.mjs](examples/03-internals/child/memory.mjs), for a Node process and a Node worker. They
varied between runs and versions (on Node 24 the worker took 56 ms and 16 MB). What is stable: both are **far too expensive to
start per request**.

---

## 3.7 Worker threads

### Introduction

A **worker thread** runs JavaScript in parallel, in the same process. Each has its own V8 instance (**isolate**), heap, event loop and
module cache. Workers do not share variables. They exchange **messages**.

### Why it matters

It is Node's way to run CPU-heavy JavaScript without blocking the main thread.

### How it works

```mermaid
flowchart LR
    subgraph P["One process"]
        subgraph M["Main thread"]
            mv["V8 heap"]
            ml["Event loop"]
        end
        subgraph W1["Worker 1"]
            v1["V8 heap"]
            l1["Event loop"]
        end
        subgraph W2["Worker 2"]
            v2["V8 heap"]
            l2["Event loop"]
        end
        pool["libuv thread pool (shared)"]
        sab["SharedArrayBuffer (optional)"]
    end
    M <-->|messages| W1
    M <-->|messages| W2
    W1 --- sab
    W2 --- sab
    M --- pool
    W1 --- pool
    W2 --- pool
```

```js
// file: workers/basic.mjs
import { Worker, isMainThread, parentPort, workerData, threadId } from 'node:worker_threads';
import { once } from 'node:events';

function countPrimes(max) {
  let n = 0;
  outer: for (let i = 2; i <= max; i++) {
    for (let j = 2; j * j <= i; j++) if (i % j === 0) continue outer;
    n++;
  }
  return n;
}
if (isMainThread) {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  countPrimes(8_000_000);
  console.log('on the main thread : timer ticks while computing =', ticks);

  const worker = new Worker(new URL(import.meta.url), { workerData: { max: 8_000_000 } });
  const [msg] = await once(worker, 'message');
  clearInterval(timer);
  console.log('in a worker        : ticks kept going =', ticks > 20, '| primes', msg.primes, '| thread', msg.threadId);
} else {
  parentPort.postMessage({ primes: countPrimes(workerData.max), threadId });
}
```

```text
$ node workers/basic.mjs
on the main thread : timer ticks while computing = 0
in a worker        : ticks kept going = true | primes 539777 | thread 1
```

Line by line:

- The same file is used for both roles. `isMainThread` tells which one this is.
- `new Worker(new URL(import.meta.url))` starts a thread that runs this file.
- `workerData` is a **copy** of the data given by the parent.
- `parentPort.postMessage` sends the result. `once(worker, 'message')` awaits it, and rejects on `error`.
- On the main thread, the 10 ms timer never fired during the computation. With the worker, it kept going.

### Passing data: copy, transfer, share

```js
// file: workers/copy-transfer-share.mjs
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
const echo = new Worker(`const { parentPort } = require('node:worker_threads');
parentPort.on('message', (m) => { if (m.shared) Atomics.add(new Int32Array(m.shared), 0, 1);
  parentPort.postMessage('got it'); });`, { eval: true });
const send = async (msg, transfer) => {
  const t = performance.now();
  echo.postMessage(msg, transfer);
  const ms = performance.now() - t;
  await once(echo, 'message');
  return ms.toFixed(1) + ' ms';
};
await send('warm up');
const a = new ArrayBuffer(200 * 2 ** 20);
console.log('copy 200 MB    : postMessage took', await send(a), '| still usable:', a.byteLength > 0);
console.log('transfer 200 MB: postMessage took', await send(a, [a]), '| still usable:', a.byteLength > 0);

const shared = new SharedArrayBuffer(4);
await send({ shared }); await send({ shared });
console.log('shared counter :', Atomics.load(new Int32Array(shared), 0));
await echo.terminate();
```

```text
$ node workers/copy-transfer-share.mjs
copy 200 MB    : postMessage took 166.6 ms | still usable: true
transfer 200 MB: postMessage took 0.0 ms | still usable: false
shared counter : 2
```

```text
┌─────────────────────┬─────────────┬────────────────┬───────────────┐
│ Way                 │ Cost        │ Afterwards     │ Use for       │
╞═════════════════════╪═════════════╪════════════════╪═══════════════╡
│ Copy (default)      │ Grows with  │ Both have      │ Small         │
│                     │ size,       │ their own      │ messages      │
│                     │ blocks the  │                │               │
│                     │ sender      │                │               │
├─────────────────────┼─────────────┼────────────────┼───────────────┤
│ Transfer            │ Almost      │ Sender loses   │ Large         │
│                     │ nothing     │ it             │ ArrayBuffers  │
├─────────────────────┼─────────────┼────────────────┼───────────────┤
│ Share               │ None        │ Both see the   │ Counters,     │
│ (SharedArrayBuffer) │             │ same bytes     │ large numeric │
│                     │             │                │ data          │
└─────────────────────┴─────────────┴────────────────┴───────────────┘
```

Copying uses the **structured clone** algorithm: `Map`, `Date` and typed arrays work. Functions throw `DataCloneError`.
Class instances arrive as plain objects **without their methods**, and a `Buffer` arrives as a `Uint8Array`.

Notice the trap: copying 200 MB blocked the main thread for 167 ms. If copying costs as much as the work, a worker does not help.

### Shared memory brings back races

```js
// file: workers/race.mjs
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import { once } from 'node:events';
if (isMainThread) {
  for (const mode of ['plain', 'atomic']) {
    const counter = new Int32Array(new SharedArrayBuffer(4));
    await Promise.all([1, 2].map(() =>
      once(new Worker(new URL(import.meta.url), { workerData: { counter, mode } }), 'exit')));
    console.log(mode.padEnd(6), 'expected 10000000, correct:', counter[0] === 10_000_000);
  }
} else {
  const { counter, mode } = workerData;
  for (let i = 0; i < 5_000_000; i++) {
    if (mode === 'plain') counter[0]++;        // read, add, write: three steps
    else Atomics.add(counter, 0, 1);           // one indivisible step
  }
}
```

```text
$ node workers/race.mjs
plain  expected 10000000, correct: false
atomic expected 10000000, correct: true
```

`counter[0]++` is read, add, write. Two threads interleave those steps, and updates are lost. `Atomics.add` does it as one
indivisible step. This is **true parallelism**, unlike the race across `await` in
[chapter 2](02-JavaScript-for-NodeJS.md#27-asyncawait): here it can happen **in the middle of a line**.

### Real-world usage: a worker pool

Create workers once and reuse them. In production use [Piscina](https://github.com/piscinajs/piscina), a maintained
library. Building one shows what has to be handled:

```js
// file: workers/pool.mjs
import { Worker } from 'node:worker_threads';

export class WorkerPool {
  #file; #maxQueue; #idle = []; #queue = []; #workers = new Set(); #closed = null;

  constructor(file, { size, maxQueue = 1000 }) {
    this.#file = file;
    this.#maxQueue = maxQueue;
    for (let i = 0; i < size; i++) this.#add();
  }

  run(data) {
    return new Promise((resolve, reject) => {
      if (this.#closed) return reject(this.#closed);
      if (this.#idle.length === 0 && this.#queue.length >= this.#maxQueue) {
        return reject(Object.assign(new Error('pool queue is full'), { code: 'POOL_BUSY' }));
      }
      this.#queue.push({ data, resolve, reject });
      this.#next();
    });
  }

  #add() {
    const worker = new Worker(this.#file);
    let task = null, ready = false, lastError = null;
    const slot = {
      start(next) {
        task = next;
        worker.postMessage(next.data);                 // throws if data cannot be cloned
      },
      release() { task = null; },
    };
    const free = () => { this.#idle.push(slot); this.#next(); };

    worker.on('message', (msg) => {
      if (msg === 'ready') { ready = true; return free(); }
      const done = task;
      task = null;
      if ('error' in msg) done.reject(new Error(msg.error));
      else done.resolve(msg.result);
      free();
    });
    worker.on('error', (err) => { lastError = err; });  // uncaught error; 'exit' follows
    worker.on('exit', (code) => {
      this.#workers.delete(worker);
      this.#idle = this.#idle.filter((s) => s !== slot);
      const err = lastError ?? new Error(`worker exited with code ${code}`);
      task?.reject(this.#closed ?? err);
      if (this.#closed) return;
      if (!ready) this.#shutDown(err);                  // cannot even start: do not retry forever
      else this.#add();                                 // replace it
    });
    this.#workers.add(worker);
  }

  #next() {
    while (this.#queue.length > 0 && this.#idle.length > 0) {
      const slot = this.#idle.pop();
      const task = this.#queue.shift();
      try { slot.start(task); } catch (err) {
        slot.release();
        this.#idle.push(slot);
        task.reject(err);
      }
    }
  }

  #shutDown(reason) {
    this.#closed ??= reason;
    for (const { reject } of this.#queue.splice(0)) reject(this.#closed);
    return Promise.all([...this.#workers].map((w) => w.terminate()));
  }

  close() { return this.#shutDown(new Error('pool is closed')); }
}
```

The worker's side:

```js
// file: workers/task-worker.mjs
import { parentPort } from 'node:worker_threads';
const tasks = {
  primes(max) {
    let n = 0;
    outer: for (let i = 2; i <= max; i++) {
      for (let j = 2; j * j <= i; j++) if (i % j === 0) continue outer;
      n++;
    }
    return n;
  },
  failSilently() { throw new Error(''); },
  fail() { throw new Error('task failed'); },
  crash() { process.exit(7); },
  uncaught() { setTimeout(() => { throw new Error('escaped'); }, 1); return new Promise(() => {}); },
};
parentPort.on('message', async ({ name, arg }) => {
  try { parentPort.postMessage({ result: await tasks[name](arg) }); }
  catch (e) { parentPort.postMessage({ error: e.message }); }
});
parentPort.postMessage('ready');
```

Line by line, the decisions that matter:

- **One task at a time per worker.** More would only wait in the worker's own message queue, where nobody can see or limit it.
- **`maxQueue`.** When full, `run` rejects **immediately** with `POOL_BUSY`, and the API can answer 503. An unbounded queue
  turns overload into memory exhaustion.
- **`'ready'`.** Tasks go only to workers that finished loading. If a worker exits before that, the file is broken, and
  the pool fails. **The first version had no such check, and would have restarted a broken worker forever.**
- **`'error' in msg`**, not `if (msg.error)`. An error with an empty message is falsy, so the first version reported it as **success**.
- **`exit` rejects the current task**, and starts a replacement. Without it, a crash leaves the caller waiting forever.
- **`postMessage` can throw** if data cannot be cloned. The worker is still healthy, so it goes back to the idle list.
- Still missing compared to Piscina: task timeouts, cancellation, and stopping idle workers.

The tests ([pool.test.mjs](examples/03-internals/workers/pool.test.mjs)) cover each of these. Removing any one of nine
safeguards makes a test fail.

### Choosing the size

[workers/use-pool.mjs](examples/03-internals/workers/use-pool.mjs) runs 16 identical CPU-heavy tasks:

```text
$ node workers/use-pool.mjs
cores available: 12
1 worker(s): 16 tasks in 11008 ms
2 worker(s): 16 tasks in 4661 ms
4 worker(s): 16 tasks in 2336 ms
8 worker(s): 16 tasks in 1813 ms
```

Scaling is nearly linear at first. From 4 to 8 it improves much less, though the machine reports 12 cores: "cores" often
include hyper-threads, which share execution units. Start with `os.availableParallelism() - 1`, leave a core for the
main thread, and **measure**. It can report more than a container is really allowed to use, so compare with its CPU limit.

### Limits of isolation

A worker is **not** a security or safety boundary:

- `process.exit()` inside a worker ends only that worker. Verified: exit code 5, and the main thread continued.
- `worker.terminate()` stops it at any point, even in an infinite loop.
- An uncaught error emits `error` on the Worker. **If nobody listens, it becomes an uncaught error in the parent.**
- A crash in native code, or running out of memory, can end the **whole process**. In our test, a worker limited with
  `resourceLimits: { maxOldGenerationSizeMb: 32 }` that allocated in a tight loop took down the process, on Node 24 and on
  26. Do not rely on `resourceLimits` as protection. For untrusted or crash-prone work use a separate process or
  container.

---

## 3.8 Cluster, and worker threads vs cluster

### Introduction

**`cluster`** starts several **processes** of your server that share one port. The **primary** process manages them, and the
**workers** handle requests. (A cluster "worker" is a process, not a thread.)

### Why it matters

One Node process runs your JavaScript on one core. To use the others for requests, run more processes.

### How it works

```mermaid
flowchart LR
    c["Clients"] --> p["Primary process<br/>owns the port"]
    p -->|"connection 1"| w1["Worker process 1"]
    p -->|"connection 2"| w2["Worker process 2"]
    p -->|"connection 3"| w3["Worker process 3"]
    p -.->|"restart when one exits"| w2
```

By default (except on Windows), the primary accepts connections and gives them to workers in **round-robin**. It
distributes **connections**, not requests: all the requests on a kept-alive connection go to the same process.

```js
// file: cluster/server.mjs
import cluster from 'node:cluster';
import http from 'node:http';
import { pbkdf2Sync } from 'node:crypto';
const size = Number(process.argv[2] ?? 4);

if (cluster.isPrimary) {
  let ready = 0, stopping = false;
  for (let i = 0; i < size; i++) cluster.fork({ PORT: 0 });
  cluster.on('listening', (_w, addr) => { if (++ready === size) run(addr.port); });
  cluster.on('exit', (w, code) => {
    if (stopping) return;
    console.log(`worker died (code ${code}), starting another`);
    cluster.fork();
  });
  async function run(port) {
    const url = `http://localhost:${port}`;
    const t = performance.now();
    const pids = await Promise.all(Array.from({ length: 24 }, () =>
      fetch(url, { headers: { connection: 'close' } }).then((r) => r.text())));
    console.log(`${size} process(es): 24 requests in ${Math.round(performance.now() - t)} ms, served by ${new Set(pids).size} pid(s)`);
    if (process.argv[3] === 'crash') {
      const again = new Promise((r) => cluster.on('listening', r));
      await fetch(url + '/crash').catch(() => console.log('client saw a failed request'));
      await again;
      console.log('next request:', (await fetch(url)).status);
    }
    stopping = true;
    for (const w of Object.values(cluster.workers)) w.kill();
  }
} else {
  http.createServer((req, res) => {
    if (req.url === '/crash') process.exit(1);
    pbkdf2Sync('pw', 'salt', 100_000, 64, 'sha512');      // stands for CPU-heavy rendering
    res.end(String(process.pid));
  }).listen(0);
}
```

```text
$ node cluster/server.mjs 1
1 process(es): 24 requests in 1116 ms, served by 1 pid(s)

$ node cluster/server.mjs 2
2 process(es): 24 requests in 595 ms, served by 2 pid(s)

$ node cluster/server.mjs 4
4 process(es): 24 requests in 418 ms, served by 4 pid(s)

$ node cluster/server.mjs 8
8 process(es): 24 requests in 331 ms, served by 8 pid(s)
```

- `cluster.fork()` runs the same file again. In the child, `cluster.isPrimary` is false.
- The worker calls `listen` normally. Node asks the primary for the shared port.
- `connection: close` makes every request a new connection, so that they spread.

If a worker crashes, others continue, and the primary starts a new one:

```text
$ node cluster/server.mjs 2 crash
2 process(es): 24 requests in 607 ms, served by 2 pid(s)
client saw a failed request
worker died (code 1), starting another
next request: 200
```

The request in progress was lost. Add a **restart limit or delay** in real code, or a crash at startup becomes a loop.

### Nothing in memory is shared

```js
// file: cluster/state.mjs
import cluster from 'node:cluster';
import http from 'node:http';
if (cluster.isPrimary) {
  let ready = 0;
  for (let i = 0; i < 4; i++) cluster.fork();
  cluster.on('listening', async (_w, { port }) => {
    if (++ready < 4) return;
    const seen = [];
    for (let i = 0; i < 8; i++) {
      seen.push(await (await fetch(`http://localhost:${port}`, { headers: { connection: 'close' } })).text());
    }
    console.log('counter values returned:', seen.join(' '));
    process.exit(0);
  });
} else {
  let hits = 0;                                          // one per process
  http.createServer((_q, res) => res.end(String(++hits))).listen(0);
}
```

```text
$ node cluster/state.mjs
counter values returned: 1 1 1 1 2 2 2 2
```

Eight requests, and the counter reached only 2, because there are four counters. In-memory sessions, rate limits, caches and
WebSocket lists all break in the same way. Move shared state to Redis or a database (chapters 6 and 8).

### Comparison: worker threads vs cluster vs child process

```text
┌───────────────┬───────────────────┬────────────────┬───────────────┐
│ Aspect        │ Worker threads    │ Cluster        │ Child process │
╞═══════════════╪═══════════════════╪════════════════╪═══════════════╡
│ Unit          │ Thread            │ Process        │ Process       │
├───────────────┼───────────────────┼────────────────┼───────────────┤
│ Goal          │ CPU-heavy JS      │ More request   │ Run another   │
│               │                   │ capacity       │ program       │
├───────────────┼───────────────────┼────────────────┼───────────────┤
│ Memory        │ Shared process,   │ Fully separate │ Fully         │
│               │ own heap          │                │ separate      │
├───────────────┼───────────────────┼────────────────┼───────────────┤
│ Shares a port │ Not by itself     │ Yes            │ No            │
├───────────────┼───────────────────┼────────────────┼───────────────┤
│ Shared memory │ Yes               │ No             │ No            │
├───────────────┼───────────────────┼────────────────┼───────────────┤
│ Isolation     │ Weak              │ Strong         │ Strong        │
├───────────────┼───────────────────┼────────────────┼───────────────┤
│ Typical count │ About the cores   │ About the      │ As needed     │
│               │                   │ cores          │               │
└───────────────┴───────────────────┴────────────────┴───────────────┘
```

**They solve different problems.** Cluster lets you serve more requests, but a single slow request is just as slow. Worker
threads keep the loop free during CPU work in a request.

### Real-world usage: do you need cluster?

```text
┌─────────────────────┬──────────────────────────────────────────────┐
│ Deployment          │ Recommendation                               │
╞═════════════════════╪══════════════════════════════════════════════╡
│ Kubernetes, ECS,    │ One process per container; scale containers  │
│ Cloud Run           │                                              │
├─────────────────────┼──────────────────────────────────────────────┤
│ One VM              │ systemd with several instances, PM2, or      │
│                     │ cluster                                      │
├─────────────────────┼──────────────────────────────────────────────┤
│ Serverless          │ No: the platform scales                      │
└─────────────────────┴──────────────────────────────────────────────┘
```

In containers, one process each is simpler: the orchestrator sees the health, memory and restarts of each one. Newer versions also
have `server.listen({ port, reusePort: true })`, with which the **kernel** distributes connections between listeners, on
supported systems. Verified on Linux on both versions, with two worker threads listening on one port.

---

## 3.9 Buffers

### Introduction

A **Buffer** is a fixed-length sequence of bytes. It is a subclass of `Uint8Array`, with methods for encodings. Its memory is
outside the V8 heap.

### Why it matters

Files, sockets, uploads and cryptography work in **bytes**. Text is bytes plus an **encoding**. Confusing them
corrupts data.

### How it works

```js
// file: buffers/basics.mjs
const b = Buffer.from('₹50', 'utf8');
console.log(b, '| characters', '₹50'.length, '| bytes', b.length);
console.log(b.toString('hex'), b.toString('base64'), b.toString('base64url'));

console.log('cut in the middle:', JSON.stringify(b.subarray(0, 2).toString()));
const decoder = new TextDecoder();
console.log('TextDecoder      :', JSON.stringify(decoder.decode(b.subarray(0, 2), { stream: true }) + decoder.decode(b.subarray(2))));

const view = b.subarray(3);                              // a view, not a copy
view[0] = '9'.charCodeAt(0);
console.log('changed via view :', b.toString());
console.log('emoji: length', '👍'.length, 'code points', [...'👍'].length, 'bytes', Buffer.byteLength('👍'));
```

```text
$ node buffers/basics.mjs
<Buffer e2 82 b9 35 30> | characters 3 | bytes 5
e282b93530 4oK5NTA= 4oK5NTA
cut in the middle: "�"
TextDecoder      : "₹50"
changed via view : ₹90
emoji: length 2 code points 1 bytes 4
```

Line by line:

- `₹` takes three bytes in UTF-8. **String length is not byte length.** For `Content-Length`, use `Buffer.byteLength`.
- Hex, base64 and base64url are ways to write bytes as text. base64url is safe in URLs and JWTs. None of them is
  encryption.
- Decoding a piece that ends in the middle of a character gives `�`, and the data is **lost**. Chunk boundaries are
  arbitrary, so `body += chunk` on raw chunks corrupts text occasionally, and only for non-English users.
- `TextDecoder` with `{ stream: true }` keeps incomplete bytes for the next call. For a request, collecting chunks and
  calling `Buffer.concat` before decoding also works.
- `subarray` is a **view** on the same memory. Changing it changes the original.
- `length` counts UTF-16 units, so an emoji is 2. Database column limits may count differently.

### alloc vs allocUnsafe

```js
// file: buffers/unsafe.mjs
// Fill a pool with "secrets", drop them, then look at new unsafe memory.
let leaked = false;
for (let round = 0; round < 200 && !leaked; round++) {
  let old = Array.from({ length: 200 }, () => Buffer.allocUnsafeSlow(4000).fill('s3cr3t-'));
  old = null;
  globalThis.gc?.();
  for (let i = 0; i < 200 && !leaked; i++) leaked = Buffer.allocUnsafeSlow(4000).includes('s3cr3t');
}
console.log('unsafe memory contained old data:', leaked);
console.log('Buffer.alloc is all zeros       :', Buffer.alloc(4000).every((x) => x === 0));
```

```text
$ node --expose-gc buffers/unsafe.mjs
unsafe memory contained old data: true
Buffer.alloc is all zeros       : true
```

`allocUnsafe` skips zeroing, so the buffer contains **whatever was in that memory before**: here, our old "secrets". If you send
it without overwriting every byte, you leak data. Use `Buffer.alloc` unless a profile says otherwise **and** you fill it
completely. The old `new Buffer(n)` is deprecated.

### Comparison

```text
┌───────────────────┬────────────────────────────┬───────────────────┐
│ Type              │ What it is                 │ Use               │
╞═══════════════════╪════════════════════════════╪═══════════════════╡
│ Buffer            │ Node's Uint8Array with     │ Node APIs         │
│                   │ extras                     │                   │
├───────────────────┼────────────────────────────┼───────────────────┤
│ Uint8Array        │ Standard bytes             │ Portable code     │
├───────────────────┼────────────────────────────┼───────────────────┤
│ ArrayBuffer       │ Raw memory, no access by   │ Transfer to       │
│                   │ itself                     │ workers           │
├───────────────────┼────────────────────────────┼───────────────────┤
│ SharedArrayBuffer │ Memory shared between      │ Worker threads    │
│                   │ threads                    │                   │
├───────────────────┼────────────────────────────┼───────────────────┤
│ Blob, File        │ Immutable bytes with a     │ fetch, FormData   │
│                   │ type                       │                   │
├───────────────────┼────────────────────────────┼───────────────────┤
│ string            │ UTF-16 text                │ Text only, never  │
│                   │                            │ binary data       │
└───────────────────┴────────────────────────────┴───────────────────┘
```

Compare secrets with `crypto.timingSafeEqual`, not `===` (chapter 6). Small buffers from `Buffer.from` come from a shared pool,
so `buf.buffer` may contain **other** data. Never send `buf.buffer` somewhere without its offset and length.

---

## 3.10 Streams

### Introduction

A **stream** handles data piece by piece, as it arrives, without holding all of it in memory.

```text
┌───────────┬───────────────────────┬────────────────────────────────┐
│ Kind      │ You can               │ Examples                       │
╞═══════════╪═══════════════════════╪════════════════════════════════╡
│ Readable  │ Read from it          │ fs.createReadStream, req,      │
│           │                       │ process.stdin                  │
├───────────┼───────────────────────┼────────────────────────────────┤
│ Writable  │ Write to it           │ fs.createWriteStream, res,     │
│           │                       │ process.stdout                 │
├───────────┼───────────────────────┼────────────────────────────────┤
│ Duplex    │ Both, independently   │ TCP socket                     │
├───────────┼───────────────────────┼────────────────────────────────┤
│ Transform │ Both: output is       │ gzip, cipher, CSV parser       │
│           │ computed from input   │                                │
└───────────┴───────────────────────┴────────────────────────────────┘
```

This section covers the concept. The complete API is in chapter 4.

### Why it matters

```js
// file: streams/memory.mjs
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, writeFile, rm, open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const mode = process.argv[2];
const src = path.join(tmpdir(), 'big.bin'), dst = path.join(tmpdir(), 'copy.bin');
const f = await open(src, 'w'); await f.truncate(400 * 2 ** 20); await f.close();

if (mode === 'readFile') await writeFile(dst, await readFile(src));
else await pipeline(createReadStream(src), createWriteStream(dst));
console.log(mode.padEnd(9), 'peak memory', Math.round(process.resourceUsage().maxRSS / 1024), 'MB');
await Promise.all([rm(src), rm(dst)]);
```

```text
$ node streams/memory.mjs readFile
readFile  peak memory 451 MB

$ node streams/memory.mjs stream
stream    peak memory 78 MB
```

Copying a 400 MB file took 451 MB of memory with `readFile`, and 78 MB with streams, mostly Node itself. Ten users downloading
at once multiplies the first number by ten. The second hardly changes. Streams also send the **first byte** sooner.

### How it works

```mermaid
flowchart LR
    src["Source<br/>disk or socket"] -->|"_read"| rb["Readable buffer<br/>up to highWaterMark"]
    rb -->|chunks| tw["Transform<br/>input buffer"]
    tw -->|"transform"| tr["Transform<br/>output buffer"]
    tr -->|chunks| wb["Writable buffer<br/>up to highWaterMark"]
    wb -->|"_write"| dst["Destination"]
```

- A readable pulls from its source until its internal buffer reaches the **high water mark**.
- A writable keeps chunks in a buffer while the destination is busy.
- **Flowing or paused:** a readable starts paused. Adding a `data` listener, `pipe` or `resume()` makes it flow.
  `for await` pulls one chunk at a time. **If nobody reads, nothing moves.** An unread response body keeps its connection busy.
- **Byte or object mode:** normally chunks are Buffers with arbitrary boundaries. In object mode, each chunk is one value,
  such as a row.

```text
┌────────┬──────────┬─────────────────────────────────┐
│ Event  │ Stream   │ Meaning                         │
╞════════╪══════════╪═════════════════════════════════╡
│ data   │ Readable │ A chunk                         │
├────────┼──────────┼─────────────────────────────────┤
│ end    │ Readable │ No more data                    │
├────────┼──────────┼─────────────────────────────────┤
│ finish │ Writable │ All data was handed over        │
├────────┼──────────┼─────────────────────────────────┤
│ drain  │ Writable │ You may write again             │
├────────┼──────────┼─────────────────────────────────┤
│ error  │ Both     │ Failed; crash if nobody listens │
├────────┼──────────┼─────────────────────────────────┤
│ close  │ Both     │ Resources are released          │
└────────┴──────────┴─────────────────────────────────┘
```

### Combine streams with pipeline, not pipe

```js
// file: streams/pipe-vs-pipeline.mjs
import { PassThrough, Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
const source = () => Readable.from((function* () { for (;;) yield 'row\n'; })());
const failing = () => new Transform({ transform(_c, _e, cb) { cb(new Error('bad row')); } });
const tick = () => new Promise((r) => setTimeout(r, 20));

const s1 = source(), t1 = failing(), d1 = new PassThrough();
t1.on('error', () => {});
s1.pipe(t1).pipe(d1);
await tick();
console.log('pipe()    : source destroyed', s1.destroyed, '| destination destroyed', d1.destroyed);

const s2 = source(), d2 = new PassThrough();
await pipeline(s2, failing(), d2).catch((e) => console.log('pipeline(): rejected with', e.message));
console.log('pipeline(): source destroyed', s2.destroyed, '| destination destroyed', d2.destroyed);
```

```text
$ node streams/pipe-vs-pipeline.mjs
pipe()    : source destroyed false | destination destroyed false
pipeline(): rejected with bad row
pipeline(): source destroyed true | destination destroyed true
```

When a middle stream fails, `pipe` leaves the source and destination **open**: leaked file descriptors, and clients that wait
forever. `pipeline` from `node:stream/promises` destroys all of them and rejects. **Use `pipeline` always.**

### Code example: importing a CSV of products

A supplier uploads a CSV that may be gigabytes. Parse it line by line, validate, and save in batches:

```js
// file: streams/csv-import.mjs
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// Splits text into lines. A chunk can end anywhere, even inside a character.
export const splitLines = () => {
  const decoder = new TextDecoder();
  let rest = '';
  return new Transform({
    readableObjectMode: true,
    transform(chunk, _enc, cb) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
      rest = lines.pop();                                // maybe incomplete: keep it
      for (const line of lines) this.push(line.replace(/\r$/, ''));
      cb();
    },
    flush(cb) {
      rest += decoder.decode();
      if (rest) this.push(rest.replace(/\r$/, ''));      // last line without a newline
      cb();
    },
  });
};
export const toProduct = () => {
  let line = 0;
  return new Transform({
    objectMode: true,
    transform(text, _enc, cb) {
      line++;
      if (line === 1 || text === '') return cb();        // header and blank lines
      const [name, price, ...extra] = text.split(',');
      if (!name || extra.length > 0 || !/^\d{1,9}(\.\d{1,2})?$/.test(price ?? '')) {
        return cb(new Error(`line ${line}: invalid product`));
      }
      cb(null, { name, priceInCents: Math.round(Number(price) * 100) });
    },
  });
};
export async function importProducts(source, saveBatch, batchSize = 2) {
  let saved = 0;
  await pipeline(source, splitLines(), toProduct(), async (rows) => {
    let batch = [];
    const flush = async () => { if (batch.length) { await saveBatch(batch); saved += batch.length; batch = []; } };
    for await (const row of rows) { batch.push(row); if (batch.length >= batchSize) await flush(); }
    await flush();
  });
  return saved;
}
if (import.meta.main) {
  const csv = Buffer.from('name,price\nKeyboard,49.99\nCafé mug,12.50\nMouse,19.99');
  const tinyChunks = Readable.from(Array.from(csv, (b) => Buffer.from([b])), { objectMode: false });
  console.log('saved', await importProducts(tinyChunks, async (b) => console.log('batch', b)));
  await importProducts(Readable.from(['name,price\nKeyboard,abc']), async () => {})
    .catch((e) => console.log('failed:', e.message));
}
```

```text
$ node streams/csv-import.mjs
batch [
  { name: 'Keyboard', priceInCents: 4999 },
  { name: 'Café mug', priceInCents: 1250 }
]
batch [ { name: 'Mouse', priceInCents: 1999 } ]
saved 3
failed: line 2: invalid product
```

Line by line:

- `splitLines` takes bytes and outputs lines. `readableObjectMode: true` makes **only the output** object mode.
- `rest` holds the last, perhaps incomplete, line. `lines.pop()` removes it from this batch.
- The demo sends the file **one byte per chunk**, the worst case: every line, and the é of "Café", is cut. The result is right.
- `flush` runs at the end of the input, for a last line without a newline.
- `this.push(value)` outputs; `cb()` says "ready for the next chunk"; `cb(err)` fails the whole pipeline.
- The price is checked with a strict pattern. `Number()` alone would accept `0x10`, `1e3` and negative values, as our first version
  did. `Math.round` is needed since `1.15 * 100` is `114.99999999999999`.
- The last step of `pipeline` can be an async function that consumes rows. While `saveBatch` is awaited, it reads no
  more rows, and the whole chain slows down to the speed of the database. That is backpressure, for free.

This parser does not support quoted fields (`"Mug, large",5`). For real CSV use the `csv-parse` package, with the same pipeline.
Earlier batches stay saved if a later line fails: import into a staging table or use a transaction (chapter 7).

### Real-world usage: streaming an export

```js
// file: streams/download.mjs
import http from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip, gunzipSync } from 'node:zlib';
let closed = false;
async function* rows() {
  try {
    yield 'id,total\n';
    for (let id = 1; id <= 200_000; id++) yield `${id},${id * 10}\n`;
  } finally { closed = true; }                           // release the database cursor here
}
const server = http.createServer(async (_req, res) => {
  res.writeHead(200, { 'content-type': 'text/csv', 'content-encoding': 'gzip' });
  try { await pipeline(Readable.from(rows()), createGzip(), res); }
  catch (e) { console.log('server:', e.code); }
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}`;

const text = await (await fetch(url)).text();
console.log('complete download:', text.split('\n').length - 2, 'rows, cursor released', closed);

closed = false;
http.get(url, (res) => res.once('data', () => res.destroy()));
await new Promise((r) => setTimeout(r, 300));
console.log('client left early: cursor released', closed);
server.close();
```

```text
$ node streams/download.mjs
complete download: 200000 rows, cursor released true
server: ERR_STREAM_PREMATURE_CLOSE
client left early: cursor released true
```

- An async generator is the simplest way to write a source. `Readable.from` makes it a stream.
- `createGzip` compresses on the fly.
- When the client disconnects, `pipeline` destroys every step, and the generator's `finally` runs. Here you would release
  the database cursor.
- `ERR_STREAM_PREMATURE_CLOSE` is **normal** for a client that left. Log it at debug level, without alerting.
- After headers are sent you cannot change the status to 500. If it fails halfway, the connection is cut, and the client can see that the
  download is incomplete.

### Helpers

Readable streams have array-like methods that work lazily, and can be async:

```js
await Readable.from([1, 2, 3, 4])
  .filter((n) => n % 2)
  .map(async (n) => n * 10, { concurrency: 2 })
  .toArray();                                        // [10, 30]
```

They are marked experimental in the documentation. `toArray` collects everything in memory, so only use it for small results.

### Comparison: Node streams vs Web Streams

```js
// file: streams/web.mjs
import { Readable } from 'node:stream';
const web = new Blob(['hello web streams']).stream();     // also what fetch() gives as body
console.log(web.constructor.name);
for await (const chunk of Readable.fromWeb(web)) console.log(chunk.toString());
console.log(Readable.toWeb(Readable.from(['x'])).constructor.name);
```

```text
$ node streams/web.mjs
ReadableStream
hello web streams
ReadableStream
```

```text
┌─────────────┬───────────────────────┬──────────────────────────────┐
│ Aspect      │ Node streams          │ Web Streams                  │
╞═════════════╪═══════════════════════╪══════════════════════════════╡
│ Module      │ node:stream           │ Global                       │
├─────────────┼───────────────────────┼──────────────────────────────┤
│ Used by     │ fs, http, zlib, most  │ fetch, Blob, browsers, edge  │
│             │ libraries             │ runtimes                     │
├─────────────┼───────────────────────┼──────────────────────────────┤
│ Combine     │ pipeline              │ pipeThrough, pipeTo          │
│ with        │                       │                              │
├─────────────┼───────────────────────┼──────────────────────────────┤
│ Convert     │ Readable.fromWeb      │ Readable.toWeb               │
├─────────────┼───────────────────────┼──────────────────────────────┤
│ Choose for  │ Server code           │ Code shared with browsers or │
│             │                       │ edge                         │
└─────────────┴───────────────────────┴──────────────────────────────┘
```

---

## 3.11 Backpressure

### Introduction

**Backpressure** is a slow consumer telling a fast producer to wait.

### Why it matters

A disk reads at 500 MB/s; a phone on a train downloads at 100 KB/s. Without backpressure, the difference accumulates in **your
memory**.

### How it works

```mermaid
sequenceDiagram
    participant P as Producer
    participant W as Writable (highWaterMark 256 KB)
    participant D as Slow destination
    P->>W: write(64 KB)
    W-->>P: true
    P->>W: write until the buffer is full
    W-->>P: false: please stop
    Note over P: waits
    W->>D: sends its buffer
    W-->>P: drain event
    P->>W: write again
```

1. `write(chunk)` always accepts the chunk. It returns `false` when the buffer has reached the high water mark.
2. The producer **should** stop then. Nothing forces it.
3. When the buffer is empty, the stream emits `drain`.

```js
// file: backpressure/ignore.mjs
import { Writable } from 'node:stream';
import { once } from 'node:events';
const mode = process.argv[2];
const slow = new Writable({                              // a slow disk or client
  highWaterMark: 256 * 1024,
  write(_chunk, _enc, cb) { setTimeout(cb, 1); },
});
let falseCount = 0, peak = 0;
for (let i = 0; i < 2000; i++) {
  const ok = slow.write(Buffer.alloc(64 * 1024, 1));
  peak = Math.max(peak, slow.writableLength);
  if (!ok) { falseCount++; if (mode === 'respect') await once(slow, 'drain'); }
}
slow.end();
await once(slow, 'finish');
console.log(mode.padEnd(8), '| write() returned false', falseCount, 'times | peak queued',
  (peak / 2 ** 20).toFixed(2), 'MB | peak RSS', Math.round(process.resourceUsage().maxRSS / 1024), 'MB');
```

```text
$ node backpressure/ignore.mjs ignore
ignore   | write() returned false 1997 times | peak queued 125.00 MB | peak RSS 178 MB

$ node backpressure/ignore.mjs respect
respect  | write() returned false 500 times | peak queued 0.25 MB | peak RSS 83 MB
```

The same 125 MB were written. Ignoring `false` queued **all** of it. Respecting it never queued more than 0.25 MB, the high
water mark. **`false` is advice, not an error**, which is why this bug is invisible in tests with small data.

The chain goes all the way: if the client reads slowly, the kernel's socket buffer fills, `res.write` returns false, the
pipeline stops reading from the file or database. TCP itself tells the sender to slow down.

### Default sizes

```js
// file: backpressure/defaults.mjs
import { createReadStream } from 'node:fs';
import { getDefaultHighWaterMark } from 'node:stream';
console.log('byte streams  :', getDefaultHighWaterMark(false));
console.log('object streams:', getDefaultHighWaterMark(true));
console.log('fs read stream:', createReadStream(import.meta.filename).readableHighWaterMark);
console.log('process.stdout:', process.stdout.writableHighWaterMark);
```

```text
$ node backpressure/defaults.mjs
byte streams  : 65536
object streams: 16
fs read stream: 65536
process.stdout: 65536
```

64 KiB for bytes and **16 objects** in object mode, whatever their size. The high water mark is a threshold, not a hard limit. It is
**per stream**: 10,000 connections with a full 64 KiB buffer is over 600 MB.

### Real-world usage: where it appears outside streams

```text
┌────────────────┬─────────────────────┬─────────────────────────────┐
│ Place          │ Signal              │ Response                    │
╞════════════════╪═════════════════════╪═════════════════════════════╡
│ stream.write   │ Returns false       │ Wait for drain, or use      │
│                │                     │ pipeline                    │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Worker pool    │ Queue full          │ Reject with 503             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Message queue  │ Prefetch or         │ Do not take more jobs       │
│ consumer       │ concurrency limit   │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ Database pool  │ Requests waiting    │ Limit concurrency, time out │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ WebSocket      │ bufferedAmount      │ Drop messages or disconnect │
│                │ grows               │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ HTTP API       │ 429 or 503          │ Client retries later        │
└────────────────┴─────────────────────┴─────────────────────────────┘
```

The principle is the same everywhere: **every queue needs a limit and a decision about what happens at the limit**: wait, reject, or drop.

### Best practices

- Use `pipeline` or `for await`. Both handle it for you.
- If you call `write` in a loop, check the result and `await once(stream, 'drain')`. Also pass a `signal`, or check that the stream is not destroyed: if
  it closes, `drain` never comes.
- EventEmitters have **no** backpressure. `emit` does not wait for async listeners.
- `readable.on('data', async ...)` has none either: it starts the handler for every chunk, all at once.

---

## 3.12 How Node.js handles concurrency

### Introduction

This section joins the pieces into one answer: **how does a "single-threaded" runtime do many things at once?**

### How it works: four mechanisms

```js
// file: concurrency/layers.mjs
import { pbkdf2 } from 'node:crypto';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { availableParallelism } from 'node:os';
import { WorkerPool } from '../workers/pool.mjs';
const time = async (label, n, fn) => {
  const one = await run(1, fn), many = await run(n, fn);
  console.log(label.padEnd(26), `1 task ${one} ms | ${n} tasks ${many} ms | ${(many / one).toFixed(1)}x`);
};
const run = async (n, fn) => {
  const t = performance.now();
  await Promise.all(Array.from({ length: n }, fn));
  return Math.round(performance.now() - t);
};
const hash = promisify(pbkdf2);
const pool = new WorkerPool(new URL('../workers/task-worker.mjs', import.meta.url), { size: 8 });
await Promise.all(Array.from({ length: 8 }, () => pool.run({ name: 'primes', arg: 1e5 })));
function primes(max) {
  let n = 0;
  outer: for (let i = 2; i <= max; i++) {
    for (let j = 2; j * j <= i; j++) if (i % j === 0) continue outer;
    n++;
  }
  return n;
}
primes(1e5);
await time('waiting (timer, network)', 8, () => sleep(200));
await time('thread pool (4 threads)', 8, () => hash('pw', 'salt', 300_000, 64, 'sha512'));
await time('8 worker threads', 8, () => pool.run({ name: 'primes', arg: 1_500_000 }));
await time('main thread', 8, async () => primes(1_500_000));
await pool.close();
console.log('cores:', availableParallelism());
```

```text
$ node concurrency/layers.mjs
waiting (timer, network)   1 task 201 ms | 8 tasks 201 ms | 1.0x
thread pool (4 threads)    1 task 144 ms | 8 tasks 364 ms | 2.5x
8 worker threads           1 task 696 ms | 8 tasks 1022 ms | 1.5x
main thread                1 task 614 ms | 8 tasks 4649 ms | 7.6x
cores: 12
```

Read the last column: how much longer do 8 tasks take than one?

- **Waiting: 1.0x.** Pure concurrency. Waits overlap completely.
- **Thread pool: about 2x.** Eight jobs on four threads need two rounds.
- **Workers: 1.5x.** Real parallelism. Not perfectly 1.0x, as cores share resources.
- **Main thread: 7.6x.** No concurrency for CPU work. `Promise.all` did not help at all.

### Concurrency vs parallelism

```text
┌──────────────┬────────────────────────┬────────────────────────────┐
│ Aspect       │ Concurrency            │ Parallelism                │
╞══════════════╪════════════════════════╪════════════════════════════╡
│ Meaning      │ Many tasks in progress │ Many tasks executing at    │
│              │                        │ the same instant           │
├──────────────┼────────────────────────┼────────────────────────────┤
│ Analogy      │ One cook, five pots    │ Five cooks                 │
├──────────────┼────────────────────────┼────────────────────────────┤
│ Needs        │ No                     │ Yes                        │
│ several      │                        │                            │
│ cores        │                        │                            │
├──────────────┼────────────────────────┼────────────────────────────┤
│ In Node      │ Event loop,            │ Thread pool, workers,      │
│              │ async/await            │ processes                  │
├──────────────┼────────────────────────┼────────────────────────────┤
│ Helps with   │ Waiting                │ Computing                  │
├──────────────┼────────────────────────┼────────────────────────────┤
│ Danger       │ State changes across   │ Data races on shared       │
│              │ await                  │ memory                     │
└──────────────┴────────────────────────┴────────────────────────────┘
```

### Choosing: a decision guide

```mermaid
flowchart TD
    a["Work to do"] --> b{"Mostly waiting?"}
    b -->|yes| c["async/await, bounded concurrency"]
    b -->|no| d{"Is there an async native API?<br/>crypto, zlib, sharp"}
    d -->|yes| e["Use it: runs on native threads.<br/>Limit concurrency"]
    d -->|no| f{"Must the user wait for the result?"}
    f -->|no| g["Queue and background worker, ch 8"]
    f -->|yes| h{"How long?"}
    h -->|"a few ms"| i["Main thread"]
    h -->|"tens of ms or more"| j["Worker thread pool"]
    c --> k{"Main thread near 100%<br/>from many small requests?"}
    i --> k
    k -->|yes| l["More processes or containers"]
```

### Real-world usage: one checkout request

```text
┌─────────────────────────────┬───────────────────────┬──────────────┐
│ Step                        │ Runs on               │ Blocks       │
│                             │                       │ others?      │
╞═════════════════════════════╪═══════════════════════╪══════════════╡
│ Accept, parse headers       │ Main thread           │ Microseconds │
├─────────────────────────────┼───────────────────────┼──────────────┤
│ JSON.parse the body         │ Main thread           │ Yes: limit   │
│                             │                       │ its size     │
├─────────────────────────────┼───────────────────────┼──────────────┤
│ Verify a JWT (sync HMAC)    │ Main thread           │ Microseconds │
├─────────────────────────────┼───────────────────────┼──────────────┤
│ Check the password (argon2, │ Thread pool           │ Pool only    │
│ bcrypt async)               │                       │              │
├─────────────────────────────┼───────────────────────┼──────────────┤
│ Database queries            │ Kernel waits;         │ No           │
│                             │ database works        │              │
├─────────────────────────────┼───────────────────────┼──────────────┤
│ Calculate totals            │ Main thread           │ Microseconds │
├─────────────────────────────┼───────────────────────┼──────────────┤
│ Call the payment API        │ dns.lookup on pool,   │ No           │
│                             │ then kernel           │              │
├─────────────────────────────┼───────────────────────┼──────────────┤
│ Generate the PDF invoice    │ Queue, another        │ No           │
│                             │ process               │              │
├─────────────────────────────┼───────────────────────┼──────────────┤
│ Write the response          │ Main thread, kernel   │ No           │
└─────────────────────────────┴───────────────────────┴──────────────┘
```

---

## Best practices

1. **Know which thread does the work** before optimizing.
2. **Measure loop delay (p99, max) and utilization** in production.
3. **Set timeouts** on the server, and pass abort signals to what handlers wait for.
4. **Set `keepAliveTimeout` above the load balancer's idle timeout**, and reuse agents.
5. **Use a worker pool** with a bounded queue. Never a worker per request.
6. **Transfer large buffers** instead of copying.
7. **`execFile` or `spawn` with an argument list**, a timeout, and no shell.
8. **Use `pipeline`** for streams. Assume chunks end anywhere.
9. **Decode bytes as a stream**, or after `Buffer.concat`.
10. **Give every queue a limit** and decide what happens there.
11. **Keep processes stateless**, so that you can run more than one.
12. **One process per container**, and scale containers.

---

## Common mistakes

```text
┌────────────────────────────────┬──────────────────┬────────────────┐
│ Mistake                        │ Result           │ Fix            │
╞════════════════════════════════╪══════════════════╪════════════════╡
│ Worker threads for database    │ No gain, more    │ async/await    │
│ calls                          │ memory           │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Starting a worker or process   │ Slow, memory     │ Pool           │
│ per request                    │ exhausted        │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Promise.all to speed up CPU    │ No gain          │ Workers        │
│ work                           │                  │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Sending large objects to a     │ Copying blocks   │ Transfer, or   │
│ worker                         │ the main thread  │ send an id     │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Trusting resourceLimits or     │ Process crash    │ Separate       │
│ workers as isolation           │                  │ process        │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Session or rate limit in       │ Wrong results    │ Redis          │
│ memory, with cluster           │                  │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ exec with user input           │ Command          │ execFile       │
│                                │ injection        │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Listening to exit and not      │ Missing output   │ close          │
│ close                          │                  │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ pipe without error handling    │ Leaked           │ pipeline       │
│                                │ descriptors      │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Ignoring write() === false     │ Memory grows     │ drain or       │
│                                │                  │ pipeline       │
├────────────────────────────────┼──────────────────┼────────────────┤
│ body += chunk on Buffers       │ Corrupt          │ Buffer.concat, │
│                                │ characters       │ TextDecoder    │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Assuming one chunk is one line │ Broken parsing   │ Keep the rest  │
├────────────────────────────────┼──────────────────┼────────────────┤
│ allocUnsafe for data that is   │ Leaked memory    │ Buffer.alloc   │
│ sent                           │ contents         │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Nested repetition in a regex   │ ReDoS            │ Unambiguous    │
│                                │                  │ pattern,       │
│                                │                  │ length limit   │
├────────────────────────────────┼──────────────────┼────────────────┤
│ Looking at average loop delay  │ Problem is       │ p99 and max    │
│                                │ hidden           │                │
├────────────────────────────────┼──────────────────┼────────────────┤
│ keepAliveTimeout below the     │ Random 502       │ Raise it       │
│ balancer's                     │ errors           │                │
└────────────────────────────────┴──────────────────┴────────────────┘
```

---

## Key takeaways

- Your handler runs after the **headers**. The body arrives later, as a stream.
- Loop order in current libuv: **pending, idle/prepare, poll, check, close, timers**. nextTick and microtasks run **between**
  callbacks.
- **Poll** is the only phase that sleeps, and the kernel can watch thousands of sockets for one thread.
- The **thread pool** runs native code. **Worker threads** run your JavaScript. **Cluster** runs more processes.
- Wall time, CPU time and loop utilization together tell you what kind of work you have.
- Workers **copy** messages by default. Transfer is free, and sharing needs Atomics.
- A worker is not a safety boundary. A **process** is.
- A Buffer is **bytes**. Text needs an encoding, and chunks end anywhere.
- Streams keep memory **constant**. `pipeline` handles errors, cleanup and backpressure.
- Concurrency is about **waiting**, parallelism is about **computing**.

---

## Practical exercises

**1. Which mechanism?** Choose for each: async/await, native async API, worker pool, child process, queue, more processes.
(a) Resize an uploaded image while the user waits. (b) Run `pg_dump` nightly. (c) Call three services for one page.
(d) Compute a pricing simulation in JavaScript, 400 ms, user waits. (e) Email 50,000 customers. (f) SSR uses 100% of one core.

<details>
<summary>Solution</summary>

(a) `sharp`, a native async API, with limited concurrency. (b) Child process, with streamed output. (c) async/await with
`Promise.all` and timeouts. (d) Worker pool. (e) Queue. (f) More processes, and caching.

</details>

**2. Read the numbers.** A service has p50 latency 12 ms and p99 900 ms. CPU is at 25% of one core. Loop delay is p50 10 ms
(resolution 10 ms) and max 880 ms. What is likely?

<details>
<summary>Solution</summary>

Something occasionally blocks the main thread for almost 900 ms: a large JSON, a sync call, a bad regex. Average CPU is low
because it is rare, and the median hides it. Take a CPU profile and look for long synchronous tasks (chapter 9). A slow
database would raise latency **without** raising loop delay.

</details>

**3. Limit a stream.** Write a Transform that fails with code `LIMIT` when more than `max` bytes pass through it.

<details>
<summary>Solution</summary>

```js
import { Transform } from 'node:stream';

const limitBytes = (max) => {
  let bytes = 0;
  return new Transform({
    transform(chunk, _enc, cb) {
      bytes += chunk.length;
      if (bytes > max) return cb(Object.assign(new Error('too large'), { code: 'LIMIT' }));
      cb(null, chunk);
    },
  });
};

await pipeline(req, limitBytes(5 * 2 ** 20), createWriteStream(tempFile));
```

The state is created **inside** the factory, so each upload has its own counter. Remove the partial file in a `catch`. Remember
the lesson of [section 1.10](01-NodeJS-Fundamentals.md#110-project-structure): `pipeline` destroys `req` on failure. Send the 413 with
`connection: close`, or drain the request.

</details>

**4. Hash a large file** with SHA-256, using constant memory.

<details>
<summary>Solution</summary>

```js
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

const hash = createHash('sha256');
await pipeline(createReadStream(file), hash);
console.log(hash.digest('hex'));
```

A hash is itself a stream. Note that hashing runs on the main thread, in small pieces between reads.

</details>

**5. Find the bugs.**

```js
app.get('/report', (req, res) => {
  const stream = fs.createReadStream(reportPath);
  stream.on('data', async (chunk) => {
    const text = chunk.toString();
    for (const line of text.split('\n')) await saveLine(line);
  });
  stream.on('end', () => res.end('done'));
});
```

<details>
<summary>Solution</summary>

1. `on('data', async)` has no backpressure: handlers for all the chunks overlap.
2. `end` fires before the awaited saves finish, so "done" is sent too early.
3. Chunks are cut in the middle of lines and of characters.
4. There is no `error` listener: a missing file crashes the process.
5. A rejection from `saveLine` is an unhandled rejection.

Use `pipeline(createReadStream(path), splitLines(), async (lines) => { for await (const l of lines) await saveLine(l); })`
inside `try/catch`.

</details>

**6. Add a task timeout** to `WorkerPool`: `run(data, { timeoutMs })`. Why must the worker be terminated and not only the promise rejected?

<details>
<summary>Hint</summary>

Rejecting stops the waiting, not the work: the worker remains busy, perhaps forever. Start a timer in `slot.start`, clear it when the
task ends, and on timeout set a `lastError` and call `worker.terminate()`. The existing `exit` handler then rejects the task and
starts a replacement. Test with an infinite loop as the task.

</details>

**7. Experiment.** In `backpressure/ignore.mjs`, change the chunk size to 1 MB with the same high water mark. Predict how
often `respect` sees `false`, and its peak queue, then run it.

<details>
<summary>Solution</summary>

Each chunk is larger than the mark, so **every** write returns false, and the peak is one chunk: 1 MB, above the mark. `write` always
accepts the chunk. The mark is a threshold, not a limit.

</details>

---

## Related files

- Previous: [02-JavaScript-for-NodeJS.md](02-JavaScript-for-NodeJS.md)
- [00-README.md](00-README.md): roadmap
- [examples/03-internals/](examples/03-internals/): all code; `sh run-all.sh` runs it
- Next: [04-Core-Modules.md](04-Core-Modules.md): fs, path, http, events, stream, buffer, crypto, os, process, util, timers, zlib

## Sources

- [libuv 1.52.1: uv_run source](https://github.com/libuv/libuv/blob/v1.52.1/src/unix/core.c)
- [libuv design overview](https://docs.libuv.org/en/v1.x/design.html)
- [Node.js 26: Stream](https://nodejs.org/docs/latest-v26.x/api/stream.html)
- [Node.js 26: Worker threads](https://nodejs.org/docs/latest-v26.x/api/worker_threads.html)
- [Node.js 26: Child process](https://nodejs.org/docs/latest-v26.x/api/child_process.html)
- [Node.js 26: Cluster](https://nodejs.org/docs/latest-v26.x/api/cluster.html)
- [Node.js 26: Performance hooks](https://nodejs.org/docs/latest-v26.x/api/perf_hooks.html)
- [Node.js: Do not block the event loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop)
