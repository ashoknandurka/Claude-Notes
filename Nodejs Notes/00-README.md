# Node.js Handbook for Full Stack Engineers

> A permanent technical reference: how Node.js works inside, how to build APIs with it, how to find and fix
> performance problems, and how to run it reliably in production.
>
> Written for an engineer with about 5 years of React, TypeScript, Node.js, Express and MongoDB experience who wants
> solid fundamentals underneath that practical knowledge.

---

## Table of contents

1. [Files and status](#1-files-and-status)
2. [Learning roadmap](#2-learning-roadmap)
3. [Chapter dependencies](#3-chapter-dependencies)
4. [What each chapter lets you do](#4-what-each-chapter-lets-you-do)
5. [Where each topic is explained](#5-where-each-topic-is-explained)
6. [How every chapter is structured](#6-how-every-chapter-is-structured)
7. [Set up your machine](#7-set-up-your-machine)
8. [Terms that are often confused](#8-terms-that-are-often-confused)
9. [How to study](#9-how-to-study)
10. [Conventions and versions](#10-conventions-and-versions)

---

## 1. Files and status

| # | File | Main topics | Status |
|---|------|-------------|--------|
| 00 | [00-README.md](00-README.md) | Roadmap, setup, conventions | Written |
| 01 | [01-NodeJS-Fundamentals.md](01-NodeJS-Fundamentals.md) | Architecture, V8, libuv, runtime, modules, npm, project structure ([code](examples/01-fundamentals/)) | Written |
| 02 | [02-JavaScript-for-NodeJS.md](02-JavaScript-for-NodeJS.md) | Call stack, event loop, promises, async/await, closures, errors, memory ([code](examples/02-javascript/)) | Written |
| 03 | [03-NodeJS-Internals.md](03-NodeJS-Internals.md) | Loop phases, thread pool, workers, cluster, streams, backpressure ([code](examples/03-internals/)) | Written |
| 04 | [04-Core-Modules.md](04-Core-Modules.md) | fs, path, http, events, stream, crypto, util, timers, zlib and more ([code](examples/04-core-modules/)) | Written |
| 05 | [05-Express-and-API-Development.md](05-Express-and-API-Development.md) | Routing, middleware, REST, validation, uploads, pagination ([code](examples/05-express/)) | Written |
| 06 | [06-Authentication-and-Security.md](06-Authentication-and-Security.md) | Sessions, JWT, OAuth/OIDC, hashing, CORS, CSRF, injection ([code](examples/06-security/)) | Written |
| 07 | [07-Database-Integration.md](07-Database-Integration.md) | MongoDB, Mongoose, PostgreSQL, pg, transactions, Prisma ([code](examples/07-databases/)) | Written |
| 08 | [08-Advanced-Backend-Concepts.md](08-Advanced-Backend-Concepts.md) | Queues, caching, WebSockets, SSE, idempotency, retries, circuit breakers ([code](examples/08-advanced/)) | Written |
| 09 | [09-Performance-and-Scalability.md](09-Performance-and-Scalability.md) | Profiling, memory leaks, scaling, graceful shutdown, monitoring ([code](examples/09-performance/)) | Written |
| 10 | [10-Testing-and-Code-Quality.md](10-Testing-and-Code-Quality.md) | Unit, integration and API tests, mocking, linting, SOLID ([code](examples/10-testing/)) | Written |
| 11 | [11-TypeScript-with-NodeJS.md](11-TypeScript-with-NodeJS.md) | Configuration, generics, type-safe Express, project structure ([code](examples/11-typescript/)) | Written |
| 12 | [12-Production-and-Deployment.md](12-Production-and-Deployment.md) | Configuration, Docker, CI/CD, process management, deployment strategies, troubleshooting ([code](examples/12-production/)) | Written |
| 13 | [13-Backend-Architecture-and-Design-Patterns.md](13-Backend-Architecture-and-Design-Patterns.md) | MVC, layers, repository, service layer, DI, factory, singleton, strategy, observer, middleware, monolith vs microservices ([code](examples/13-architecture/)) | Written |
| 14 | [14-NodeJS-Cheat-Sheet.md](14-NodeJS-Cheat-Sheet.md) | Commands, flags, defaults, snippets, checklists and decision tables ([code](examples/14-cheat-sheet/)) | Written |

All chapters are written. The request that defines the scope is saved in
[master-prompt.md](master-prompt.md).

---

## 2. Learning roadmap

```mermaid
flowchart TD
    A["Stage 1: Understand the runtime<br/>Ch 01, 02, 03, 04"] --> B["Stage 2: Build secure APIs<br/>Ch 05, 06, 07"]
    B --> C["Stage 3: Scale and go further<br/>Ch 08, 09"]
    C --> D["Stage 4: Engineer with discipline<br/>Ch 10, 11"]
    D --> E["Stage 5: Ship and design systems<br/>Ch 12, 13"]
    E --> F["Reference<br/>Ch 14"]
```

```text
┌────────────┬───────────────────────┬───────────────────────────────┐
│ Stage      │ Question it answers   │ You are done when you can     │
╞════════════╪═══════════════════════╪═══════════════════════════════╡
│ 1 Runtime  │ What happens when my  │ Predict output order, and say │
│            │ code runs?            │ which thread does the work    │
├────────────┼───────────────────────┼───────────────────────────────┤
│ 2 APIs     │ How do I build an API │ Build a validated,            │
│            │ that is correct and   │ authenticated, transactional  │
│            │ safe?                 │ API                           │
├────────────┼───────────────────────┼───────────────────────────────┤
│ 3 Scale    │ What happens under    │ Find a leak or a blocked      │
│            │ load or partial       │ loop, and add a queue or      │
│            │ failure?              │ cache safely                  │
├────────────┼───────────────────────┼───────────────────────────────┤
│ 4          │ How do I keep         │ Cover it with useful tests    │
│ Discipline │ changing it safely?   │ and types                     │
├────────────┼───────────────────────┼───────────────────────────────┤
│ 5 Ship     │ How does it run and   │ Deploy without downtime and   │
│            │ grow?                 │ justify the architecture      │
└────────────┴───────────────────────┴───────────────────────────────┘
```

---

## 3. Chapter dependencies

An arrow means "read this first".

```mermaid
flowchart LR
    c1["01 Fundamentals"] --> c2["02 JavaScript"]
    c2 --> c3["03 Internals"]
    c3 --> c4["04 Core modules"]
    c4 --> c5["05 Express"]
    c5 --> c6["06 Security"]
    c5 --> c7["07 Databases"]
    c6 --> c8["08 Advanced"]
    c7 --> c8
    c3 --> c9["09 Performance"]
    c8 --> c9
    c5 --> c10["10 Testing"]
    c5 --> c11["11 TypeScript"]
    c9 --> c12["12 Production"]
    c10 --> c12
    c7 --> c13["13 Architecture"]
    c11 --> c13
    c12 --> c14["14 Cheat sheet"]
    c13 --> c14
```

If you need TypeScript at work now, chapter 11 can be read straight after chapter 05.

---

## 4. What each chapter lets you do

```text
┌────┬───────────────────────────────────────────────────────────────┐
│ Ch │ After reading it you can                                      │
╞════╪═══════════════════════════════════════════════════════════════╡
│ 01 │ Explain what Node.js is made of, choose and mix module        │
│    │ systems, manage dependencies safely, lay out a project        │
├────┼───────────────────────────────────────────────────────────────┤
│ 02 │ Predict execution order, handle async errors correctly, spot  │
│    │ closures that keep memory alive                               │
├────┼───────────────────────────────────────────────────────────────┤
│ 03 │ Choose between async I/O, the thread pool, worker threads and │
│    │ processes                                                     │
├────┼───────────────────────────────────────────────────────────────┤
│ 04 │ Solve common tasks with built-in modules instead of           │
│    │ dependencies                                                  │
├────┼───────────────────────────────────────────────────────────────┤
│ 05 │ Design and build a consistent, validated REST API             │
├────┼───────────────────────────────────────────────────────────────┤
│ 06 │ Choose an authentication design and defend against common     │
│    │ attacks                                                       │
├────┼───────────────────────────────────────────────────────────────┤
│ 07 │ Use MongoDB and PostgreSQL with pools, transactions and       │
│    │ migrations                                                    │
├────┼───────────────────────────────────────────────────────────────┤
│ 08 │ Move work to queues, cache safely, push real-time data,       │
│    │ survive failing dependencies                                  │
├────┼───────────────────────────────────────────────────────────────┤
│ 09 │ Measure first, find the bottleneck, scale, and shut down      │
│    │ cleanly                                                       │
├────┼───────────────────────────────────────────────────────────────┤
│ 10 │ Write tests that catch real bugs, and keep the code clean     │
├────┼───────────────────────────────────────────────────────────────┤
│ 11 │ Make invalid requests and states hard to express              │
├────┼───────────────────────────────────────────────────────────────┤
│ 12 │ Build images, pipelines and safe deployments, and debug       │
│    │ production                                                    │
├────┼───────────────────────────────────────────────────────────────┤
│ 13 │ Structure a codebase that a team can grow                     │
├────┼───────────────────────────────────────────────────────────────┤
│ 14 │ Look up syntax and decisions quickly                          │
└────┴───────────────────────────────────────────────────────────────┘
```

---

## 5. Where each topic is explained

Some topics touch several chapters. Each has **one home** with the full explanation; other chapters link to it.

```text
┌───────────────────────────┬────────────┬───────────────────────────┐
│ Topic                     │ Home       │ Also used in              │
╞═══════════════════════════╪════════════╪═══════════════════════════╡
│ Event loop: concept,      │ 02         │ 01 (overview), 03         │
│ microtasks                │            │                           │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Event loop: phases        │ 03         │ 09                        │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Thread pool, workers,     │ 03         │ 01 (overview), 09         │
│ cluster                   │            │                           │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Streams, buffers,         │ 03         │ 04 (API), 05 (uploads)    │
│ backpressure              │ (concept)  │                           │
├───────────────────────────┼────────────┼───────────────────────────┤
│ EventEmitter              │ 04 (API)   │ 08 (architecture), 13     │
│                           │            │ (observer)                │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Error handling            │ 02         │ 05 (Express), 10 (debug), │
│                           │ (language) │ 11 (types)                │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Rate limiting             │ 05 (how)   │ 06 (brute force)          │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Caching                   │ 08         │ 09 (measuring it)         │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Connection pooling        │ 07         │ 09 (sizing)               │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Graceful shutdown         │ 09         │ 12 (in deployments)       │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Logging and monitoring    │ 09         │ 12 (in operations)        │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Layers, repository, DI    │ 13         │ 01 (first look), 05       │
├───────────────────────────┼────────────┼───────────────────────────┤
│ Environment configuration │ 12         │ 01 (basics), 06 (secrets) │
└───────────────────────────┴────────────┴───────────────────────────┘
```

---

## 6. How every chapter is structured

1. **Introduction:** what the concept is
2. **Why it matters**
3. **How it works**, step by step
4. **Architecture or flow** diagrams
5. **Code examples** you can run
6. **Real-world usage** in production
7. **Comparison** of similar concepts
8. **Best practices**
9. **Common mistakes**
10. **Key takeaways**
11. **Practical exercises** with hidden solutions

Parts 1 to 6 appear inside each section. Parts 7 to 11 appear in the section where they help, and are collected at
the end of the chapter.

---

## 7. Set up your machine

### Install a supported Node.js

Check what you have:

```bash
node --version
```

If it prints a version below v24, upgrade. Examples in this handbook need **Node 24 or 26**. With
[nvm](https://github.com/nvm-sh/nvm) you can keep several versions side by side:

```bash
nvm install 26          # download Node 26
nvm use 26              # use it in this terminal
nvm alias default 26    # use it in new terminals
```

Commit a `.nvmrc` file containing `26` to each project, so that `nvm use` picks the right version for everyone.

### Or use Docker, without changing your machine

From the `Nodejs Notes` folder:

```bash
docker run --rm -it -v "$PWD":/app -w /app -p 3000:3000 node:26-bookworm-slim bash
```

### Check the setup

```bash
cd examples/01-fundamentals
node many-waits.mjs        # prints: 1000 queries in about 115 ms
sh run-all.sh              # runs every chapter 1 example
```

Some examples fail on purpose, to show you the error message.

---

## 8. Terms that are often confused

Short definitions to start with. The last column is where each is explained.

```text
┌─────────────────────┬─────────────────────────────────────────┬────┐
│ Pair                │ Difference                              │ Ch │
╞═════════════════════╪═════════════════════════════════════════╪════╡
│ Runtime vs          │ Node.js runs code; Express organizes it │ 01 │
│ framework           │                                         │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Engine vs runtime   │ V8 executes JavaScript; Node.js adds    │ 01 │
│                     │ files, network, timers                  │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Process vs thread   │ A process has its own memory; threads   │ 03 │
│                     │ share their process's memory            │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Concurrency vs      │ Many tasks in progress, vs many         │ 03 │
│ parallelism         │ executing at the same instant           │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Blocking vs         │ The thread waits for the result, vs     │ 02 │
│ non-blocking        │ continues and is notified               │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Asynchronous vs     │ Finishing later does not mean running   │ 02 │
│ parallel            │ on another thread                       │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ I/O-bound vs        │ Mostly waiting, vs mostly computing     │ 03 │
│ CPU-bound           │                                         │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Authentication vs   │ Who you are, vs what you may do         │ 06 │
│ authorization       │                                         │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Encoding vs         │ Change format, vs hide reversibly, vs   │ 06 │
│ encryption vs       │ one-way fingerprint                     │    │
│ hashing             │                                         │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Horizontal vs       │ More instances, vs a bigger machine     │ 09 │
│ vertical scaling    │                                         │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Liveness vs         │ Should it be restarted, vs should it    │ 09 │
│ readiness           │ get traffic                             │    │
├─────────────────────┼─────────────────────────────────────────┼────┤
│ Mock vs stub        │ Verifies calls, vs returns canned data  │ 10 │
└─────────────────────┴─────────────────────────────────────────┴────┘
```

---

## 9. How to study

1. **Run the examples**, then change one thing and predict the result before running again.
2. **Break them on purpose.** Recognizing an error message saves time in production.
3. **Do the exercises** before opening the solutions.
4. **Look inside your work projects** with each chapter: which module system, which Node version, which lock file?
5. **Revise** using the key takeaways.

---

## 10. Conventions and versions

- **Node.js 26** (Active LTS) is the target. Runnable examples are also checked on **Node 24** (Maintenance LTS).
- **ES modules** by default. CommonJS files use `.cjs` and appear where CommonJS is the subject.
- **Built-in modules** are imported with the `node:` prefix.
- **Output blocks** are from real runs. Timings vary by machine; compare the pattern, not the number. Long stack traces
  are shortened.
- **Code that starts with `// file:`** exists in the `examples` folder. Shorter blocks are fragments.
- **Money** is stored as integer cents, to avoid floating-point rounding errors.
- **Deprecated** APIs are labelled where they appear.
- **Official documentation:** <https://nodejs.org/docs/latest-v26.x/api/>

Related handbook in this repository: [PostgreSQL](../postgreSQL/00-README.md).
