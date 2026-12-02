# Chapter 9 — Performance and Scalability

> **Goal:** find out why a Node.js service is slow or growing in memory, fix it with evidence, and run it at scale: load
> balancing, load shedding, health checks, graceful shutdown, structured logs and metrics.
>
> **Prerequisites:** [Chapter 3](03-NodeJS-Internals.md) (event loop, thread pool, cluster) and
> [chapter 8](08-Advanced-Backend-Concepts.md) (caching, queues). Connection pools are covered in
> [section 7.7](07-Database-Integration.md#77-connection-pooling).
>
> **Code:** [examples/09-performance/](examples/09-performance/), with pino 10.4.0, pino-http 11.0.0, prom-client 15.1.3 and
> autocannon 9.0.0 pinned. `sh run-all.sh` runs 6 demos and 16 tests; [lb/](examples/09-performance/lb/) runs two instances behind
> nginx. Load-test numbers are from one 12-core machine with the load generator on the same host: compare the **ratios**, not the
> absolute numbers.

---

## Table of contents

- [9.1 Performance optimization: measure first](#91-performance-optimization-measure-first)
- [9.2 Event loop blocking](#92-event-loop-blocking)
- [9.3 CPU profiling](#93-cpu-profiling)
- [9.4 Memory leaks and heap snapshots](#94-memory-leaks-and-heap-snapshots)
- [9.5 Horizontal vs vertical scaling](#95-horizontal-vs-vertical-scaling)
- [9.6 Load balancing](#96-load-balancing)
- [9.7 Clustering, caching and connection pooling at scale](#97-clustering-caching-and-connection-pooling-at-scale)
- [9.8 Handling high traffic](#98-handling-high-traffic)
- [9.9 Health checks](#99-health-checks)
- [9.10 Graceful shutdown](#910-graceful-shutdown)
- [9.11 Logging](#911-logging)
- [9.12 Monitoring](#912-monitoring)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 9.1 Performance optimization: measure first

### Introduction

**Performance** has three numbers that matter to users and to costs:

```text
┌────────────┬───────────────────────┬───────────────────────────────┐
│ Measure    │ Question              │ Watch                         │
╞════════════╪═══════════════════════╪═══════════════════════════════╡
│ Latency    │ How long does one     │ Percentiles: p50 (typical),   │
│            │ request take?         │ p99 (worst 1%), max           │
├────────────┼───────────────────────┼───────────────────────────────┤
│ Throughput │ How many requests per │ At an acceptable latency, not │
│            │ second?               │ at any latency                │
├────────────┼───────────────────────┼───────────────────────────────┤
│ Saturation │ How close to the      │ CPU, event loop, pool         │
│            │ limit is each         │ waiting, memory, queue length │
│            │ resource?             │                               │
└────────────┴───────────────────────┴───────────────────────────────┘
```

### Why it matters

Intuition about performance is wrong surprisingly often. Every fix in this chapter started with a measurement, and two of the first drafts'
conclusions were wrong until measured properly (see [9.8](#98-handling-high-traffic) and [9.11](#911-logging)).

### How it works: the loop

```mermaid
flowchart LR
    a["Define the target<br/>p99 under 200 ms at 500 req/s"] --> b["Load test<br/>reproduce the problem"]
    b --> c["Find the bottleneck<br/>metrics, profile, snapshot"]
    c --> d["Change one thing"]
    d --> b
    b --> e["Target met: stop"]
```

**Why percentiles, not averages.** One request of 3 s and 99 of 10 ms average 40 ms, which looks fine and hides the user who waited 3 s.
Users who make many requests per page load almost certainly meet your p99.

### Load testing

The demos use **autocannon**, a Node.js load generator, through a small helper:

```js
// file: demos/lib.mjs
// Helpers for the demos: start the server as a separate process, and load-test it with autocannon.
import { spawn } from 'node:child_process';
import autocannon from 'autocannon';

export async function startServer(env = {}, nodeArgs = []) {
  const child = spawn(process.execPath, [...nodeArgs, 'src/server.js'], {
    env: { ...process.env, PORT: '0', LOG_LEVEL: 'warn', READINESS_DELAY_MS: '0', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const port = await new Promise((resolve, reject) => {
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      const m = /"port":(\d+)/.exec(buf);
      if (m) resolve(Number(m[1]));
    });
    child.once('exit', (code) => reject(new Error(`server exited with ${code}`)));
  });
  return {
    url: `http://localhost:${port}`, child,
    stop: () => new Promise((r) => { child.once('exit', r); child.kill('SIGTERM'); }),
  };
}
// The server must print its port: temporarily raise the log level for the "listening" line.
export const loud = { LOG_LEVEL: 'info' };

export async function load(url, { connections = 50, duration = 5, path = '/', method = 'GET' } = {}) {
  const result = await autocannon({ url: url + path, connections, duration, method });
  const non2xx = result.non2xx + result.errors + result.timeouts;
  return {
    rps: Math.round(result.requests.average),
    p50: result.latency.p50, p99: result.latency.p99, max: result.latency.max,
    ok: result['2xx'], failed: non2xx, s503: result.statusCodeStats?.['503']?.count ?? 0,
  };
}
export const row = (label, r) =>
  `${label.padEnd(34)} ${String(r.rps).padStart(6)} req/s   p50 ${String(r.p50).padStart(5)} ms   p99 ${String(r.p99).padStart(5)} ms` +
  (r.failed ? `   rejected ${r.failed}` : '');
```

- The server runs in a **separate process**. Measuring blocking from inside the blocked process does not work
  ([section 2.1](02-JavaScript-for-NodeJS.md#21-synchronous-vs-asynchronous-programming)).
- **Warm up first**: V8 optimizes hot code after a while ([section 1.4](01-NodeJS-Fundamentals.md#14-the-v8-javascript-engine)). The
  first run of the blocking demo measured 3540 req/s; after a 2-second warm-up, 3862.
- For real tests, run the load generator on another machine, against a production-like environment with production-like data. Other tools:
  k6, wrk, Gatling, Artillery.

---

## 9.2 Event loop blocking

### Introduction

[Chapter 2](02-JavaScript-for-NodeJS.md#23-the-event-loop) showed that synchronous work blocks every other request. This is what it looks like
under load.

### Code example

The app ([src/app.js](examples/09-performance/src/app.js)) has a fast endpoint, an endpoint that hashes a password **synchronously**, and one
that waits 200 ms on simulated I/O.

```js
// file: demos/blocking.mjs
// A fast endpoint, measured alone and while another endpoint blocks the event loop.
import { load, loud, row, startServer } from './lib.mjs';

const server = await startServer({ ...loud, LOAD_SHEDDING: '0' });
await load(server.url, { path: '/products/1', duration: 2 });          // warm up: let the JIT optimize first
console.log(row('GET /products/1 alone', await load(server.url, { path: '/products/1', duration: 4 })));

const blocking = load(server.url, { path: '/login-sync', method: 'POST', connections: 2, duration: 4 });
const fast = load(server.url, { path: '/products/1', duration: 4 });
const [b, f] = await Promise.all([blocking, fast]);
console.log(row('GET /products/1 + sync hashing', f));
console.log(row('POST /login-sync (the blocker)', b));

const io = load(server.url, { path: '/slow-io', connections: 50, duration: 4 });
const fast2 = load(server.url, { path: '/products/1', duration: 4 });
const [i, f2] = await Promise.all([io, fast2]);
console.log(row('GET /products/1 + slow I/O', f2));
console.log(row('GET /slow-io (waiting 200 ms)', i));
await server.stop();
```

```text
$ node demos/blocking.mjs
GET /products/1 alone                3862 req/s   p50    12 ms   p99    26 ms
GET /products/1 + sync hashing        125 req/s   p50   392 ms   p99   475 ms
POST /login-sync (the blocker)          5 req/s   p50   392 ms   p99   684 ms
GET /products/1 + slow I/O           4879 req/s   p50     7 ms   p99    39 ms
GET /slow-io (waiting 200 ms)         213 req/s   p50   216 ms   p99   446 ms
```

- **Two** connections hashing synchronously cut the fast endpoint from 3862 to 125 req/s, and its median from 12 to 392 ms.
- **Fifty** connections waiting on slow I/O did **not** slow it down. Waiting is free; computing is not.

### Detecting it in production

```text
┌───────────────┬────────────────────────────────────┬───────────────┐
│ Signal        │ Where                              │ Meaning       │
╞═══════════════╪════════════════════════════════════╪═══════════════╡
│ Event loop    │ monitorEventLoopDelay;             │ Callbacks run │
│ delay (p99,   │ nodejs_eventloop_lag_p99_seconds   │ late          │
│ max)          │                                    │               │
├───────────────┼────────────────────────────────────┼───────────────┤
│ Event loop    │ performance.eventLoopUtilization() │ Fraction of   │
│ utilization   │                                    │ time the loop │
│               │                                    │ is busy       │
├───────────────┼────────────────────────────────────┼───────────────┤
│ p99 latency   │ Request metrics                    │ Something     │
│ on all        │                                    │ shared is     │
│ endpoints at  │                                    │ blocking      │
│ once          │                                    │               │
├───────────────┼────────────────────────────────────┼───────────────┤
│ CPU near 100% │ Container metrics                  │ The main      │
│ of one core   │                                    │ thread is     │
│               │                                    │ saturated     │
└───────────────┴────────────────────────────────────┴───────────────┘
```

[Section 3.2](03-NodeJS-Internals.md#32-event-loop-phases) explains why the median of event loop delay looks perfect while the maximum
shows the problem.

### Common causes

```text
┌──────────────────────────────────────┬─────────────────────────────┐
│ Cause                                │ Fix                         │
╞══════════════════════════════════════╪═════════════════════════════╡
│ *Sync APIs (fs, crypto, zlib) in     │ Async versions              │
│ handlers                             │                             │
├──────────────────────────────────────┼─────────────────────────────┤
│ JSON.parse or stringify of large     │ Limit sizes; stream;        │
│ payloads                             │ paginate                    │
├──────────────────────────────────────┼─────────────────────────────┤
│ Regular expressions with             │ Safer patterns, input       │
│ backtracking (3.5)                   │ limits                      │
├──────────────────────────────────────┼─────────────────────────────┤
│ Sorting or filtering large arrays    │ Do it in the database, or   │
│ per request                          │ precompute                  │
├──────────────────────────────────────┼─────────────────────────────┤
│ Template rendering of large pages    │ Cache, stream, or move to   │
│                                      │ workers                     │
├──────────────────────────────────────┼─────────────────────────────┤
│ Heavy CPU work (images, PDFs,        │ Worker threads (3.7) or     │
│ reports)                             │ queues (8.4)                │
└──────────────────────────────────────┴─────────────────────────────┘
```

---

## 9.3 CPU profiling

### Introduction

A **CPU profiler** samples the call stack many times per second. Functions that appear in many samples are where the time goes. V8's
profiler is built into Node.

### Code example: measure, profile, fix, measure

The product search ([src/catalog.js](examples/09-performance/src/catalog.js)) has a quick first version and an improved one. The demo
load-tests the first version with `--cpu-prof`, prints the profile's top functions, then tests the second:

```js
// file: src/catalog.js
// 20,000 products in memory, and two implementations of the same search.
export function createCatalog(size = 20_000) {
  const words = ['Wireless', 'Gaming', 'Ergonomic', 'Compact', 'Mechanical', 'USB-C', 'Bluetooth', 'Silent', 'RGB', 'Portable'];
  const kinds = ['Keyboard', 'Mouse', 'Headset', 'Monitor', 'Webcam', 'Speaker', 'Microphone', 'Dock', 'Charger', 'Cable'];
  return Array.from({ length: size }, (_, i) => ({
    id: i + 1,
    name: `${words[i % 10]} ${words[(i * 7) % 10]} ${kinds[(i * 3) % 10]} ${i}`,
    priceInCents: (i * 7919) % 50_000,
    rating: ((i * 31) % 50) / 10,
  }));
}

// Version 1: written quickly. Correct, but slow.
export function searchSlow(products, q, limit = 20) {
  return products
    .filter((p) => new RegExp(q, 'i').test(p.name))                 // a new RegExp per product, per request
    .map((p) => ({ ...p, score: p.rating * 10 - p.priceInCents / 10_000 }))
    .sort((a, b) => b.score - a.score)                              // sorts every match, to keep 20
    .slice(0, limit);
}

// Version 2: the same results, after profiling.
export function createFastSearch(products) {
  const index = products.map((p) => ({ product: p, name: p.name.toLowerCase(), score: p.rating * 10 - p.priceInCents / 10_000 }));
  index.sort((a, b) => b.score - a.score);                          // sorted once, at startup
  return (q, limit = 20) => {
    const needle = q.toLowerCase();
    const out = [];
    for (const entry of index) {                                    // already in score order: stop after `limit` matches
      if (entry.name.includes(needle)) out.push({ ...entry.product, score: entry.score });
      if (out.length === limit) break;
    }
    return out;
  };
}
```

```js
// file: demos/profile-search.mjs
// Measure, profile, fix, measure again.
import { readdir, rm } from 'node:fs/promises';
import { load, loud, row, startServer } from './lib.mjs';
import { topFunctions } from './analyze-cpuprofile.mjs';

const dir = '/tmp/profiles';
await rm(dir, { recursive: true, force: true });

for (const version of ['slow', 'fast']) {
  const server = await startServer({ ...loud, SEARCH: version, LOAD_SHEDDING: '0' }, ['--cpu-prof', `--cpu-prof-dir=${dir}/${version}`]);
  const r = await load(server.url, { path: '/products/search?q=keyboard', connections: 20, duration: 5 });
  await server.stop();                                               // the profile is written when the process exits
  console.log(row(`search, ${version} version`, r));
  if (version === 'slow') {
    const [file] = await readdir(`${dir}/slow`);
    console.log('  where the CPU time went (self time):');
    (await topFunctions(`${dir}/slow/${file}`, 6)).forEach((l) => console.log('   ', l));
  }
}
```

The profile reader:

```js
// file: demos/analyze-cpuprofile.mjs
// Prints the functions with the most "self time" in a .cpuprofile (the format Chrome DevTools also opens).
import { readFile } from 'node:fs/promises';

export async function topFunctions(file, n = 8) {
  const profile = JSON.parse(await readFile(file, 'utf8'));
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const selfTime = new Map();
  const intervals = profile.timeDeltas;
  profile.samples.forEach((id, i) => {                              // each sample: the function running at that moment
    const { callFrame } = byId.get(id);
    const where = callFrame.url ? `${callFrame.url.split('/').slice(-2).join('/')}:${callFrame.lineNumber + 1}` : '(native)';
    const key = `${callFrame.functionName || '(anonymous)'}  ${where}`;
    selfTime.set(key, (selfTime.get(key) ?? 0) + (intervals[i] ?? 0));
  });
  const total = [...selfTime.values()].reduce((a, b) => a + b, 0);
  return [...selfTime].sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([name, us]) => `${((us / total) * 100).toFixed(1).padStart(5)}%  ${name}`);
}
if (import.meta.main) (await topFunctions(process.argv[2])).forEach((l) => console.log(l));
```

```text
$ node demos/profile-search.mjs
search, slow version                  147 req/s   p50   133 ms   p99   666 ms
  where the CPU time went (self time):
     49.8%  (anonymous)  src/catalog.js:17
     12.7%  RegExp: keyboard  (native)
      9.5%  searchSlow  src/catalog.js:15
      4.0%  (anonymous)  src/catalog.js:19
      3.3%  (anonymous)  src/catalog.js:18
      2.4%  (garbage collector)  (native)
search, fast version                 1573 req/s   p50   11 ms   p99    31 ms
```

Reading the profile:

- **Line 17** is the `filter` callback, which builds `new RegExp(q, 'i')` **for every product, on every request**: half of all CPU time, plus
  13% running those regular expressions.
- **Lines 18 and 19** (scoring and sorting every match) are smaller but real.
- **Self time** is time spent in the function itself; **total time** includes what it calls. Hot spots are found by self time.

The fix follows the profile: no regular expressions, a lower-case index built once, results already sorted by score, stop after 20 matches.
**10.7 times the throughput**, p99 from 666 to 31 ms. Precomputing at startup traded memory and startup time for request time, a common
trade.

### Tools

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Tool                      │ Use                                    │
╞═══════════════════════════╪════════════════════════════════════════╡
│ node --cpu-prof           │ Writes a .cpuprofile at exit; open it  │
│                           │ in Chrome DevTools (Performance tab)   │
├───────────────────────────┼────────────────────────────────────────┤
│ node --inspect + Chrome   │ Live profiling and debugging; never    │
│ DevTools                  │ expose the port publicly               │
├───────────────────────────┼────────────────────────────────────────┤
│ node --prof +             │ V8's tick profiler, text output        │
│ --prof-process            │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ Flame graphs (0x,         │ Visual view of where time goes         │
│ Clinic.js flame)          │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ Continuous profiling      │ Always-on sampling in production, low  │
│ (Pyroscope, cloud         │ overhead                               │
│ profilers)                │                                        │
└───────────────────────────┴────────────────────────────────────────┘
```

Profile under **realistic load**: a profile of one request shows startup and JIT compilation, not the steady state.

---

## 9.4 Memory leaks and heap snapshots

### Introduction

A **memory leak** in JavaScript is memory that stays **reachable** although the program will never use it again
([section 2.10](02-JavaScript-for-NodeJS.md#210-memory-management-and-garbage-collection)). A **heap snapshot** is a dump of every object in
the heap with its size and its references.

### Why it matters

A leak shows up as memory growing over hours or days until the container is killed (exit 137) or V8 aborts with "heap out of memory", usually
at peak traffic, when allocation is highest.

### How it works: find the leak

The app has an optional leak: every search is stored "for analytics" and never removed:

```js
if (leak) seen.push(new SearchEvent(q, { ...req.headers }, results));   // "for analytics": never sent, never cleared
```

The demo starts the server with `--heapsnapshot-signal=SIGUSR2`, takes a snapshot, applies load, takes another, and compares them:

```js
// file: demos/find-leak.mjs
// The server is started with LEAK=1. Snapshots are taken on a signal, before and after load.
import { readdir, rm, mkdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { load, loud, startServer } from './lib.mjs';
import { diff } from './heap-diff.mjs';

const dir = '/tmp/snapshots';
await rm(dir, { recursive: true, force: true });

for (const leak of ['0', '1']) {
  await mkdir(`${dir}/${leak}`, { recursive: true });                  // Node does not create it
  const server = await startServer({ ...loud, LEAK: leak, LOAD_SHEDDING: '0' },
    ['--heapsnapshot-signal=SIGUSR2', `--diagnostic-dir=${dir}/${leak}`]);
  const memory = async () => (await (await fetch(`${server.url}/metrics`)).text()).match(/^nodejs_heap_size_used_bytes (\S+)/m)[1] / 2 ** 20;
  await load(server.url, { path: '/products/search?q=mouse', connections: 10, duration: 2 });   // warm up
  const before = await memory();
  server.child.kill('SIGUSR2'); await sleep(3000);                    // snapshot 1 (writing it pauses the process)
  for (let round = 1; round <= 3; round++) {
    await load(server.url, { path: '/products/search?q=mouse', connections: 10, duration: 3 });
    console.log(`LEAK=${leak} after load round ${round}: heap used ${(await memory()).toFixed(0)} MB (started at ${before.toFixed(0)} MB)`);
  }
  server.child.kill('SIGUSR2'); await sleep(4000);                    // snapshot 2
  await server.stop();
  if (leak === '1') {
    const files = (await readdir(`${dir}/1`)).filter((f) => f.endsWith('.heapsnapshot')).sort();
    console.log('objects that grew between the snapshots:');
    console.table(await diff(`${dir}/1/${files[0]}`, `${dir}/1/${files[1]}`));
  }
}
```

```js
// file: demos/heap-diff.mjs
// Compares two heap snapshots: which kinds of objects grew, and by how much.
import { readFile } from 'node:fs/promises';

async function countByName(file) {
  const snap = JSON.parse(await readFile(file, 'utf8'));
  const fields = snap.snapshot.meta.node_fields, types = snap.snapshot.meta.node_types[0];
  const step = fields.length, iType = fields.indexOf('type'), iName = fields.indexOf('name'), iSize = fields.indexOf('self_size');
  const counts = new Map();
  for (let i = 0; i < snap.nodes.length; i += step) {
    const type = types[snap.nodes[i + iType]];
    if (type !== 'object' && type !== 'string' && type !== 'array') continue;
    const name = type === 'string' ? '(string)' : type === 'array' ? '(array)' : snap.strings[snap.nodes[i + iName]];
    const c = counts.get(name) ?? { count: 0, bytes: 0 };
    c.count++; c.bytes += snap.nodes[i + iSize];
    counts.set(name, c);
  }
  return counts;
}

export async function diff(before, after, n = 6) {
  const [a, b] = await Promise.all([countByName(before), countByName(after)]);
  return [...b].map(([name, v]) => ({ name, count: v.count - (a.get(name)?.count ?? 0), kb: Math.round((v.bytes - (a.get(name)?.bytes ?? 0)) / 1024) }))
    .sort((x, y) => y.kb - x.kb).slice(0, n);
}
if (import.meta.main) console.table(await diff(process.argv[2], process.argv[3]));
```

```text
$ node demos/find-leak.mjs
LEAK=0 after load round 1: heap used 29 MB (started at 36 MB)
LEAK=0 after load round 2: heap used 24 MB (started at 36 MB)
LEAK=0 after load round 3: heap used 46 MB (started at 36 MB)
LEAK=1 after load round 1: heap used 54 MB (started at 52 MB)
LEAK=1 after load round 2: heap used 77 MB (started at 52 MB)
LEAK=1 after load round 3: heap used 95 MB (started at 52 MB)
objects that grew between the snapshots:
┌─────────┬───────────────┬────────┬──────┐
│ (index) │ name          │ count  │ kb   │
├─────────┼───────────────┼────────┼──────┤
│ 0       │ 'Object'      │ 156080 │ 8536 │
│ 1       │ '(array)'     │ 7429   │ 2694 │
│ 2       │ '(string)'    │ 22296  │ 639  │
│ 3       │ 'SearchEvent' │ 7432   │ 406  │
│ 4       │ 'Array'       │ 7432   │ 232  │
└─────────┴───────────────┴────────┴──────┘
```

Two lessons:

1. **A single "heap used" number is noisy.** Without a forced garbage collection it includes garbage not yet collected: the program **without**
   the leak also went from 36 to 46 MB, and on Node 24 from 17 to 50 MB. Look at the trend of heap used **after** major GCs, over hours. A
   heap snapshot forces a full GC first, so snapshot comparisons are reliable.
2. **The diff points at the cause.** 7432 new `SearchEvent` objects, one per request, each holding about 21 plain objects (copied headers and
   20 results). In Chrome DevTools, load both snapshots, choose **Comparison**, sort by "# Delta", and open **Retainers** to see the chain that
   keeps them alive: here `seen` → closure of the route handler → the app.

### Taking snapshots in production

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ Method                           │ Notes                           │
╞══════════════════════════════════╪═════════════════════════════════╡
│ --heapsnapshot-signal=SIGUSR2,   │ No code change; writes to       │
│ then kill -USR2 <pid>            │ --diagnostic-dir                │
├──────────────────────────────────┼─────────────────────────────────┤
│ v8.writeHeapSnapshot() from an   │ Protect the endpoint            │
│ admin endpoint                   │                                 │
├──────────────────────────────────┼─────────────────────────────────┤
│ --heapsnapshot-near-heap-limit=2 │ Automatic snapshots just before │
│                                  │ running out of memory           │
├──────────────────────────────────┼─────────────────────────────────┤
│ DevTools via --inspect           │ Interactive; not on public      │
│                                  │ interfaces                      │
└──────────────────────────────────┴─────────────────────────────────┘
```

Writing a snapshot **pauses the process** (seconds for a large heap) and needs about as much free memory again. Take it from an instance removed
from the load balancer. Snapshots contain all data in memory, including **secrets and personal data**: handle them like production database
dumps.

Common leak causes are listed in [section 2.10](02-JavaScript-for-NodeJS.md#210-memory-management-and-garbage-collection): unbounded maps and
caches, listeners and timers never removed, closures capturing large objects.

---

## 9.5 Horizontal vs vertical scaling

### Introduction

- **Vertical scaling**: a bigger machine (more CPU, more memory).
- **Horizontal scaling**: more machines or containers running the same code, behind a load balancer.

```text
┌──────────────┬─────────────────────────┬───────────────────────────┐
│ Aspect       │ Vertical                │ Horizontal                │
╞══════════════╪═════════════════════════╪═══════════════════════════╡
│ How          │ Bigger instance         │ More instances            │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ Node.js      │ Extra cores unused by   │ Natural fit: one process  │
│ specifics    │ one process (3.8)       │ per container             │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ Limit        │ Largest machine         │ Shared dependencies       │
│              │ available               │ (database, Redis)         │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ Failure      │ One machine =           │ One instance fails,       │
│              │ everything              │ others continue           │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ Cost curve   │ Big machines cost more  │ Linear                    │
│              │ per core                │                           │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ Requirements │ None                    │ Stateless instances       │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ Deploys      │ Downtime or a second    │ Rolling, one instance at  │
│              │ machine                 │ a time                    │
└──────────────┴─────────────────────────┴───────────────────────────┘
```

### Stateless instances

Horizontal scaling only works if any instance can serve any request:

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ State                       │ Where it must go                     │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Sessions                    │ Redis or database (6.3)              │
├─────────────────────────────┼──────────────────────────────────────┤
│ Rate limit counters         │ Redis (5.13)                         │
├─────────────────────────────┼──────────────────────────────────────┤
│ Caches shared by users      │ Redis (8.7); local caches only for   │
│                             │ data that may differ briefly         │
├─────────────────────────────┼──────────────────────────────────────┤
│ Uploaded files              │ Object storage (5.12)                │
├─────────────────────────────┼──────────────────────────────────────┤
│ WebSocket subscriptions     │ Pub/sub (8.8)                        │
├─────────────────────────────┼──────────────────────────────────────┤
│ Scheduled jobs              │ Job scheduler (8.5)                  │
├─────────────────────────────┼──────────────────────────────────────┤
│ In-progress background work │ Queue (8.3)                          │
└─────────────────────────────┴──────────────────────────────────────┘
```

The database usually becomes the limit. Scaling Node instances multiplies database connections ([section 7.7](07-Database-Integration.md#77-connection-pooling)):
plan read replicas, caching and connection pooling (PgBouncer) before adding the twentieth instance.

---

## 9.6 Load balancing

### Introduction

A **load balancer** receives client connections and distributes them over healthy instances. Examples: nginx, HAProxy, Envoy, cloud load
balancers (ALB, Google Cloud Load Balancing), Kubernetes Services and ingress controllers.

### Algorithms

```text
┌──────────────┬───────────────────────┬─────────────────────────────┐
│ Algorithm    │ Sends to              │ Good for                    │
╞══════════════╪═══════════════════════╪═════════════════════════════╡
│ Round robin  │ Next instance in turn │ Similar instances, similar  │
│              │                       │ requests                    │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Least        │ Instance with fewest  │ Requests of very different  │
│ connections  │ active requests       │ durations                   │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ IP hash /    │ The same instance per │ Avoid it: it hides state    │
│ sticky       │ client                │ that should be shared       │
│ sessions     │                       │                             │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Weighted     │ More traffic to       │ Mixed instance sizes;       │
│              │ bigger instances      │ canary deploys              │
└──────────────┴───────────────────────┴─────────────────────────────┘
```

### Code example: nginx in front of two instances

```conf
# file: lb/nginx.conf
events {}
http {
  upstream shop_api {
    least_conn;                        # send each request to the instance with the fewest active ones
    server app1:3000 max_fails=3 fail_timeout=10s;
    server app2:3000 max_fails=3 fail_timeout=10s;
    keepalive 32;                      # reuse connections to the instances
  }
  server {
    listen 80;
    location / {
      proxy_pass http://shop_api;
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Request-Id $request_id;
      proxy_connect_timeout 1s;
      proxy_read_timeout 30s;
      # If an instance refuses or drops the connection, try the other one. Only for safe methods:
      # nginx does not retry POST unless told to (non_idempotent).
      proxy_next_upstream error timeout http_502 http_503;
      proxy_next_upstream_tries 2;
    }
  }
}
```

```yaml
# lb/compose.yaml (abridged): app1 and app2 run src/server.js; nginx publishes port 8080
services:
  app1: { image: node:26-bookworm-slim, command: node src/server.js, stop_grace_period: 30s, ... }
  app2: { ... }
  nginx: { image: nginx:1.29-alpine, volumes: ['./nginx.conf:/etc/nginx/nginx.conf:ro'], ports: ['8080:80'] }
```

The client ([demos/lb-client.mjs](examples/09-performance/demos/lb-client.mjs)) sends requests from 10 concurrent loops and counts which
instance answered. Results:

```text
--- both instances up
answered by: {"app1":4020,"app2":4033} | failures: {}

--- app1 receives SIGTERM (docker stop) during traffic
    (app1 stopped after 2.23 s)
answered by: {"app2":13991,"app1":2716} | failures: {}

--- app2 is killed with SIGKILL during traffic (a crash)
answered by: {"app2":327,"app1":10696} | failures: {}

--- POST requests while an instance is killed
POST results: {"404":12104,"502":5}
```

What the four runs show:

1. **Even distribution** with `least_conn`.
2. **A graceful stop lost nothing**: SIGTERM started the shutdown of [section 9.10](#910-graceful-shutdown), in-flight requests finished, and nginx
   moved to app2.
3. **Even a crash lost no GET requests**: requests on the killed instance failed at the connection level, and `proxy_next_upstream` retried them on
   app2.
4. **POST requests are not retried** by nginx (they may not be idempotent): 5 requests in flight on the killed instance came back as 502. Only
   idempotency keys ([section 8.12](08-Advanced-Backend-Concepts.md#812-idempotency)) let a client safely retry those. (The 404s are this demo's
   route accepting only GET: the instance did answer.)

### A lesson from the first attempt

The first run restarted app1, waited 1.5 s, then killed app2, and got **13528 errors (502)**. nginx's **passive** health checking had marked app1
as failed when it stopped, and keeps a failed instance out for `fail_timeout` (10 s), even after it recovers. With app2 killed too, nginx had no
instance it was willing to use.

```text
┌──────────┬──────────────────────────┬──────────────────────────────┐
│ Health   │ How                      │ Example                      │
│ checking │                          │                              │
╞══════════╪══════════════════════════╪══════════════════════════════╡
│ Passive  │ Mark an instance failed  │ nginx open source            │
│          │ after errors on real     │ (max_fails, fail_timeout)    │
│          │ traffic                  │                              │
├──────────┼──────────────────────────┼──────────────────────────────┤
│ Active   │ Call a health endpoint   │ nginx Plus, HAProxy, Envoy,  │
│          │ every few seconds        │ cloud LBs, Kubernetes        │
│          │                          │ readiness                    │
└──────────┴──────────────────────────┴──────────────────────────────┘
```

Active checks against a **readiness** endpoint ([section 9.9](#99-health-checks)) react to both failure and recovery within seconds, and let an
instance announce that it is shutting down before it stops.

### Settings that must agree

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Setting          │ Rule                                            │
╞══════════════════╪═════════════════════════════════════════════════╡
│ Node             │ Longer than the load balancer's idle timeout    │
│ keepAliveTimeout │ (3.1); here 65 s                                │
├──────────────────┼─────────────────────────────────────────────────┤
│ Load balancer    │ Longer than your slowest legitimate request     │
│ read timeout     │                                                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ Shutdown timeout │ Shorter than the platform's grace period before │
│                  │ SIGKILL (stop_grace_period,                     │
│                  │ terminationGracePeriodSeconds)                  │
├──────────────────┼─────────────────────────────────────────────────┤
│ Readiness delay  │ At least one health-check interval of the load  │
│                  │ balancer                                        │
├──────────────────┼─────────────────────────────────────────────────┤
│ trust proxy      │ Exactly the number of proxies in front of the   │
│                  │ app (5.13)                                      │
└──────────────────┴─────────────────────────────────────────────────┘
```

---

## 9.7 Clustering, caching and connection pooling at scale

These topics have their own sections; this is how they fit a scaling plan:

```text
┌────────────────┬──────────────────────────┬────────────────────────┐
│ Technique      │ Use it when              │ Details                │
╞════════════════╪══════════════════════════╪════════════════════════╡
│ Cluster or     │ One VM, several cores,   │ 3.8: measured speed-up │
│ several        │ no orchestrator          │ with 2, 4, 8 processes │
│ processes per  │                          │                        │
│ VM             │                          │                        │
├────────────────┼──────────────────────────┼────────────────────────┤
│ One process    │ Kubernetes, ECS, Cloud   │ The platform scales    │
│ per container  │ Run                      │ and restarts each one  │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Worker threads │ CPU-heavy work inside a  │ 3.7                    │
│                │ request                  │                        │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Caching        │ Repeated reads of the    │ 8.6, 8.7: 44 ms miss   │
│                │ same data                │ vs 0.4 ms hit          │
├────────────────┼──────────────────────────┼────────────────────────┤
│ HTTP caching   │ Public, read-heavy       │ 8.6                    │
│ and CDN        │ responses                │                        │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Connection     │ Every database or HTTP   │ 7.7: size from the     │
│ pooling        │ dependency               │ database's capacity    │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Read replicas  │ Read-heavy database load │ PostgreSQL chapter 15  │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Queues         │ Work that can happen     │ 8.4: 871 ms vs 16 ms   │
│                │ later                    │ checkout               │
└────────────────┴──────────────────────────┴────────────────────────┘
```

The order to try them in is usually: **fix the code** (profile), **cache**, **move work to queues**, **add instances**, then **scale the database**.

---

## 9.8 Handling high traffic

### Introduction

Every system has a capacity. Beyond it, requests queue somewhere: in the kernel's connection backlog, in the event loop, in a pool, in the
database. Queues make latency grow without limit, and clients time out after the server has already done the work, so useful throughput
**falls** under overload.

### Load shedding

**Load shedding** rejects new work quickly (503 with `Retry-After`) when the service is already at capacity, so that accepted requests still finish
in time.

```js
// file: src/load-shedding.js
import { AppError } from './errors.js';

// Rejects new work quickly when the process is already overloaded, so that accepted requests still finish in time.
// Two signals: too many requests in progress, or the event loop running late.
// Lateness is measured as the drift of our own timer: if a 100 ms interval fires 400 ms late, the loop was blocked.
// (An earlier version read monitorEventLoopDelay's histogram and reset it on each tick. The tick could run before the
// histogram recorded the late sample, and the reset then threw that sample away: a 300 ms block went unnoticed.)
export function loadShedding({ maxInFlight = 200, maxEventLoopDelayMs = 200, sampleMs = 100 } = {}) {
  let inFlight = 0, overloaded = false, expected = performance.now() + sampleMs;
  const timer = setInterval(() => {
    const now = performance.now();
    overloaded = now - expected > maxEventLoopDelayMs;
    expected = now + sampleMs;
  }, sampleMs).unref();

  const middleware = (req, res, next) => {
    if (inFlight >= maxInFlight || overloaded) {
      res.set('retry-after', '1');
      throw new AppError(503, 'OVERLOADED', 'Server is busy, retry shortly');
    }
    inFlight++;
    res.once('close', () => { inFlight--; });
    next();
  };
  middleware.stop = () => clearInterval(timer);
  middleware.status = () => ({ inFlight, overloaded });
  return middleware;
}
```

The demo puts 300 clients on an endpoint whose database can run 10 queries at a time (50 ms each):

```js
// file: demos/load-shedding.mjs
// Many clients keep sending requests to a server that can handle only a fraction of them.
// Latency is measured separately for accepted (200) and rejected (503) requests; clients give up after 2 s.
import { setTimeout as sleep } from 'node:timers/promises';
import { loud, startServer } from './lib.mjs';

async function hammer(url, { clients = 60, seconds = 6, clientTimeoutMs = 2000 } = {}) {
  const ok = [], rejected = [];
  let timedOut = 0;
  const end = performance.now() + seconds * 1000;
  await Promise.all(Array.from({ length: clients }, async () => {
    while (performance.now() < end) {
      const t = performance.now();
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(clientTimeoutMs) });   // real clients give up too
        await res.arrayBuffer();
        (res.status === 200 ? ok : rejected).push(performance.now() - t);
        if (res.status === 503) await sleep(1000);                     // honour Retry-After: 1
      } catch { timedOut++; }
    }
  }));
  const p = (a, q) => (a.length ? Math.round(a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)]) : '-');
  return { ok: ok.length, okP50: p(ok, 0.5), okP99: p(ok, 0.99), rejected: rejected.length, rejP50: p(rejected, 0.5), timedOut };
}

const scenarios = [
  ['I/O-bound: database saturated', '/orders/recent', { clients: 300 }, { LOAD_SHEDDING: '0' }, { MAX_IN_FLIGHT: '30' }],
];
for (const [title, path, options, without, withShedding] of scenarios) {
  console.log(title);
  for (const [label, env] of [['  without load shedding', without], ['  with load shedding', withShedding]]) {
    const server = await startServer({ ...loud, ...env });
    const r = await hammer(server.url + path, options);
    console.log(`${label.padEnd(24)} answered ${String(r.ok).padStart(5)} (p50 ${String(r.okP50).padStart(4)} ms, p99 ${String(r.okP99).padStart(4)} ms)` +
      `  503: ${String(r.rejected).padStart(4)} (p50 ${String(r.rejP50).padStart(3)} ms)  client timeouts: ${r.timedOut}`);
    await server.stop();
  }
}
```

```text
$ node demos/load-shedding.mjs
I/O-bound: database saturated
  without load shedding  answered  1441 (p50 1506 ms, p99 1568 ms)  503:    0 (p50   - ms)  client timeouts: 0
  with load shedding     answered  1189 (p50  152 ms, p99  470 ms)  503: 1620 (p50   8 ms)  client timeouts: 0
```

Without shedding, every request waited about 1.5 s in the database queue. With a limit of 30 requests in flight, accepted requests took 152 ms,
and rejected ones learned within 8 ms to retry later. Throughput of answered requests fell somewhat, because rejected clients waited a second
before retrying; in return, latency became predictable.

**Two corrections from writing this section:**

- The first version also tested a **CPU-bound** overload (the slow search, 60 clients). Results changed from run to run and supported no
  conclusion. When the event loop itself is saturated, new requests wait in the kernel's backlog before any JavaScript can see them, and even a
  503 waits behind the blocked work. In-process shedding cannot fix CPU saturation: profiling ([9.3](#93-cpu-profiling)), caching or more
  instances can.
- The first version measured event loop lateness with `monitorEventLoopDelay` and reset its histogram on each check. The check could run before
  the late sample was recorded, and the reset discarded it: a test with a 300 ms block was never detected. The final version measures the drift
  of its own timer, which cannot lose the sample.

### Other defences

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Defence              │ Where                                       │
╞══════════════════════╪═════════════════════════════════════════════╡
│ Timeouts on every    │ 2.7, 8.13: stops waiting from piling up     │
│ outgoing call        │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Bounded pools and    │ 7.7, 3.7: limits become fast errors instead │
│ queues               │ of memory growth                            │
├──────────────────────┼─────────────────────────────────────────────┤
│ Rate limiting per    │ 5.13: one client cannot take all capacity   │
│ client               │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Queue slow work      │ 8.4: requests stay short                    │
├──────────────────────┼─────────────────────────────────────────────┤
│ Caching and CDN      │ 8.6: most traffic never reaches Node        │
├──────────────────────┼─────────────────────────────────────────────┤
│ Autoscaling          │ Platform: add instances on CPU, event loop  │
│                      │ or request rate; takes minutes, not seconds │
├──────────────────────┼─────────────────────────────────────────────┤
│ Circuit breakers     │ 8.14: a failing dependency does not take    │
│                      │ you down                                    │
├──────────────────────┼─────────────────────────────────────────────┤
│ Connection limits at │ Load balancer max connections per instance  │
│ the edge             │                                             │
└──────────────────────┴─────────────────────────────────────────────┘
```

---

## 9.9 Health checks

### Introduction

Health checks are endpoints the platform calls to decide what to do with an instance:

```text
┌───────────┬───────────────────┬──────────────────┬─────────────────┐
│ Probe     │ Question          │ On failure       │ Must not        │
╞═══════════╪═══════════════════╪══════════════════╪═════════════════╡
│ Liveness  │ Is the process    │ Restart the      │ Check other     │
│           │ able to work at   │ instance         │ services        │
│           │ all?              │                  │                 │
├───────────┼───────────────────┼──────────────────┼─────────────────┤
│ Readiness │ Should it receive │ Take it out of   │ Fail on brief,  │
│           │ traffic now?      │ the load         │ harmless        │
│           │                   │ balancer         │ slowness        │
├───────────┼───────────────────┼──────────────────┼─────────────────┤
│ Startup   │ Has it finished   │ Wait longer      │ Be too short    │
│           │ starting?         │ before liveness  │ for slow starts │
│           │                   │ applies          │                 │
└───────────┴───────────────────┴──────────────────┴─────────────────┘
```

### Why the difference matters

If liveness checked the database, a database outage would make the platform **restart every instance at once**, repeatedly, which fixes nothing and
adds load when the database comes back. A database outage should make instances **not ready** (or degraded), not dead.

### Code example

```js
// file: src/health.js
// Liveness: "is this process able to work at all?" If not, restart it. Never depends on other services.
// Readiness: "should this instance get traffic now?" False while starting, shutting down, or when a required
// dependency is unreachable. The load balancer stops sending requests; nothing is restarted.
export function createHealth({ checks = {}, timeoutMs = 1_000 } = {}) {
  let state = 'starting';                              // starting -> ready -> shutting-down

  async function runChecks() {
    const results = await Promise.all(Object.entries(checks).map(async ([name, check]) => {
      try {
        await Promise.race([check(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs).unref())]);
        return [name, 'ok'];
      } catch (err) {
        return [name, `failed: ${err.message}`];
      }
    }));
    return Object.fromEntries(results);
  }

  return {
    setReady: () => { state = 'ready'; },
    setShuttingDown: () => { state = 'shutting-down'; },
    get state() { return state; },
    live: (req, res) => res.json({ status: 'ok' }),
    ready: async (req, res) => {
      if (state !== 'ready') return res.status(503).json({ status: state });
      const results = await runChecks();
      const ok = Object.values(results).every((r) => r === 'ok');
      res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'degraded', checks: results });
    },
  };
}
```

From the tests:

```text
┌───────────────────────┬──────────────┬─────────────────────────────┐
│ Situation             │ /health/live │ /health/ready               │
╞═══════════════════════╪══════════════╪═════════════════════════════╡
│ Starting              │ 200          │ 503 starting                │
├───────────────────────┼──────────────┼─────────────────────────────┤
│ Running, database     │ 200          │ 200 ready                   │
│ reachable             │              │                             │
├───────────────────────┼──────────────┼─────────────────────────────┤
│ Database refusing     │ 200          │ 503 degraded, with the      │
│ connections           │              │ failing check               │
├───────────────────────┼──────────────┼─────────────────────────────┤
│ Database check hangs  │ 200          │ 503 within the 100 ms check │
│                       │              │ timeout                     │
├───────────────────────┼──────────────┼─────────────────────────────┤
│ Shutting down         │ 200          │ 503 shutting-down           │
├───────────────────────┼──────────────┼─────────────────────────────┤
│ Overloaded (load      │ 200          │ 200: health checks are      │
│ shedding active)      │              │ registered before the       │
│                       │              │ shedding middleware         │
└───────────────────────┴──────────────┴─────────────────────────────┘
```

Health endpoints are registered **before** logging, metrics, rate limiting and load shedding: a busy instance must not fail its liveness probe
because it is busy, or the platform restarts it, and the others get even busier.

In Kubernetes:

```yaml
livenessProbe:  { httpGet: { path: /health/live,  port: 3000 }, periodSeconds: 10, failureThreshold: 3 }
readinessProbe: { httpGet: { path: /health/ready, port: 3000 }, periodSeconds: 5,  failureThreshold: 2 }
startupProbe:   { httpGet: { path: /health/live,  port: 3000 }, periodSeconds: 2,  failureThreshold: 30 }
```

---

## 9.10 Graceful shutdown

### Introduction

**Graceful shutdown** stops an instance without failing requests: stop receiving new ones, finish those in progress, release resources, exit.
Platforms send **SIGTERM**, wait a **grace period** (Docker 10 s, Kubernetes 30 s by default), then send **SIGKILL**.

### Why it matters

Every deploy, scale-down and node maintenance stops instances. Without a graceful shutdown, every deploy fails the requests in flight, and leaves
database transactions, queue jobs and WebSockets half-done.

### How it works

```mermaid
sequenceDiagram
    participant P as Platform
    participant A as App
    participant LB as Load balancer
    participant C as Clients
    P->>A: SIGTERM
    A->>A: readiness = 503
    LB->>A: health check
    A-->>LB: 503
    LB->>LB: stop sending new requests here
    Note over A: readiness delay: keep serving
    A->>A: server.close(), Connection: close on responses
    C-->>A: in-flight requests finish
    A->>A: close queues, Redis, database pools
    A->>P: exit 0
    Note over P: SIGKILL only if the deadline passes
```

```js
// file: src/shutdown.js
// Graceful shutdown, in the order a load balancer and the clients need:
// 1. Mark not ready, so the load balancer stops sending new requests (it notices at its next health check).
// 2. Wait a little for that to happen; keep serving meanwhile.
// 3. Stop accepting connections; close idle keep-alive connections; let in-flight requests finish.
// 4. Close resources in reverse order of creation: queues and workers, then caches, then database pools.
// 5. If anything takes too long, exit anyway: the platform will SIGKILL us soon.
export function createShutdown({ server, health, cleanups = [], log, readinessDelayMs = 5_000, timeoutMs = 25_000, exit = process.exit }) {
  let started = null, closing = false;
  // Once closing, every response (including ones already in progress) tells the client not to reuse the connection.
  // Otherwise a client may send its next request just as the server closes that idle connection: ECONNRESET.
  server.on('request', (req, res) => {
    const writeHead = res.writeHead;
    res.writeHead = function (...args) {
      if (closing && !res.headersSent) res.setHeader('connection', 'close');
      return writeHead.apply(this, args);
    };
  });

  return function shutdown(reason, { exitCode = 0 } = {}) {
    if (started) return started;
    log.info({ reason }, 'shutdown: started');
    let forced = false;
    const deadline = setTimeout(() => {
      forced = true;
      log.error('shutdown: deadline reached, forcing exit');
      server.closeAllConnections();
      exit(1);
    }, timeoutMs);
    deadline.unref();

    started = (async () => {
      health.setShuttingDown();
      await new Promise((r) => setTimeout(r, readinessDelayMs));
      log.info('shutdown: closing server');
      closing = true;
      const closed = new Promise((resolve) => server.close(resolve));   // stops listening; resolves when all connections end
      // closeIdleConnections() closes only connections idle at THIS moment. Busy keep-alive connections are closed after
      // their response, because of the Connection: close header added above. Without that header, such a connection
      // stayed open, served new requests, and server.close() never resolved: the deadline had to kill the process.
      server.closeIdleConnections();
      await closed;
      for (const [name, cleanup] of [...cleanups].reverse()) {
        try { await cleanup(); log.info(`shutdown: closed ${name}`); } catch (err) { log.error({ err }, `shutdown: ${name} failed`); }
      }
      clearTimeout(deadline);
      if (forced) return;                                   // the deadline already decided the exit
      log.info('shutdown: complete');
      exit(exitCode);
    })();
    return started;
  };
}
```

Line by line:

- **Readiness first, then a delay.** The load balancer needs one or two health-check intervals to notice. Closing the server immediately would
  refuse requests that it is still sending.
- **`server.close()`** stops accepting connections and resolves when every connection has ended.
- **`Connection: close` on every response from then on** (including requests already in progress). See the bug below.
- **Cleanups in reverse order** of creation: stop consuming jobs before closing the database the jobs need.
- **A deadline** shorter than the platform's grace period: exit with code 1 rather than be killed with no logs.
- **One shutdown only**, even if SIGTERM and SIGINT both arrive.

Wiring it up, in [src/server.js](examples/09-performance/src/server.js):

```js
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
process.on('uncaughtException', (err) => { logger.fatal({ err }, 'uncaught exception'); shutdown('uncaughtException', { exitCode: 1 }); });
```

### The demo

```js
// file: demos/graceful-shutdown.mjs
// A request is in progress when the platform sends SIGTERM.
import { setTimeout as sleep } from 'node:timers/promises';
import { loud, startServer } from './lib.mjs';
import { spawn } from 'node:child_process';

const server = await startServer({ ...loud, READINESS_DELAY_MS: '100' });
const t0 = performance.now();
const at = () => `${String(Math.round((performance.now() - t0) / 10) * 10).padStart(4)} ms`;
server.child.stdout.on('data', (d) => d.toString().trim().split('\n').forEach((l) => {
  const { msg } = JSON.parse(l); if (msg.startsWith('shutdown')) console.log(`${at()}  server: ${msg}`);
}));
const inFlight = fetch(`${server.url}/slow-io`).then((r) => console.log(`${at()}  in-flight request finished: ${r.status}`));
await sleep(20);
server.child.kill('SIGTERM');
console.log(`${at()}  SIGTERM sent (a 200 ms request is in progress)`);
await sleep(40);
const ready = await fetch(`${server.url}/health/ready`);
console.log(`${at()}  readiness during shutdown: ${ready.status} ${JSON.stringify(await ready.json())}`);
await inFlight;
await sleep(200);
await fetch(`${server.url}/products/1`).then((r) => console.log(`${at()}  new request: ${r.status}`), (e) => console.log(`${at()}  new request: ${e.cause?.code}`));
const code = await new Promise((r) => (server.child.exitCode !== null ? r(server.child.exitCode) : server.child.once('exit', r)));
console.log(`${at()}  exit code ${code}`);
```

```text
$ node demos/graceful-shutdown.mjs
  60 ms  SIGTERM sent (a 200 ms request is in progress)
  60 ms  server: shutdown: started
 120 ms  readiness during shutdown: 503 {"status":"shutting-down"}
 160 ms  server: shutdown: closing server
 250 ms  in-flight request finished: 200
 260 ms  server: shutdown: closed load shedding
 260 ms  server: shutdown: complete
 460 ms  new request: ECONNREFUSED
 460 ms  exit code 0
```

### The bug this demo found

The first version called `server.closeIdleConnections()` once, after `server.close()`. Its output:

```text
 160 ms  server: shutdown: closing server
 260 ms  in-flight request finished: 200
 460 ms  new request: 200
3060 ms  server: shutdown: deadline reached, forcing exit
3090 ms  exit code 1
```

A request **after** `close()` was served, and the process never exited by itself. The cause: `closeIdleConnections()` only closes connections idle
**at that moment**. The keep-alive connection that carried the in-flight request became idle a moment later, stayed open, and the client reused it.
`server.close()` waits for every connection, so it waited for the 65-second keep-alive timeout, and the deadline killed the process with exit code 1.
On a real platform: slow deploys and failed requests on every rollout.

The fix is the `writeHead` hook: once closing, every response carries `Connection: close`, so Node closes each connection right after its response,
and clients do not send another request on it. A test checks that an in-flight keep-alive response gets the header and that shutdown takes well under a
second; removing the hook brings the bug back.

### Checklist

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Resource      │ Close with                                         │
╞═══════════════╪════════════════════════════════════════════════════╡
│ HTTP server   │ server.close() + Connection: close (as above)      │
├───────────────┼────────────────────────────────────────────────────┤
│ WebSockets    │ Send close frames; clients reconnect elsewhere     │
│               │ (8.8)                                              │
├───────────────┼────────────────────────────────────────────────────┤
│ SSE streams   │ End them; browsers reconnect automatically (8.9)   │
├───────────────┼────────────────────────────────────────────────────┤
│ BullMQ        │ await worker.close(): finishes active jobs         │
│ workers       │                                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Database      │ await pool.end() (pg), conn.close() (Mongoose),    │
│ pools         │ $disconnect() (Prisma)                             │
├───────────────┼────────────────────────────────────────────────────┤
│ Redis         │ await redis.quit()                                 │
├───────────────┼────────────────────────────────────────────────────┤
│ Telemetry     │ Flush logs, metrics and traces                     │
└───────────────┴────────────────────────────────────────────────────┘
```

In Docker, run Node directly as PID 1 or with `--init` (or `tini`). A shell wrapper such as `sh -c "node server.js"` may not forward SIGTERM, and the
container is SIGKILLed after its grace period. `npm start` as the container command has the same problem: [section 12.5](12-Production-and-Deployment.md#125-process-management) measures it.

---

## 9.11 Logging

### Introduction

**Structured logging** writes each event as a JSON object with consistent fields, instead of free text. Log tools (Loki, Elasticsearch, Datadog,
CloudWatch) can then filter and aggregate: "all errors for request r-42", "p95 duration per route".

### Code example

```js
// file: src/logger.js
import pino from 'pino';
import { requestContext } from './context.js';

// Structured JSON logs to stdout. The platform (Docker, Kubernetes, a log agent) collects and ships them.
export function createLogger({ level = process.env.LOG_LEVEL ?? 'info', destination } = {}) {
  return pino({
    level,
    base: { service: 'shop-api' },                     // pid and hostname are added by the platform anyway
    timestamp: pino.stdTimeFunctions.isoTime,
    // Every line written during a request carries its request id (chapter 4.14).
    mixin: () => { const id = requestContext.getStore()?.requestId; return id ? { requestId: id } : {}; },
    // Remove secrets and personal data wherever they appear.
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', '*.password', '*.token', '*.cardNumber'],
      censor: '[redacted]',
    },
    // pino serializes the `err` key as { type, message, stack } by default. JSON.stringify(err) would give {}.
  }, destination);
}
```

- **stdout only.** The app does not manage files or log shipping; the platform collects stdout (the "twelve-factor" approach).
- **Levels**: `fatal`, `error`, `warn`, `info`, `debug`, `trace`. Production usually runs at `info`; switch a single instance to `debug` while
  investigating.
- **`mixin`** adds the request id from AsyncLocalStorage ([section 4.14](04-Core-Modules.md#414-asynclocalstorage-request-context)) to **every** line
  written during a request, including lines from deep inside services.
- **`redact`** removes secrets by path. The tests check the `Authorization` and `Cookie` headers and nested `password` and `token` fields.
- **Errors** under the `err` key are serialized with message and stack; `JSON.stringify(error)` gives `{}`. A test checks this.

`pino-http` writes one access-log line per request with method, URL, status and duration (see [src/app.js](examples/09-performance/src/app.js)). A real
line from the tests, wrapped here, with some headers removed:

```text
{"level":30,"time":"2026-12-02T08:11:39.710Z","service":"shop-api","reqId":"r-1",
 "req":{"id":"r-1","method":"GET","url":"/products/1","query":{},"params":{},
        "headers":{"host":"localhost:43351","authorization":"[redacted]","cookie":"[redacted]","x-request-id":"r-1",...},
        "remoteAddress":"::ffff:127.0.0.1","remotePort":60338},
 "requestId":"r-1","res":{"statusCode":200,"headers":{...}},"responseTime":6,"msg":"request completed"}
```

The request id appears twice: `reqId` from pino-http and `requestId` from the mixin. Keep one in your own setup (pino-http's `customAttributeKeys`).

### What to log

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Log                           │ Do not log                         │
╞═══════════════════════════════╪════════════════════════════════════╡
│ One line per request (access  │ Passwords, tokens, API keys,       │
│ log)                          │ cookies                            │
├───────────────────────────────┼────────────────────────────────────┤
│ Errors with stack and context │ Full request or response bodies by │
│ (ids)                         │ default                            │
├───────────────────────────────┼────────────────────────────────────┤
│ Business events (order        │ Personal data beyond what you need │
│ placed: id, total)            │ (GDPR, DPDP)                       │
├───────────────────────────────┼────────────────────────────────────┤
│ State changes (shutdown,      │ Every function call at info level  │
│ circuit opened)               │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Slow operations with their    │ The same error thousands of times  │
│ duration                      │ a second (sample it)               │
└───────────────────────────────┴────────────────────────────────────┘
```

### The cost of logging, measured

```js
// file: demos/logging-cost.mjs
// Writing 200,000 log lines to a pipe. Both variants write the same fields, so the output sizes match.
import { spawnSync } from 'node:child_process';

const variants = {
  'console.log(JSON.stringify(...))': `const os = require('os'); const hostname = os.hostname();
    for (let i = 0; i < 2e5; i++) console.log(JSON.stringify({ level: 30, time: Date.now(), pid: process.pid, hostname, orderId: i, total: 4999, msg: 'order placed' }));`,
  'pino (synchronous, default)': `const log = require('pino')();
    for (let i = 0; i < 2e5; i++) log.info({ orderId: i, total: 4999 }, 'order placed');`,
  'pino (async destination)': `const pino = require('pino'); const dest = pino.destination({ sync: false }); const log = pino(dest);
    for (let i = 0; i < 2e5; i++) log.info({ orderId: i, total: 4999 }, 'order placed'); dest.flushSync();`,
  'pino, level warn (info skipped)': `const log = require('pino')({ level: 'warn' });
    for (let i = 0; i < 2e5; i++) log.info({ orderId: i, total: 4999 }, 'order placed');`,
};
for (const [label, code] of Object.entries(variants)) {
  const t = performance.now();
  const r = spawnSync(process.execPath, ['-e', code], { cwd: process.cwd(), maxBuffer: 1 << 30 });
  console.log(label.padEnd(34), `${String(Math.round(performance.now() - t)).padStart(5)} ms, ${(r.stdout.length / 2 ** 20).toFixed(1)} MB written`);
}
```

```text
$ node demos/logging-cost.mjs
console.log(JSON.stringify(...))    1498 ms, 23.0 MB written
pino (synchronous, default)         1508 ms, 23.0 MB written
pino (async destination)            1610 ms, 23.0 MB written
pino, level warn (info skipped)       95 ms, 0.0 MB written
```

The first version of this demo compared pino with a shorter `console.log` line, and "showed" pino to be slower: it was writing twice as many bytes.
With identical output, the two cost the **same**, and on Node 24 pino was even slower (2058 vs 1343 ms). The fair conclusions:

- **The cost is in producing and writing the bytes.** 200,000 lines took about 1.5 s of CPU. Log less, not just faster.
- **Disabled levels are almost free** (95 ms for 200,000 skipped calls). Use `debug` freely, run at `info`.
- **pino's value is structure, levels, redaction, child loggers and serializers**, not raw speed in this test.
- With stdout connected to a **pipe**, writes on Linux and macOS are **asynchronous** (Node documentation, "A note on process I/O"). If the reader is
  slow, unwritten data accumulates in memory: one more reason not to log large objects.

---

## 9.12 Monitoring

### Introduction

**Monitoring** answers "is the service healthy, and if not, where?" with three kinds of signals:

```text
┌─────────┬───────────────────────────────┬──────────────────────────┐
│ Signal  │ What                          │ Tools                    │
╞═════════╪═══════════════════════════════╪══════════════════════════╡
│ Metrics │ Numbers over time: request    │ Prometheus, Grafana,     │
│         │ rate, latency histogram, CPU  │ Datadog, CloudWatch      │
├─────────┼───────────────────────────────┼──────────────────────────┤
│ Logs    │ Individual events with        │ Loki, Elasticsearch,     │
│         │ details                       │ Datadog                  │
├─────────┼───────────────────────────────┼──────────────────────────┤
│ Traces  │ One request's path across     │ OpenTelemetry, Jaeger,   │
│         │ services, with timings        │ Tempo, Datadog APM       │
└─────────┴───────────────────────────────┴──────────────────────────┘
```

### Code example: metrics with prom-client

```js
// file: src/metrics.js
import client from 'prom-client';

// Prometheus metrics: the server exposes current values at /metrics; Prometheus scrapes them every few seconds.
export function createMetrics() {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry, eventLoopMonitoringPrecision: 10 });   // CPU, memory, GC, event loop lag
  const httpDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration',
    labelNames: ['method', 'route', 'status'],          // route pattern, NOT the URL: /products/:id, not /products/123
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });
  const inFlight = new client.Gauge({ name: 'http_requests_in_flight', help: 'Requests being processed', registers: [registry] });

  const middleware = (req, res, next) => {
    const end = httpDuration.startTimer();
    inFlight.inc();
    res.once('close', () => {
      inFlight.dec();
      end({ method: req.method, route: req.route?.path ? req.baseUrl + req.route.path : 'unmatched', status: res.statusCode });
    });
    next();
  };
  return { registry, middleware, handler: async (req, res) => res.type(registry.contentType).send(await registry.metrics()) };
}
```

- **A histogram** of request durations gives percentiles in queries (`histogram_quantile(0.99, ...)`), and can be summed over all instances; a value
  averaged inside each instance cannot.
- **Label by route pattern** (`/products/:id`), never by URL. With URLs, every product id creates a new time series, and the metrics system runs out of
  memory: this is called **label cardinality**. A test checks that four product ids produce one series.
- **Default metrics** include CPU, memory, GC pauses, active handles, and `nodejs_eventloop_lag_p99_seconds`.
- **`/metrics` is internal**: serve it on a separate port or block it at the load balancer.

### What to watch

```text
┌───────────────┬───────────────┬────────────────────────────────────┐
│ Method        │ For           │ Measures                           │
╞═══════════════╪═══════════════╪════════════════════════════════════╡
│ RED           │ Each service, │ Rate, Errors, Duration (latency)   │
│               │ each endpoint │                                    │
├───────────────┼───────────────┼────────────────────────────────────┤
│ USE           │ Each resource │ Utilization, Saturation, Errors    │
├───────────────┼───────────────┼────────────────────────────────────┤
│ Node-specific │ Each instance │ Event loop lag p99, heap used      │
│               │               │ after GC, GC pause time, active    │
│               │               │ handles                            │
├───────────────┼───────────────┼────────────────────────────────────┤
│ Dependencies  │ Database,     │ Pool waiting count, queue length   │
│               │ Redis, queues │ and age, circuit breaker state     │
└───────────────┴───────────────┴────────────────────────────────────┘
```

### Alerts and SLOs

Alert on **symptoms users feel**, not on every cause:

```text
┌────────────┬───────────────────────────────────────────────────────┐
│ Alert      │ Example threshold                                     │
╞════════════╪═══════════════════════════════════════════════════════╡
│ Error rate │ 5xx above 1% for 5 minutes                            │
├────────────┼───────────────────────────────────────────────────────┤
│ Latency    │ p99 above 500 ms for 10 minutes                       │
├────────────┼───────────────────────────────────────────────────────┤
│ Saturation │ Event loop lag p99 above 200 ms; pool waiting above 0 │
│            │ for 5 minutes                                         │
├────────────┼───────────────────────────────────────────────────────┤
│ Queue age  │ Oldest job older than 5 minutes                       │
├────────────┼───────────────────────────────────────────────────────┤
│ Restarts   │ More than 3 in 15 minutes (often OOM kills: exit 137) │
└────────────┴───────────────────────────────────────────────────────┘
```

A **service level objective (SLO)** states the target ("99.9% of requests under 300 ms over 30 days"). The difference from 100% is the **error budget**:
when it is spent, reliability work takes priority over features.

### Tracing

With several services, a trace shows where time went across them: API 40 ms, then inventory service 300 ms, then its database 280 ms.
**OpenTelemetry** is the standard: its Node SDK instruments http, Express, pg, Mongoose, ioredis and BullMQ automatically, and propagates a trace id in
the `traceparent` header. Put the trace id into your logs (a `mixin` like the request id) to jump from a slow trace to its log lines.

---

## Best practices

1. **Set targets as percentiles**, and load-test against them with warm-up and realistic data.
2. **Profile before optimizing**; change one thing at a time; keep the measurements.
3. **Never block the event loop**; watch event loop lag p99 and max in production.
4. **Compare heap snapshots** to find leaks; look at memory trends after GC, not single readings.
5. **Keep instances stateless** so you can add and remove them freely.
6. **Prefer active readiness checks**; know your load balancer's passive-check behaviour (fail_timeout).
7. **Retry only idempotent requests at the load balancer**; use idempotency keys for the rest.
8. **Shed load when dependencies saturate**; fix CPU saturation with profiling and capacity.
9. **Liveness never checks dependencies**; readiness does, with timeouts.
10. **Graceful shutdown**: readiness off, delay, close with `Connection: close`, cleanup in reverse, deadline below the grace period.
11. **Structured JSON logs to stdout**, request ids on every line, redaction, sensible levels.
12. **Metrics with bounded labels**: histograms by route pattern, plus event loop and dependency metrics.
13. **Alert on symptoms**, define SLOs, and use tracing once you have several services.

---

## Common mistakes

```text
┌──────────────────────────┬─────────────────────┬───────────────────┐
│ Mistake                  │ Result              │ Fix               │
╞══════════════════════════╪═════════════════════╪═══════════════════╡
│ Optimizing without       │ Effort in the wrong │ Profile first     │
│ measuring                │ place               │                   │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Averages instead of      │ Slow users          │ p99, max          │
│ percentiles              │ invisible           │                   │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Benchmarking without     │ JIT effects distort │ Warm up first     │
│ warm-up                  │ results             │                   │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Load generator in the    │ Measures nothing    │ Separate process  │
│ same process             │ useful              │ or machine        │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Sync work in handlers    │ All users wait      │ Async, workers,   │
│                          │                     │ queues            │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Trusting one heap-used   │ False alarms or     │ Trends after GC,  │
│ number                   │ missed leaks        │ snapshot diffs    │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Snapshots on a serving   │ Pauses, memory      │ Remove it from    │
│ instance                 │ spikes              │ the load balancer │
│                          │                     │ first             │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ State in instance memory │ Breaks with more    │ Redis, database,  │
│                          │ instances           │ object storage    │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Sticky sessions to hide  │ Uneven load, lost   │ Shared state      │
│ state                    │ sessions            │                   │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Ignoring fail_timeout    │ Recovered instances │ Active checks,    │
│ and passive checks       │ unused              │ tune timeouts     │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Expecting the LB to      │ Failed writes       │ Idempotency keys  │
│ retry POSTs              │ during crashes      │                   │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Load shedding for CPU    │ Little effect       │ Profile, cache,   │
│ saturation               │                     │ add instances     │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Liveness checks the      │ All instances       │ Readiness only    │
│ database                 │ restarted in an     │                   │
│                          │ outage              │                   │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Health checks behind     │ Healthy busy        │ Register them     │
│ rate limits or shedding  │ instances restarted │ first             │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ server.close() without   │ Shutdown hangs,     │ Close kept-alive  │
│ Connection: close        │ deadline kills it   │ connections       │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Shutdown deadline above  │ SIGKILL without     │ Deadline below it │
│ the grace period         │ logs                │                   │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Shell wrapper as PID 1   │ SIGTERM not         │ node directly,    │
│                          │ forwarded           │ --init            │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Logging secrets or whole │ Data leaks          │ Redaction,        │
│ bodies                   │                     │ allow-lists       │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ JSON.stringify(error)    │ {} in logs          │ err serializer    │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ URLs as metric labels    │ Metrics system      │ Route patterns    │
│                          │ overload            │                   │
├──────────────────────────┼─────────────────────┼───────────────────┤
│ Alerting on every cause  │ Alert fatigue       │ Alert on          │
│                          │                     │ symptoms, SLOs    │
└──────────────────────────┴─────────────────────┴───────────────────┘
```

---

## Key takeaways

- **Measure first**: percentiles, warm-up, a separate load generator, one change at a time.
- **Blocking** shows as every endpoint slowing at once; **waiting** costs nothing.
- **CPU profiles** point at the line: here a regex built per product per request; the fix gave 10.7 times the throughput.
- **Heap snapshot diffs** find leaks; single memory readings mislead.
- **Scale horizontally** with stateless instances; the database is the next limit.
- **Load balancers** need health checks, retries for idempotent requests, and timeouts that agree with Node's.
- **Load shedding** keeps latency predictable when a dependency saturates; it does not fix CPU saturation.
- **Liveness** is about the process; **readiness** is about traffic.
- **Graceful shutdown** needs `Connection: close` on in-flight responses: without it, the server never finished closing.
- **Logs** are structured, correlated and redacted; **metrics** use bounded labels; **traces** connect services.
- Measurement corrected this chapter's own first drafts four times: logging cost, load shedding, event loop detection, and shutdown.

---

## Practical exercises

**1. Read the symptoms.** After a deploy, p99 latency rises from 80 ms to 900 ms on **all** endpoints, CPU is at 95% of one core, event loop lag p99 is
850 ms, and database metrics are normal. What is the likely cause, and what are your next two steps?

<details>
<summary>Solution</summary>

New CPU-heavy synchronous code in a common path: all endpoints are slow and the loop is late, while the database is fine. Next: compare the deploy's diff
for synchronous work (sync APIs, large JSON, regex, loops over large data), and take a CPU profile under production-like load
(`--cpu-prof` on one instance, or a continuous profiler). Roll back if the fix is not quick.

</details>

**2. Profile your own endpoint.** Pick the slowest endpoint of a project you work on. Load-test it with autocannon, record p50, p99 and req/s, then run
the server with `--cpu-prof` under load and read the profile with `demos/analyze-cpuprofile.mjs`. What is the top function by self time, and is it your
code, a library, or the garbage collector?

**3. Find the leak.**

```js
const subscribers = new Map();
app.get('/stream/:orderId', (req, res) => {
  const listener = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  bus.on(`order:${req.params.orderId}`, listener);
  subscribers.set(req.id, { listener, req, res });
});
```

<details>
<summary>Solution</summary>

Nothing is removed when the client disconnects: `bus` keeps the listener, and `subscribers` keeps `req` and `res` (with their sockets and buffers) for
every connection ever opened. In a heap snapshot diff, `ServerResponse`, `IncomingMessage` and `Socket` counts grow with the number of connections. Fix:
`res.on('close', () => { bus.off(eventName, listener); subscribers.delete(req.id); })`, and question whether the map is needed at all.

</details>

**4. Shutdown timings.** Your Kubernetes pod has `terminationGracePeriodSeconds: 30`, the readiness probe runs every 5 s with `failureThreshold: 2`, and the
slowest request takes 8 s. Choose `READINESS_DELAY_MS` and `SHUTDOWN_TIMEOUT_MS`, and explain.

<details>
<summary>Solution</summary>

Readiness must fail twice, 5 s apart, before the pod is removed from the Service endpoints: wait at least 10 to 11 s (`READINESS_DELAY_MS` about 11000).
Then up to 8 s for in-flight requests, plus a few seconds for cleanup: about 21 s in total, so a `SHUTDOWN_TIMEOUT_MS` of 25000 stays below the 30 s grace
period. If the sum does not fit, increase `terminationGracePeriodSeconds` rather than cutting requests. (Kubernetes also removes terminating pods from
endpoints without waiting for probes, but propagation to every node and proxy is not instant, which is why the delay remains useful.)

</details>

**5. Add a metric.** Add a histogram `db_query_duration_seconds` with a `query` label to the repository of chapter 7. Which values may the label take, and
which must it never take?

<details>
<summary>Solution</summary>

Use a small, fixed set of names chosen in code: `products.findById`, `products.list`, `orders.place`. Never the SQL text with values, ids, user input or
anything else unbounded. Measure with `const end = histogram.startTimer({ query: 'products.list' }); try { ... } finally { end(); }`.

</details>

**6. Alert design.** Write three alerts for the checkout service of chapter 8, each with a threshold, a duration, and what the person paged should check
first.

<details>
<summary>Hint</summary>

Think RED for the API (5xx rate, p99 latency), plus the queue (age of the oldest receipt job) and the payment dependency (circuit breaker open). For each,
link a dashboard and the log query filtered by route or request id.

</details>

---

## Related files

- Previous: [08-Advanced-Backend-Concepts.md](08-Advanced-Backend-Concepts.md)
- [00-README.md](00-README.md): roadmap
- [examples/09-performance/](examples/09-performance/): app, demos, tests; [lb/](examples/09-performance/lb/) for nginx
- Next: [10-Testing-and-Code-Quality.md](10-Testing-and-Code-Quality.md): unit, integration and API tests, mocking, coverage, ESLint, SOLID

## Sources

- [Node.js: Profiling Node.js applications](https://nodejs.org/en/learn/getting-started/profiling) and
  [Diagnostics: memory](https://nodejs.org/en/learn/diagnostics/memory)
- [Node.js 26: process I/O](https://nodejs.org/docs/latest-v26.x/api/process.html#a-note-on-process-io),
  [http server.close](https://nodejs.org/docs/latest-v26.x/api/http.html#serverclosecallback)
- [pino](https://getpino.io/), [prom-client](https://github.com/siimon/prom-client), [autocannon](https://github.com/mcollina/autocannon)
- [nginx: HTTP load balancing](https://nginx.org/en/docs/http/load_balancing.html) and
  [ngx_http_upstream_module](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)
- [Kubernetes: liveness, readiness and startup probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)
- [Google SRE book: monitoring distributed systems](https://sre.google/sre-book/monitoring-distributed-systems/)
- [OpenTelemetry for Node.js](https://opentelemetry.io/docs/languages/js/)
