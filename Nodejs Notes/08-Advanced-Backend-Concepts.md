# Chapter 8 — Advanced Backend Concepts

> **Goal:** move slow work out of requests, run scheduled work exactly once across instances, cache safely, push real-time
> updates, and keep a system working when its dependencies fail: queues, caching, WebSockets, Server-Sent Events, the outbox
> pattern, idempotency, retries and circuit breakers.
>
> **Prerequisites:** [Chapter 5](05-Express-and-API-Development.md) (Express) and [chapter 7](07-Database-Integration.md)
> (databases, transactions). The in-process EventEmitter is covered in [section 4.5](04-Core-Modules.md#45-events-and-eventemitter).
>
> **Code:** [examples/08-advanced/](examples/08-advanced/), with BullMQ 6.7.10, ioredis 6.1.0 and ws 8.23.0 pinned.
> `docker compose up -d` starts Redis 8.6 and PostgreSQL 17; `sh run-all.sh` runs 6 demos and 32 tests. Outputs are from Node
> 26.14; everything also passes on Node 24.

---

## Table of contents

- [8.1 Event-driven architecture](#81-event-driven-architecture)
- [8.2 Message queues](#82-message-queues)
- [8.3 BullMQ and Redis](#83-bullmq-and-redis)
- [8.4 Background jobs](#84-background-jobs)
- [8.5 Scheduled jobs and cron](#85-scheduled-jobs-and-cron)
- [8.6 Caching strategies](#86-caching-strategies)
- [8.7 Redis caching](#87-redis-caching)
- [8.8 WebSockets and real-time communication](#88-websockets-and-real-time-communication)
- [8.9 Server-Sent Events](#89-server-sent-events)
- [8.10 Microservices fundamentals](#810-microservices-fundamentals)
- [8.11 Inter-service communication and the outbox pattern](#811-inter-service-communication-and-the-outbox-pattern)
- [8.12 Idempotency](#812-idempotency)
- [8.13 Retry mechanisms](#813-retry-mechanisms)
- [8.14 The circuit breaker pattern](#814-the-circuit-breaker-pattern)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 8.1 Event-driven architecture

### Introduction

In an **event-driven** design, a component announces that something **happened** ("order placed"), and other components react,
without the announcer knowing who they are. The opposite is a **direct call**: checkout calls the email service, then the
loyalty service, then the analytics service, and waits for each.

### Why it matters

Direct calls couple everything: checkout becomes as slow as the slowest step and fails when any of them fails. With events, checkout
does its own job and publishes one event; email, loyalty points and analytics react on their own time, and can fail and retry
independently.

### How it works

```mermaid
flowchart LR
    subgraph direct["Direct calls"]
        c1["Checkout"] --> e1["Email"]
        c1 --> l1["Loyalty"]
        c1 --> a1["Analytics"]
    end
    subgraph events["Events"]
        c2["Checkout"] -->|"order.placed"| b["Queue or broker"]
        b --> e2["Email worker"]
        b --> l2["Loyalty worker"]
        b --> a2["Analytics worker"]
    end
```

```text
┌───────────┬─────────────────────────────────┬──────────────────────┐
│ Term      │ Meaning                         │ Example              │
╞═══════════╪═════════════════════════════════╪══════════════════════╡
│ Command   │ A request to do something; one  │ SendReceipt,         │
│           │ handler; may be refused         │ ChargeCard           │
├───────────┼─────────────────────────────────┼──────────────────────┤
│ Event     │ A fact that already happened;   │ OrderPlaced,         │
│           │ any number of listeners         │ PaymentFailed        │
├───────────┼─────────────────────────────────┼──────────────────────┤
│ Producer  │ Publishes messages              │ The API              │
├───────────┼─────────────────────────────────┼──────────────────────┤
│ Consumer, │ Processes messages              │ The email worker     │
│ worker    │                                 │                      │
├───────────┼─────────────────────────────────┼──────────────────────┤
│ Broker    │ Stores and delivers messages    │ Redis (BullMQ),      │
│           │                                 │ RabbitMQ, Kafka, SQS │
└───────────┴─────────────────────────────────┴──────────────────────┘
```

### Comparison: in-process and distributed events

```text
┌───────────────────────────┬───────────────┬────────────────────────┐
│ Aspect                    │ EventEmitter  │ Message queue or       │
│                           │ (4.5)         │ broker                 │
╞═══════════════════════════╪═══════════════╪════════════════════════╡
│ Survives a crash or       │ No            │ Yes                    │
│ deploy                    │               │                        │
├───────────────────────────┼───────────────┼────────────────────────┤
│ Across processes and      │ No            │ Yes                    │
│ services                  │               │                        │
├───────────────────────────┼───────────────┼────────────────────────┤
│ Retries, delays, dead     │ Write them    │ Built in               │
│ letters                   │ yourself      │                        │
├───────────────────────────┼───────────────┼────────────────────────┤
│ Consistency               │ Immediate     │ Eventual: consumers    │
│                           │               │ react later            │
├───────────────────────────┼───────────────┼────────────────────────┤
│ Cost                      │ None          │ A service to run and   │
│                           │               │ monitor                │
└───────────────────────────┴───────────────┴────────────────────────┘
```

The price of events is **eventual consistency**: right after checkout, the loyalty points may not be updated yet. Design screens and
APIs for that, and keep what must be immediately consistent (stock and order) in one transaction
([section 7.8](07-Database-Integration.md#78-transactions)).

---

## 8.2 Message queues

### Introduction

A **message queue** stores messages until a consumer processes them. Producers and consumers do not need to be running at the same
time, at the same speed, or in the same service.

### Why it matters

Queues absorb spikes (a sale produces 10,000 emails in a minute; workers send them over ten), isolate failures (the email provider is
down; messages wait), and let you scale consumers separately from the API.

### How it works: delivery guarantees

```mermaid
sequenceDiagram
    participant P as Producer
    participant Q as Queue
    participant W as Worker
    P->>Q: add job
    Q->>W: deliver (job is now "active", with a lock)
    W->>W: process
    alt success
        W->>Q: complete (acknowledge)
    else error
        W->>Q: fail: retry later with backoff
    else worker crashes
        Q->>Q: lock expires: job is "stalled", delivered again
    end
```

```text
┌─────────────┬─────────────────────┬────────────────────────────────┐
│ Guarantee   │ Meaning             │ Reality                        │
╞═════════════╪═════════════════════╪════════════════════════════════╡
│ At most     │ Never repeated, may │ Rarely acceptable              │
│ once        │ be lost             │                                │
├─────────────┼─────────────────────┼────────────────────────────────┤
│ At least    │ Never lost, may be  │ What BullMQ, SQS, RabbitMQ     │
│ once        │ repeated            │ give you                       │
├─────────────┼─────────────────────┼────────────────────────────────┤
│ Exactly     │ Never lost, never   │ Not achievable end to end;     │
│ once        │ repeated            │ emulate with at-least-once +   │
│             │                     │ idempotent consumers           │
└─────────────┴─────────────────────┴────────────────────────────────┘
```

**Every consumer must be idempotent**: processing the same message twice must have the same effect as once
([section 8.12](#812-idempotency)). A worker that sends the email and crashes before acknowledging will get the job again.

### Comparison: brokers

```text
┌──────────┬─────────────┬───────────────────────┬───────────────────┐
│ Broker   │ Model       │ Strengths             │ Choose when       │
╞══════════╪═════════════╪═══════════════════════╪═══════════════════╡
│ BullMQ   │ Job queue   │ Retries, delays,      │ Background jobs   │
│ (Redis)  │             │ schedules,            │ in Node apps      │
│          │             │ priorities,           │                   │
│          │             │ Node-first            │                   │
├──────────┼─────────────┼───────────────────────┼───────────────────┤
│ RabbitMQ │ Message     │ Flexible routing,     │ Many services and │
│          │ broker with │ mature, many          │ languages         │
│          │ routing     │ languages             │                   │
├──────────┼─────────────┼───────────────────────┼───────────────────┤
│ Kafka    │ Distributed │ Huge throughput,      │ Event streams,    │
│          │ log         │ replay, ordering per  │ analytics, event  │
│          │             │ partition             │ sourcing          │
├──────────┼─────────────┼───────────────────────┼───────────────────┤
│ AWS SQS  │ Managed     │ Nothing to run,       │ You are on AWS    │
│ / SNS    │ queue and   │ scales                │                   │
│          │ fan-out     │                       │                   │
├──────────┼─────────────┼───────────────────────┼───────────────────┤
│ Postgres │ Table as    │ No new                │ Moderate volume,  │
│ (SKIP    │ queue       │ infrastructure,       │ already on        │
│ LOCKED,  │             │ transactional         │ Postgres          │
│ pg-boss) │             │                       │                   │
└──────────┴─────────────┴───────────────────────┴───────────────────┘
```

---

## 8.3 BullMQ and Redis

### Introduction

**BullMQ** is a job queue for Node.js backed by Redis (or compatible servers such as Valkey). It provides queues, workers, retries with
backoff, delayed and scheduled jobs, priorities, rate limits, flows (parent and child jobs) and events.

### BullMQ 6

Version 6 (July 2026) changed things that most tutorials still show the old way. From its changelog:

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Change in v6                       │ What to do                    │
╞════════════════════════════════════╪═══════════════════════════════╡
│ ioredis is no longer a dependency  │ npm install ioredis (or       │
│                                    │ redis, with its adapter)      │
├────────────────────────────────────┼───────────────────────────────┤
│ Repeatable jobs and the repeat     │ Use job schedulers:           │
│ option are removed                 │ upsertJobScheduler            │
├────────────────────────────────────┼───────────────────────────────┤
│ debounce option removed            │ Use deduplication             │
├────────────────────────────────────┼───────────────────────────────┤
│ Job#discard() removed              │ Throw UnrecoverableError      │
├────────────────────────────────────┼───────────────────────────────┤
│ Queue#client and similar Redis     │ getBackend() if you really    │
│ internals removed                  │ need them                     │
├────────────────────────────────────┼───────────────────────────────┤
│ New pluggable backends, including  │ Redis remains the default     │
│ PostgreSQL                         │                               │
└────────────────────────────────────┴───────────────────────────────┘
```

### Code example: a queue and a worker

```js
// file: src/queue/email-queue.js
import { Queue, UnrecoverableError, Worker } from 'bullmq';

const connection = (url) => {
  const u = new URL(url);
  // Workers block on Redis; BullMQ requires maxRetriesPerRequest: null for their connections.
  return { host: u.hostname, port: Number(u.port || 6379), maxRetriesPerRequest: null };
};

export function createEmailQueue(redisUrl = process.env.REDIS_URL, name = 'emails') {
  return new Queue(name, {
    connection: connection(redisUrl),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 1_000 },     // 1 s, 2 s, 4 s, 8 s between attempts
      removeOnComplete: { age: 3600, count: 1000 },       // keep Redis memory bounded
      removeOnFail: { age: 7 * 24 * 3600 },               // keep failures a week for inspection
    },
  });
}

export function sendReceiptJob(queue, order) {
  // jobId makes the job idempotent: adding the same order twice creates one job.
  return queue.add('receipt', { orderId: order.id, email: order.email }, { jobId: `receipt-${order.id}` });
}

export function createEmailWorker(sendEmail, { redisUrl = process.env.REDIS_URL, name = 'emails', concurrency = 5 } = {}) {
  return new Worker(name, async (job) => {
    if (!/^[^@\s]+@[^@\s]+$/.test(job.data.email ?? '')) {
      throw new UnrecoverableError(`invalid email for order ${job.data.orderId}`);   // retrying cannot help
    }
    await job.updateProgress(50);
    const messageId = await sendEmail(job.data);              // must be safe to repeat: see the chapter
    return { messageId };
  }, { connection: connection(redisUrl), concurrency });
}
```

Line by line:

- **`maxRetriesPerRequest: null`** is required for worker connections, which wait on blocking Redis commands.
- **`attempts` and exponential `backoff`**: a failed job is retried after 1, 2, 4, 8 seconds, then marked failed.
- **`removeOnComplete` and `removeOnFail`**: without them, every finished job stays in Redis forever and memory grows without limit.
  Failed jobs are kept longer, for investigation.
- **`jobId`** makes adding idempotent: adding the receipt for order 2 twice gives one job. Tests confirm it.
- **`UnrecoverableError`**: an invalid email will never succeed, so the job fails at once instead of retrying 5 times. The test checks
  `attemptsMade` is 1.
- **`concurrency: 5`**: one worker process runs up to 5 jobs at a time. It is concurrency on one thread
  ([section 3.12](03-NodeJS-Internals.md#312-how-nodejs-handles-concurrency)): right for I/O-bound jobs. CPU-heavy jobs need
  `concurrency: 1` and more worker processes, or sandboxed processors.

From the tests:

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Scenario                   │ Result                                │
╞════════════════════════════╪═══════════════════════════════════════╡
│ Job added, worker running  │ Processed; result { messageId }       │
│                            │ returned                              │
├────────────────────────────┼───────────────────────────────────────┤
│ Same order added twice     │ One job (same id)                     │
├────────────────────────────┼───────────────────────────────────────┤
│ Fails twice, then succeeds │ Done after 3 attempts                 │
├────────────────────────────┼───────────────────────────────────────┤
│ Invalid email              │ Failed after 1 attempt                │
│                            │ (UnrecoverableError)                  │
└────────────────────────────┴───────────────────────────────────────┘
```

### Running workers in production

- Run workers as **separate processes** (or containers) from the API, so that heavy jobs cannot slow down requests and each scales on
  its own.
- On shutdown, call **`await worker.close()`**: it stops taking jobs and waits for active ones (chapter 9).
- **Monitor** queue length, wait time, failure rate and stalled jobs. A growing queue means workers cannot keep up.
- npm 12 flags an optional native add-on used by BullMQ's serializer (`msgpackr-extract`) for its install script. It is optional:
  BullMQ works without it, using the pure-JavaScript code. Approve it only if you measured that you need it
  ([section 1.9](01-NodeJS-Fundamentals.md#19-npm-npx-and-packagejson)).

---

## 8.4 Background jobs

### Introduction

A **background job** is work done **after** responding to the user, by a worker: emails, PDFs, image processing, exports, webhooks to
partners, search indexing.

### Why it matters

```js
// file: demos/queue-api.mjs
// The same endpoint, sending the receipt inline or through a queue.
import express from 'express';
import { QueueEvents } from 'bullmq';
import { setTimeout as sleep } from 'node:timers/promises';
import { createEmailQueue, createEmailWorker, sendReceiptJob } from '../src/queue/email-queue.js';

const sendEmail = async () => { await sleep(800); return 'smtp-123'; };   // a slow email provider
const queue = createEmailQueue(undefined, 'emails-demo');
await queue.obliterate({ force: true });
const worker = createEmailWorker(sendEmail, { name: 'emails-demo' });
const events = new QueueEvents('emails-demo', { connection: { host: new URL(process.env.REDIS_URL).hostname, port: 6379 } });

let nextId = 1;
const app = express();
app.post('/orders-inline', async (req, res) => { const id = nextId++; await sendEmail({ orderId: id }); res.status(201).json({ id }); });
app.post('/orders-queued', async (req, res) => {
  const id = nextId++;
  await sendReceiptJob(queue, { id, email: 'asha@example.com' });
  res.status(201).json({ id });
});
const server = app.listen(0);
await new Promise((r) => server.once('listening', r));
for (const path of ['/orders-inline', '/orders-queued']) {
  const t = performance.now();
  const { id } = await (await fetch(`http://localhost:${server.address().port}${path}`, { method: 'POST' })).json();
  console.log(`${path.padEnd(15)} responded in ${Math.round(performance.now() - t)} ms`);
  if (path.endsWith('queued')) {
    const job = await queue.getJob(`receipt-${id}`);
    const t2 = performance.now();
    const result = await job.waitUntilFinished(events);
    console.log(`  the worker sent the email ${Math.round(performance.now() - t2)} ms after the response:`, result);
  }
}
server.close();
await worker.close(); await events.close(); await queue.obliterate({ force: true }); await queue.close();
```

```text
$ node demos/queue-api.mjs
/orders-inline  responded in 871 ms
/orders-queued  responded in 16 ms
  the worker sent the email 804 ms after the response: { messageId: 'smtp-123' }
```

With the email inline, every checkout waits for the email provider, and fails when it is down. Queued, checkout responds in 16 ms and
the email follows.

### What belongs in a background job

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Work                        │ Inline or background?                │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Validate and save the order │ Inline: the user needs the result    │
├─────────────────────────────┼──────────────────────────────────────┤
│ Charge the card             │ Usually inline, with idempotency; or │
│                             │ background with status updates       │
├─────────────────────────────┼──────────────────────────────────────┤
│ Send confirmation email     │ Background                           │
├─────────────────────────────┼──────────────────────────────────────┤
│ Generate an invoice PDF     │ Background                           │
├─────────────────────────────┼──────────────────────────────────────┤
│ Resize uploaded images      │ Background                           │
├─────────────────────────────┼──────────────────────────────────────┤
│ Export 100,000 rows         │ Background, then notify (SSE, email) │
├─────────────────────────────┼──────────────────────────────────────┤
│ Call a slow partner API     │ Background, with retries             │
└─────────────────────────────┴──────────────────────────────────────┘
```

### Rules for job handlers

1. **Idempotent**: running twice has the same effect. Check before acting ("is the receipt already sent?"), or pass an idempotency key to
   the provider.
2. **Small payloads**: put ids in the job, not whole objects. Load fresh data when processing; it may have changed.
3. **Timeouts** on everything the job calls.
4. **Distinguish permanent errors** (UnrecoverableError) from temporary ones (throw, retry).
5. **Report status** when users wait for the result: job progress, a status table, or SSE ([section 8.9](#89-server-sent-events)).

---

## 8.5 Scheduled jobs and cron

### Introduction

**Scheduled jobs** run at times or intervals: nightly reports, hourly cleanups, reminder emails. **Cron expressions** describe the times:
`0 2 * * *` means 02:00 every day.

### Why it matters: the multi-instance problem

```js
// file: demos/scheduled-jobs.mjs
// Three instances of the same app, each "scheduling" a nightly report.
import { Queue, Worker } from 'bullmq';
import { setTimeout as sleep } from 'node:timers/promises';
const connection = { host: new URL(process.env.REDIS_URL).hostname, port: 6379, maxRetriesPerRequest: null };

// 1. setInterval in every instance: every instance runs the job.
let runs = 0;
const timers = [1, 2, 3].map(() => setInterval(() => { runs++; }, 500));
await sleep(1600);
timers.forEach(clearInterval);
console.log(`setInterval in 3 instances : ${runs} report runs in 1.6 s (3 per tick)`);

// 2. A BullMQ job scheduler: every instance upserts the same scheduler id; Redis keeps one.
const name = 'reports-demo';
const queues = [1, 2, 3].map(() => new Queue(name, { connection }));
await queues[0].obliterate({ force: true });
let jobRuns = 0;
const workers = [1, 2, 3].map(() => new Worker(name, async () => { jobRuns++; }, { connection }));
for (const q of queues) {
  await q.upsertJobScheduler('nightly-report', { every: 500 }, { name: 'sales-report', data: { format: 'csv' } });
  // in production: { pattern: '0 2 * * *', tz: 'Asia/Kolkata' } = every day at 02:00
}
await sleep(1600);
console.log(`job scheduler, 3 instances: ${jobRuns} report runs in 1.6 s (1 per tick)`);
console.log('schedulers stored:', (await queues[0].getJobSchedulers()).map((s) => `${s.key} every ${s.every} ms`));
await Promise.all(workers.map((w) => w.close()));
await queues[0].obliterate({ force: true });
await Promise.all(queues.map((q) => q.close()));
```

```text
$ node demos/scheduled-jobs.mjs
setInterval in 3 instances : 9 report runs in 1.6 s (3 per tick)
job scheduler, 3 instances: 4 report runs in 1.6 s (1 per tick)
schedulers stored: [ 'nightly-report every 500 ms' ]
```

A timer or `node-cron` inside the app runs in **every instance**: with 3 instances, the nightly report is generated and emailed three
times. A BullMQ **job scheduler** is stored in Redis under an id; every instance can "upsert" it at startup, but only one job is created
per tick, and only one worker processes it. (The first run happens immediately, then every 500 ms: 4 runs in 1.6 s.)

### Options

```text
┌────────────────────────┬────────────┬──────────────────────────────┐
│ Option                 │ Runs once  │ Notes                        │
│                        │ across     │                              │
│                        │ instances? │                              │
╞════════════════════════╪════════════╪══════════════════════════════╡
│ setInterval, node-cron │ No         │ Fine for one instance, or    │
│ in the app             │            │ per-instance work (refresh a │
│                        │            │ local cache)                 │
├────────────────────────┼────────────┼──────────────────────────────┤
│ BullMQ job scheduler   │ Yes        │ Retries, history, time       │
│                        │            │ zones; needs Redis           │
├────────────────────────┼────────────┼──────────────────────────────┤
│ Kubernetes CronJob,    │ Yes        │ Starts a container; good for │
│ cloud scheduler        │            │ long batch work              │
├────────────────────────┼────────────┼──────────────────────────────┤
│ Database lock          │ Yes        │ If you have no queue         │
│ (pg_advisory_lock)     │            │                              │
│ around the job         │            │                              │
└────────────────────────┴────────────┴──────────────────────────────┘
```

### Rules

- **Time zones**: say `tz: 'Asia/Kolkata'` explicitly. "02:00" in UTC is 07:30 in India. Watch daylight-saving changes in zones that have
  them: some times happen twice or never.
- **Overlap**: a job that takes longer than its interval must not start twice. A queue handles this; a timer does not
  ([section 4.12](04-Core-Modules.md#412-timers)).
- **Missed runs**: decide what happens if the system was down at 02:00. Make jobs work on "everything not yet processed" rather than
  "yesterday", so a late run still does the right thing.
- **Idempotent** again: a retried nightly job must not double-charge subscriptions.

---

## 8.6 Caching strategies

### Introduction

A **cache** keeps a copy of data in a faster place, to avoid recomputing or refetching it. The hard parts are deciding **what** may be
stale, for **how long**, and how to **invalidate** it.

### Where to cache

```mermaid
flowchart LR
    b["Browser cache"] --> cdn["CDN"] --> lb["Reverse proxy"] --> app["App memory (LRU)"] --> r["Redis"] --> db[("Database")]
```

```text
┌─────────────┬───────────┬──────────────────────┬───────────────────┐
│ Layer       │ Shared by │ Good for             │ Watch out         │
╞═════════════╪═══════════╪══════════════════════╪═══════════════════╡
│ Browser,    │ Users, or │ Public pages,        │ Never cache       │
│ CDN (HTTP   │ everyone  │ images, public API   │ private data      │
│ headers)    │           │ responses            │ publicly          │
├─────────────┼───────────┼──────────────────────┼───────────────────┤
│ App memory  │ One       │ Tiny, hot, rarely    │ Each instance has │
│ (LRU, 2.10) │ process   │ changing data        │ its own copy      │
│             │           │ (config, feature     │                   │
│             │           │ flags)               │                   │
├─────────────┼───────────┼──────────────────────┼───────────────────┤
│ Redis       │ All       │ Query results,       │ A network hop;    │
│             │ instances │ sessions, rate       │ memory limits     │
│             │           │ limits               │                   │
├─────────────┼───────────┼──────────────────────┼───────────────────┤
│ Database's  │ Everyone  │ Automatic            │ Not something you │
│ own cache   │           │                      │ control directly  │
└─────────────┴───────────┴──────────────────────┴───────────────────┘
```

### Patterns

```text
┌────────────────────────┬─────────────────────┬─────────────────────┐
│ Pattern                │ How                 │ Trade-off           │
╞════════════════════════╪═════════════════════╪═════════════════════╡
│ Cache-aside (lazy      │ Read cache; on miss │ Simple, common;     │
│ loading)               │ load from DB and    │ first request is    │
│                        │ store               │ slow; can be stale  │
├────────────────────────┼─────────────────────┼─────────────────────┤
│ Read-through           │ Cache library loads │ Same, hidden in a   │
│                        │ on miss             │ library             │
├────────────────────────┼─────────────────────┼─────────────────────┤
│ Write-through          │ Write DB and cache  │ Fresh reads; slower │
│                        │ together            │ writes              │
├────────────────────────┼─────────────────────┼─────────────────────┤
│ Write-behind           │ Write cache, DB     │ Fast writes; data   │
│                        │ later               │ loss risk           │
├────────────────────────┼─────────────────────┼─────────────────────┤
│ Refresh-ahead /        │ Serve stale,        │ Fast; briefly stale │
│ stale-while-revalidate │ refresh in          │                     │
│                        │ background          │                     │
└────────────────────────┴─────────────────────┴─────────────────────┘
```

### Invalidation

```text
┌─────────────┬──────────────────────────────────────────────────────┐
│ Strategy    │ When to use                                          │
╞═════════════╪══════════════════════════════════════════════════════╡
│ TTL only    │ Data where some staleness is acceptable (product     │
│             │ list for 60 s)                                       │
├─────────────┼──────────────────────────────────────────────────────┤
│ Delete on   │ Change product, delete its key; next read reloads    │
│ write       │                                                      │
├─────────────┼──────────────────────────────────────────────────────┤
│ Versioned   │ product:7:v12; bump the version on change; old keys  │
│ keys        │ expire                                               │
├─────────────┼──────────────────────────────────────────────────────┤
│ Events      │ Publish product.updated; listeners delete keys in    │
│             │ every service                                        │
└─────────────┴──────────────────────────────────────────────────────┘
```

Deleting on write has a race: a reader loads the **old** value just before the write, and stores it just **after** the delete. A short TTL
on every key limits how long such a stale value can survive. Always set a TTL, even with explicit invalidation.

### HTTP caching for APIs

For public, read-heavy endpoints, let browsers and CDNs do the work:

```js
res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');   // product catalog
res.set('Cache-Control', 'private, no-store');                                // anything user-specific
```

Express already adds ETags ([section 5.3](05-Express-and-API-Development.md#53-the-request-and-response-lifecycle)). A CDN with
`max-age=60` can absorb most of the traffic of a popular product page.

---

## 8.7 Redis caching

### Introduction

Redis is an in-memory data store used for caching, sessions, rate limits, locks, pub/sub and queues. Single commands are atomic, which
makes it a good coordination point for several instances.

### Code example: cache-aside with protection

```js
// file: src/cache/cache.js
import { randomUUID } from 'node:crypto';

// Cache-aside on Redis:
//   - each key expires (TTL with random jitter, so keys created together do not expire together)
//   - concurrent misses in one process share one load (single flight)
//   - concurrent misses across processes: one loads, the others wait briefly for its result (a short Redis lock)
//   - if Redis fails, the loader is called directly: the cache must never be required for correctness
export function createCache(redis, { prefix = 'cache:', defaultTtlSec = 60, jitter = 0.1, lockMs = 5_000, log = () => {} } = {}) {
  const inflight = new Map();
  const stats = { hits: 0, misses: 0, loads: 0, errors: 0 };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function safe(op, fallback) {
    try { return await op(); } catch (err) { stats.errors++; log({ msg: 'cache unavailable', err: err.message }); return fallback; }
  }
  const ttlFor = (ttl) => Math.max(1, Math.round(ttl * (1 + (Math.random() * 2 - 1) * jitter)));

  async function loadAndStore(key, ttl, loader) {
    const lockKey = `${prefix}lock:${key}`, token = randomUUID();
    const gotLock = await safe(() => redis.set(lockKey, token, 'PX', lockMs, 'NX'), 'OK');
    if (gotLock !== 'OK') {
      // Someone else is loading: wait for their value, but not forever.
      for (let i = 0; i < 20; i++) {
        await sleep(25);
        const cached = await safe(() => redis.get(prefix + key), null);
        if (cached !== null) { stats.hits++; return JSON.parse(cached); }
      }
    }
    try {
      stats.loads++;
      const value = await loader();
      if (value !== undefined) await safe(() => redis.set(prefix + key, JSON.stringify(value), 'EX', ttlFor(ttl)), null);
      return value;
    } finally {
      // Delete the lock only if it is still ours (it may have expired and been taken by someone else).
      await safe(() => redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0", 1, lockKey, token), 0);
    }
  }

  return {
    stats,
    async getOrLoad(key, loader, { ttlSec = defaultTtlSec } = {}) {
      const cached = await safe(() => redis.get(prefix + key), null);
      if (cached !== null) { stats.hits++; return JSON.parse(cached); }
      stats.misses++;
      if (inflight.has(key)) return inflight.get(key);
      const promise = loadAndStore(key, ttlSec, loader).finally(() => inflight.delete(key));
      inflight.set(key, promise);
      return promise;
    },
    async invalidate(...keys) {
      if (keys.length) await safe(() => redis.del(...keys.map((k) => prefix + k)), 0);
    },
  };
}
```

What each part protects against:

```text
┌───────────────────┬───────────────────────────┬────────────────────┐
│ Part              │ Problem                   │ Test               │
╞═══════════════════╪═══════════════════════════╪════════════════════╡
│ TTL on every key  │ Stale data forever;       │ TTL between 80 and │
│                   │ memory growth             │ 120 s for a 100 s  │
│                   │                           │ setting            │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Jitter on the TTL │ Keys created together     │ TTLs differ        │
│                   │ expire together: a wave   │                    │
│                   │ of misses                 │                    │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Single flight     │ 100 concurrent misses in  │ 100 calls, 1 load  │
│ (inflight map)    │ one process = 100 DB      │                    │
│                   │ queries                   │                    │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Redis lock (SET   │ The same, across          │ 3 instances x 10   │
│ NX PX)            │ instances                 │ calls, 1 load      │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Lock released     │ Deleting a lock that      │ Lua                │
│ only by its owner │ expired and was taken by  │ compare-and-delete │
│                   │ another                   │                    │
├───────────────────┼───────────────────────────┼────────────────────┤
│ undefined and     │ A failure cached for the  │ Next call loads    │
│ errors not cached │ TTL                       │ again              │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Redis failures    │ Cache down = site down    │ Works with Redis   │
│ fall back to the  │                           │ unreachable; 50    │
│ loader            │                           │ calls, 1 load      │
└───────────────────┴───────────────────────────┴────────────────────┘
```

A **cache stampede** (thundering herd) is the classic failure: a popular key expires, thousands of requests miss at once, and they all hit
the database together, often right when it is busiest. Single flight, the lock and jitter together prevent it.

### Results

```js
// file: demos/cache-latency.mjs
import { createRedis } from '../src/redis.js';
import { createCache } from '../src/cache/cache.js';
import { setTimeout as sleep } from 'node:timers/promises';

const redis = createRedis();
await redis.del('cache:product:7');
const cache = createCache(redis);
const loadFromDatabase = async () => { await sleep(40); return { id: 7, name: 'Keyboard', priceInCents: 4999 }; };   // a 40 ms query

const time = async (label) => {
  const t = performance.now();
  await cache.getOrLoad('product:7', loadFromDatabase, { ttlSec: 60 });
  console.log(label.padEnd(12), `${(performance.now() - t).toFixed(1)} ms`);
};
await time('miss');
await time('hit');
await time('hit');
console.log('stats:', cache.stats, '| TTL:', await redis.ttl('cache:product:7'), 's');
await redis.quit();
```

```text
$ node demos/cache-latency.mjs
miss         44.4 ms
hit          0.4 ms
hit          0.4 ms
stats: { hits: 2, misses: 1, loads: 1, errors: 0 } | TTL: 57 s
```

### Practices

- **Key names**: `app:entity:id[:variant]`, for example `shop:product:7` or `shop:product-list:books:page1`. A prefix per app lets several
  share one Redis.
- **Serialize carefully**: JSON loses `Date` (it becomes a string) and `BigInt` (throws). Cache plain data.
- **Never cache per-user data under a shared key**. Include the user id, or do not cache it.
- **Set `maxmemory` and an eviction policy** (`allkeys-lru` for a pure cache). Without them, Redis grows until it is killed.
- **Measure the hit rate.** A cache with 20% hits adds a network hop to 80% of requests for little benefit.
- **Licensing**: Redis 8 is available under AGPL and other licenses; **Valkey** is a BSD-licensed fork that BullMQ and ioredis also
  support. Managed services (ElastiCache, Memorystore, Upstash) avoid the question.

---

## 8.8 WebSockets and real-time communication

### Introduction

A **WebSocket** is a full-duplex connection: after an HTTP "upgrade" handshake, client and server can both send messages at any time, over
one long-lived TCP connection.

### Why it matters

Chat, collaborative editing, live dashboards, multiplayer features and live auctions need the server to push data immediately, and often
the client to send frequently too.

### How it works

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Node instance A
    participant R as Redis pub/sub
    participant S2 as Node instance B
    participant B2 as Other browser
    B->>S: GET /?token=... Upgrade: websocket
    S->>S: authenticate before accepting
    S-->>B: 101 Switching Protocols
    B2->>S2: (connected to the other instance)
    B->>S: message "hello"
    S->>R: PUBLISH room:support
    R-->>S: message
    R-->>S2: message
    S2-->>B2: "hello"
    S-->>B: "hello"
```

### Code example

```js
// file: src/realtime/ws-server.js
import { WebSocketServer } from 'ws';

// A WebSocket server for a chat-like "store support" room.
//  - authenticates during the HTTP upgrade, before a socket exists
//  - removes dead connections with ping/pong
//  - fans out through Redis pub/sub, so clients on different instances see each other's messages
//  - drops slow consumers instead of buffering without limit
export function attachWebSocketServer(server, { publisher, subscriber, authenticate, heartbeatMs = 30_000, maxBufferedBytes = 1 << 20 }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', async (req, socket, head) => {
    const user = await authenticate(req).catch(() => null);
    if (!user) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => { ws.user = user; wss.emit('connection', ws); });
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (raw, isBinary) => {
      if (isBinary) return ws.close(1003, 'text only');
      let msg;
      try { msg = JSON.parse(raw); } catch { return ws.close(1007, 'invalid JSON'); }
      if (typeof msg.text !== 'string' || msg.text.length > 500) return;
      publisher.publish('room:support', JSON.stringify({ from: ws.user.name, text: msg.text, at: Date.now() }));
    });
  });

  subscriber.subscribe('room:support');
  subscriber.on('message', (channel, message) => {
    if (channel !== 'room:support') return;
    for (const ws of wss.clients) {
      if (ws.readyState !== ws.OPEN) continue;
      if (ws.bufferedAmount > maxBufferedBytes) { ws.terminate(); continue; }   // too slow: protect the server
      ws.send(message);
    }
  });

  const interval = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }       // no pong since the last ping: the connection is dead
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatMs);
  wss.on('close', () => clearInterval(interval));
  return wss;
}
```

Line by line:

- **Authenticate during the upgrade**, using `noServer` and the server's `upgrade` event. Rejecting with a 401 before the socket exists is
  cheaper and safer than accepting and closing. Browsers cannot set an `Authorization` header on WebSockets; common choices are a
  short-lived token in the URL (keep it out of logs) or the session cookie (then check the `Origin` header: CSRF applies to WebSockets
  too).
- **`maxPayload`**: without it, one message can be very large.
- **Validate every message**, like an HTTP body.
- **Heartbeat**: a connection can die without a close (a phone goes into a tunnel). Ping every 30 s; terminate sockets that did not answer
  the last ping. Otherwise dead connections pile up, with their memory.
- **Backpressure**: `bufferedAmount` is data queued for a slow client. Disconnecting a client above 1 MB protects the server
  ([section 3.11](03-NodeJS-Internals.md#311-backpressure)).
- **Redis pub/sub** delivers every message to every instance, which forwards it to its own clients. The test connects one client to each of
  two instances, and a message from the first reaches the second. A test also checks that a bad token is refused.

### Scaling WebSockets

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Concern       │ Solution                                           │
╞═══════════════╪════════════════════════════════════════════════════╡
│ Clients on    │ Pub/sub between instances (Redis, NATS), or a      │
│ different     │ managed service                                    │
│ instances     │                                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Load balancer │ Must support upgrades; long idle timeouts; sticky  │
│               │ sessions only if your protocol needs them          │
├───────────────┼────────────────────────────────────────────────────┤
│ Deploys       │ Connections drop: clients must reconnect with      │
│               │ backoff and resume                                 │
├───────────────┼────────────────────────────────────────────────────┤
│ Connection    │ Each costs memory and a file descriptor; check     │
│ count         │ ulimit -n (3.3)                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Authorization │ Check on every message that the user may act on    │
│               │ that room or document                              │
└───────────────┴────────────────────────────────────────────────────┘
```

### Comparison: ws and Socket.IO

```text
┌────────────────────────┬───────────────────┬───────────────────────┐
│ Aspect                 │ ws                │ Socket.IO             │
╞════════════════════════╪═══════════════════╪═══════════════════════╡
│ Protocol               │ Plain WebSocket   │ Its own protocol on   │
│                        │                   │ top                   │
├────────────────────────┼───────────────────┼───────────────────────┤
│ Browser client         │ Built-in          │ socket.io-client      │
│                        │ WebSocket         │ required              │
├────────────────────────┼───────────────────┼───────────────────────┤
│ Rooms,                 │ Write them        │ Built in              │
│ acknowledgements,      │                   │                       │
│ reconnection           │                   │                       │
├────────────────────────┼───────────────────┼───────────────────────┤
│ Fallback without       │ No                │ Long polling          │
│ WebSocket              │                   │                       │
├────────────────────────┼───────────────────┼───────────────────────┤
│ Multi-instance         │ Your pub/sub      │ Redis adapter         │
├────────────────────────┼───────────────────┼───────────────────────┤
│ Choose for             │ Simple push,      │ Rich real-time apps   │
│                        │ standard clients  │                       │
└────────────────────────┴───────────────────┴───────────────────────┘
```

Node 22+ has a built-in **WebSocket client** (used in the tests); a **server** still needs a library.

---

## 8.9 Server-Sent Events

### Introduction

**Server-Sent Events (SSE)** is a one-way stream from server to browser over ordinary HTTP. The browser's `EventSource` reconnects
automatically and resumes from the last event id.

### Why it matters

Most "real-time" features only need **server to client**: order status, notifications, progress of an export, live prices. SSE does that
with plain HTTP: no upgrade, works with HTTP/2, passes through most proxies, and reconnection is built into the browser.

### How it works: the wire format

```js
// file: demos/sse-raw.mjs
// What an SSE stream looks like on the wire.
import express from 'express';
import { createRedis } from '../src/redis.js';
import { sseHandler } from '../src/realtime/sse.js';

const sub = createRedis(), pub = createRedis();
const app = express();
app.get('/orders/:id/events', sseHandler(sub, { heartbeatMs: 150, historyFor: async () => [{ id: 1, type: 'status', data: { status: 'paid' } }] }));
const server = app.listen(0, async () => {
  const ac = new AbortController();
  const res = await fetch(`http://localhost:${server.address().port}/orders/42/events`, { signal: ac.signal });
  setTimeout(() => pub.publish('order:42', JSON.stringify({ id: 2, type: 'status', data: { status: 'shipped' } })), 100);
  setTimeout(() => ac.abort(), 400);
  let text = '';
  try { for await (const chunk of res.body) text += Buffer.from(chunk).toString(); } catch { /* aborted */ }
  console.log(text.trimEnd());
  server.close(); server.closeAllConnections(); await sub.quit(); await pub.quit();
});
```

```text
$ node demos/sse-raw.mjs
retry: 2000

id: 1
event: status
data: {"status":"paid"}

id: 2
event: status
data: {"status":"shipped"}

: ping

: ping
```

- Each event is a few `field: value` lines, ended by an **empty line**.
- `id` lets the browser send `Last-Event-ID` when it reconnects, so the server can replay what was missed.
- `event` names the event type (`source.addEventListener('status', ...)` in the browser).
- Lines starting with `:` are comments: used as **heartbeats**, so that proxies do not close an idle connection.
- `retry` tells the browser how long to wait before reconnecting.

### Code example

```js
// file: src/realtime/sse.js
// Server-Sent Events: a long-lived HTTP response that the server keeps writing events to.
// Events come from Redis pub/sub, so an event published by any instance reaches clients on every instance.
// One subscriber connection serves all streams of this instance; channels are counted, and
// unsubscribed when their last stream closes.
export function sseHandler(subscriber, { heartbeatMs = 15_000, historyFor } = {}) {
  const watchers = new Map();                          // channel -> number of open streams

  return async (req, res) => {
    const channel = `order:${req.params.id}`;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',                      // tell nginx not to buffer the stream
    });
    res.write('retry: 2000\n\n');                      // reconnect after 2 s if the connection drops

    const send = ({ id, type, data }) => res.write(`id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`);

    // Resume: the browser sends Last-Event-ID after a reconnect; replay what was missed.
    const lastId = Number(req.get('last-event-id') ?? 0);
    for (const event of (await historyFor?.(req.params.id)) ?? []) if (event.id > lastId) send(event);

    const onMessage = (ch, message) => { if (ch === channel) send(JSON.parse(message)); };
    subscriber.on('message', onMessage);
    watchers.set(channel, (watchers.get(channel) ?? 0) + 1);
    if (watchers.get(channel) === 1) await subscriber.subscribe(channel);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), heartbeatMs);   // comments keep proxies from closing idle streams

    res.on('close', () => {                            // the client went away: clean up everything
      clearInterval(heartbeat);
      subscriber.off('message', onMessage);
      const left = watchers.get(channel) - 1;
      if (left > 0) return watchers.set(channel, left);
      watchers.delete(channel);
      subscriber.unsubscribe(channel).catch(() => {});
    });
  };
}
```

The tests check that:

- An event published to Redis by one instance reaches a client connected to **another** instance.
- After a reconnect with `Last-Event-ID: 1`, only event 2 is replayed from history.
- Two clients watching **different orders** on the same instance each get only their own events.
- When the last stream for an order closes, that Redis channel is **unsubscribed**.

The last two tests came from a bug in the first version: it unsubscribed a channel only when no listener was left **for any order**, so a
busy instance would have stayed subscribed to every order ever watched.

Production notes: disable response buffering in proxies (`X-Accel-Buffering: no` for nginx), do not compress the stream with middleware that
buffers, and remember that each open stream is an open connection. Over HTTP/1.1, browsers allow about 6 connections per domain, shared
by all tabs; HTTP/2 removes that limit.

### Comparison: real-time options

```text
┌───────────┬──────────┬──────────┬─────────────────┬────────────────┐
│ Need      │ Polling  │ Long     │ SSE             │ WebSocket      │
│           │          │ polling  │                 │                │
╞═══════════╪══════════╪══════════╪═════════════════╪════════════════╡
│ Server to │ Delayed  │ Yes      │ Yes             │ Yes            │
│ client    │          │          │                 │                │
│ updates   │          │          │                 │                │
├───────────┼──────────┼──────────┼─────────────────┼────────────────┤
│ Client to │ Normal   │ Normal   │ Normal requests │ Yes, same      │
│ server    │ requests │ requests │                 │ connection     │
│ messages  │          │          │                 │                │
├───────────┼──────────┼──────────┼─────────────────┼────────────────┤
│ Protocol  │ HTTP     │ HTTP     │ HTTP            │ Upgrade to     │
│           │          │          │                 │ WebSocket      │
├───────────┼──────────┼──────────┼─────────────────┼────────────────┤
│ Reconnect │ Not      │ Manual   │ Built in        │ Manual         │
│ and       │ needed   │          │ (Last-Event-ID) │                │
│ resume    │          │          │                 │                │
├───────────┼──────────┼──────────┼─────────────────┼────────────────┤
│ Binary    │ Yes      │ Yes      │ No (text)       │ Yes            │
│ data      │          │          │                 │                │
├───────────┼──────────┼──────────┼─────────────────┼────────────────┤
│ Choose    │ Rare     │ Legacy   │ Notifications,  │ Chat,          │
│ for       │ updates; │          │ status, feeds   │ collaboration, │
│           │ simplest │          │                 │ games          │
└───────────┴──────────┴──────────┴─────────────────┴────────────────┘
```

---

## 8.10 Microservices fundamentals

### Introduction

A **microservice architecture** splits a system into services that are deployed separately, each owning its data and one business
capability (orders, payments, catalog), communicating over the network.

### Why it matters

Microservices let large organizations deploy independently and scale parts separately. They also turn function calls into network calls,
one database into many, and one deploy into many. Most of this chapter exists because of that: retries, idempotency, queues, the outbox.

### Monolith or microservices?

```text
┌─────────────┬────────────────────┬─────────────────────────────────┐
│ Aspect      │ Modular monolith   │ Microservices                   │
╞═════════════╪════════════════════╪═════════════════════════════════╡
│ Deploy      │ One unit           │ Each service separately         │
├─────────────┼────────────────────┼─────────────────────────────────┤
│ Calls       │ Function calls:    │ Network: slow, can fail         │
│ between     │ fast, reliable     │                                 │
│ parts       │                    │                                 │
├─────────────┼────────────────────┼─────────────────────────────────┤
│ Data        │ One database,      │ Database per service; no        │
│             │ transactions       │ cross-service transactions      │
│             │ across modules     │                                 │
├─────────────┼────────────────────┼─────────────────────────────────┤
│ Consistency │ Immediate          │ Eventual, with sagas and events │
├─────────────┼────────────────────┼─────────────────────────────────┤
│ Team size   │ 1 to a few teams   │ Many teams owning services      │
│ where it    │                    │                                 │
│ fits        │                    │                                 │
├─────────────┼────────────────────┼─────────────────────────────────┤
│ Operations  │ Simple             │ Service discovery, tracing,     │
│             │                    │ many pipelines                  │
├─────────────┼────────────────────┼─────────────────────────────────┤
│ Main risk   │ Modules becoming   │ A distributed monolith: all the │
│             │ tangled            │ costs, none of the independence │
└─────────────┴────────────────────┴─────────────────────────────────┘
```

**Recommendation**: start with a **modular monolith** (clear modules with their own repositories and interfaces, as in
[chapter 13](13-Backend-Architecture-and-Design-Patterns.md#1312-monolith-vs-microservices)), and extract a service only when there is a concrete reason: a team that needs
independent deploys, a part with very different scaling needs, or a technology that must differ.

### Rules if you do split

- **Each service owns its data.** No other service reads its tables. Share through APIs or events.
- **Design for failure**: every call can be slow or fail. Timeouts, retries, breakers ([sections 8.13](#813-retry-mechanisms)
  and [8.14](#814-the-circuit-breaker-pattern)).
- **No distributed transactions**: use the outbox and **sagas** (a series of local transactions with compensating actions: if payment
  fails, release the reserved stock).
- **Observability first**: a request id and distributed tracing across services (chapter 9).
- **Version your contracts** ([section 5.11](05-Express-and-API-Development.md#511-api-versioning)), including event schemas.

---

## 8.11 Inter-service communication and the outbox pattern

### Introduction

Services talk **synchronously** (the caller waits: HTTP, gRPC) or **asynchronously** (the caller publishes and continues: queues,
events).

```text
┌──────────────────┬──────────┬──────────────────────┬───────────────┐
│ Style            │ Examples │ Use when             │ Cost          │
╞══════════════════╪══════════╪══════════════════════╪═══════════════╡
│ Sync             │ REST,    │ The caller needs the │ Coupled       │
│ request/response │ gRPC     │ answer now (price,   │ availability  │
│                  │          │ stock check)         │ and latency   │
├──────────────────┼──────────┼──────────────────────┼───────────────┤
│ Async messages   │ Queue    │ The caller does not  │ Eventual      │
│                  │ job,     │ need to wait (email, │ consistency;  │
│                  │ event    │ analytics)           │ more moving   │
│                  │          │                      │ parts         │
└──────────────────┴──────────┴──────────────────────┴───────────────┘
```

A synchronous chain multiplies failures: if each of 5 services is up 99.9% of the time, a request that needs all of them succeeds about
99.5% of the time. Prefer asynchronous communication where the business allows it.

### The dual-write problem

Checkout must save the order **and** publish `order.placed`. Two separate writes cannot be atomic:

```text
┌────────────────────┬────────────────────┬──────────────────────────┐
│ Order of steps     │ Failure in between │ Result                   │
╞════════════════════╪════════════════════╪══════════════════════════╡
│ Save order, then   │ Crash, or the      │ Order without event: no  │
│ publish            │ broker is down     │ email, no stock update   │
│                    │                    │ elsewhere                │
├────────────────────┼────────────────────┼──────────────────────────┤
│ Publish, then save │ Save fails         │ Event for an order that  │
│ order              │                    │ does not exist           │
├────────────────────┼────────────────────┼──────────────────────────┤
│ Publish inside the │ Transaction rolls  │ Same: event without      │
│ DB transaction     │ back after         │ order                    │
│                    │ publishing         │                          │
└────────────────────┴────────────────────┴──────────────────────────┘
```

### The transactional outbox

Write the event into an **outbox table in the same database transaction** as the order. A separate **relay** reads the outbox and
publishes. Either both the order and the event are saved, or neither.

```mermaid
sequenceDiagram
    participant API as API
    participant DB as PostgreSQL
    participant RL as Relay
    participant Q as Queue
    API->>DB: BEGIN, INSERT order, INSERT outbox event, COMMIT
    loop every few seconds
        RL->>DB: SELECT unpublished ... FOR UPDATE SKIP LOCKED
        RL->>Q: publish (job id = outbox id)
        RL->>DB: mark published, COMMIT
    end
```

```js
// file: src/outbox/outbox.js
// Transactional outbox: the event is written in the SAME transaction as the data change.
// A separate relay publishes it later. Nothing is lost if the process dies at any point.
export async function placeOrder(pool, { email, total }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [order] } = await client.query('INSERT INTO shop_orders (email, total) VALUES ($1, $2) RETURNING id, email', [email, total]);
    await client.query('INSERT INTO outbox (topic, payload) VALUES ($1, $2)', ['order.placed', { orderId: Number(order.id), email }]);
    await client.query('COMMIT');
    return { id: Number(order.id), email };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Moves unpublished events to the queue. Several relays can run: SKIP LOCKED gives each different rows.
// If the relay crashes after publishing but before marking, the event is published again on the next run,
// so publishing must be idempotent: here, the outbox id is the job id.
export async function relayOutbox(pool, publish, { batchSize = 100, crashAfterPublish = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT id, topic, payload FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED`, [batchSize]);
    for (const row of rows) await publish({ id: `outbox-${row.id}`, topic: row.topic, payload: row.payload });
    if (crashAfterPublish) throw new Error('simulated crash before marking as published');
    if (rows.length) await client.query('UPDATE outbox SET published_at = now() WHERE id = ANY($1)', [rows.map((r) => r.id)]);
    await client.query('COMMIT');
    return rows.length;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
```

The tests:

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Scenario                       │ Result                            │
╞════════════════════════════════╪═══════════════════════════════════╡
│ Order insert fails             │ No outbox row either              │
├────────────────────────────────┼───────────────────────────────────┤
│ Relay crashes after            │ Next run publishes again: twice,  │
│ publishing, before marking     │ with the same id                  │
├────────────────────────────────┼───────────────────────────────────┤
│ Two relays at once (SKIP       │ 50 events, each taken by exactly  │
│ LOCKED)                        │ one relay                         │
└────────────────────────────────┴───────────────────────────────────┘
```

The second row is the point: the outbox gives **at-least-once** publishing. Using the outbox id as the BullMQ `jobId` makes the second
publish a no-op, and consumers must be idempotent anyway. Change data capture tools (Debezium) do the same by reading the database's
log instead of polling.

---

## 8.12 Idempotency

### Introduction

An operation is **idempotent** if doing it twice has the same effect as doing it once. `PUT` and `DELETE` are idempotent by definition;
`POST` is not ([section 5.8](05-Express-and-API-Development.md#58-rest-api-design-principles)). An **idempotency key** makes a POST safe
to retry.

### Why it matters

Networks fail **after** the server did the work: the client times out, retries, and the customer is charged twice. Mobile clients retry
on reconnect; load balancers retry; users double-click. Every write that matters needs a defence.

### How it works

```mermaid
flowchart TD
    a["POST /payments<br/>Idempotency-Key: k1"] --> b{"SET key NX"}
    b -->|"new key"| c["Run handler, store status and body"]
    b -->|"exists"| d{"Same body?"}
    d -->|no| e["422 key reused"]
    d -->|yes| f{"Finished?"}
    f -->|"still running"| g["409 in progress, Retry-After"]
    f -->|yes| h["Replay stored response"]
    c --> i["Response"]
```

```js
// file: src/idempotency/idempotency.js
import { createHash } from 'node:crypto';

// Express middleware: the same Idempotency-Key gives the same result, and the handler runs at most once.
//   first request      -> reserve the key (SET NX), run the handler, store the response
//   repeat, finished   -> replay the stored response
//   repeat, running    -> 409: still in progress, retry later
//   same key, new body -> 422: keys must not be reused for different requests
export function idempotency(redis, { ttlSec = 24 * 3600, lockSec = 60, prefix = 'idem:' } = {}) {
  return async (req, res, next) => {
    const key = req.get('idempotency-key');
    if (!key) return res.status(400).json({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED' } });
    if (!/^[\w-]{8,128}$/.test(key)) return res.status(400).json({ error: { code: 'INVALID_IDEMPOTENCY_KEY' } });

    // Scope the key to the caller and the route, so two users cannot collide, and keys cannot be replayed elsewhere.
    const redisKey = `${prefix}${req.user?.id ?? 'anon'}:${req.method}:${req.baseUrl}${req.path}:${key}`;
    const fingerprint = createHash('sha256').update(JSON.stringify(req.body ?? null)).digest('hex');

    const reserved = await redis.set(redisKey, JSON.stringify({ state: 'running', fingerprint }), 'EX', lockSec, 'NX');
    if (reserved !== 'OK') {
      const saved = JSON.parse(await redis.get(redisKey) ?? 'null');
      if (!saved) return res.status(409).json({ error: { code: 'RETRY' } });
      if (saved.fingerprint !== fingerprint) return res.status(422).json({ error: { code: 'IDEMPOTENCY_KEY_REUSED' } });
      if (saved.state === 'running') return res.status(409).set('retry-after', '1').json({ error: { code: 'REQUEST_IN_PROGRESS' } });
      return res.status(saved.status).set('idempotent-replayed', 'true').json(saved.body);
    }

    // Store the response when the handler (or the error handler) sends JSON.
    let stored = false;
    const json = res.json.bind(res);
    res.json = (body) => {
      stored = true;
      const save = res.statusCode < 500
        ? redis.set(redisKey, JSON.stringify({ state: 'done', fingerprint, status: res.statusCode, body }), 'EX', ttlSec)
        : redis.del(redisKey);                                 // server errors may be retried with the same key
      save.catch(() => {}).finally(() => json(body));
      return res;
    };
    // If the response ended some other way (connection lost), free the key for a retry.
    res.on('close', () => { if (!stored) redis.del(redisKey).catch(() => {}); });
    next();
  };
}
```

From the tests:

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ Scenario                         │ Result                          │
╞══════════════════════════════════╪═════════════════════════════════╡
│ Same key, same body, sent twice  │ One charge; second response     │
│                                  │ identical, marked               │
│                                  │ Idempotent-Replayed             │
├──────────────────────────────────┼─────────────────────────────────┤
│ 5 concurrent requests with one   │ One 201, four 409; one charge   │
│ key                              │                                 │
├──────────────────────────────────┼─────────────────────────────────┤
│ Same key, different body         │ 422                             │
├──────────────────────────────────┼─────────────────────────────────┤
│ Same key, two different users    │ Two charges: keys are per user  │
├──────────────────────────────────┼─────────────────────────────────┤
│ Handler throws (500)             │ Key released, client may retry  │
├──────────────────────────────────┼─────────────────────────────────┤
│ No key, or a malformed key       │ 400                             │
└──────────────────────────────────┴─────────────────────────────────┘
```

- **`SET ... NX`** reserves the key atomically. Checking with `GET` first and then setting would let two concurrent requests both run.
- **The fingerprint** (hash of the body) catches clients that reuse a key for a different request, which is a client bug.
- **4xx responses are stored**: retrying an invalid request gives the same error. **5xx responses are not**, so the client can retry.
- The key **expires** (24 h here). Clients must not retry after that with the same key and expect replay.

Idempotency also applies to **consumers**: a job handler that sends an email can record "receipt sent for order 42" in the database, or
pass the order id as an idempotency key to the email provider. Payment providers (Stripe and others) accept idempotency keys for exactly
this reason: pass one with every charge.

---

## 8.13 Retry mechanisms

### Introduction

A **retry** repeats a failed operation, hoping the failure was temporary. Done badly, retries turn a small outage into a large one.

### Code example

```js
// file: src/resilience/retry.js
// Retries an async operation with exponential backoff and "full jitter":
// wait a random time between 0 and base * 2^attempt (capped), so that many clients do not retry in lockstep.
export async function retry(fn, {
  attempts = 3, baseMs = 100, maxMs = 5_000, isRetryable = () => true, signal, onRetry = () => {},
  sleep = (ms, sig) => new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    sig?.addEventListener('abort', () => { clearTimeout(t); reject(sig.reason); }, { once: true });
  }),
} = {}) {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= attempts || !isRetryable(err)) throw err;
      const delay = err.retryAfterMs ?? Math.random() * Math.min(maxMs, baseMs * 2 ** (attempt - 1));
      onRetry({ attempt, delay, err });
      await sleep(delay, signal);
    }
  }
}

// What is worth retrying when calling another HTTP service.
export function isRetryableHttpError(err) {
  if (err?.name === 'TimeoutError') return true;                       // the attempt took too long
  if (err?.name === 'CircuitOpenError') return false;                   // retrying an open circuit only adds load
  if (typeof err?.status === 'number') return [429, 502, 503, 504].includes(err.status);   // never other 4xx: they will fail again
  return err?.name === 'TypeError' && err.message === 'fetch failed';   // connection refused or reset
}
```

- **Exponential backoff**: each wait is longer (100, 200, 400 ms...), giving the dependency time to recover.
- **Full jitter**: the wait is **random** between 0 and that limit.
- **Only retryable errors**: timeouts, connection failures, 429, 502, 503, 504. Never 400, 401, 404, 422: they will fail again. Not 500
  by default either: it often means a bug, and the request may have partly succeeded.
- **`Retry-After`** from the server is respected when present.
- **An abort signal** stops waiting when the client has gone ([section 3.1](03-NodeJS-Internals.md#31-how-nodejs-handles-requests)).

### Why jitter matters

```js
// file: demos/retry-storm.mjs
// 200 clients fail at the same moment and retry. When do the retries arrive at the server?
const clients = 200, baseMs = 100;
const histogram = (delays) => {
  const buckets = new Map();
  for (const d of delays) { const b = Math.floor(d / 25) * 25; buckets.set(b, (buckets.get(b) ?? 0) + 1); }
  return [...buckets].sort((a, b) => a[0] - b[0]).slice(0, 8).map(([b, n]) => `${String(b).padStart(3)}ms:${String(n).padStart(3)}`).join(' ');
};
const fixed = Array.from({ length: clients }, () => baseMs);
const exponential = Array.from({ length: clients }, () => baseMs * 2 ** 0);
const fullJitter = Array.from({ length: clients }, () => Math.random() * baseMs * 2);
console.log('fixed delay      ', histogram(fixed));
console.log('exponential only ', histogram(exponential));
console.log('full jitter      ', histogram(fullJitter));
const peak = (d) => Math.max(...[...d.reduce((m, x) => m.set(Math.floor(x / 25), (m.get(Math.floor(x / 25)) ?? 0) + 1), new Map()).values()]);
console.log(`peak per 25 ms: ${peak(fixed)} without jitter, ${peak(fullJitter)} with full jitter`);
```

```text
$ node demos/retry-storm.mjs
fixed delay       100ms:200
exponential only  100ms:200
full jitter         0ms: 12  25ms: 23  50ms: 29  75ms: 24 100ms: 16 125ms: 31 150ms: 33 175ms: 32
peak per 25 ms: 200 without jitter, 33 with full jitter
```

200 clients failed at the same moment (a database restart). Without jitter, **all 200 retry in the same instant**, exponential or not, and
knock the recovering service down again. With full jitter, the peak is 33 per 25 ms.

### Retry rules

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Rule                          │ Why                                │
╞═══════════════════════════════╪════════════════════════════════════╡
│ Retry only idempotent         │ Otherwise retries duplicate        │
│ operations, or use an         │ effects                            │
│ idempotency key               │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Limit attempts (3 is common)  │ Users and upstream timeouts will   │
│ and total time                │ not wait forever                   │
├───────────────────────────────┼────────────────────────────────────┤
│ Retry at one layer only       │ 3 retries in each of 3 layers = 27 │
│                               │ attempts at the bottom             │
├───────────────────────────────┼────────────────────────────────────┤
│ Timeout per attempt           │ A hanging attempt blocks all the   │
│                               │ others                             │
├───────────────────────────────┼────────────────────────────────────┤
│ Use a retry budget under load │ E.g. retries may add at most 10%   │
│                               │ extra traffic                      │
├───────────────────────────────┼────────────────────────────────────┤
│ Never retry inside a database │ Locks are held while waiting       │
│ transaction                   │                                    │
└───────────────────────────────┴────────────────────────────────────┘
```

The service client combines all of this ([service-client.js](examples/08-advanced/src/resilience/service-client.js)): a timeout per attempt,
retries for GET, and for POST **only with an idempotency key**. The test shows that a POST without a key is attempted once and fails with
the 503, while the same POST with a key is retried until it succeeds.

---

## 8.14 The circuit breaker pattern

### Introduction

A **circuit breaker** stops calling a dependency that is failing, for a while, and fails immediately instead. It is named after the
electrical device that cuts power to stop a fault from spreading.

### Why it matters

When a dependency hangs, every call waits for its timeout. Requests pile up, connections and memory run out, and **your** service fails
too: a **cascading failure**. Failing fast keeps your service responsive (with a fallback or a clear error) and gives the dependency room
to recover.

```js
// file: demos/breaker.mjs
// A dependency that hangs. Each call has a 300 ms timeout. 20 requests, one after another.
import http from 'node:http';
import { createCircuitBreaker } from '../src/resilience/circuit-breaker.js';

const hanging = http.createServer(() => { /* never answers */ });
await new Promise((r) => hanging.listen(0, r));
const url = `http://localhost:${hanging.address().port}/stock`;
const callStock = () => fetch(url, { signal: AbortSignal.timeout(300) });

async function run(label, call) {
  const t = performance.now();
  const outcomes = {};
  for (let i = 0; i < 20; i++) {
    const r = await call().then(() => 'ok', (e) => e.name);
    outcomes[r] = (outcomes[r] ?? 0) + 1;
  }
  console.log(label.padEnd(16), `${Math.round(performance.now() - t)} ms total`, JSON.stringify(outcomes));
}
await run('no breaker', callStock);
const breaker = createCircuitBreaker({ name: 'stock', minimumCalls: 5, failureThreshold: 0.5, openMs: 10_000,
  onStateChange: ({ from, to }) => console.log(`  breaker: ${from} -> ${to}`) });
await run('with breaker', () => breaker.call(callStock));
hanging.closeAllConnections(); hanging.close();
```

```text
$ node demos/breaker.mjs
no breaker       6036 ms total {"TimeoutError":20}
  breaker: CLOSED -> OPEN
with breaker     1509 ms total {"TimeoutError":5,"CircuitOpenError":15}
```

Without the breaker, 20 requests each waited 300 ms for nothing. With it, after 5 failures the circuit opened, and the next 15 failed
instantly. In a real service, those 15 requests would get a fallback (cached stock, "availability unknown") in microseconds.

### How it works

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: failure rate over threshold (after a minimum of calls)
    Open --> HalfOpen: after openMs
    HalfOpen --> Closed: trial call succeeds
    HalfOpen --> Open: trial call fails
```

```js
// file: src/resilience/circuit-breaker.js
export class CircuitOpenError extends Error {
  constructor(name) { super(`Circuit "${name}" is open`); this.name = 'CircuitOpenError'; }
}

// CLOSED: calls go through; failures are counted in a rolling window.
// OPEN: calls fail immediately, without touching the failing dependency, for `openMs`.
// HALF_OPEN: one trial call; success closes the circuit, failure opens it again.
export function createCircuitBreaker({
  name = 'dependency', failureThreshold = 0.5, minimumCalls = 10, windowMs = 10_000, openMs = 5_000,
  isFailure = () => true, now = Date.now, onStateChange = () => {},
} = {}) {
  let state = 'CLOSED', openedAt = 0, trialInFlight = false;
  let calls = [];                                       // { at, failed }

  const setState = (next) => { if (next !== state) { onStateChange({ name, from: state, to: next }); state = next; } };
  const record = (failed) => {
    calls.push({ at: now(), failed });
    calls = calls.filter((c) => c.at > now() - windowMs);
    const failures = calls.filter((c) => c.failed).length;
    if (calls.length >= minimumCalls && failures / calls.length >= failureThreshold) { setState('OPEN'); openedAt = now(); }
  };

  return {
    get state() {
      if (state === 'OPEN' && now() - openedAt >= openMs) setState('HALF_OPEN');
      return state;
    },
    async call(fn) {
      const current = this.state;
      if (current === 'OPEN' || (current === 'HALF_OPEN' && trialInFlight)) throw new CircuitOpenError(name);
      const trial = current === 'HALF_OPEN';
      if (trial) trialInFlight = true;
      try {
        const result = await fn();
        if (trial) { calls = []; setState('CLOSED'); } else record(false);
        return result;
      } catch (err) {
        const failed = isFailure(err);
        if (trial) { if (failed) { setState('OPEN'); openedAt = now(); } else { calls = []; setState('CLOSED'); } }
        else record(failed);
        throw err;
      } finally {
        if (trial) trialInFlight = false;
      }
    },
  };
}
```

Design points, each covered by a test:

- **A failure rate in a time window**, with a **minimum number of calls**: one failure out of one call should not open the circuit, and old
  failures should not count forever.
- **Only real failures count**: a 404 is a correct answer, not a sick dependency (`isFailure`).
- **One trial call** in half-open. Letting all traffic through at once could knock the dependency over again.
- **State changes are reported** (`onStateChange`): log and alert on them; an open circuit is an incident.

Libraries: **opossum** (circuit breaker) and **cockatiel** (retry, breaker, timeout, bulkhead, combined) are mature choices. Writing one shows
what to configure; in production prefer a maintained library, and keep **one breaker per dependency**, shared by all requests in the
process.

### Putting the patterns together

```text
┌──────────────────┬──────────────────────┬──────────────────────────┐
│ Pattern          │ Protects against     │ Order around a call      │
╞══════════════════╪══════════════════════╪══════════════════════════╡
│ Timeout          │ Hanging calls        │ Innermost: each attempt  │
├──────────────────┼──────────────────────┼──────────────────────────┤
│ Circuit breaker  │ Hammering a failing  │ Around each attempt      │
│                  │ dependency           │                          │
├──────────────────┼──────────────────────┼──────────────────────────┤
│ Retry with       │ Temporary failures   │ Outside the breaker      │
│ backoff and      │                      │                          │
│ jitter           │                      │                          │
├──────────────────┼──────────────────────┼──────────────────────────┤
│ Idempotency key  │ Duplicates from      │ Sent with every attempt  │
│                  │ retries              │                          │
├──────────────────┼──────────────────────┼──────────────────────────┤
│ Fallback         │ Total failure        │ Outermost: cached or     │
│                  │                      │ default answer           │
├──────────────────┼──────────────────────┼──────────────────────────┤
│ Bulkhead (limit  │ One dependency using │ Around everything (2.6:  │
│ concurrent       │ all resources        │ mapLimit)                │
│ calls)           │                      │                          │
└──────────────────┴──────────────────────┴──────────────────────────┘
```

---

## Best practices

1. **Publish events for side effects**; keep what must be consistent in one transaction.
2. **Assume at-least-once delivery**; make every consumer idempotent.
3. **Run workers as separate processes**; close them gracefully; bound Redis memory with `removeOnComplete`.
4. **Use `jobId` for natural deduplication**, and `UnrecoverableError` for permanent failures.
5. **Schedule with a job scheduler or the platform**, never with timers in every instance. State time zones.
6. **Always set a TTL**; add jitter; protect against stampedes; let the app work without the cache.
7. **Never cache private data under shared keys.**
8. **WebSockets**: authenticate on upgrade, validate messages, heartbeat, limit buffers, fan out with pub/sub.
9. **Prefer SSE** for server-to-client updates; include ids for resumption.
10. **Use the outbox** when a database change must produce an event.
11. **Accept an `Idempotency-Key`** on important POSTs; reserve it atomically.
12. **Retry only retryable errors**, with full jitter, limited attempts, at one layer.
13. **One circuit breaker per dependency**, with fallbacks and alerts.
14. **Start with a modular monolith**; split services for concrete reasons.

---

## Common mistakes

```text
┌──────────────────────────┬────────────────────┬────────────────────┐
│ Mistake                  │ Result             │ Fix                │
╞══════════════════════════╪════════════════════╪════════════════════╡
│ Sending emails inside    │ Slow and fragile   │ Queue it           │
│ the request              │ checkout           │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Non-idempotent job       │ Duplicate emails   │ Check, or          │
│ handlers                 │ or charges on      │ idempotency keys   │
│                          │ retry              │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Keeping all completed    │ Redis memory grows │ removeOnComplete   │
│ jobs                     │ forever            │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ BullMQ v5 code on v6     │ Errors or missing  │ upsertJobScheduler │
│ (repeat option)          │ jobs               │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Worker connection        │ Worker errors      │ Set it             │
│ without                  │                    │                    │
│ maxRetriesPerRequest:    │                    │                    │
│ null                     │                    │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ setInterval for          │ Runs once per      │ Job scheduler      │
│ scheduled work           │ instance           │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Cache without TTL        │ Stale forever;     │ TTL with jitter    │
│                          │ memory full        │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Same TTL for keys        │ Mass expiry,       │ Jitter             │
│ created together         │ stampede           │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ No stampede protection   │ DB overload when a │ Single flight and  │
│                          │ hot key expires    │ a lock             │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Cache required for the   │ Redis down = site  │ Fall back to the   │
│ app to work              │ down               │ source             │
├──────────────────────────┼────────────────────┼────────────────────┤
│ WebSocket without        │ Dead connections   │ ping/pong          │
│ heartbeat                │ accumulate         │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Broadcasting to slow     │ Server memory      │ bufferedAmount     │
│ clients without limits   │ grows              │ limit              │
├──────────────────────────┼────────────────────┼────────────────────┤
│ In-memory pub/sub with   │ Clients miss       │ Redis pub/sub      │
│ several instances        │ messages           │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Unsubscribing only when  │ Subscriptions leak │ Count per channel  │
│ no listener at all       │                    │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Save, then publish,      │ Lost or phantom    │ Outbox             │
│ separately               │ events             │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ GET then SET for         │ Two concurrent     │ SET NX             │
│ idempotency keys         │ requests both run  │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Retrying 400 or 500      │ Wasted load;       │ Retry only         │
│ errors                   │ duplicates         │ temporary errors   │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Retries without jitter   │ Synchronized retry │ Full jitter        │
│                          │ storms             │                    │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Retries at every layer   │ Multiplied load    │ One layer          │
├──────────────────────────┼────────────────────┼────────────────────┤
│ No circuit breaker       │ Cascading failures │ Breaker per        │
│                          │                    │ dependency         │
├──────────────────────────┼────────────────────┼────────────────────┤
│ Microservices from day   │ Distributed        │ Modular monolith   │
│ one                      │ monolith           │ first              │
└──────────────────────────┴────────────────────┴────────────────────┘
```

---

## Key takeaways

- **Events** decouple side effects from the main flow, at the price of eventual consistency.
- Queues give **at-least-once** delivery: idempotent consumers are not optional.
- **BullMQ 6**: install ioredis, use job schedulers, bound memory, `jobId` for deduplication, `UnrecoverableError` for permanent failures.
- **Scheduled work** must run once across instances: timers in the app run once per instance.
- **Caching**: TTL plus jitter, stampede protection, explicit invalidation, and the cache must be optional.
- **SSE** for server-to-client streams; **WebSockets** for two-way. Both need pub/sub across instances, heartbeats and cleanup.
- The **outbox** makes "save and publish" reliable, with at-least-once publishing.
- **Idempotency keys** make retries safe; reserve them atomically.
- **Retries** need backoff, full jitter, limits and the right errors; **circuit breakers** stop cascades. Together with timeouts and
  fallbacks they make a service resilient.
- Mutation testing found three untested safeguards here, and a real subscription leak in the SSE code.

---

## Practical exercises

**1. Design the flow.** When a customer places an order: reserve stock, charge the card, send a receipt, award loyalty points, notify the
warehouse. Which steps are synchronous in the request, which are events, and which need a transaction together?

<details>
<summary>Solution</summary>

In the request, in one transaction: create the order and reserve stock, plus an outbox row. Charging the card: in the request with an
idempotency key (the user needs to know), or as a background step with status updates. After commit, through the outbox: `order.placed` →
receipt email, loyalty points, warehouse notification, each an idempotent consumer. If payment fails later, a compensating action releases the
stock (a saga).

</details>

**2. Find the bugs.**

```js
cron.schedule('0 9 * * *', async () => {
  const users = await db.users.find({ trialEndsAt: { $lt: new Date() } });
  for (const u of users) {
    await stripe.charges.create({ amount: 999, customer: u.stripeId });
    await mailer.send(u.email, 'Your trial ended');
  }
});
```

<details>
<summary>Solution</summary>

1. Runs in every instance: customers are charged once per instance.
2. Charges are not idempotent: a crash halfway and a rerun charges the first users again. Pass an idempotency key per user and billing period,
   and record the charge.
3. It selects users whose trial ended **ever**, not "ended and not yet charged": it charges them again every day.
4. One failure (a declined card) throws and stops the loop for everyone after it.
5. No time zone: 09:00 of which zone?
6. Sequential and unbounded: thousands of users take a long time. Use a job scheduler that enqueues one job per user, with a bounded worker
   concurrency.

</details>

**3. Cache invalidation race.** Write a test that reproduces the race from section 8.6: a reader loads the old price, a writer updates the
database and deletes the key, then the reader stores the old price. How long does the stale value survive with this chapter's cache? How would
versioned keys change it?

<details>
<summary>Hint</summary>

Use a loader that awaits a promise you control, so you can order the steps exactly. The stale value survives until its TTL expires. With versioned
keys (`product:7:v13`), the writer bumps the version first; the reader stored under the old version's key, which nobody reads anymore.

</details>

**4. Dead letters.** Jobs that fail all their attempts stay in BullMQ's failed set. Write a small admin script that lists failed jobs of the last
24 hours with their error messages, and retries the ones whose error was a timeout.

<details>
<summary>Hint</summary>

`queue.getFailed(0, 100)`, filter by `job.finishedOn` and `job.failedReason`, then `job.retry()`. Retrying should be safe because the handlers are
idempotent; if you are not sure they are, that is the first thing to fix.

</details>

**5. Real-time choice.** For each, choose polling, SSE or WebSocket: (a) progress bar of an export (b) a support chat (c) a stock price ticker
on a public page (d) "new version available" banner (e) collaborative editing of a product description.

<details>
<summary>Solution</summary>

(a) SSE, or polling every few seconds. (b) WebSocket. (c) SSE (one direction, many clients; also cacheable at a CDN with care). (d) Polling every
few minutes, or SSE if you already have one open. (e) WebSocket, with a conflict-resolution algorithm (CRDT or operational transformation).

</details>

**6. Combine the patterns.** Using `retry`, `createCircuitBreaker` and an LRU ([section 2.10](02-JavaScript-for-NodeJS.md#210-memory-management-and-garbage-collection)),
write `getStock(productId)` that returns live stock when the inventory service works, and the last known value marked `stale: true` when the
circuit is open. Test both paths.

<details>
<summary>Hint</summary>

Order: `retry(() => breaker.call(() => fetchWithTimeout(...)))`; on success, store in the LRU and return `{ stock, stale: false }`; on
`CircuitOpenError` or final failure, return the cached value with `stale: true`, or throw if there is none. Use the fake-clock options of the breaker
in tests.

</details>

---

## Related files

- Previous: [07-Database-Integration.md](07-Database-Integration.md)
- [00-README.md](00-README.md): roadmap
- [examples/08-advanced/](examples/08-advanced/): all code; `sh run-all.sh`
- Next: [09-Performance-and-Scalability.md](09-Performance-and-Scalability.md): profiling, memory leaks, scaling, graceful shutdown, health checks, monitoring

## Sources

- [BullMQ documentation](https://docs.bullmq.io/) and [changelog (v6)](https://github.com/taskforcesh/bullmq/blob/master/docs/gitbook/changelog.md)
- [ioredis](https://github.com/redis/ioredis), [ws](https://github.com/websockets/ws)
- [MDN: Server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) and
  [WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API)
- [AWS Architecture Blog: Exponential backoff and jitter](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/)
- [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [IETF draft: The Idempotency-Key HTTP header field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)
- [microservices.io: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html) and
  [Saga](https://microservices.io/patterns/data/saga.html)
- [Martin Fowler: Circuit breaker](https://martinfowler.com/bliki/CircuitBreaker.html)
