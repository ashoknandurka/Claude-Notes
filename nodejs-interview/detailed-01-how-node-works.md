# Node.js in Simple English, Part 1: How Node.js Works

> You need to know only basic JavaScript: variables, functions, `if`, loops, arrays and objects.
>
> Every new word is explained when it first appears. Read slowly, in order. Each lesson uses the ones before it.
>
> Each program starts with `// file:` and its name. Save it under that name and run `node name`. The output shown is
> the real output from Node 22.

## Contents

**Foundation:** [1. What happens when a program runs](#b1) · [2. What is Node.js](#b2) · [3. What is a server](#b3) ·
[4. How functions run: the call stack](#b4) · [5. Waiting: callbacks](#b5) · [6. Promises](#b6) ·
[7. async and await](#b7)

**Questions:** [Q1 Single thread](#q1) · [Q2 Event loop](#q2) · [Q3 Order of execution](#q3) · [Q4 Blocking](#q4) ·
[Q5 Thread pool](#q5) · [Q6 Cluster and workers](#q6) · [Q7 Modules](#q7)

---

# Foundation

<a id="b1"></a>

## 1. What happens when a program runs

A computer has three parts that matter to us:

- **Disk:** stores files. It keeps them when the power is off. It is slow compared with memory.
- **Memory (RAM):** holds what programs are using now. It is fast, and is emptied when the power is off.
- **CPU:** does the work. It follows instructions, such as "add these two numbers".

Think of a student. The bookshelf is the disk, the desk is the memory, and the student's brain is the CPU. To study, the
student takes a book from the shelf, puts it on the desk, and then thinks.

When you start a program, the computer copies it from disk to memory, and the CPU runs it. A running program is called a
**process**. If you start the same program twice, you have two processes, each with its **own memory**.

Who manages all the processes? The **operating system (OS)**: Windows, macOS or Linux. A program does not touch the disk
or the network directly. It asks the OS: "Please read this file."

Inside a process, the work is done by one or more **threads**. A thread is one worker that follows instructions one by
one. If a process is a kitchen, a thread is a cook in that kitchen. All cooks in one kitchen share the same table, which
is the memory.

A modern CPU has several **cores**. Each core can run one thread at one moment. (Some CPUs can run two, but that does
not matter here.) So a 4-core computer can run 4 threads at the **same** moment.

---

<a id="b2"></a>

## 2. What is Node.js?

A computer does not understand JavaScript. Another program must translate it. Chrome has such a program inside it,
called **V8**.

For many years people mostly used JavaScript inside browsers. But a browser protects you: a web page must not freely
read your files. So JavaScript in a browser cannot do everything a server needs.

In 2009, Ryan Dahl took V8 out of the browser and added other parts to it. The result was **Node.js**. Node.js is made
of three main parts:

```text
┌──────────────────────────────────────────┐
│ Your code (app.js)                       │
├──────────────────────────────────────────┤
│ Node.js modules: fs, http, crypto ...    │
├────────────────────┬─────────────────────┤
│ V8                 │ libuv               │
│ runs JavaScript    │ handles waiting     │
├────────────────────┴─────────────────────┤
│ Operating system                         │
└──────────────────────────────────────────┘
```

1. **V8** runs your JavaScript: variables, functions, loops.
2. **libuv** (say "lib-you-vee") handles slow things: files, network, timers. It is written in C.
3. **Node.js modules** are ready-made tools that you call from JavaScript. `fs` means file system, for files. `http` is
   for web servers.

**Is Node.js a language?** No. The language is JavaScript.

**Is it a framework like React or Express?** No. It is a **runtime**, the place where JavaScript runs.

**What is different from the browser?**

```text
┌────────────────────────────────┬─────────┬─────────┐
│ Feature                        │ Browser │ Node.js │
╞════════════════════════════════╪═════════╪═════════╡
│ Run JavaScript                 │ Yes     │ Yes     │
├────────────────────────────────┼─────────┼─────────┤
│ Change a web page (document)   │ Yes     │ No      │
├────────────────────────────────┼─────────┼─────────┤
│ Read and write files freely    │ No      │ Yes     │
├────────────────────────────────┼─────────┼─────────┤
│ Start a server                 │ No      │ Yes     │
├────────────────────────────────┼─────────┼─────────┤
│ console.log, setTimeout, fetch │ Yes     │ Yes     │
└────────────────────────────────┴─────────┴─────────┘
```

---

<a id="b3"></a>

## 3. What is a server?

When you open a food app and press "My orders", your phone does not have that data. It sends a message over the network
to another computer. A program on that computer finds your orders and sends them back.

- The one who asks is the **client**: your phone or browser.
- The one who answers is the **server**: a program that is always running and waiting.
- The message sent is the **request**.
- The message returned is the **response**.

They need a common language to talk. It is called **HTTP**.

Here is a complete server. To keep the example short, the program also plays the client and asks itself a question.

```js
// file: d03.cjs
const http = require('node:http');

const server = http.createServer((request, response) => {
  console.log('server: someone asked for', request.url);
  response.end('here are your orders');
});

server.listen(3000, async () => {
  console.log('server: I am ready');

  const reply = await fetch('http://localhost:3000/orders', {
    headers: { connection: 'close' },
  });
  console.log('client: I received:', await reply.text());

  server.close();
});
```

```text
server: I am ready
server: someone asked for /orders
client: I received: here are your orders
```

**Line by line:**

- `require('node:http')` loads the tool for web servers. It comes with Node, so there is nothing to install.
- `http.createServer(...)` makes a server. We give it a function. **We do not call this function ourselves.** Node calls
  it each time a request arrives.
- `request` holds what the client asked. `request.url` is `/orders`.
- `response` is how we answer. `response.end(text)` sends the text and finishes.
- `server.listen(3000, ...)` means "start waiting at port 3000". A computer can run many servers. The **port** number
  says which one you want, like a flat number in a building.
- `localhost` means "this same computer".
- `fetch` is the client. It sends a request. `await` waits for the answer (lesson 7 explains it).
- `connection: 'close'` says "I will not ask again", so that the server can close quickly.
- `server.close()` stops the server. A real server would not do this. It would keep waiting for requests.

---

<a id="b4"></a>

## 4. How functions run: the call stack

JavaScript must remember which function it is running, and where to return when that function ends. It keeps this in a
list called the **call stack**.

A stack is like a pile of plates. You put a new plate on top, and you take from the top.

- When a function is **called**, it goes on top.
- When a function **finishes**, it is removed from the top.

```js
// file: d04.cjs
function second() {
  console.log('in second');
}

function first() {
  console.log('first starts');
  second();
  console.log('first ends');
}

first();
```

```text
first starts
in second
first ends
```

Watch the stack while it runs:

```text
┌──────┬───────────────────────┬─────────────────────────┐
│ Step │ What happens          │ Stack (top on the left) │
╞══════╪═══════════════════════╪═════════════════════════╡
│ 1    │ first() is called     │ first                   │
├──────┼───────────────────────┼─────────────────────────┤
│ 2    │ prints "first starts" │ first                   │
├──────┼───────────────────────┼─────────────────────────┤
│ 3    │ second() is called    │ second, first           │
├──────┼───────────────────────┼─────────────────────────┤
│ 4    │ prints "in second"    │ second, first           │
├──────┼───────────────────────┼─────────────────────────┤
│ 5    │ second finishes       │ first                   │
├──────┼───────────────────────┼─────────────────────────┤
│ 6    │ prints "first ends"   │ first                   │
├──────┼───────────────────────┼─────────────────────────┤
│ 7    │ first finishes        │ (empty)                 │
└──────┴───────────────────────┴─────────────────────────┘
```

(Calls to `console.log` also go on the stack. They are left out to keep the table short.)

**Remember this:** JavaScript runs only what is on top of the stack. One thing at a time. While a function is running,
nothing else can interrupt it. It must finish, or reach an `await`, first.

---

<a id="b5"></a>

## 5. Waiting: callbacks

Some work is slow because your program must **wait** for something else: the disk, a database, another server. The CPU
has nothing to do in that time.

There are two ways to wait.

**Synchronous (the waiting way).** You go to a shop and ask for a photo print. You stand at the desk for 10 minutes, and
then go home. You did nothing else.

**Asynchronous (the non-waiting way).** You ask for the print, and leave your phone number. You go and buy vegetables.
When the print is ready, the shop calls you.

The phone number is the **callback**: a function you give to someone, so they can **call** you **back** later.

```js
// file: d05.cjs
console.log('1. order the photo');

setTimeout(function photoIsReady() {
  console.log('3. photo is ready');
}, 1000);

console.log('2. buy vegetables');
```

```text
1. order the photo
2. buy vegetables
3. photo is ready
```

**Step by step:**

1. Line 1 prints.
2. `setTimeout(photoIsReady, 1000)` says: "After 1000 milliseconds (one second), call `photoIsReady`." Node writes this
   down and **continues immediately**. `setTimeout` does not pause the program.
3. "2. buy vegetables" prints.
4. The main code is finished. But Node sees a timer still waiting, so the program does not end.
5. After at least one second, Node calls `photoIsReady`, and it prints.
6. Nothing is left, so the program ends.

**Very common confusion:** `setTimeout(photoIsReady, 1000)` **gives** the function. `setTimeout(photoIsReady(), 1000)`
**calls it now**, which is a mistake. The brackets `()` mean "call".

---

<a id="b6"></a>

## 6. Promises

Callbacks work, but many steps one after another become hard to read, because each one goes inside the previous one:

```text
getUser(id, function (user) {
  getOrders(user, function (orders) {
    getItems(orders, function (items) {
      // three levels deep already
    });
  });
});
```

A **promise** solves this. A promise is an object that says: "I do not have the result now. I will have it later, or I
will tell you that it failed."

Think of the token you get at a food counter. The token is not food. But it stands for food that is coming.

A promise is always in one of three states:

```text
┌───────────┬──────────────────────────────┬─────────────────┐
│ State     │ Meaning                      │ Food counter    │
╞═══════════╪══════════════════════════════╪═════════════════╡
│ pending   │ Not finished yet             │ Cooking         │
├───────────┼──────────────────────────────┼─────────────────┤
│ fulfilled │ Finished, here is the result │ Food is ready   │
├───────────┼──────────────────────────────┼─────────────────┤
│ rejected  │ Failed, here is the error    │ Sorry, sold out │
└───────────┴──────────────────────────────┴─────────────────┘
```

Once it is fulfilled or rejected, it **never changes** again.

```js
// file: d06.cjs
function orderFood(name) {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (name === 'fish') {
        reject(new Error('fish is sold out'));
      } else {
        resolve(name + ' is ready');
      }
    }, 100);
  });
}

orderFood('rice')
  .then((result) => {
    console.log('good:', result);
    return orderFood('fish');
  })
  .then((result) => console.log('good:', result))
  .catch((error) => console.log('bad:', error.message));
```

```text
good: rice is ready
bad: fish is sold out
```

**Line by line:**

- `new Promise((resolve, reject) => {...})` makes a promise. Node gives us two functions.
- `resolve(value)` means "success, here is the value". The state becomes fulfilled.
- `reject(error)` means "failure, here is the reason". The state becomes rejected.
- `.then(fn)` means "when it succeeds, call `fn` with the value".
- Inside the first `.then` we **return** another promise. So the next `.then` waits for that one.
- The fish promise is rejected. So the second `.then` is **skipped**, and `.catch` runs.

---

<a id="b7"></a>

## 7. async and await

`async` and `await` are an easier way to use promises. The code looks like normal code from top to bottom.

- `await promise` means: "Pause **this function** until the promise finishes. Then give me the value."
- If the promise is rejected, `await` **throws** the error, so `try/catch` can catch it.
- In CommonJS files, which we use here, `await` can be used only inside a function marked `async`.
- An `async` function always returns a promise.

```js
// file: d07.cjs
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cook() {
  console.log('A. cook starts');
  await wait(100);
  console.log('C. cook ends');
  return 'rice';
}

async function main() {
  const promise = cook();
  console.log('B. main continues');
  const food = await promise;
  console.log('D. main got', food);
}

main();
```

```text
A. cook starts
B. main continues
C. cook ends
D. main got rice
```

**Follow it carefully. This is very important:**

1. `main()` is called. It calls `cook()`.
2. `cook` runs **immediately**, like any function. It prints A.
3. `cook` reaches `await`. It **pauses**, leaves the stack, and gives `main` a pending promise.
4. `main` continues and prints B.
5. `main` reaches `await promise`. It also pauses. Now the stack is empty, and Node is free to do other work.
6. After 100 ms the timer finishes. `cook` continues after its `await`, and prints C.
7. `cook` returns `'rice'`, so its promise is fulfilled with `'rice'`.
8. `main` continues and prints D.

**Remember:** `await` pauses the function. It does **not** stop Node.

---

# Questions

<a id="q1"></a>

## Q1. Is Node.js single-threaded?

### What the question means

From lesson 1: a thread is one worker. The interviewer asks: "Does Node have only one worker?"

### The answer in simple words

**Your JavaScript is run by one thread**, called the **main thread**. But the Node process has other threads too. They
help behind the scenes. So "Node runs my JavaScript on one thread" is right, and "Node has only one thread" is wrong.

### Then how does it serve thousands of users?

Look at where time goes in one request. Suppose it takes 100 ms. These numbers are only an example:

```text
┌───────────────────────┬───────┬───────────────────────┐
│ Work                  │ Time  │ Who is busy?          │
╞═══════════════════════╪═══════╪═══════════════════════╡
│ Read the request      │ 1 ms  │ Your JavaScript       │
├───────────────────────┼───────┼───────────────────────┤
│ Wait for the database │ 98 ms │ The database, not you │
├───────────────────────┼───────┼───────────────────────┤
│ Build the response    │ 1 ms  │ Your JavaScript       │
└───────────────────────┴───────┴───────────────────────┘
```

Your JavaScript works for only 2 ms. For 98 ms it has nothing to do.

**A server that waits** would need one thread for each user, and each thread would mostly sit idle. 1,000 users at once
would need 1,000 threads, and each one uses memory.

**Node does not wait.** While user 1's database query is running, the same thread starts user 2, then user 3:

```text
time --->
main thread  [1 starts][2 starts][3 starts]   [1 ends][2 ends][3 ends]
database       [---- query 1 ----]
                         [---- query 2 ----]
                                   [---- query 3 ----]
```

This program proves it. Three requests each wait 100 ms. One by one would take about 300 ms.

```js
// file: d1.cjs
function databaseQuery() {
  return new Promise((resolve) => setTimeout(resolve, 100)); // pretend database
}

async function handleUser(name) {
  console.log(name, 'starts');
  await databaseQuery();
  console.log(name, 'ends');
}

async function main() {
  const start = Date.now();
  await Promise.all([handleUser('user 1'), handleUser('user 2'), handleUser('user 3')]);
  const time = Date.now() - start;
  console.log('took less than 250 ms:', time < 250);
}

main();
```

```text
user 1 starts
user 2 starts
user 3 starts
user 1 ends
user 2 ends
user 3 ends
took less than 250 ms: true
```

`Promise.all` means "wait until all of these finish". All three started before any of them ended.

### Two words interviewers like

- **Concurrency:** many tasks are **in progress** together. One cook has three pots on the stove.
- **Parallelism:** many tasks are **worked on at the same moment**. Three cooks are cutting vegetables.

One Node main thread gives concurrency. For parallel JavaScript you need more threads or processes ([Q6](#q6)).

### A common mistake

"One thread, so two requests can never disturb each other." Wrong. At every `await`, another request can run. Suppose an
account has ₹100, and two requests each take ₹100:

1. Request A reads 100, then awaits.
2. Request B reads 100, then awaits.
3. A sees that 100 is enough, and takes it.
4. B also **thinks** there is 100, and takes it too.

This is called a **race condition**. The check and the change must happen as one step, usually in the database.

### Say this in the interview

> "My JavaScript runs on one main thread. But a Node process has other threads: V8 uses some for garbage collection, and
> libuv has a thread pool. Node does not wait for network work; the operating system tells it when data is ready. So one
> thread can handle many requests at once. The weak point is CPU-heavy work, because it keeps that one thread busy."

(**Garbage collection** means cleaning up memory that the program no longer uses.)

### Check yourself

<details>
<summary>Is Node a good choice for a program that edits videos?</summary>

By itself, no. Video editing is heavy CPU work, and it would keep the main thread busy. Node can still receive the
request and give the heavy work to another program or worker.

</details>

---

<a id="q2"></a>

## Q2. How does the event loop work?

### What problem does it solve?

Lesson 5 said that Node calls your callback later. **Who decides when?** The **event loop** does.

An **event** here means "something happened": a timer finished, a file was read, a request arrived.

### The answer in simple words

The event loop is a loop that repeats: **"Is something ready? Then run its callback."** In rough form:

```text
run all the main code

while (something is still waiting or running) {
  run callbacks that are ready
  if nothing is ready, sleep until something is
}

end the program
```

When it sleeps, it uses almost no CPU. The operating system wakes it when something happens.

### What is a queue?

A **queue** is a line of people. The first to come is the first served. When something finishes, its callback joins a
queue. The event loop takes callbacks from the queue and runs them **one at a time**.

### The phases

There is more than one queue. Think of a postman who walks the same street again and again and visits the houses in the
same order. Each house is a **phase**:

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Phase                │ In simple words                             │
╞══════════════════════╪═════════════════════════════════════════════╡
│ 1. Timers            │ Run setTimeout and setInterval callbacks    │
│                      │ whose time has come                         │
├──────────────────────┼─────────────────────────────────────────────┤
│ 2. Pending callbacks │ A few leftover system callbacks, such as    │
│                      │ some network errors                         │
├──────────────────────┼─────────────────────────────────────────────┤
│ 3. Idle, prepare     │ Node's private work. Ignore it              │
├──────────────────────┼─────────────────────────────────────────────┤
│ 4. Poll              │ Collect finished file and network work, and │
│                      │ run those callbacks. Sleep here if there is │
│                      │ nothing to do                               │
├──────────────────────┼─────────────────────────────────────────────┤
│ 5. Check             │ Run setImmediate callbacks                  │
├──────────────────────┼─────────────────────────────────────────────┤
│ 6. Close callbacks   │ Run some "closed" callbacks, such as when a │
│                      │ connection is destroyed                     │
└──────────────────────┴─────────────────────────────────────────────┘
```

Then the postman starts again. One full round is called a **tick** by many people.

### The two urgent queues

Two more queues are **not** houses on the street. They are urgent messages. After **every** callback, Node empties them
before it does anything else:

1. First the `process.nextTick` queue.
2. Then the **microtask** queue, which holds promise callbacks, including code after `await`.

```text
run one callback --> empty nextTick queue --> empty promise queue
       ^                                             |
       +------------- next callback <----------------+
```

### Why "at least" for timers?

`setTimeout(fn, 100)` means: "Do not run this **before** about 100 ms." It is not a promise to run at exactly 100 ms. If
the thread is busy with other code, the callback waits in line.

### When does a program end?

When nothing is left to wait for. That is why `console.log('hi')` ends immediately, and a server runs forever: a
listening server counts as something waiting.

### Say this in the interview

> "The event loop lets Node do non-blocking work with one main thread. It goes through phases: timers, pending
> callbacks, poll, check and close. Each phase has its own queue. Poll is where it collects I/O events, and where it
> sleeps if there is nothing to do. Between callbacks, Node empties the nextTick queue and then the promise microtasks."

(**I/O** means input and output: files, network, databases.)

### Check yourself

<details>
<summary>In which phase does a file-reading callback run, and what does Node check next?</summary>

It runs in poll. After that callback, Node empties the nextTick queue and the promise queue. When poll is finished, the
next phase is check, so setImmediate callbacks run.

</details>

---

<a id="q3"></a>

## Q3. Which code runs first?

### What the question means

The interviewer shows you code and asks, "What does it print?" They want to see if you understand [Q2](#q2).

### Four rules

1. **Normal code first**, from top to bottom, until the stack is empty.
2. Then **all `process.nextTick`** callbacks.
3. Then **all promise** callbacks.
4. Then the **event loop phases**: timers, poll, check.

After each callback in step 4, go back and do steps 2 and 3.

### Example with a full walk-through

```js
// file: d3a.cjs
console.log('A');

setTimeout(() => {
  console.log('B');
  Promise.resolve().then(() => console.log('C'));
}, 0);

Promise.resolve().then(() => console.log('D'));

process.nextTick(() => console.log('E'));

console.log('F');
```

`Promise.resolve()` makes a promise that is **already** fulfilled. Its `.then` callback still does not run immediately.
It joins the promise queue.

Let us run it by hand:

```text
┌──────┬────────────────────────────────────────────────────┬────────┐
│ Step │ What Node does                                     │ Prints │
╞══════╪════════════════════════════════════════════════════╪════════╡
│ 1    │ Runs the first line                                │ A      │
├──────┼────────────────────────────────────────────────────┼────────┤
│ 2    │ setTimeout: gives the callback to the timers       │ -      │
├──────┼────────────────────────────────────────────────────┼────────┤
│ 3    │ .then: puts D in the promise queue                 │ -      │
├──────┼────────────────────────────────────────────────────┼────────┤
│ 4    │ nextTick: puts E in the nextTick queue             │ -      │
├──────┼────────────────────────────────────────────────────┼────────┤
│ 5    │ Runs the last line. Normal code is finished        │ F      │
├──────┼────────────────────────────────────────────────────┼────────┤
│ 6    │ Empties the nextTick queue                         │ E      │
├──────┼────────────────────────────────────────────────────┼────────┤
│ 7    │ Empties the promise queue                          │ D      │
├──────┼────────────────────────────────────────────────────┼────────┤
│ 8    │ Timers phase: runs the timer callback              │ B      │
├──────┼────────────────────────────────────────────────────┼────────┤
│ 9    │ That callback put C in the promise queue. Empties  │ C      │
│      │ it                                                 │        │
└──────┴────────────────────────────────────────────────────┴────────┘
```

```text
A
F
E
D
B
C
```

### And setImmediate?

`setImmediate(fn)` runs `fn` in the **check** phase, right after poll. Compare it with `setTimeout(fn, 0)`:

- **Inside a file or network callback**, we are in poll. The next phase is check. So `setImmediate` is **always** first.
- **In the main code**, the order is **not certain**. Node changes 0 ms to 1 ms. If 1 ms has already passed when the loop
  starts, the timer is first. If not, `setImmediate` is first.

```js
// file: d3b.cjs
const fs = require('node:fs');

fs.readFile(__filename, () => {
  setTimeout(() => console.log('timer'), 0);
  setImmediate(() => console.log('immediate'));
});
```

```text
immediate
timer
```

(`__filename` is the path of this file itself, so the program simply reads itself.)

### And await?

Code **before** the first `await` is normal code. Code **after** `await` is like a `.then` callback:

```js
// file: d3c.cjs
async function work() {
  console.log('2');
  await null;
  console.log('4');
}

console.log('1');
work();
console.log('3');
```

```text
1
2
3
4
```

### A warning

If a `nextTick` callback adds another `nextTick`, and that adds another, forever, the queue is never empty. The event
loop never moves. No request is answered. This is called **starvation**.

### Say this in the interview

> "In CommonJS, synchronous code runs first, then nextTick callbacks, then promise microtasks, then the event loop
> phases. After each callback, nextTick and microtasks are emptied again. Inside an I/O callback, setImmediate runs
> before a zero timer. From the main module, that order is not guaranteed."

### Check yourself

<details>
<summary>What does this print? setTimeout(log 1), Promise.then(log 2), log 3, all in that order</summary>

3, 2, 1. Normal code, then the promise, then the timer.

</details>

---

<a id="q4"></a>

## Q4. What blocks the event loop, and how do you fix it?

### What "blocking" means

From lesson 4: JavaScript does one thing at a time, and a running function cannot be interrupted. So if a function runs
for 5 seconds without stopping, the event loop waits for 5 seconds. During this time:

- No new request is answered.
- No timer runs.
- No finished database result is used.

**One user's slow request makes every user wait.**

Think of a shop with one cashier. One customer pays with a thousand small coins. Everyone behind them waits, even the
person buying one pencil.

### See it happen

```js
// file: d4a.cjs
const start = Date.now();

setTimeout(() => {
  const time = Date.now() - start;
  console.log('I wanted to run after 10 ms');
  console.log('I really ran after more than 1 second:', time >= 1000);
}, 10);

console.log('heavy work starts');
while (Date.now() - start < 1000) {
  // stay busy for 1 second
}
console.log('heavy work ends');
```

```text
heavy work starts
heavy work ends
I wanted to run after 10 ms
I really ran after more than 1 second: true
```

The timer was ready after 10 ms. But the `while` loop was using the only thread.

### Waiting is not blocking

```text
┌────────────────────────────┬─────────┬─────────────────────────────┐
│ Code                       │ Blocks? │ Why                         │
╞════════════════════════════╪═════════╪═════════════════════════════╡
│ await fetch(url)           │ No      │ The network is working,     │
│                            │         │ your thread is free         │
├────────────────────────────┼─────────┼─────────────────────────────┤
│ await for a database query │ No      │ The database is working     │
├────────────────────────────┼─────────┼─────────────────────────────┤
│ A loop of a billion steps  │ Yes     │ Your thread is doing the    │
│                            │         │ steps                       │
├────────────────────────────┼─────────┼─────────────────────────────┤
│ fs.readFileSync            │ Yes     │ Sync means "wait here until │
│                            │         │ done"                       │
├────────────────────────────┼─────────┼─────────────────────────────┤
│ JSON.parse of a huge text  │ Yes     │ Your thread reads all of it │
│                            │         │ at once                     │
├────────────────────────────┼─────────┼─────────────────────────────┤
│ Some bad regular           │ Yes     │ They may try a huge number  │
│ expressions                │         │ of matches                  │
└────────────────────────────┴─────────┴─────────────────────────────┘
```

(A **regular expression**, or regex, is a pattern for searching text.)

### The most common wrong belief

"I will write `async`, and it will run in the background." **No.**

```js
// file: d4b.cjs
async function heavy() {
  const start = Date.now();
  while (Date.now() - start < 200) {}
  console.log('heavy finished');
}

heavy();
console.log('this line had to wait');
```

```text
heavy finished
this line had to wait
```

The function is `async`, but there is nothing to `await` inside. The loop still runs on the main thread.

### How to fix it

1. **Do less.** Do you need all 100,000 rows? Ask the database for 20.
2. **Use the non-Sync version.** In a server, use `fs.promises.readFile`, not `readFileSync`.
3. **Break it into small pieces**, and let others go between them.
4. **Give it to another thread or program** ([Q6](#q6)).

Here is number 3:

```js
// file: d4c.cjs
function letOthersGo() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function bigJob() {
  for (let piece = 1; piece <= 3; piece++) {
    console.log('big job: piece', piece);
    await letOthersGo();
  }
}

setImmediate(() => console.log('other user: served'));
bigJob();
```

```text
big job: piece 1
other user: served
big job: piece 2
big job: piece 3
```

The other user was already waiting in the check queue. `letOthersGo` gives a promise that finishes in the check phase, so
`bigJob` pauses, joins the queue behind that user, and the user gets a turn.
The total work is the same, but now other users do not wait for all of it.

Why not `await null`? Because promise callbacks are urgent. They run **before** the event loop moves, so other users
would still wait.

### How to find it

- Measure **event loop delay**: how late callbacks are. Node can measure it with `monitorEventLoopDelay`.
- Run `node --cpu-prof app.js`. It records which functions used the CPU. Open the result in Chrome DevTools.

### Say this in the interview

> "Any long synchronous work blocks the event loop, and every request in that process waits. Examples are big loops,
> large JSON parsing, Sync functions and bad regular expressions. I detect it with event loop delay, find it with a CPU
> profile, and fix it by reducing the work, splitting it, or moving it to a worker thread or job queue."

### Check yourself

<details>
<summary>A request awaits a database query for 10 seconds. Are other requests blocked?</summary>

No. The thread is free while the database works. That one user waits, but others are served. (It does keep one database
connection busy, so very many of these can cause another problem.)

</details>

---

<a id="q5"></a>

## Q5. What is the thread pool?

### The problem

We want file reading to be non-blocking. But the usual way to read a file from the operating system makes the thread
that asks **wait**. If the main thread asks, everything stops.

### The solution

Let a **different** thread wait. libuv keeps a group of helper threads, called the **thread pool**. A **pool** is a
group of things kept ready for use, and returned after use.

There are **4** helper threads by default.

### Follow one file read

```text
main thread                       helper thread
    |                                  |
 1. fs.readFile('a.txt', cb)           |
    |---- "please read a.txt" -------->|
 2. continue with other code       3. reads, and waits
    |                                  for the disk
    |<--------- "done" ----------------|
 4. poll phase: runs cb                |
```

Your callback runs on the **main thread**. Helpers never run your JavaScript.

### What uses the helpers, and what does not?

```text
┌─────────────────────────────────────────┬──────────────────────────┐
│ Uses the helper threads                 │ Does not use them        │
╞═════════════════════════════════════════╪══════════════════════════╡
│ Most async file work (fs)               │ Network data (HTTP, TCP) │
├─────────────────────────────────────────┼──────────────────────────┤
│ Some crypto, such as async pbkdf2 and   │ Timers                   │
│ scrypt                                  │                          │
├─────────────────────────────────────────┼──────────────────────────┤
│ Async compression (zlib)                │ Your own JavaScript      │
├─────────────────────────────────────────┼──────────────────────────┤
│ dns.lookup                              │ dns.resolve              │
└─────────────────────────────────────────┴──────────────────────────┘
```

- **crypto:** security functions. `pbkdf2` and `scrypt` turn a password into a scrambled value. They are slow on purpose,
  so that guessing is slow.
- **zlib:** makes data smaller.
- **DNS:** finds the number address of a name such as `example.com`.

**Why does the network not need helpers?** Because the OS can watch thousands of connections and tell Node, "connection
57 has data." Nobody needs to sit and wait for each one.

### What if there are 5 slow jobs?

Four start. The fifth waits for a free helper, like a bank with 4 counters and 5 customers.

This causes a surprising problem. Suppose many users log in at once. Their password checks use all 4 helpers. Now a
**file read** by another user must wait, although the disk is free.

### Changing the size

```text
UV_THREADPOOL_SIZE=8 node app.js
```

The maximum is 1024. For CPU-heavy jobs, having more helpers than CPU cores usually does not help. The same cores only
switch between more jobs.

### Do not mix up these three

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Name            │ What it is                                       │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Thread pool     │ libuv's helpers, 4 by default, used              │
│                 │ automatically                                    │
├─────────────────┼──────────────────────────────────────────────────┤
│ Worker threads  │ Threads that you create to run JavaScript (Q6)   │
├─────────────────┼──────────────────────────────────────────────────┤
│ Connection pool │ Open database connections kept for reuse. Not    │
│                 │ threads at all                                   │
└─────────────────┴──────────────────────────────────────────────────┘
```

### Say this in the interview

> "The libuv thread pool has four threads by default. Node uses it for work that would block the main thread, such as
> most async file operations, some crypto, zlib and dns.lookup. Network sockets do not use it, because the operating
> system reports when they are ready. If the pool is full, jobs wait. UV_THREADPOOL_SIZE changes the size."

### Check yourself

<details>
<summary>You make 100 HTTP calls to one server. Do 4 helpers read the 100 responses?</summary>

No. The network data does not use the helpers. But finding the address with dns.lookup may use them.

</details>

---

<a id="q6"></a>

## Q6. Cluster, worker threads and child processes

### The problem

Your computer has 8 cores. One Node main thread can use about one of them for JavaScript. How do we use the others?

Remember lesson 1: a **process** is a kitchen with its own table (memory). A **thread** is a cook inside a kitchen.

### 1. Cluster: open more identical kitchens

Cluster starts several **copies of your server**. Each is a separate process, with its own memory and event loop. They
share one port, and requests are divided between them.

```text
                      +--> server copy 1
requests (port 3000) -+--> server copy 2
                      +--> server copy 3
```

- **Good for:** serving more users.
- **Remember:** memory is separate. If copy 1 stores `let count = 5`, copy 2 cannot see it. Shared data must go in a
  database or Redis (a fast store that many servers can use).
- **If one copy crashes,** the others continue.

### 2. Worker threads: another cook in the same kitchen

A worker thread runs JavaScript on another thread in the **same process**. It has its own event loop and its own
variables. The two talk by sending **messages**.

- **Good for:** heavy calculation, such as resizing images or making a big report.
- **Not needed for:** waiting work such as database queries. The event loop already does that well.

```js
// file: d6.cjs
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

if (isMainThread) {
  console.log('main: I need a heavy calculation');

  const worker = new Worker(__filename, { workerData: 1_000_000 });

  worker.on('message', (answer) => {
    console.log('main: the answer is', answer);
  });
  worker.on('error', (error) => {
    console.log('main: the worker failed', error.message);
  });

  console.log('main: I am free to serve other users');
} else {
  let total = 0;
  for (let i = 1; i <= workerData; i++) {
    total = total + i;
  }
  parentPort.postMessage(total);
}
```

```text
main: I need a heavy calculation
main: I am free to serve other users
main: the answer is 500000500000
```

**Line by line:**

- This one file is run **twice**: once by the main thread, and once by the worker.
- `isMainThread` tells us which one we are. The main thread runs the `if` part. The worker runs the `else` part.
- `new Worker(__filename, ...)` starts a worker which runs this same file.
- `workerData` is the starting value we send. The worker gets a **copy**.
- `parentPort.postMessage(total)` sends the answer to the main thread.
- `worker.on('message', ...)` is our callback for when that answer arrives.
- `1_000_000` is simply 1000000. The underscores make it easier to read.

Making a worker takes time and memory. Do not make one for each request. Make a few, keep them, and reuse them. This is
a **worker pool**. The library Piscina does it for you.

### 3. Child process: call an outside company

A child process starts **another program**. It may be written in any language: Python, a video tool, or Git.

- **Good for:** using other programs.
- **Cost:** a new process uses more memory than a thread and starts more slowly.
- **Safety:** use `execFile` or `spawn` and pass the values as a list. Never join user text into a shell command, because
  a user could add their own commands.

### Compare them

```text
┌────────────────┬────────────────┬────────────────┬─────────────────┐
│ Question       │ Cluster        │ Worker thread  │ Child process   │
╞════════════════╪════════════════╪════════════════╪═════════════════╡
│ New process?   │ Yes            │ No             │ Yes             │
├────────────────┼────────────────┼────────────────┼─────────────────┤
│ Memory         │ Separate       │ Separate by    │ Separate        │
│                │                │ default, some  │                 │
│                │                │ can be shared  │                 │
├────────────────┼────────────────┼────────────────┼─────────────────┤
│ Runs           │ Copies of your │ Your           │ Any program     │
│                │ server         │ JavaScript     │                 │
├────────────────┼────────────────┼────────────────┼─────────────────┤
│ Choose it when │ Many users     │ Heavy          │ You need        │
│                │                │ calculation    │ another tool    │
└────────────────┴────────────────┴────────────────┴─────────────────┘
```

### How to choose

1. Is the work mostly **waiting**? Use normal `async` code. Nothing else is needed.
2. Is it **heavy calculation** in JavaScript? Worker thread.
3. Is it **another program**? Child process.
4. Too many users for one core? Cluster, or run more copies with a tool such as Kubernetes.

### Say this in the interview

> "Cluster runs copies of the server in separate processes to use more cores. Worker threads run CPU-heavy JavaScript in
> parallel inside one process. Child processes run other programs. For I/O I need none of them. In containers I normally
> run one process each and add replicas instead of using cluster."

(A **container** is a package with a program and everything it needs. A **replica** is one running copy of it.)

### Check yourself

<details>
<summary>Your API is slow because the database query takes 3 seconds. Will a worker thread help?</summary>

No. The main thread is only waiting, so it is not the problem. Make the query faster instead.

</details>

---

<a id="q7"></a>

## Q7. CommonJS and ES modules

### What is a module?

A real application may have 50,000 lines of code. You cannot keep them in one file. So we split code into files. Each
file is a **module**.

Variables in a module are **private**. Other files cannot see them unless you **export** them. To use them, the other
file must **import** them. Think of a shop: goods in the store room are private, and goods in the window are exported.

Node has two systems for this, because of history. In 2009 JavaScript had no module system, so Node used **CommonJS**.
In 2015 JavaScript got an official one: **ES modules (ESM)**.

### CommonJS

Make two files in one folder.

```text
// math.cjs
const secret = 42;                 // private: not exported
function add(a, b) { return a + b; }
module.exports = { add };          // put add in the window

// app.cjs
const { add } = require('./math.cjs');
console.log(add(2, 3));            // 5
```

- `module.exports` is the object that other files receive.
- `require(...)` runs the other file and returns its `module.exports`.
- `./` means "in this same folder".
- `const { add } = ...` takes the value named `add` out of the object.

### ES modules

```text
// math.mjs
export function add(a, b) { return a + b; }

// app.mjs
import { add } from './math.mjs';
console.log(add(2, 3));            // 5
```

You already know this style if you have used React.

### How does Node know which one a file uses?

- `.cjs` is always CommonJS.
- `.mjs` is always an ES module.
- `.js` depends on the nearest `package.json`. `"type": "module"` means ESM, and `"type": "commonjs"` means CommonJS. If
  there is no `"type"`, it is normally CommonJS, but new Node versions also look for `import` and `export` in the code.

### The main differences

**1. When loading happens.** `require` is a normal function. It loads a file at the moment that line runs, so you can
even put it inside an `if`. ES `import` lines are found and connected **before** your code runs.

**2. Copy or live view.** With CommonJS, `const { count } = require(...)` copies the value at that time. An ES import is
a **live view**: if the module changes `count`, you see the new value.

**3. Top-level await.** In an ES module you may use `await` outside any function. In CommonJS you may not.

**4. File endings.** `import './math.mjs'` needs the full name. With `require`, you may leave out `.js`.

**5. Removing unused code.** Because ES imports are known before the code runs, tools can more easily leave out code you
never use. This is called **tree shaking**, and it makes browser files smaller.

```text
┌─────────────────┬────────────────────┬───────────────────────┐
│ Feature         │ CommonJS           │ ES modules            │
╞═════════════════╪════════════════════╪═══════════════════════╡
│ Import          │ require()          │ import                │
├─────────────────┼────────────────────┼───────────────────────┤
│ Export          │ module.exports     │ export                │
├─────────────────┼────────────────────┼───────────────────────┤
│ Loading         │ When the line runs │ Before your code runs │
├─────────────────┼────────────────────┼───────────────────────┤
│ Top-level await │ No                 │ Yes                   │
├─────────────────┼────────────────────┼───────────────────────┤
│ Current folder  │ __dirname          │ import.meta.dirname   │
└─────────────────┴────────────────────┴───────────────────────┘
```

### A module runs only once

If ten files import the same module, its code runs **once**. The result is saved (**cached**), and the others get the
saved one. Here is proof. `module.exports` starts as an empty object, so this file can even load itself:

```js
// file: d7.cjs
console.log('this file is running');

exports.name = 'shop';

const a = require('./d7.cjs');
const b = require('./d7.cjs');

console.log('same object:', a === b);
console.log('name:', a.name);
```

```text
this file is running
same object: true
name: shop
```

"this file is running" printed only **once**, although we required the file twice. (`exports` is a short name for
`module.exports`.) This is why one database connection pool, made in one module, can be shared by the whole application.

### Circular imports

File A imports B, and B imports A. This is a **circular import**. With CommonJS, B may get an **unfinished** copy of A's
exports, so some values are `undefined`. The best fix is to move the shared code into a third file that both can import.

### Say this in the interview

> "CommonJS is Node's older module system. It uses require and module.exports, and loads synchronously at run time. ES
> modules are the JavaScript standard. They use import and export, are linked before evaluation, have live bindings, and
> support top-level await and better tree shaking. Both cache modules. I choose ES modules for new projects."

### Check yourself

<details>
<summary>Ten files require the same module. How many times does its code run?</summary>

Once in that process. All ten get the same exports object.

</details>

---

# Summary of Part 1

1. Node.js runs JavaScript outside the browser. V8 runs the code, and libuv handles the waiting.
2. JavaScript does one thing at a time. A running function cannot be interrupted.
3. Waiting does not block. Calculating does.
4. The event loop runs callbacks when they are ready.
5. Order: normal code, nextTick, promises, then event loop phases (in CommonJS).
6. `async` does not move work to the background.
7. Helper threads do file and some crypto work. Network data does not need them.
8. More users: more processes. Heavy calculation: worker threads.
9. A module runs once, and then its exports are shared.

For a short version, see [explained for beginners](nodejs-top-30-explained-for-beginners.md). For interview depth, see
[top 30 questions](nodejs-top-30-interview-questions.md).
