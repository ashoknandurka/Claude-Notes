# Node.js Top 30: Explained from Zero

> **Who this is for:** someone who knows a little JavaScript and has never used Node.js.
>
> **How to use it:** read "Start here" first, then go in order. Each question has the same number as in
> [the interview version](nodejs-top-30-interview-questions.md). Read the simple version here, then that one.
>
> Code starting with `// file:` is a complete program, run on Node 22 with the output shown. Save it under that name
> and run `node <name>`. Other code blocks are fragments that were not run.

## Contents

- [Start here: the basics](#start)
- **Part A, how Node works:** [1](#q1) · [2](#q2) · [3](#q3) · [4](#q4) · [5](#q5) · [6](#q6) · [7](#q7)
- **Part B, async and errors:** [8](#q8) · [9](#q9) · [10](#q10) · [11](#q11) · [12](#q12) · [13](#q13)
- **Part C, streams:** [14](#q14) · [15](#q15) · [16](#q16)
- **Part D, APIs and security:** [17](#q17) · [18](#q18) · [19](#q19) · [20](#q20) · [21](#q21) · [22](#q22)
- **Part E, data and scaling:** [23](#q23) · [24](#q24) · [25](#q25) · [26](#q26)
- **Part F, production:** [27](#q27) · [28](#q28) · [29](#q29) · [30](#q30)
- [Small dictionary](#dictionary)

---

<a id="start"></a>

# Start here: the basics

## What is Node.js?

JavaScript was made to run inside browsers. **Node.js is a program that runs JavaScript outside the browser**, for
example on a server. In a browser, JavaScript can change a web page. In Node, it can read files, talk to databases and
answer requests from the network. Node has no web page, so there is no `document` or `window`.

## What is a server?

A **server** is a program that waits for requests and sends back responses. When you open a shopping site:

```text
Browser (client)               Node.js server              Database
      |                              |                         |
      |-- "show me my orders" ------>|                         |
      |                              |-- "find the orders" --->|
      |                              |<-- the orders ----------|
      |<-- response (JSON) ----------|                         |
```

The agreed list of requests a server accepts is its **API**.

## Your first program

```js
// file: s1.cjs
console.log('Hello from Node');
```

```text
Hello from Node
```

## Your first server

```js
// file: s2.cjs
const http = require('node:http'); // load a tool that comes with Node

const server = http.createServer((request, response) => {
  response.end('Hello, you asked for ' + request.url);
});

server.listen(3000, async () => {
  // A real server would stop here and wait. We send it one request, then close it.
  const reply = await fetch('http://localhost:3000/orders', {
    headers: { connection: 'close' },
  });
  console.log(await reply.text());
  server.close();
});
```

```text
Hello, you asked for /orders
```

The function given to `createServer` runs **once for every request**. Port 3000 is like a door number on the computer.

## Synchronous and asynchronous

This is the most important idea in Node.

- **Synchronous:** do one thing, and wait until it finishes before doing the next.
- **Asynchronous (async):** start something slow, carry on, and come back when it is ready.

Think of making tea. Synchronous: you stand and stare at the kettle until it boils. Asynchronous: you switch the kettle
on, wash the cups, and come back when it clicks.

## Callbacks, promises and await

A **callback** is a function you hand over, to be called later. A **promise** is an object that stands for a result
you do not have yet, like a token at a food counter. It ends in one of two ways: **fulfilled** (your food is ready) or
**rejected** (sorry, sold out). **`await`** means "pause this function until the promise is done".

```js
// file: s3.cjs
function makeTea() {
  return new Promise((resolve) => {
    setTimeout(() => resolve('tea'), 100); // ready after 100 ms
  });
}

async function morning() {
  console.log('1. kettle on');
  const drink = await makeTea();
  console.log('3. drinking', drink);
}

morning();
console.log('2. washing cups');
```

```text
1. kettle on
2. washing cups
3. drinking tea
```

`await` paused only `morning`. The rest of the program continued, so line 2 printed before line 3.

---

# Part A: How Node works

<a id="q1"></a>

## Q1. Is Node.js single-threaded?

**Simple idea:** a **thread** is like one worker who can do one thing at a time. Node runs your JavaScript with **one**
worker.

**Analogy:** a restaurant with one waiter. The waiter takes an order, passes it to the kitchen, and immediately serves
the next table. The waiter does not stand in the kitchen waiting. One waiter can serve many tables because **most of the
time is waiting, not working**.

- The waiter is your JavaScript.
- The kitchen is the operating system, the database and Node's few background threads.

**When does it go wrong?** If the waiter must personally solve a long maths problem, every table waits. So Node is great
for waiting work (databases, files, network) and weak for heavy calculation.

**Say in the interview:** "My JavaScript runs on one main thread. Waiting work is handed to the operating system or
background threads, so one thread can serve many users."

---

<a id="q2"></a>

## Q2. How does the event loop work?

**Simple idea:** the **event loop** is the waiter's routine, repeated forever: "Is anything ready? If yes, run its
callback. Check again."

On each round it visits several queues in order. The four to remember are:

```text
┌────────┬─────────────────────────────────┬─────────────────────────┐
│ Stop   │ Question the waiter asks        │ Example                 │
╞════════╪═════════════════════════════════╪═════════════════════════╡
│ Timers │ Has any alarm gone off?         │ setTimeout              │
├────────┼─────────────────────────────────┼─────────────────────────┤
│ Poll   │ Has any slow work finished?     │ File read, network data │
├────────┼─────────────────────────────────┼─────────────────────────┤
│ Check  │ Anything to do right after      │ setImmediate            │
│        │ poll?                           │                         │
├────────┼─────────────────────────────────┼─────────────────────────┤
│ Close  │ Has anything closed?            │ A closed connection     │
└────────┴─────────────────────────────────┴─────────────────────────┘
```

Between callbacks, the waiter handles **urgent notes**, such as finished promises.

When nothing is left to wait for, the program ends. A server keeps running because it is always waiting for requests.

**Say in the interview:** "The event loop goes round phases: timers, poll, check and close. It runs the callbacks that
are ready, and handles promises between them."

---

<a id="q3"></a>

## Q3. What runs first?

**Simple idea:** different kinds of "later" have different priority:

1. Normal code, from top to bottom
2. `process.nextTick`, the most urgent note
3. Promises, the next most urgent notes
4. Event loop work: `setTimeout`, files, `setImmediate`

```js
// file: q03b.cjs
setTimeout(() => console.log('D. timer'), 0);
Promise.resolve().then(() => console.log('C. promise'));
process.nextTick(() => console.log('B. nextTick'));
console.log('A. normal code');
```

```text
A. normal code
B. nextTick
C. promise
D. timer
```

`setTimeout(fn, 0)` does not mean "now". It means "in a later round, as soon as possible".

**Say in the interview:** "In CommonJS: synchronous code, nextTick, promises, then event loop callbacks."
(CommonJS is explained in [Q7](#q7).)

---

<a id="q4"></a>

## Q4. What does "blocking the event loop" mean?

**Simple idea:** the only waiter is stuck on one long task, so everybody else waits.

```js
// file: q04b.cjs
const start = Date.now();

setTimeout(() => {
  const waited = Date.now() - start;
  console.log('timer asked for 10 ms, was late:', waited >= 300);
}, 10);

while (Date.now() - start < 300) {} // busy for 300 ms, nothing else can run
```

```text
timer asked for 10 ms, was late: true
```

On a server, those 300 ms would delay **every user**.

**Common causes:** huge loops, parsing enormous JSON, and functions ending in `Sync` such as `readFileSync`.

**Fixes:** do less work, split it into small pieces, or give it to another worker ([Q6](#q6)).

**Beginner trap:** writing `async` before a function does **not** make its loops run in the background.

**Say in the interview:** "Long synchronous work blocks every request. I find it with a CPU profile, a recording of
where time is spent, then split the work or move it to a worker thread."

---

<a id="q5"></a>

## Q5. What is the thread pool?

**Simple idea:** Node has **4 helpers** behind the scenes, provided by a library called **libuv**. They do certain slow
jobs so your main thread stays free.

**Analogy:** four cooks in the kitchen. If five long dishes arrive, the fifth waits for a free cook.

**Helpers do:** most file work, password hashing, compression, and one kind of address lookup (`dns.lookup`).

**Helpers do not do:** ordinary network traffic. The operating system can tell Node when network data arrives, so no
helper needs to wait for it.

**Say in the interview:** "libuv has four threads by default, for most file work, some crypto, zlib and dns.lookup.
`UV_THREADPOOL_SIZE` changes the number."

---

<a id="q6"></a>

## Q6. Cluster, worker threads, child processes?

**Simple idea:** three ways to get more workers. First, two words: a **process** is a running program with its own
memory. A **thread** is a worker inside a process. A computer has several **cores**, and each can work at the same time.

```text
┌───────────────┬──────────────────────────┬─────────────────────────┐
│ Tool          │ Restaurant analogy       │ Use it for              │
╞═══════════════╪══════════════════════════╪═════════════════════════╡
│ Cluster       │ Open identical branches  │ Serving more users      │
├───────────────┼──────────────────────────┼─────────────────────────┤
│ Worker thread │ Hire a second person in  │ Heavy calculation       │
│               │ the same building        │                         │
├───────────────┼──────────────────────────┼─────────────────────────┤
│ Child process │ Call an outside company  │ Running another program │
└───────────────┴──────────────────────────┴─────────────────────────┘
```

```text
Main thread:   receive request ---> keep serving others ---> send answer
                      |                                          ^
Worker thread:        +------ long calculation ------------------+
```

**Say in the interview:** "Cluster to use more cores for a server, worker threads for CPU-heavy JavaScript, and child
processes for other programs."

---

<a id="q7"></a>

## Q7. CommonJS and ES modules?

**Simple idea:** a **module** is a file whose code can be used by other files. Node has two ways to write one.

```text
CommonJS (older)                       ES modules (modern standard)

// math.cjs                            // math.mjs
module.exports = { add };              export { add };

// app.cjs                             // app.mjs
const { add } = require('./math.cjs'); import { add } from './math.mjs';
```

You know the second style from React. The `.cjs` ending always means CommonJS, and `.mjs` always means ES modules. For
`.js`, the `"type"` setting in `package.json` decides.

A module normally runs **once**. After that, other files get the same saved copy.

**Say in the interview:** "CommonJS uses require and loads synchronously. ES modules use import and export, and allow
top-level await. I use ES modules in new projects."

---

# Part B: Async programming and errors

<a id="q8"></a>

## Q8. Waiting for several promises

**Analogy:** you order from several food counters.

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Method             │ Meaning                                       │
╞════════════════════╪═══════════════════════════════════════════════╡
│ Promise.all        │ I need every dish. If one fails, stop waiting │
├────────────────────┼───────────────────────────────────────────────┤
│ Promise.allSettled │ Tell me how each one ended                    │
├────────────────────┼───────────────────────────────────────────────┤
│ Promise.race       │ The first answer, good or bad                 │
├────────────────────┼───────────────────────────────────────────────┤
│ Promise.any        │ The first dish that succeeds                  │
└────────────────────┴───────────────────────────────────────────────┘
```

```js
// file: q08b.cjs
const order = (food, ms) =>
  new Promise((resolve) => setTimeout(() => resolve(food), ms));

async function lunch() {
  const all = await Promise.all([order('pizza', 100), order('juice', 20)]);
  console.log(all);

  const first = await Promise.race([order('pizza', 100), order('juice', 20)]);
  console.log(first);
}
lunch();
```

```text
[ 'pizza', 'juice' ]
juice
```

`Promise.all` takes about 100 ms here, not 120, because both run together. Results keep **your** order.

**Say in the interview:** "all fails fast, allSettled reports everything, race takes the first to finish, any takes the
first success."

---

<a id="q9"></a>

## Q9. Why limit how many tasks run together?

**Simple idea:** you have 1,000 images to download. One at a time is too slow. All at once can overload your computer or
the other server. So run, say, **5 at a time**.

**Analogy:** 1,000 customers and 5 billing counters. Whenever a counter becomes free, the next customer steps up.

Here are two counters and four customers:

```js
// file: q09b.cjs
const customers = ['A', 'B', 'C', 'D'];
let next = 0; // whose turn is it?

async function counter(name) {
  while (next < customers.length) {
    const customer = customers[next];
    next = next + 1;
    console.log(name, 'serves', customer);
    await new Promise((resolve) => setTimeout(resolve, name === 'fast' ? 20 : 70));
  }
}

Promise.all([counter('fast'), counter('slow')]).then(() => console.log('all done'));
```

```text
fast serves A
slow serves B
fast serves C
fast serves D
all done
```

Two counters never take the same customer, because no `await` comes between reading `next` and increasing it.

**Say in the interview:** "I start a fixed number of runners. Each takes the next item from a shared index until none
are left."

---

<a id="q10"></a>

## Q10. How do you handle errors?

**Simple idea:** there are two kinds of problem.

- **Expected problems:** the database is down, the user typed a bad email. Handle them and answer politely.
- **Bugs:** your code is wrong. Log the error, stop, and let a supervisor program start a fresh copy.

Why stop after an unexpected bug? The program may now hold wrong data, and carrying on could make things worse.

```js
// file: q10b.cjs
async function findUser(id) {
  if (id !== 1) throw new Error('User not found'); // report a problem
  return { id: 1, name: 'Asha' };
}

async function show(id) {
  try {
    const user = await findUser(id);
    console.log('found', user.name);
  } catch (error) {
    console.log('problem:', error.message);
  }
}

async function main() {
  await show(1);
  await show(99);
}
main();
```

```text
found Asha
problem: User not found
```

**Beginner trap:** without `await`, `try/catch` misses the promise's error.

**Say in the interview:** "I handle expected errors centrally. For unexpected ones I log, shut down and let the platform
restart the process. I never show internal details to users."

---

<a id="q11"></a>

## Q11. Timeouts and cancellation

**Simple idea:** never wait forever. If another server is silent, give up after a limit.

**Analogy:** "If the food is not here in 30 minutes, cancel the order." Node's cancel button is **AbortController**. It
sends a message, called a **signal**, that says "stop".

```js
// file: q11b.mjs
import { setTimeout as wait } from 'node:timers/promises';

const controller = new AbortController();
setTimeout(() => controller.abort(), 50); // press cancel after 50 ms

try {
  await wait(5000, null, { signal: controller.signal });
  console.log('finished');
} catch (error) {
  console.log('stopped early:', error.name);
}
```

```text
stopped early: AbortError
```

For `fetch`, a short form is `fetch(url, { signal: AbortSignal.timeout(3000) })`.

**Say in the interview:** "I pass an AbortSignal to every slow call, so it stops on a timeout or when the user leaves."

---

<a id="q12"></a>

## Q12. What is EventEmitter?

**Simple idea:** one part of a program announces that something happened. Other parts listen. It is like
`button.addEventListener('click', ...)`, but for your own events.

**Analogy:** a school bell. The bell does not know who is listening.

```js
// file: q12b.cjs
const { EventEmitter } = require('node:events');
const bell = new EventEmitter();

bell.on('ring', () => console.log('students leave'));   // listen
bell.on('ring', () => console.log('teacher packs up')); // listen

console.log('before');
bell.emit('ring');                                       // announce
console.log('after');
```

```text
before
students leave
teacher packs up
after
```

Listeners run **immediately**, one after another. `emit` does not put them in the background.

**Say in the interview:** "It is publish and subscribe inside one process. emit is synchronous, and an error event with
no listener throws."

---

<a id="q13"></a>

## Q13. What is AsyncLocalStorage?

**Simple problem:** a server handles many requests at once, and their log messages mix together. Which line belongs to
which request?

**Analogy:** a hospital wristband. Each patient wears an ID, and any department can read it. **AsyncLocalStorage** puts
such a wristband on each request, so you need not pass the ID to every function.

```js
// file: q13b.cjs
const { AsyncLocalStorage } = require('node:async_hooks');
const wristband = new AsyncLocalStorage();

async function treat() {
  await new Promise((resolve) => setTimeout(resolve, 10));
  console.log('treating', wristband.getStore()); // read the wristband
}

wristband.run('patient-1', treat); // put it on, then run treat
wristband.run('patient-2', treat);
```

```text
treating patient-1
treating patient-2
```

**Say in the interview:** "It carries data such as a request ID through one async call chain, mostly for logging."

---

# Part C: Streams and binary data

<a id="q14"></a>

## Q14. What are streams?

**Simple idea:** process data **piece by piece** instead of loading it all first. Each piece is a **chunk**.

**Analogy:** watching an online video. You do not download the whole film before the first scene plays.

A 5 GB file read all at once may fill your memory. With a stream, only small chunks are in memory at a time.

```text
┌───────────┬────────────────────────────┬────────────────────┐
│ Type      │ Meaning                    │ Example            │
╞═══════════╪════════════════════════════╪════════════════════╡
│ Readable  │ Data comes out             │ Reading a file     │
├───────────┼────────────────────────────┼────────────────────┤
│ Writable  │ Data goes in               │ Writing a file     │
├───────────┼────────────────────────────┼────────────────────┤
│ Duplex    │ Both directions            │ Network connection │
├───────────┼────────────────────────────┼────────────────────┤
│ Transform │ Goes in, comes out changed │ Compression        │
└───────────┴────────────────────────────┴────────────────────┘
```

```text
file on disk ---> [ Readable ] ---> [ Transform: gzip ] ---> [ Writable ]
                    chunk               smaller chunk          new file
```

**Say in the interview:** "Streams process data in chunks, so memory stays low. I connect them with pipeline, which
also handles errors and cleanup."

---

<a id="q15"></a>

## Q15. What is backpressure?

**Simple problem:** reading is fast and writing is slow. Where does the extra data go? Into memory, until it fills up.

**Analogy:** pouring water into a funnel. If you pour faster than it drains, it overflows. **Backpressure** is the
funnel saying "wait, I am full". You pause, and continue when it has drained.

In Node:

1. You call `write(chunk)`.
2. It returns `false`, which means "please wait".
3. You stop until the `drain` event, then continue.

`pipeline` does all this for you:

```text
await pipeline(reader, compressor, writer);
```

**Say in the interview:** "Backpressure slows a fast producer to match a slow consumer. write returns false and the
producer waits for drain. pipeline handles that automatically."

---

<a id="q16"></a>

## Q16. What is a Buffer?

**Simple idea:** computers store everything as **bytes**, numbers from 0 to 255. Text, images and videos are all bytes.
A **Buffer** is Node's box for bytes.

```js
// file: q16b.cjs
const box = Buffer.from('Hi');
console.log(box[0], box[1]);       // H is 72, i is 105
console.log(box.toString());       // bytes back to text
console.log('é'.length, Buffer.from('é').length);
```

```text
72 105
Hi
1 2
```

The last line shows that one character can need **more than one byte**.

**Say in the interview:** "A Buffer is a fixed-size sequence of bytes, for binary data such as files and network data."

---

# Part D: APIs and security

<a id="q17"></a>

## Q17. What are Express and middleware?

**Express** is a popular library that makes writing servers easier. **Middleware** is a function that runs between the
request arriving and the response leaving.

**Analogy:** airport checkpoints: ticket, security, passport, plane. Each one lets you **continue**, or **stops** you.

```text
request --> [ log it ] --> [ logged in? ] --> [ your code ] --> response
                                 |
                                 +-- no --> 401 response, stop here
```

```js
app.use((request, response, next) => {
  console.log(request.method, request.url);
  next(); // go to the next checkpoint
});

app.get('/hello', (request, response) => {
  response.json({ message: 'Hello' });
});
```

If middleware neither responds nor calls `next()`, the request hangs. Order matters: code runs from top to bottom.

**Say in the interview:** "Middleware runs in registration order. It responds or calls next. Error middleware has four
parameters and goes last."

---

<a id="q18"></a>

## Q18. Does TypeScript check the data users send?

**No.** TypeScript checks your code **while you write it**. Its types disappear before the program runs, so nothing
checks what a user really sends.

**Analogy:** a sign saying "members only" without a guard. TypeScript is the sign. **Validation** is the guard.

```js
// file: q18b.cjs
function checkUser(input) {
  if (typeof input?.email !== 'string') return 'email must be text';
  if (typeof input.age !== 'number') return 'age must be a number';
  return 'ok';
}

console.log(checkUser({ email: 'a@example.com', age: 25 }));
console.log(checkUser({ email: 'a@example.com', age: 'twenty' }));
```

```text
ok
age must be a number
```

Real projects use a library such as **Zod** instead of many `if` statements.

**Say in the interview:** "Types are erased at run time, so I validate all outside data with a schema and infer the
type from it."

---

<a id="q19"></a>

## Q19. Sessions or JWTs?

**Simple problem:** each HTTP request stands alone. How does the server know you already logged in?

**Session, like a cloakroom ticket.** You get only a number. The server keeps your details and looks them up each time.
To log you out, the server destroys its record.

**JWT, like a signed event pass.** The details are written on the pass and signed. The guard checks the signature without
calling the office. But a lost pass works until it **expires**.

```text
┌─────────────────────────┬───────────────┬──────────────────┐
│ Question                │ Session       │ JWT              │
╞═════════════════════════╪═══════════════╪══════════════════╡
│ Where are the details?  │ On the server │ Inside the token │
├─────────────────────────┼───────────────┼──────────────────┤
│ Easy to cancel?         │ Yes           │ No               │
├─────────────────────────┼───────────────┼──────────────────┤
│ Lookup on each request? │ Yes           │ Not needed       │
└─────────────────────────┴───────────────┴──────────────────┘
```

A JWT is **signed, not hidden**. Anyone holding it can read it, so never put a password inside.

A **cookie** is a small value the browser sends automatically. `HttpOnly` means page scripts cannot read it.

**Say in the interview:** "For a web app I prefer sessions in HttpOnly cookies, because they are easy to revoke. JWTs
suit several services, with short expiry."

---

<a id="q20"></a>

## Q20. How do you keep an API secure?

**Rule one:** never trust what comes from outside.

```text
┌───────────────────┬───────────────────────┬────────────────────────┐
│ Danger            │ In plain words        │ Protection             │
╞═══════════════════╪═══════════════════════╪════════════════════════╡
│ Broken access     │ I change the ID in    │ Check the owner every  │
│                   │ the URL and see your  │ time                   │
│                   │ order                 │                        │
├───────────────────┼───────────────────────┼────────────────────────┤
│ SQL injection     │ Input becomes a       │ Parameters ($1)        │
│                   │ database command      │                        │
├───────────────────┼───────────────────────┼────────────────────────┤
│ XSS               │ Attacker's script     │ Escape output, as      │
│                   │ runs in your page     │ React does by default  │
├───────────────────┼───────────────────────┼────────────────────────┤
│ CSRF              │ Another site makes    │ SameSite cookies, CSRF │
│                   │ your browser send a   │ token                  │
│                   │ request               │                        │
├───────────────────┼───────────────────────┼────────────────────────┤
│ Stolen passwords  │ Database leaks        │ Store slow hashes, not │
│                   │                       │ passwords              │
├───────────────────┼───────────────────────┼────────────────────────┤
│ Too many requests │ Guessing passwords    │ Rate limit (Q22)       │
│                   │ all day               │                        │
└───────────────────┴───────────────────────┴────────────────────────┘
```

Two words that sound alike:

- **Authentication:** who are you? Failure is **401**.
- **Authorization:** are you allowed? Failure is **403**.

```js
// BAD: the input becomes part of the command
db.query("SELECT * FROM users WHERE name = '" + name + "'");

// GOOD: the input is only ever a value
db.query('SELECT * FROM users WHERE name = $1', [name]);
```

**Say in the interview:** "I authenticate, check ownership on every object, validate input, use parameterized queries,
hash passwords and limit request rates."

---

<a id="q21"></a>

## Q21. Pagination and idempotency

**Pagination** means sending a long list in pages.

- **Offset:** "Skip 1,000 and give me 20." Simple, but the database must walk past 1,000 rows.
- **Cursor:** "Give me 20 after this item." Like a bookmark. Fast, and stable when new items arrive.

**Idempotent** means doing it twice has the same effect as doing it once. Pressing a lift button five times calls one
lift.

**Why it matters:** you pay, the network breaks, and you press Pay again. You must not be charged twice. So the app
sends a unique **idempotency key** with the payment, and the same key when retrying.

```js
// file: q21b.cjs
const finished = new Map(); // key -> saved answer
let charges = 0;

function pay(key, amount) {
  if (finished.has(key)) return finished.get(key); // seen it: same answer
  charges = charges + 1;
  const answer = 'paid ' + amount;
  finished.set(key, answer);
  return answer;
}

console.log(pay('key-1', 500));
console.log(pay('key-1', 500)); // retry
console.log('charges:', charges);
```

```text
paid 500
paid 500
charges: 1
```

A real system saves the key in the database, because memory is lost on restart.

**Say in the interview:** "Cursor pagination for big lists, and a unique idempotency key so retries do not repeat a
payment."

---

<a id="q22"></a>

## Q22. What is a rate limiter?

**Simple idea:** limit how many requests one user can make. Too many gets status **429**.

**Analogy, the token bucket:** a bucket holds 2 coins. Each request takes one coin. No coins, no request. One new coin
is added every second, up to 2.

```text
second 0:  ●●   request OK (●○), request OK (○○), request refused
second 1:  ●○   request OK (○○), request refused
```

With several copies of the server, all must share one bucket, so it is kept in **Redis**, a very fast shared memory
store.

**Say in the interview:** "I use a token bucket. With several servers I keep it in Redis and update it atomically, as
one step that cannot be interrupted."

---

# Part E: Data and scaling

<a id="q23"></a>

## Q23. Connection pools, transactions and N+1

**Connection pool.** Opening a database connection takes time. So keep a few open and share them, like office cars.
Take one, use it, **return it**. If nobody returns cars, everybody waits.

**Transaction.** Several changes that must **all happen, or none**. To move ₹100 from A to B:

```sql
BEGIN;                                                    -- start
UPDATE accounts SET money = money - 100 WHERE id = 'A';
UPDATE accounts SET money = money + 100 WHERE id = 'B';
COMMIT;                                                   -- keep both
-- if anything failed: ROLLBACK, which undoes both
```

Without it, a crash between the updates would lose the money.

**N+1 problem.** You need 10 items from a shop and make 10 trips. Better: one trip with a list. In code, that is one
query for 100 orders, then 100 more queries for their items. Fetch all the items in **one** query instead.

**Say in the interview:** "A pool reuses connections. A transaction must use one connection, released in finally. I fix
N+1 with a join or a batch query."

---

<a id="q24"></a>

## Q24. What is a cache?

**Simple idea:** keep a copy of data somewhere faster. Like keeping salt on the table instead of walking to the store
room each time.

```text
1. Look in the cache.
2. Found? Use it.                      (cache hit)
3. Not found? Ask the database,        (cache miss)
   save a copy, then use it.
```

**The hard part:** the copy can become old. So give it an expiry time (**TTL**, time to live), and delete it when the
real data changes.

**Cache stampede:** a popular copy expires and 1,000 requests all ask the database at once. Fix: let **one** request
fetch it, while the others wait for that same answer.

**Say in the interview:** "I use cache-aside with a TTL and delete on write. Sharing one in-flight load prevents a
stampede."

---

<a id="q25"></a>

## Q25. What are background jobs and queues?

**Simple problem:** after an order you must send an email, which takes 3 seconds. Should the customer wait? No. Save
the job, reply now, and let another program do it.

**Analogy:** a post box. You drop the letter and leave. The postman collects it later.

```text
API --> [ job ][ job ][ job ] --> worker program --> sends email
               queue
```

- If a job fails, **retry** it later, a limited number of times.
- If it keeps failing, move it to a **dead-letter queue** for a person to look at.
- A job may be delivered **twice**, so doing it twice must be harmless (idempotent, [Q21](#q21)).

**The outbox:** what if the server saves the order and crashes before adding the job? Save the job **in the same
database transaction** as the order. Another program then moves saved jobs to the queue, so none are lost.

**Say in the interview:** "I use a durable queue with retries, a dead-letter queue and idempotent workers. The outbox
pattern avoids losing messages."

---

<a id="q26"></a>

## Q26. What are WebSockets, and how do they scale?

**Simple idea:** normal HTTP is like sending letters: you ask, you get one answer. A **WebSocket** is like a phone call:
the line stays open and both sides can speak at any time. Useful for chat and games.

**Scaling problem:** Asha is connected to server 1 and Ravi to server 2. Server 1 has no line to Ravi.

```text
Asha ---- server 1 ---+
                      +---- Redis passes messages between them
Ravi ---- server 2 ---+
```

**Redis Pub/Sub** works like a radio: one server broadcasts, the others hear it. It does not record. Someone offline
misses the message, so also save messages in a database.

**Say in the interview:** "Each connection lives on one instance, so I connect instances with Redis Pub/Sub, and store
messages so clients can catch up after reconnecting."

---

# Part F: Production

**Production** means the real system used by real people.

<a id="q27"></a>

## Q27. What is graceful shutdown?

**Analogy:** a shop closing. Lock the entrance, finish serving the people inside, switch off the lights, leave. Do not
throw customers out in the middle of paying.

When you release a new version, the platform sends your program a message called **SIGTERM**: "please stop".

1. Stop accepting new requests.
2. Finish the current ones.
3. Close database connections.
4. Exit. If it takes too long, exit anyway.

```js
process.on('SIGTERM', () => {
  server.close(async () => {   // steps 1 and 2
    await database.close();    // step 3
    process.exit(0);           // step 4; 0 means "all fine"
  });
  setTimeout(() => process.exit(1), 10_000).unref(); // took too long
});
```

**Say in the interview:** "On SIGTERM I stop new connections, finish current requests, close the pools and exit, with a
hard deadline."

---

<a id="q28"></a>

## Q28. What is a memory leak?

**Simple idea:** your program uses memory for data. A **garbage collector** removes data nobody can reach any more. A
**leak** happens when your code **still holds** data it does not need, so it can never be removed.

**Analogy:** never throwing away old newspapers because you keep putting them on a shelf. One day the room is full.

```js
const saved = [];
function handleRequest(request) {
  saved.push(request); // added every time, never removed: a leak
}
```

**Common causes:** caches without a limit, listeners never removed, timers never cleared.

**How to find it:** take a **heap snapshot** (a photo of memory), use the app for a while, take another, and compare.
What keeps growing? Who is holding it?

**Say in the interview:** "I confirm memory grows after garbage collection, compare heap snapshots, and follow the
retainers, the things holding the objects."

---

<a id="q29"></a>

## Q29. How do you test?

**Simple idea:** a test is code that checks your code.

```text
┌─────────────┬──────────────────────────┬───────────────────────────┐
│ Kind        │ Car analogy              │ What it checks            │
╞═════════════╪══════════════════════════╪═══════════════════════════╡
│ Unit        │ Test one part            │ One function              │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Integration │ Test engine with gearbox │ Your API with a real      │
│             │                          │ database                  │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ End-to-end  │ Drive on the road        │ The whole app, as a user  │
└─────────────┴──────────────────────────┴───────────────────────────┘
```

A **mock** is a stand-in. You do not want to charge a real card in a test, so you use a fake payment service.

```js
// file: q29b.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

function add(a, b) {
  return a + b;
}

test('adds two numbers', () => {
  assert.equal(add(2, 3), 5); // fails if they differ
});
```

Run it with `node --test q29b.mjs`. Node prints a report saying the test passed.

**Say in the interview:** "Unit tests for logic, integration tests with a real database, and a few end-to-end tests. I
mock only outside services."

---

<a id="q30"></a>

## Q30. The app suddenly became slow. What do you do?

**Analogy:** a doctor. Check how serious it is, stop the bleeding, find the cause, then prevent it happening again.

1. **How bad?** Who is affected, and since when?
2. **What changed?** If a new release caused it, return to the old version (**rollback**).
3. **Find the slow part:**

```text
┌───────────────────────────┬───────────────────────────┬────────────┐
│ Sign                      │ Likely meaning            │ Go back to │
╞═══════════════════════════╪═══════════════════════════╪════════════╡
│ CPU very busy             │ Heavy calculation is      │ Q4         │
│                           │ blocking                  │            │
├───────────────────────────┼───────────────────────────┼────────────┤
│ CPU calm, waiting for     │ Slow query or pool is     │ Q23        │
│ database                  │ empty                     │            │
├───────────────────────────┼───────────────────────────┼────────────┤
│ Memory keeps growing      │ Memory leak               │ Q28        │
├───────────────────────────┼───────────────────────────┼────────────┤
│ Waiting for another       │ That service is slow      │ Q11        │
│ service                   │                           │            │
└───────────────────────────┴───────────────────────────┴────────────┘
```

4. **Fix and measure again.**
5. **Prevent:** add an alert and a test.

**What is p99?** Line up 100 requests from fastest to slowest. The 99th is roughly the **p99**: 99% were that fast or
faster. An average can look fine while some users suffer.

**Say in the interview:** "I assess impact, roll back if a release caused it, then use metrics and traces, a timeline of
one request, to find where the time goes."

---

<a id="dictionary"></a>

# Small dictionary

```text
┌──────────┬─────────────────────────────────────────────┐
│ Word     │ Meaning                                     │
╞══════════╪═════════════════════════════════════════════╡
│ API      │ The requests a program accepts from others  │
├──────────┼─────────────────────────────────────────────┤
│ Async    │ Start now, get the result later             │
├──────────┼─────────────────────────────────────────────┤
│ Bytes    │ Numbers from 0 to 255 that store all data   │
├──────────┼─────────────────────────────────────────────┤
│ Callback │ A function to be called later               │
├──────────┼─────────────────────────────────────────────┤
│ Chunk    │ One piece of a stream                       │
├──────────┼─────────────────────────────────────────────┤
│ CPU      │ The part of a computer that calculates      │
├──────────┼─────────────────────────────────────────────┤
│ Hash     │ A one-way scramble, used to store passwords │
├──────────┼─────────────────────────────────────────────┤
│ I/O      │ Input and output: files, network, database  │
├──────────┼─────────────────────────────────────────────┤
│ Instance │ One running copy of your server             │
├──────────┼─────────────────────────────────────────────┤
│ JSON     │ A text format for sending data              │
├──────────┼─────────────────────────────────────────────┤
│ Latency  │ How long an answer takes                    │
├──────────┼─────────────────────────────────────────────┤
│ Library  │ Code written by others that you can use     │
├──────────┼─────────────────────────────────────────────┤
│ Port     │ A door number for network traffic           │
├──────────┼─────────────────────────────────────────────┤
│ Promise  │ A result you will get later                 │
├──────────┼─────────────────────────────────────────────┤
│ Redis    │ A fast store that many servers can share    │
├──────────┼─────────────────────────────────────────────┤
│ Thread   │ One worker inside a program                 │
└──────────┴─────────────────────────────────────────────┘
```

## Suggested order for a first reading

1. **Day 1:** Start here, Q1, Q2, Q3, Q4
2. **Day 2:** Q7, Q8, Q10, Q12
3. **Day 3:** Q17, Q18, Q19, Q20
4. **Day 4:** Q21, Q23, Q24, Q25
5. **Day 5:** Q14, Q15, Q16, Q27, Q29
6. **Day 6:** Q5, Q6, Q9, Q11, Q13
7. **Day 7:** Q22, Q26, Q28, Q30, then start the [interview version](nodejs-top-30-interview-questions.md)

**Best way to learn:** type each program yourself, **guess the output before running it**, change one line, and run it
again.
