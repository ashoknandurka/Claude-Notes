# Chapter 5 — Express and API Development

> **Goal:** build REST APIs with Express 5 that are consistent, validated and hard to misuse: routing, middleware, errors,
> validation, pagination, versioning, uploads and rate limiting. All examples come from one tested project.
>
> **Prerequisites:** [Chapter 4](04-Core-Modules.md), especially [http](04-Core-Modules.md#44-http-and-https) and
> [AsyncLocalStorage](04-Core-Modules.md#414-asynclocalstorage-request-context). The dependency-free API in
> [section 1.10](01-NodeJS-Fundamentals.md#110-project-structure) is the "before" picture of this chapter.
>
> **Code:** [examples/05-express/](examples/05-express/), with Express 5.3.0, Zod 4.6.7, Multer 2.5.0 and
> express-rate-limit 8.7.5, pinned in `package.json`. `sh run-all.sh` installs them and runs the demos and the 43 tests.
> Outputs are from Node 26.14; everything also passes on Node 24.

---

## Table of contents

- [5.1 What is Express?](#51-what-is-express)
- [5.2 Express architecture](#52-express-architecture)
- [5.3 The request and response lifecycle](#53-the-request-and-response-lifecycle)
- [5.4 Middleware](#54-middleware)
- [5.5 Custom middleware](#55-custom-middleware)
- [5.6 Routing, route parameters and query parameters](#56-routing-route-parameters-and-query-parameters)
- [5.7 Error-handling middleware](#57-error-handling-middleware)
- [5.8 REST API design principles](#58-rest-api-design-principles)
- [5.9 Request validation](#59-request-validation)
- [5.10 Pagination, filtering and sorting](#510-pagination-filtering-and-sorting)
- [5.11 API versioning](#511-api-versioning)
- [5.12 File uploads](#512-file-uploads)
- [5.13 Rate limiting](#513-rate-limiting)
- [5.14 The complete application](#514-the-complete-application)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 5.1 What is Express?

### Introduction

**Express** is a small web framework on top of Node's `http` module. It adds three things:

1. **Routing:** run a function for a given method and path, with parameters such as `/products/:id`.
2. **Middleware:** a chain of functions every request passes through, for logging, parsing, authentication and more.
3. **Helpers on `req` and `res`:** `req.params`, `req.get()`, `res.json()`, `res.status()` and others.

Everything else (validation, database, authentication) comes from other packages or from your code.

### Why it matters

Compare with the [dependency-free API](01-NodeJS-Fundamentals.md#110-project-structure) of chapter 1: it needed a regex
router, a body reader with a size limit, and an error wrapper. Express provides those, tested by years of production use,
and a large ecosystem of middleware.

### Express 5

Express 5 was released in 2024 after a long gap, and 5.3.0 is current. Most tutorials online still describe Express 4.
The changes we verified, which matter most:

```text
┌─────────────────────┬───────────────────┬──────────────────────────┐
│ Area                │ Express 4         │ Express 5                │
╞═════════════════════╪═══════════════════╪══════════════════════════╡
│ Rejected promise or │ Hangs, or crashes │ Goes to the error        │
│ async throw in a    │ the process       │ handler                  │
│ handler             │                   │                          │
├─────────────────────┼───────────────────┼──────────────────────────┤
│ Wildcard route      │ /files/*          │ /files/*splat (named)    │
├─────────────────────┼───────────────────┼──────────────────────────┤
│ Optional parameter  │ /:lang?           │ {/:lang}                 │
├─────────────────────┼───────────────────┼──────────────────────────┤
│ req.query           │ Writable; nested  │ Read-only getter;        │
│                     │ parsing (qs)      │ "simple" parser, no      │
│                     │                   │ nesting                  │
├─────────────────────┼───────────────────┼──────────────────────────┤
│ req.body without a  │ {}                │ undefined                │
│ parser              │                   │                          │
├─────────────────────┼───────────────────┼──────────────────────────┤
│ Invalid status code │ Accepted          │ Throws RangeError        │
├─────────────────────┼───────────────────┼──────────────────────────┤
│ app.listen errors   │ 'error' event     │ Also passed to the       │
│                     │                   │ callback                 │
├─────────────────────┼───────────────────┼──────────────────────────┤
│ Removed             │ app.del,          │ Use app.delete,          │
│                     │ res.send(status), │ res.sendStatus,          │
│                     │ req.param()       │ req.params               │
└─────────────────────┴───────────────────┴──────────────────────────┘
```

The first row alone removes a whole class of bugs. In Express 4, `async (req, res) => { throw ... }` was not caught:
the request hung until it timed out. Projects wrapped every handler in an `asyncHandler()` helper. **In Express 5 that wrapper
is unnecessary.**

The old route syntax now fails at startup:

```text
old wildcard: Missing parameter name at index 6: /old/*; visit https://git.new/pathToRegexpError for info
old optional: Unexpected ? at index 8: /old/:id?; visit https://git.new/pathToRegexpError for info
```

### Comparison: Node.js web frameworks

```text
┌───────────┬─────────────┬─────────────────────┬────────────────────┐
│ Framework │ Style       │ Strengths           │ Consider when      │
╞═══════════╪═════════════╪═════════════════════╪════════════════════╡
│ Express   │ Minimal,    │ Largest ecosystem,  │ Most APIs; teams   │
│           │ middleware  │ everyone knows it   │ that want freedom  │
├───────────┼─────────────┼─────────────────────┼────────────────────┤
│ Fastify   │ Plugins,    │ Faster, built-in    │ High throughput;   │
│           │ schemas     │ validation and      │ schema-first APIs  │
│           │             │ logging             │                    │
├───────────┼─────────────┼─────────────────────┼────────────────────┤
│ NestJS    │ Modules,    │ Structure for large │ Large codebases    │
│           │ decorators, │ teams; uses Express │ with many          │
│           │ DI          │ or Fastify          │ developers         │
├───────────┼─────────────┼─────────────────────┼────────────────────┤
│ Hono      │ Web         │ Runs on Node, edge, │ Edge or            │
│           │ standards   │ Bun, Deno           │ multi-runtime code │
├───────────┼─────────────┼─────────────────────┼────────────────────┤
│ Koa       │ Minimal,    │ Clean async         │ Rarely chosen for  │
│           │ async       │ middleware          │ new projects now   │
└───────────┴─────────────┴─────────────────────┴────────────────────┘
```

Express is rarely the bottleneck: a database query costs far more than the framework's overhead per request. Choose by team
and ecosystem, and measure before switching for speed.

---

## 5.2 Express architecture

### Introduction

An Express **application** is a function `(req, res)` that you give to `http.createServer`. Inside, it holds a **stack** of
**layers**. Each layer pairs a path pattern with a function.

### How it works

```mermaid
flowchart TB
    http["http.Server<br/>request event"] --> app["app(req, res)"]
    app --> stack["App stack, in registration order"]
    stack --> l1["Layer: requestId (all paths)"]
    stack --> l2["Layer: rate limiter (/api)"]
    stack --> l3["Layer: Router mounted at /api/v1/products"]
    l3 --> rs["Router stack"]
    rs --> r1["Route GET /"]
    rs --> r2["Route GET /:id"]
    r2 --> h1["validate()"]
    r2 --> h2["handler"]
    stack --> l4["Layer: notFoundHandler"]
    stack --> l5["Error layer: errorHandler (4 parameters)"]
```

- `app.use(path, fn)` adds a layer that matches the path **and everything below it**.
- `app.get(path, ...fns)` adds a **route**: it matches the exact path and one method.
- A **Router** is a mini application with its own stack. Mounted at `/api/v1/products`, it sees paths relative to that.
- Express walks the stack from the top. For each matching layer it calls the function, which either **sends a response** or
  calls **`next()`** to continue to the next matching layer.
- `req` and `res` are Node's objects with Express methods added to their prototypes. Everything from
  [section 3.1](03-NodeJS-Internals.md#31-how-nodejs-handles-requests) still applies.

```text
┌────────┬───────────────────────────────────────────────────────────┐
│ Object │ Express adds (examples)                                   │
╞════════╪═══════════════════════════════════════════════════════════╡
│ app    │ use, get/post/..., listen, set/get settings, locals       │
├────────┼───────────────────────────────────────────────────────────┤
│ req    │ params, query, body (after a parser), get(header),        │
│        │ is(type), ip, path, baseUrl, originalUrl                  │
├────────┼───────────────────────────────────────────────────────────┤
│ res    │ status, json, send, set, location, redirect, sendFile,    │
│        │ locals                                                    │
├────────┼───────────────────────────────────────────────────────────┤
│ Router │ use, get/post/..., route, param                           │
└────────┴───────────────────────────────────────────────────────────┘
```

---

## 5.3 The request and response lifecycle

### Introduction

The **lifecycle** is the path one request takes through the stack, from arrival to the response.

### How it works

```mermaid
sequenceDiagram
    participant C as Client
    participant RID as requestId
    participant RL as rateLimit
    participant BP as express.json
    participant V as validate
    participant H as handler
    participant S as service
    participant E as errorHandler
    C->>RID: POST /api/v1/products
    RID->>RL: next()
    RL->>BP: next()
    BP->>BP: read and parse the body
    BP->>V: next()
    V->>H: next() with req.valid
    H->>S: create(input)
    alt success
        S-->>H: product
        H-->>C: 201 JSON
    else error thrown or rejected
        S-->>E: error (Express calls next(err))
        E-->>C: 4xx or 5xx JSON
    end
```

1. Middleware runs **in the order it was registered**.
2. Each function must either **end the response** or call `next()`. Doing neither leaves the client waiting until a timeout.
3. `next(err)`, a thrown error, or a rejected promise **skips** all normal middleware and goes to the next error handler.
4. Once a response is sent, nothing else may send one. Sending twice fails with `ERR_HTTP_HEADERS_SENT`.

The demo shows the order, a request that matches nothing, and an async error:

```js
// file: demos/middleware-order.mjs
import express from 'express';
const app = express();
const step = (name) => (req, res, next) => { console.log('->', name); next(); };

app.use(step('1 app.use: every request'));
app.use('/api', step('2 app.use("/api"): paths starting with /api'));
app.get('/api/items', step('3 route middleware'), (req, res) => { console.log('-> 4 handler'); res.json({ ok: true }); });
app.get('/api/items', step('never: the response was already sent'));
app.get('/api/fail', async () => { throw new Error('boom'); });
app.use(step('5 runs only if nothing answered'));
app.use((req, res) => res.status(404).json({ error: 'not found' }));
app.use((err, req, res, next) => { console.log('-> error handler:', err.message); res.status(500).json({ error: 'internal' }); });

const server = app.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  for (const url of ['/api/items', '/other', '/api/fail']) {
    console.log(`GET ${url}`);
    console.log('  status', (await fetch(base + url)).status);
  }
  server.close();
});
```

```text
$ node demos/middleware-order.mjs
GET /api/items
-> 1 app.use: every request
-> 2 app.use("/api"): paths starting with /api
-> 3 route middleware
-> 4 handler
  status 200
GET /other
-> 1 app.use: every request
-> 5 runs only if nothing answered
  status 404
GET /api/fail
-> 1 app.use: every request
-> 2 app.use("/api"): paths starting with /api
-> error handler: boom
  status 500
```

- The second `GET /api/items` route never ran: the first one answered and did not call `next()`.
- `/api/fail` is an `async` function that throws. Express 5 caught the rejection, skipped "5", and called the error handler.

### Response helpers

```text
┌──────────────────────┬───────────────────────┬─────────────────────┐
│ Method               │ Does                  │ Note                │
╞══════════════════════╪═══════════════════════╪═════════════════════╡
│ res.status(code)     │ Sets the status       │ Returns res, so it  │
│                      │                       │ chains              │
├──────────────────────┼───────────────────────┼─────────────────────┤
│ res.json(value)      │ Serializes and sends  │ Ends the response   │
│                      │ with Content-Type     │                     │
├──────────────────────┼───────────────────────┼─────────────────────┤
│ res.send(body)       │ Sends a string,       │ Guesses the type    │
│                      │ Buffer or object      │                     │
├──────────────────────┼───────────────────────┼─────────────────────┤
│ res.end()            │ Ends with no body     │ Use for 204         │
├──────────────────────┼───────────────────────┼─────────────────────┤
│ res.sendStatus(code) │ Status with its text  │ Rarely wanted for   │
│                      │ as body               │ APIs                │
├──────────────────────┼───────────────────────┼─────────────────────┤
│ res.set(name, value) │ Sets a header         │ Before sending      │
├──────────────────────┼───────────────────────┼─────────────────────┤
│ res.location(url)    │ Sets Location         │ For 201 Created     │
├──────────────────────┼───────────────────────┼─────────────────────┤
│ res.sendFile(path)   │ Streams a file        │ Use the root        │
│                      │                       │ option; see 4.3     │
└──────────────────────┴───────────────────────┴─────────────────────┘
```

Express also adds a weak **ETag** to responses and answers `304 Not Modified` when the client's `If-None-Match` matches.
That saves bandwidth, not server work: the handler still runs.

---

## 5.4 Middleware

### Introduction

**Middleware** is a function `(req, res, next)` that runs during the lifecycle. It can read and change `req` and `res`, end
the response, or pass control on.

### Why it matters

It is how cross-cutting concerns stay out of every handler: request ids, logging, parsing, authentication, rate limiting,
error formatting.

### Types of middleware

```text
┌───────────────────┬───────────────────────────┬────────────────────┐
│ Type              │ Registered with           │ Example            │
╞═══════════════════╪═══════════════════════════╪════════════════════╡
│ Application-level │ app.use(fn),              │ requestId, access  │
│                   │ app.use('/api', fn)       │ log                │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Router-level      │ router.use(fn)            │ Authentication for │
│                   │                           │ one module         │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Route-level       │ app.get(path, mw,         │ validate(schema)   │
│                   │ handler)                  │                    │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Error-handling    │ app.use((err, req, res,   │ errorHandler       │
│                   │ next) => ...)             │                    │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Built-in          │ express.json,             │ Body parsing       │
│                   │ express.urlencoded,       │                    │
│                   │ express.static            │                    │
├───────────────────┼───────────────────────────┼────────────────────┤
│ Third-party       │ npm packages              │ helmet, cors,      │
│                   │                           │ multer, rate       │
│                   │                           │ limiter            │
└───────────────────┴───────────────────────────┴────────────────────┘
```

### Order matters

```text
┌──────────┬──────────────────┬──────────────────────────────────────┐
│ Position │ Middleware       │ Reason                               │
╞══════════╪══════════════════╪══════════════════════════════════════╡
│ 1        │ requestId        │ Everything after can log the id      │
├──────────┼──────────────────┼──────────────────────────────────────┤
│ 2        │ accessLog        │ Measures the full time, including    │
│          │                  │ failures                             │
├──────────┼──────────────────┼──────────────────────────────────────┤
│ 3        │ /health          │ Before the rate limit: checks must   │
│          │                  │ not be throttled                     │
├──────────┼──────────────────┼──────────────────────────────────────┤
│ 4        │ Rate limiter     │ Rejects cheaply, before parsing      │
│          │                  │ bodies                               │
├──────────┼──────────────────┼──────────────────────────────────────┤
│ 5        │ Body type check, │ Validation needs the body            │
│          │ body parser      │                                      │
├──────────┼──────────────────┼──────────────────────────────────────┤
│ 6        │ Routers          │ The actual API                       │
├──────────┼──────────────────┼──────────────────────────────────────┤
│ 7        │ 404 handler      │ Only if nothing matched              │
├──────────┼──────────────────┼──────────────────────────────────────┤
│ 8        │ Error handler    │ Always last                          │
└──────────┴──────────────────┴──────────────────────────────────────┘
```

Authentication (chapter 6) goes between 5 and 6, or on the routers that need it. CORS and security headers also come early,
also covered in chapter 6.

### Built-in body parsing

```js
app.use('/api', express.json({ limit: '100kb' }));
```

`express.json` reads the body only when `Content-Type` is JSON, enforces a size limit (default 100 kb), and by default accepts
only objects and arrays (**strict** mode). Verified behaviours:

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Request                    │ Result                                │
╞════════════════════════════╪═══════════════════════════════════════╡
│ Valid JSON, JSON content   │ req.body is the object                │
│ type                       │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Broken JSON                │ 400 error, type 'entity.parse.failed' │
├────────────────────────────┼───────────────────────────────────────┤
│ Body over the limit        │ 413 error, type 'entity.too.large'    │
├────────────────────────────┼───────────────────────────────────────┤
│ JSON "just a string"       │ 400: strict mode rejects primitives   │
├────────────────────────────┼───────────────────────────────────────┤
│ JSON body sent as          │ req.body is undefined, no error       │
│ text/plain                 │                                       │
└────────────────────────────┴───────────────────────────────────────┘
```

The last row is a silent failure: a client that forgets the header gets "name is required" instead of a clear error. The
custom middleware in the next section turns it into a 415.

---

## 5.5 Custom middleware

### Introduction

Writing middleware is writing a function with the right signature. A **factory** (a function that returns middleware) lets
you configure it.

### Request id

```js
// file: src/middleware/request-id.js
import { randomUUID } from 'node:crypto';
import { requestContext } from '#lib/context';

const VALID_ID = /^[\w-]{1,64}$/;

export function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  // Accept an id from the caller only if it is safe to put in logs and headers.
  const id = incoming && VALID_ID.test(incoming) ? incoming : randomUUID();
  req.id = id;
  res.set('x-request-id', id);
  requestContext.run({ requestId: id }, next);
}
```

Line by line:

- A caller (another service, the load balancer) may send its own id, so that logs across services share it.
- The id is accepted only if it matches a safe pattern. Otherwise an attacker could put line breaks or HTML into your logs.
- `res.set('x-request-id', id)` returns it to the client. Support teams can ask users for it.
- `requestContext.run(..., next)` starts the [AsyncLocalStorage](04-Core-Modules.md#414-asynclocalstorage-request-context)
  context, so code anywhere can find the id.

### Access log

```js
// file: src/middleware/access-log.js
// One structured line per request, written when the response is finished or aborted.
export function accessLog({ write = (line) => console.log(JSON.stringify(line)) } = {}) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.once('close', () => {
      write({
        requestId: req.id,
        method: req.method,
        path: req.originalUrl.split('?', 1)[0],          // no query string: it may contain tokens
        status: res.statusCode,
        ms: Number((process.hrtime.bigint() - start) / 1_000_000n),
        aborted: !res.writableFinished,
      });
    });
    next();
  };
}
```

- Listening to `close` covers every ending: success, error, and clients that disconnect (`aborted: true`).
- The path is logged **without the query string**, which may contain tokens or personal data.
- `write` is injectable: tests collect lines in an array. In production, chapter 9 replaces this with **pino**.

A real line from the running server:

```text
{"requestId":"8d57853c-c51b-4ddb-ba22-a75314589f33","method":"POST","path":"/api/v1/products","status":201,"ms":30,"aborted":false}
```

### Body type check

```js
// file: src/middleware/require-body-type.js
import { AppError } from '#lib/errors';

// Without this, a body with another Content-Type is silently ignored: req.body stays undefined.
// The API accepts JSON, and multipart only for uploads (checked again by multer).
export function requireBodyType(...types) {
  return (req, res, next) => {
    const hasBody = Number(req.get('content-length') ?? 0) > 0 || req.get('transfer-encoding') !== undefined;
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody && !req.is(types)) {
      return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', `Send the body as ${types.join(' or ')}`));
    }
    next();
  };
}
```

**Our first version accepted only `application/json` for every `/api` route, and every file upload failed with 415.**
The upload tests caught it. A gate placed before all routes must allow everything that any of those routes legitimately
accepts. `req.is()` accepts a list.

### Rules for middleware

- **Always end or call `next()`**, on every path through the function, including errors.
- **Call `next()` only once.**
- **Do not do slow work for every request** unless every request needs it.
- **Attach data to `req`** under a clear name (`req.id`, `req.valid`, `req.user`), or use `res.locals`.
- **Make it configurable through a factory**, and testable by injecting dependencies.

---

## 5.6 Routing, route parameters and query parameters

### Introduction

A **route** connects a method and a path pattern to handlers. **Route parameters** are named parts of the path
(`/products/:id`). **Query parameters** follow the `?` (`?limit=20&sort=price`).

### Routers per module

```js
// file: src/modules/products/products.routes.js
import { Router } from 'express';
import { validate } from '#middleware/validate';
import {
  createProductBody, listProductsQuery, productIdParams, updateProductBody,
} from './products.schemas.js';

// v1 representation: the stored shape.
export function createProductsRouter(service) {
  const router = Router();

  router.get('/', validate({ query: listProductsQuery }), async (req, res) => {
    const { data, nextCursor } = await service.list(req.valid.query);
    res.json({ data, page: { nextCursor, limit: req.valid.query.limit } });
  });

  router.get('/:id', validate({ params: productIdParams }), async (req, res) => {
    res.json({ data: await service.get(req.valid.params.id) });
  });

  router.post('/', validate({ body: createProductBody }), async (req, res) => {
    const product = await service.create(req.valid.body);
    res.status(201).location(`${req.baseUrl}/${product.id}`).json({ data: product });
  });

  router.patch('/:id', validate({ params: productIdParams, body: updateProductBody }), async (req, res) => {
    res.json({ data: await service.update(req.valid.params.id, req.valid.body) });
  });

  router.delete('/:id', validate({ params: productIdParams }), async (req, res) => {
    await service.remove(req.valid.params.id);
    res.status(204).end();
  });

  return router;
}

// v2 changed the representation of price. Same service, different shape.
export function createProductsRouterV2(service) {
  const router = Router();
  const toV2 = ({ priceInCents, ...rest }) => ({ ...rest, price: { amount: priceInCents, currency: 'INR', scale: 2 } });

  router.get('/:id', validate({ params: productIdParams }), async (req, res) => {
    res.json({ data: toV2(await service.get(req.valid.params.id)) });
  });
  return router;
}
```

- Each module exports a function that builds its `Router`. It receives its dependencies (the service) as a parameter, which
  makes it easy to test with fakes.
- Paths inside the router are relative: `'/'` and `'/:id'`. The app decides where to mount it.
- `req.baseUrl` is the mount path, so the `Location` header stays correct wherever the router is mounted.
- There is no `try/catch` in any handler. Errors reach the error handler by themselves.

### Path syntax in Express 5

```text
┌────────────────────────────────┬───────────────────┬───────────────┐
│ Pattern                        │ Matches           │ req.params    │
╞════════════════════════════════╪═══════════════════╪═══════════════╡
│ /products/:id                  │ /products/42      │ { id: '42' }  │
├────────────────────────────────┼───────────────────┼───────────────┤
│ /users/:userId/orders/:orderId │ /users/7/orders/9 │ { userId:     │
│                                │                   │ '7', orderId: │
│                                │                   │ '9' }         │
├────────────────────────────────┼───────────────────┼───────────────┤
│ /files/*splat                  │ /files/a/b/c.txt  │ { splat:      │
│                                │                   │ ['a', 'b',    │
│                                │                   │ 'c.txt'] }    │
├────────────────────────────────┼───────────────────┼───────────────┤
│ /docs{/:lang}                  │ /docs and         │ {} or { lang: │
│                                │ /docs/en          │ 'en' }        │
└────────────────────────────────┴───────────────────┴───────────────┘
```

Two behaviours to remember, both verified: route matching is **case-insensitive** (`/USERS/42` matches `/users/:id`) and a
**trailing slash** is ignored. Both can be changed with `app.set('case sensitive routing', true)` and `strict routing`.

### Parameters are always strings

```text
param          200 {"id":"42","type":"string"}
```

`req.params.id` is `'42'`, not `42`. Comparing it with a number fails, and passing it straight to a database query can
match the wrong thing. Validate and convert it ([section 5.9](#59-request-validation)).

### Query parameters in Express 5

`GET /q?a=1&a=2&b[c]=3&d=x,y&e` gives:

```text
{"a":["1","2"],"b[c]":"3","d":"x,y","e":""}
```

- A repeated key becomes an **array**. Code expecting a string breaks: `req.query.a.toLowerCase` is not a function.
- `b[c]` is **not** nested. Express 4's default parser (`qs`) would have produced `{ b: { c: '3' } }`.
- `d=x,y` is one string; split it yourself if your API uses comma lists.
- `e` with no value is an empty string.
- `req.query` is a read-only getter. Assigning to it throws `Cannot set property query`. Validated values must go somewhere
  else: here, `req.valid.query`.

Why the change: nested parsing let clients send unexpected shapes. `?price[$gt]=0` became `{ price: { $gt: '0' } }`, and passed
straight to MongoDB, that was a **NoSQL injection** (chapter 6). `app.set('query parser', 'extended')` brings `qs` back; if you
need it, validate the result strictly.

---

## 5.7 Error-handling middleware

### Introduction

An **error handler** is middleware with **four** parameters: `(err, req, res, next)`. Express recognizes it by the number of
parameters, so all four must be declared even if `next` is unused.

### Why it matters

Without one, Express's default handler answers with an HTML page and, outside production mode, the **stack trace**. Every
error in your API should produce the same JSON shape, the right status, and a log entry when it is your fault.

### How it works

```mermaid
flowchart TD
    a["Error reaches the handler"] --> b{"AppError?"}
    b -->|yes| c["Its status, code, message, details"]
    b -->|no| d{"Multer error?"}
    d -->|yes| e["413 for size, else 400"]
    d -->|no| f{"4xx from body parsing<br/>with expose = true?"}
    f -->|yes| g["400 or 413, safe message"]
    f -->|no| h["500, generic message, log it"]
    c --> i["JSON response with requestId"]
    e --> i
    g --> i
    h --> i
```

The application's own errors:

```js
// file: src/lib/errors.js
// Errors that the error handler turns into HTTP responses.
export class AppError extends Error {
  constructor(status, code, message, { details, cause } = {}) {
    super(message, { cause });
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const notFound = (what) => new AppError(404, 'NOT_FOUND', `${what} was not found`);
export const conflict = (message) => new AppError(409, 'CONFLICT', message);
export const validationError = (details) =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is not valid', { details });
```

The handler:

```js
// file: src/middleware/errors.js
import { AppError } from '#lib/errors';
import multer from 'multer';

export function notFoundHandler(req, res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
}

// Turns any error into a consistent JSON response. Must have four parameters.
export function errorHandler({ log = console.error } = {}) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    const { status, body } = toResponse(err);
    if (status >= 500) log({ requestId: req.id, err });
    if (res.headersSent) return res.destroy();     // too late to send a status: cut the connection
    if (status === 413 || status === 400 && err.type === 'entity.parse.failed') res.set('connection', 'close');
    res.status(status).json({ error: { ...body, requestId: req.id } });
  };
}

function toResponse(err) {
  if (err instanceof AppError) {
    return { status: err.status, body: { code: err.code, message: err.message, details: err.details } };
  }
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return { status, body: { code: err.code, message: err.message } };
  }
  // Errors from body parsing (http-errors) carry a status and say whether the message is safe to show.
  if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500 && err.expose) {
    const code = { 'entity.parse.failed': 'INVALID_JSON', 'entity.too.large': 'PAYLOAD_TOO_LARGE' }[err.type] ?? 'BAD_REQUEST';
    return { status: err.status, body: { code, message: err.message } };
  }
  return { status: 500, body: { code: 'INTERNAL', message: 'Something went wrong' } };
}
```

Line by line:

- **Only known errors show their message.** An unknown error gets `Something went wrong`: messages from drivers and libraries
  can contain SQL, file paths or credentials. The test feeds a database error containing `password=hunter2`, and checks it
  is not in the response.
- **Only 5xx errors are logged** as errors. A 404 or a validation failure is the client's mistake, not an incident.
- **The `requestId` in every error body** connects what a user reports to your logs.
- `err.expose` is set by the body parser's errors to say the message is safe to show.
- `connection: close` after a parse error or a too-large body: part of the body may still be unread, and reusing that
  connection is how [section 1.10](01-NodeJS-Fundamentals.md#110-project-structure)'s 6-second hang happened.
- `if (res.headersSent) return res.destroy()`: if an error happens after a streamed response started, a status can no longer
  be sent, and cutting the connection is the honest signal. No route in this app streams, so **no test covers this line**;
  it is there for when one does.

A real error response:

```text
GET /api/v1/products/2 -> 404 {"error":{"code":"NOT_FOUND","message":"Product 2 was not found","requestId":"e921f187-6b05-41cc-b53a-fef7f14c7e03"}}
```

### Comparison: error response formats

```text
┌───────────────┬─────────────────────────┬──────────────────────────┐
│ Format        │ Example                 │ Notes                    │
╞═══════════════╪═════════════════════════╪══════════════════════════╡
│ Custom        │ { error: { code,        │ Used here; simple and    │
│ envelope      │ message, details } }    │ common                   │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ RFC 9457      │ { type, title, status,  │ A standard; Content-Type │
│ Problem       │ detail, instance }      │ application/problem+json │
│ Details       │                         │                          │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ GraphQL style │ { errors: [...] }       │ For GraphQL APIs         │
└───────────────┴─────────────────────────┴──────────────────────────┘
```

Pick one and use it everywhere. Clients write one error parser, and **`code`** is what they branch on, since messages may change.

---

## 5.8 REST API design principles

### Introduction

**REST** organizes an API around **resources** (products, orders) identified by URLs, and manipulated with the standard HTTP
methods. Most "REST APIs" follow its conventions rather than every rule of the original thesis, and that is fine.

### Why it matters

Consistent APIs are learned once. Clients, caches, proxies and monitoring tools already understand HTTP methods and status
codes, so using them correctly gives you behaviour for free: caching of GETs, safe retries of idempotent requests.

### Resources and methods

```text
┌───────────────────────┬────────────────────────┬───────────────────┐
│ Request               │ Means                  │ Success status    │
╞═══════════════════════╪════════════════════════╪═══════════════════╡
│ GET /products         │ List (with filters,    │ 200               │
│                       │ pages)                 │                   │
├───────────────────────┼────────────────────────┼───────────────────┤
│ GET /products/42      │ Read one               │ 200, or 404       │
├───────────────────────┼────────────────────────┼───────────────────┤
│ POST /products        │ Create                 │ 201 + Location    │
│                       │                        │ header            │
├───────────────────────┼────────────────────────┼───────────────────┤
│ PATCH /products/42    │ Change some fields     │ 200 with the      │
│                       │                        │ result            │
├───────────────────────┼────────────────────────┼───────────────────┤
│ PUT /products/42      │ Replace completely     │ 200 or 204        │
├───────────────────────┼────────────────────────┼───────────────────┤
│ DELETE /products/42   │ Delete                 │ 204, then 404     │
├───────────────────────┼────────────────────────┼───────────────────┤
│ POST /orders/7/cancel │ An action that is not  │ 200 or 202        │
│                       │ CRUD                   │                   │
├───────────────────────┼────────────────────────┼───────────────────┤
│ GET /users/7/orders   │ A sub-collection       │ 200               │
└───────────────────────┴────────────────────────┴───────────────────┘
```

URL conventions: plural nouns, lower case with hyphens (`/order-items`), no verbs for CRUD (`/getProducts` is wrong),
nesting at most one level deep.

### Safe and idempotent methods

```text
┌──────────────────┬─────────────┬───────────────────────────────────┐
│ Method           │ Safe (no    │ Idempotent (repeat = same result) │
│                  │ changes)    │                                   │
╞══════════════════╪═════════════╪═══════════════════════════════════╡
│ GET, HEAD,       │ Yes         │ Yes                               │
│ OPTIONS          │             │                                   │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ PUT              │ No          │ Yes                               │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ DELETE           │ No          │ Yes (the resource stays deleted)  │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ PATCH            │ No          │ Not guaranteed                    │
├──────────────────┼─────────────┼───────────────────────────────────┤
│ POST             │ No          │ No                                │
└──────────────────┴─────────────┴───────────────────────────────────┘
```

This decides what may be **retried** automatically after a timeout: idempotent requests can be. A retried POST can create two
orders, or charge twice. Chapter 8 makes POST safe to retry with **idempotency keys**.

### Status codes

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Code                  │ Use for                                    │
╞═══════════════════════╪════════════════════════════════════════════╡
│ 200 OK                │ Success with a body                        │
├───────────────────────┼────────────────────────────────────────────┤
│ 201 Created           │ POST created something; add Location       │
├───────────────────────┼────────────────────────────────────────────┤
│ 202 Accepted          │ Accepted, will be processed later (a       │
│                       │ queue)                                     │
├───────────────────────┼────────────────────────────────────────────┤
│ 204 No Content        │ Success without a body (DELETE)            │
├───────────────────────┼────────────────────────────────────────────┤
│ 304 Not Modified      │ Cached copy is still valid (ETag)          │
├───────────────────────┼────────────────────────────────────────────┤
│ 400 Bad Request       │ Malformed: broken JSON, wrong field in a   │
│                       │ form                                       │
├───────────────────────┼────────────────────────────────────────────┤
│ 401 Unauthorized      │ Not authenticated (no or bad credentials)  │
├───────────────────────┼────────────────────────────────────────────┤
│ 403 Forbidden         │ Authenticated, but not allowed             │
├───────────────────────┼────────────────────────────────────────────┤
│ 404 Not Found         │ No such resource or route                  │
├───────────────────────┼────────────────────────────────────────────┤
│ 409 Conflict          │ Clashes with current state: duplicate name │
├───────────────────────┼────────────────────────────────────────────┤
│ 413 Content Too Large │ Body or file too big                       │
├───────────────────────┼────────────────────────────────────────────┤
│ 415 Unsupported Media │ Wrong Content-Type                         │
│ Type                  │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ 422 Unprocessable     │ Well-formed but invalid values             │
│ Content               │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ 429 Too Many Requests │ Rate limited; add Retry-After or RateLimit │
│                       │ headers                                    │
├───────────────────────┼────────────────────────────────────────────┤
│ 500 Internal Server   │ Your bug                                   │
│ Error                 │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ 502, 503, 504         │ A dependency failed, overloaded, or timed  │
│                       │ out                                        │
└───────────────────────┴────────────────────────────────────────────┘
```

400 vs 422 is debated. A common rule, used here: 400 when the request cannot be parsed, 422 when it was parsed but its
values are invalid. Be consistent and document it.

### Response shape

This API wraps responses in an envelope:

```json
{ "data": { "id": 1, "name": "Keyboard" } }
{ "data": [ ... ], "page": { "nextCursor": "eyJ...", "limit": 20 } }
{ "error": { "code": "NOT_FOUND", "message": "...", "requestId": "..." } }
```

The envelope leaves room for metadata such as pages without breaking clients later, and makes success and failure easy to
tell apart. Return **dates in ISO 8601** (UTC), **money as integers** in the smallest unit, and **ids as given**: a bigint id
larger than 2⁵³ must be a string, since JavaScript numbers cannot represent it exactly.

### Real-world usage: one request

```text
POST /api/v1/products -> 201 /api/v1/products/1 {"data":{"id":1,"name":"Keyboard","priceInCents":4999,"category":"electronics","stock":5,"createdAt":"2026-12-02T05:02:21.068Z"}}
```

---

## 5.9 Request validation

### Introduction

**Validation** checks that input has the right shape, types and ranges **before** business logic sees it. **Parsing**
goes one step further: it also converts the input into the types your code uses (a string `'20'` into the number `20`).

### Why it matters

Every field a client controls is untrusted. Missing checks cause crashes (`undefined.toLowerCase`), wrong data (negative
prices), security holes (mass assignment, NoSQL injection), and confusing errors far from their cause.

### How it works: Zod schemas

The schemas for products:

```js
// file: src/modules/products/products.schemas.js
import { z } from 'zod';
import { wholeNumber } from '#lib/schemas';

export const CATEGORIES = ['books', 'games', 'music', 'electronics'];
// Public sort names mapped to stored fields. Clients never name internal fields directly.
export const SORT_FIELDS = { createdAt: 'createdAt', price: 'priceInCents', name: 'name' };

const name = z.string().trim().min(1).max(120);
const priceInCents = z.number().int().min(0).max(100_000_000);

export const productIdParams = z.object({ id: wholeNumber().pipe(z.number().positive()) });

export const createProductBody = z.strictObject({        // unknown fields are an error
  name,
  priceInCents,
  category: z.enum(CATEGORIES),
  stock: z.number().int().min(0).default(0),
});

// PATCH: every field optional, and NO defaults. A default here would overwrite
// stored values with the default whenever the field is omitted.
export const updateProductBody = z
  .strictObject({ name, priceInCents, category: z.enum(CATEGORIES), stock: z.number().int().min(0) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field' });

// Query strings are always strings: parse them strictly, and give every number a range.
export const listProductsQuery = z.object({
  limit: wholeNumber().pipe(z.number().min(1).max(100)).default(20),
  cursor: z.string().max(200).optional(),
  category: z.enum(CATEGORIES).optional(),
  minPrice: wholeNumber().optional(),
  maxPrice: wholeNumber().optional(),
  q: z.string().trim().min(1).max(100).optional(),
  sort: z.string().regex(/^-?\w+$/).default('-createdAt')
    .refine((s) => Object.hasOwn(SORT_FIELDS, s.replace(/^-/, '')), { message: `Sort by one of: ${Object.keys(SORT_FIELDS).join(', ')}` }),
}).refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
  message: 'minPrice must not be greater than maxPrice', path: ['minPrice'],
});
```

The middleware that applies them:

```js
// file: src/middleware/validate.js
import { validationError } from '#lib/errors';

// validate({ params, query, body }) checks each part with a Zod schema.
// The parsed, typed values go to req.valid. req.query is read-only in Express 5.
export function validate(schemas) {
  return (req, res, next) => {
    const valid = {};
    const details = [];
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (result.success) valid[part] = result.data;
      else details.push(...result.error.issues.map((i) => ({ in: part, path: i.path.join('.'), message: i.message })));
    }
    if (details.length > 0) return next(validationError(details));
    req.valid = valid;
    next();
  };
}
```

Decisions worth noticing:

- **`strictObject`** rejects unknown fields. `z.object` would silently **remove** them, so a client sending `isAdmin: true`
  gets success and wonders why it had no effect. Rejecting is clearer. Either way, unknown fields never reach the
  database: no **mass assignment**.
- **Every number has a range**, including `limit` (max 100). Without it, `?limit=1000000` reads your whole table.
- **Sort fields are an allow-list**, mapped from public names to stored fields.
- **All problems are reported at once**, each with its location (`in`, `path`), so a form can show them all.
- **Parsed values go to `req.valid`**, since `req.query` is read-only in Express 5, and handlers use only validated data.

A real response:

```text
POST /api/v1/products -> 422 {"error":{"code":"VALIDATION_FAILED","message":"The request is not valid","details":[{"in":"body","path":"name","message":"Too small: expected string to have >=1 characters"},{"in":"body","path":"priceInCents","message":"Too small...
```

### Three traps, found while building this chapter

**1. PATCH and defaults.** A schema for updates built with `createSchema.partial()` keeps the defaults:

```text
create.partial().parse({}) -> {"stock":0}
```

A `PATCH` that only changes the price would also reset `stock` to 0. The update schema is therefore written without defaults,
and a test checks that a PATCH leaves other fields alone. (The [PostgreSQL handbook](../postgreSQL/13-PostgreSQL-with-Node.js.md)
met the same bug with Zod 3.)

**2. Coercion turns blanks into zero.**

```text
z.coerce.number on "" -> 0 | on " " -> 0
```

`?minPrice=` silently became a filter of 0, and an empty `PORT=` in the environment would start the server on a random
port, the bug from [section 1.10](01-NodeJS-Fundamentals.md#110-project-structure) coming back through a library. The
project uses a strict helper instead:

```js
// file: src/lib/schemas.js
import { z } from 'zod';

// A whole number written as text (query strings, environment variables).
// z.coerce.number() would turn '' and ' ' into 0, so a blank value would pass silently.
export const wholeNumber = () =>
  z.string().trim().regex(/^\d+$/, 'Expected a whole number').transform(Number).pipe(z.number().int());
```

**3. Sort names are not field names.** The first version sorted by `price` directly, but the stored field is
`priceInCents`. Every row compared as `undefined`, the results came back in id order, and **the pagination tests still passed**,
because they checked that each row appeared once, not the order. A test that checks the actual order caught it.

### Validating configuration

The same tool validates the environment at startup ([section 1.6](01-NodeJS-Fundamentals.md#16-the-nodejs-runtime)):

```js
// file: src/config.js
import { z } from 'zod';
import { wholeNumber } from '#lib/schemas';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: wholeNumber().pipe(z.number().max(65535)).default(3000),
  // Number of proxies in front of the app (load balancer = 1). 0 = connect directly.
  TRUST_PROXY: wholeNumber().default(0),
  UPLOADS_DIR: z.string().min(1).default('./uploads'),
  RATE_LIMIT_PER_MINUTE: wholeNumber().pipe(z.number().positive()).default(100),
});

export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  return Object.freeze(result.data);
}
```

```text
Invalid configuration:
  NODE_ENV: Invalid option: expected one of "development"|"test"|"production"
  PORT: Expected a whole number
```

### Comparison: validation libraries

```text
┌───────────────────┬──────────────────┬─────────────────────────────┐
│ Library           │ Style            │ Notes                       │
╞═══════════════════╪══════════════════╪═════════════════════════════╡
│ Zod               │ TypeScript-first │ Types inferred from schemas │
│                   │ schemas          │ (chapter 11); most popular  │
├───────────────────┼──────────────────┼─────────────────────────────┤
│ Valibot           │ Like Zod,        │ Smaller bundles: good for   │
│                   │ modular          │ frontend sharing            │
├───────────────────┼──────────────────┼─────────────────────────────┤
│ Joi               │ Older schema API │ No type inference           │
├───────────────────┼──────────────────┼─────────────────────────────┤
│ AJV               │ JSON Schema      │ Very fast; schemas usable   │
│                   │                  │ in OpenAPI; Fastify uses it │
├───────────────────┼──────────────────┼─────────────────────────────┤
│ express-validator │ Middleware       │ Express-only; less reusable │
│                   │ chains           │                             │
└───────────────────┴──────────────────┴─────────────────────────────┘
```

Validation at the edge does not replace **database constraints**. The duplicate-name check in the service can still race with a
concurrent request; a unique index is the real guarantee (chapter 7). Validation gives good messages; constraints give correctness.

---

## 5.10 Pagination, filtering and sorting

### Introduction

List endpoints return **one page** at a time (pagination), only matching rows (filtering), in a chosen order (sorting).

### Why it matters

An unbounded `GET /products` works with 50 rows and fails with 5 million: memory, response size, query time. Every list endpoint
needs a maximum page size from the first day.

### Offset vs cursor pagination

- **Offset:** `?page=3&limit=20` means "skip 40 rows, return 20".
- **Cursor (keyset):** `?cursor=...` means "return 20 rows **after** this one", where the cursor encodes the last row's sort value
  and id.

The demo lists the newest products, 3 per page, and adds a product between page 1 and page 2:

```js
// file: demos/offset-vs-cursor.mjs
import { createProductsRepository } from '../src/modules/products/products.repository.js';
import { createProductsService } from '../src/modules/products/products.service.js';

let t = 0;
const repo = createProductsRepository({ now: () => new Date(1e12 + (t += 1000)) });
for (let i = 1; i <= 6; i++) await repo.insert({ name: `P${i}`, priceInCents: 100, category: 'books', stock: 1 });
const service = createProductsService(repo);
const names = (rows) => rows.map((r) => r.name).join(' ');

// Newest first, 3 per page. Between page 1 and page 2, a new product is added.
const offset1 = await repo.listByOffset({ offset: 0, limit: 3 });
const cursor1 = await service.list({ limit: 3, sort: '-createdAt' });
await repo.insert({ name: 'NEW', priceInCents: 100, category: 'books', stock: 1 });
const offset2 = await repo.listByOffset({ offset: 3, limit: 3 });
const cursor2 = await service.list({ limit: 3, sort: '-createdAt', cursor: cursor1.nextCursor });

console.log('offset page 1:', names(offset1), '| page 2:', names(offset2));
console.log('cursor page 1:', names(cursor1.data), '| page 2:', names(cursor2.data));
console.log('cursor:', cursor1.nextCursor, '=', Buffer.from(cursor1.nextCursor, 'base64url').toString());
```

```text
$ node demos/offset-vs-cursor.mjs
offset page 1: P6 P5 P4 | page 2: P4 P3 P2
cursor page 1: P6 P5 P4 | page 2: P3 P2 P1
cursor: eyJzb3J0IjoiLWNyZWF0ZWRBdCIsInZhbHVlIjoiMjAwMS0wOS0wOVQwMTo0Njo0NC4wMDBaIiwiaWQiOjR9 = {"sort":"-createdAt","value":"2001-09-09T01:46:44.000Z","id":4}
```

With offsets, P4 appeared **twice**: the new row pushed everything down by one. A deletion would make a row **disappear** instead.
The cursor continued after P4, whatever was inserted.

```text
┌──────────────────┬─────────────────────┬───────────────────────────┐
│ Aspect           │ Offset              │ Cursor (keyset)           │
╞══════════════════╪═════════════════════╪═══════════════════════════╡
│ Jump to page 50  │ Yes                 │ No: next and previous     │
│                  │                     │ only                      │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Rows inserted or │ Duplicates or gaps  │ Stable                    │
│ deleted while    │                     │                           │
│ paging           │                     │                           │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Speed on deep    │ Slow: the database  │ Fast with an index on     │
│ pages            │ reads and skips all │ (sort field, id)          │
│                  │ earlier rows        │                           │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Total count      │ Natural             │ Extra query, often        │
│                  │                     │ avoided                   │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Good for         │ Admin tables with   │ Feeds, infinite scroll,   │
│                  │ page numbers        │ APIs, exports             │
└──────────────────┴─────────────────────┴───────────────────────────┘
```

### How it works: keyset pagination

The service and repository together:

```js
// Service: fetch one extra row to know whether another page exists
const rows = await repository.list({ filters, sortField, direction, after, limit: limit + 1 });
const hasMore = rows.length > limit;
```

```js
// Repository: a total order. The id breaks ties between equal sort values.
return (byField || a.id - b.id) * direction;
```

Full code: [products.service.js](examples/05-express/src/modules/products/products.service.js) and
[products.repository.js](examples/05-express/src/modules/products/products.repository.js). In SQL the same idea is
`WHERE (price, id) > ($1, $2) ORDER BY price, id LIMIT 21`
([PostgreSQL chapter 12](../postgreSQL/12-Query-Optimization.md)).

Rules the tests check:

- **A tie-breaker is required.** Many products share a price. Without the id in the order and in the cursor, rows with equal prices
  would be skipped or repeated at page boundaries. The test data repeats prices on purpose, and reads all 50 rows in pages of 7,
  for five different sorts.
- **The last page has no next cursor**, even when it is exactly full. Fetching `limit + 1` rows is what makes that possible
  without an extra query.
- **The cursor is opaque.** It is base64url JSON here, but clients must treat it as a token. It also records the sort it was made
  with, and is rejected with a different sort. If clients must not even read it, encrypt or sign it
  ([section 4.8](04-Core-Modules.md#48-crypto)).

### Filtering and sorting

```text
GET /api/v1/products?category=books&minPrice=200&maxPrice=500&sort=-price&limit=20
```

- **Filters are explicit, typed fields**, never a raw object passed to the database.
- **Combined filters use AND**. If you need OR or complex search, consider a search endpoint or engine.
- **Sort syntax:** `sort=price` ascending, `sort=-price` descending. Only allow-listed fields: sorting by an unindexed column is a
  performance problem, and by a private one a data leak.
- **Ranges are validated together**: `minPrice` greater than `maxPrice` is a 422, not an empty result.
- **Repeated keys** (`?category=books&category=games`) arrive as an array, which this schema rejects. If you want
  multi-select, accept it explicitly: `z.union([z.enum(...), z.array(z.enum(...))])`.

---

## 5.11 API versioning

### Introduction

**Versioning** lets you change an API in incompatible ways while existing clients keep working.

### Why it matters

You do not control when mobile apps update, or when partners change their integration. A breaking change without a new
version breaks them the day you deploy.

### What counts as breaking

```text
┌──────────────────────────────────────────────────┬─────────────────┐
│ Change                                           │ Breaking?       │
╞══════════════════════════════════════════════════╪═════════════════╡
│ Add an optional field to a response              │ No (if clients  │
│                                                  │ ignore unknown  │
│                                                  │ fields)         │
├──────────────────────────────────────────────────┼─────────────────┤
│ Add an optional request field                    │ No              │
├──────────────────────────────────────────────────┼─────────────────┤
│ Add an endpoint                                  │ No              │
├──────────────────────────────────────────────────┼─────────────────┤
│ Remove or rename a response field                │ Yes             │
├──────────────────────────────────────────────────┼─────────────────┤
│ Change a field's type or format (cents to        │ Yes             │
│ object)                                          │                 │
├──────────────────────────────────────────────────┼─────────────────┤
│ Make an optional request field required          │ Yes             │
├──────────────────────────────────────────────────┼─────────────────┤
│ Change status codes or error codes               │ Yes             │
├──────────────────────────────────────────────────┼─────────────────┤
│ Tighten validation                               │ Often, in       │
│                                                  │ practice        │
└──────────────────────────────────────────────────┴─────────────────┘
```

Most changes can be additive. Version only when you must.

### Strategies

```text
┌────────────┬────────────────────┬──────────────┬───────────────────┐
│ Strategy   │ Example            │ Pros         │ Cons              │
╞════════════╪════════════════════╪══════════════╪═══════════════════╡
│ URL path   │ /api/v2/products   │ Obvious,     │ Version in every  │
│            │                    │ easy to      │ URL               │
│            │                    │ route and    │                   │
│            │                    │ cache        │                   │
├────────────┼────────────────────┼──────────────┼───────────────────┤
│ Header     │ API-Version: 2     │ Clean URLs   │ Hidden; caches    │
│            │                    │              │ need Vary         │
├────────────┼────────────────────┼──────────────┼───────────────────┤
│ Media type │ Accept:            │ Purist REST  │ Awkward for       │
│            │ application/       │              │ clients           │
│            │ vnd.shop.v2+json   │              │                   │
├────────────┼────────────────────┼──────────────┼───────────────────┤
│ Date-based │ Stripe-Version:    │ Fine-grained │ Needs a           │
│            │ 2026-11-01         │              │ transformation    │
│            │                    │              │ layer             │
└────────────┴────────────────────┴──────────────┴───────────────────┘
```

This project uses the URL path. v2 changes the price representation, and reuses the same service:

```js
const toV2 = ({ priceInCents, ...rest }) => ({ ...rest, price: { amount: priceInCents, currency: 'INR', scale: 2 } });
```

```text
GET /api/v2/products/1 -> 200  {"data":{"id":1,"name":"Keyboard",...,"price":{"amount":4499,"currency":"INR","scale":2}}}
```

The principle: **versions are representations at the edge**. Business logic and data exist once. Only the translation differs.
Copying the whole codebase per version doubles every bug fix.

### Retiring a version

1. Announce it, with a date.
2. Mark responses: the `Deprecation` and `Sunset` headers (RFC 9745 and RFC 8594), and a `Link` to documentation.
3. Log which clients still call it.
4. Remove it after the date, when usage is near zero.

---

## 5.12 File uploads

### Introduction

Browsers send files as **`multipart/form-data`**: the body contains several parts separated by a boundary, each with headers
(field name, file name, type) and content. **Multer** parses it for Express, using the **busboy** stream parser.

### Why it matters

Uploads are the largest inputs a server receives, and fully controlled by the client: the size, the name, the declared type
and the content. Each of those has been used in real attacks.

### How it works

```mermaid
sequenceDiagram
    participant C as Client
    participant V as validate + product check
    participant M as multer (busboy)
    participant D as Temp file
    participant H as Handler
    participant U as uploads folder
    C->>V: POST /products/42/images (multipart)
    V->>V: 404 if the product does not exist
    V->>M: next()
    M->>D: stream the file part to disk, count bytes
    alt over the size limit
        M-->>C: 413 (temp file removed)
    else complete
        M->>H: req.file = { path, size, originalname }
        H->>H: read first bytes: real type?
        H->>U: rename to a generated name
        H-->>C: 201
    end
```

```js
// file: src/modules/uploads/uploads.routes.js
import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AppError } from '#lib/errors';
import { validate } from '#middleware/validate';
import { productIdParams } from '../products/products.schemas.js';

const ALLOWED = {                                        // real type, detected from the first bytes
  'image/png': { ext: '.png', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  'image/jpeg': { ext: '.jpg', magic: [0xff, 0xd8, 0xff] },
};

async function detectImageType(file) {
  await using handle = await open(file);
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(8), 0, 8, 0);
  const head = buffer.subarray(0, bytesRead);
  return Object.keys(ALLOWED).find((type) => Buffer.from(ALLOWED[type].magic).equals(head.subarray(0, ALLOWED[type].magic.length)));
}

export function createUploadsRouter({ uploadsDir, productsService, maxBytes = 2 * 1024 * 1024 }) {
  const upload = multer({
    // Disk, not memory: a few large uploads at once must not fill the heap.
    storage: multer.diskStorage({ destination: tmpdir(), filename: (_req, _file, cb) => cb(null, `upload-${randomUUID()}`) }),
    limits: { fileSize: maxBytes, files: 1, fields: 5, fieldSize: 1024 },
  });
  const router = Router();

  router.post('/:id/images', validate({ params: productIdParams }), async (req, res, next) => {
    await productsService.get(req.valid.params.id);        // 404 before accepting any bytes
    next();
  }, upload.single('image'), async (req, res) => {
    if (!req.file) throw new AppError(400, 'FILE_REQUIRED', 'Send the image in a field named "image"');
    const temp = req.file.path;
    try {
      const type = await detectImageType(temp);
      if (!type) throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Only PNG and JPEG images are accepted');
      const name = `${randomUUID()}${ALLOWED[type].ext}`;   // our name: the client's name is never used as a path
      await mkdir(uploadsDir, { recursive: true });
      await rename(temp, path.join(uploadsDir, name));
      res.status(201).json({ data: { file: name, type, bytes: req.file.size, originalName: req.file.originalname } });
    } finally {
      await rm(temp, { force: true });                      // no-op after a successful rename
    }
  });
  return router;
}
```

Line by line, each line a defense:

- **Disk storage, not memory.** `multer.memoryStorage()` keeps the whole file in the heap. Ten simultaneous 50 MB uploads would use
  500 MB.
- **Limits** on file size, number of files, number of fields and field size. Without them, there is no limit at all.
- **The product is checked first**, so a missing product is a cheap 404 before any file is stored.
- **The real type comes from the first bytes** ([section 4.7](04-Core-Modules.md#47-buffer-working-with-binary-data)). The
  declared type and the extension are chosen by the client. The test uploads a script named `x.png` with type `image/png`, and
  gets 415.
- **The stored name is generated.** The client's name is returned as data only. The test sends `../../etc/evil.png`; Multer had
  already reduced it to `evil.png` (busboy drops directory parts by default), but the code does not rely on that.
- **`finally` removes the temporary file** on every failure. Tests check that no temporary files are left after a 413 or 415.

Results from the tests:

```text
┌──────────────────────────────────────────┬─────────────────────────┐
│ Upload                                   │ Status                  │
╞══════════════════════════════════════════╪═════════════════════════╡
│ Real PNG                                 │ 201, stored as          │
│                                          │ <uuid>.png              │
├──────────────────────────────────────────┼─────────────────────────┤
│ Text file named x.png with type          │ 415                     │
│ image/png                                │                         │
├──────────────────────────────────────────┼─────────────────────────┤
│ 3 MB file (limit 2 MB)                   │ 413 LIMIT_FILE_SIZE     │
├──────────────────────────────────────────┼─────────────────────────┤
│ Wrong field name, or no file             │ 400                     │
├──────────────────────────────────────────┼─────────────────────────┤
│ Product does not exist                   │ 404                     │
├──────────────────────────────────────────┼─────────────────────────┤
│ Next request after a rejected upload     │ 200: the connection     │
│                                          │ still works             │
└──────────────────────────────────────────┴─────────────────────────┘
```

### Real-world usage: object storage

Containers have temporary disks, and several instances do not share one. In production, files usually go to **object storage**
(S3, Google Cloud Storage, Azure Blob):

```text
┌────────────┬────────────────────────────┬──────────────────────────┐
│ Approach   │ How                        │ Choose when              │
╞════════════╪════════════════════════════╪══════════════════════════╡
│ Through    │ Stream from multer or      │ Small files; you must    │
│ the API    │ busboy to S3               │ inspect content first    │
├────────────┼────────────────────────────┼──────────────────────────┤
│ Presigned  │ API returns a signed URL;  │ Large files; no load on  │
│ URL        │ the browser uploads        │ your servers             │
│            │ directly to S3             │                          │
└────────────┴────────────────────────────┴──────────────────────────┘
```

With presigned URLs, your API still decides **who** may upload, **what size** and **which key**, then verifies the object
afterwards (for example with a storage event that triggers a check job, chapter 8).

Images from users should also be **re-encoded** (with `sharp`), which removes metadata such as GPS location and neutralizes
many malformed-file attacks. Serve user files from another domain, or with `Content-Disposition: attachment`, so that an uploaded
HTML or SVG file cannot run scripts on your site.

---

## 5.13 Rate limiting

### Introduction

**Rate limiting** caps how many requests one client may make in a period, and rejects the rest with **429 Too Many
Requests**.

### Why it matters

It protects capacity from one heavy client, slows down password guessing and scraping, and limits the cost of expensive
endpoints. Brute-force protection for login, with per-account limits, is in chapter 6.

### How it works

```js
// file: src/middleware/rate-limit.js
import { rateLimit } from 'express-rate-limit';
import { AppError } from '#lib/errors';

export function createRateLimiter({ limit, windowMs = 60_000, store } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',              // RateLimit and RateLimit-Policy headers
    legacyHeaders: false,
    store,                                   // default: memory, one counter per process
    handler: (req, res, next, options) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests, try again later'));
    },
  });
}
```

With a limit of 3, the test's four requests get 200, 200, 200 and 429, and the response carries this header:

```text
RateLimit-Policy: "3-in-1min"; q=3; w=60; pk=:MTJjYTE3YjQ5YWYy:
```

- `standardHeaders: 'draft-8'` sends the IETF `RateLimit` and `RateLimit-Policy` headers, so clients can slow down before they
  are blocked.
- The 429 goes through the normal error handler, so it has the usual JSON shape and request id.
- `/health` is registered **before** the limiter: a load balancer checking every few seconds must never be throttled.

### Who is "one client"? trust proxy

By default the key is `req.ip`. Behind a load balancer, every request comes **from the load balancer's address**, so all users
share one counter, and one user can block everyone. The real client address is in `X-Forwarded-For`, but that header can be
**forged** by anyone if you trust it blindly.

`app.set('trust proxy', n)` tells Express how many proxies are in front of it. Express then takes the address that the nearest
trusted proxy saw. The test sends two requests with different `X-Forwarded-For` values and a limit of 1:

```text
┌────────────┬───────────┬───────────────────────────────────────────┐
│ trust      │ Second    │ Why                                       │
│ proxy      │ request   │                                           │
╞════════════╪═══════════╪═══════════════════════════════════════════╡
│ 0          │ 429       │ Header ignored: both look like the same   │
│ (default)  │           │ client                                    │
├────────────┼───────────┼───────────────────────────────────────────┤
│ 1          │ 200       │ One proxy trusted: each address has its   │
│            │           │ own counter                               │
└────────────┴───────────┴───────────────────────────────────────────┘
```

Setting `trust proxy` to `true` when your app is reachable **directly** lets any client choose its own IP, and escape every limit.
Set the exact number of proxies, or the proxies' address ranges.

### Algorithms

```text
┌───────────────┬──────────────────────────┬─────────────────────────┐
│ Algorithm     │ How                      │ Trade-off               │
╞═══════════════╪══════════════════════════╪═════════════════════════╡
│ Fixed window  │ Count per minute, reset  │ Simple; allows 2x at    │
│               │ at :00                   │ the boundary            │
├───────────────┼──────────────────────────┼─────────────────────────┤
│ Sliding       │ Weighted count across    │ Smoother; slightly more │
│ window        │ two windows              │ work                    │
├───────────────┼──────────────────────────┼─────────────────────────┤
│ Token bucket  │ Tokens refill at a rate; │ Good for APIs with      │
│               │ bursts allowed           │ bursts                  │
├───────────────┼──────────────────────────┼─────────────────────────┤
│ Leaky bucket  │ Process at a constant    │ Smooths traffic; adds   │
│ / queue       │ rate                     │ waiting                 │
└───────────────┴──────────────────────────┴─────────────────────────┘
```

express-rate-limit's memory store uses a fixed window.

### Real-world usage: more than one process

The default store is **in memory, per process**. With 4 instances, a limit of 100 per minute is really 400, and depends on
which instance answers: the same problem as [section 3.8](03-NodeJS-Internals.md#38-cluster-and-worker-threads-vs-cluster).
Production setups use a shared store, usually **Redis** (`rate-limit-redis`, chapter 8), or limit at the edge: API gateway,
CDN, or load balancer. The app here accepts a `rateLimitStore` option for exactly that.

Layers often combine: a coarse limit per IP at the edge, a per-user or per-API-key limit in the app (`keyGenerator`), and strict
limits on expensive routes such as login, search and exports.

---

## 5.14 The complete application

### Project structure

```text
05-express/
├── package.json             dependencies pinned to exact versions
├── package-lock.json
├── .env.example
├── src/
│   ├── server.js            process: config, listen, signals
│   ├── app.js               builds the Express app; no listening
│   ├── config.js            validated environment
│   ├── lib/                 errors, cursor, schemas, request context
│   ├── middleware/          request id, logging, validation, errors
│   └── modules/
│       ├── products/        schemas, routes, service, repository
│       └── uploads/         upload route
├── test/                    43 integration tests, one app per file
└── demos/                   middleware order, offset vs cursor
```

The layers are those of [section 1.10](01-NodeJS-Fundamentals.md#110-project-structure): routes translate HTTP, the service holds
business rules and knows nothing about `req` or `res`, and the repository is the only code that touches data. Chapter 7 replaces the
in-memory repository with MongoDB and PostgreSQL without touching the routes.

### Composition

```js
// file: src/app.js
import express from 'express';
import { accessLog } from '#middleware/access-log';
import { errorHandler, notFoundHandler } from '#middleware/errors';
import { createRateLimiter } from '#middleware/rate-limit';
import { requestId } from '#middleware/request-id';
import { requireBodyType } from '#middleware/require-body-type';
import { createProductsRepository } from './modules/products/products.repository.js';
import { createProductsRouter, createProductsRouterV2 } from './modules/products/products.routes.js';
import { createProductsService } from './modules/products/products.service.js';
import { createUploadsRouter } from './modules/uploads/uploads.routes.js';

export function createApp({ config, repository = createProductsRepository(), log, rateLimitStore } = {}) {
  const app = express();
  const products = createProductsService(repository);

  app.disable('x-powered-by');                         // do not advertise the framework
  app.set('trust proxy', config.TRUST_PROXY);          // needed for the real client IP behind a proxy
  app.set('query parser', 'simple');                   // the Express 5 default, stated on purpose

  // 1. Middleware for every request, in order.
  app.use(requestId);
  app.use(accessLog({ write: log?.access }));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));    // before the rate limit
  app.use('/api', createRateLimiter({ limit: config.RATE_LIMIT_PER_MINUTE, store: rateLimitStore }));
  app.use('/api', requireBodyType('application/json', 'multipart/form-data'), express.json({ limit: '100kb' }));

  // 2. Routes, by version.
  app.use('/api/v1/products', createProductsRouter(products));
  app.use('/api/v1/products', createUploadsRouter({ uploadsDir: config.UPLOADS_DIR, productsService: products }));
  app.use('/api/v2/products', createProductsRouterV2(products));

  // 3. Nothing matched, then errors. Order matters: these must be last.
  app.use(notFoundHandler);
  app.use(errorHandler({ log: log?.error }));
  return app;
}
```

```js
// file: src/server.js
import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = createApp({ config });
const server = app.listen(config.PORT, (err) => {           // Express 5 passes listen errors here
  if (err) { console.error(`cannot listen: ${err.message}`); process.exit(1); }
  console.log(`shop-api listening on port ${server.address().port} (${config.NODE_ENV})`);
});
server.keepAliveTimeout = 65_000;                            // above a typical load balancer's 60 s

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => console.log('closed')));   // full version: chapter 9
}
```

- `createApp` takes its dependencies as options. Tests pass an in-memory repository with prepared data, a failing repository,
  a low rate limit or a test configuration, and collect logs in arrays.
- `app.disable('x-powered-by')` stops advertising "Express" to scanners.
- `keepAliveTimeout` above the load balancer's idle timeout prevents rare 502 errors
  ([section 3.1](03-NodeJS-Internals.md#31-how-nodejs-handles-requests)).
- Security headers, CORS and authentication are added in chapter 6.

### Testing

Each test file starts the app on a free port (`listen(0)`) and uses `fetch`. Chapter 10 introduces **Supertest**, which avoids
the port, and covers testing strategy. To check that the tests themselves are worth something, each important safeguard in this
project was removed or broken one at a time: **37 such changes were tried, and all made a test fail** except two lines that cannot be
distinguished by a test here (the `headersSent` branch and `err.expose`, explained in [5.7](#57-error-handling-middleware)).

---

## Best practices

1. **Use Express 5.** Let async errors reach the error handler; no `asyncHandler` wrappers.
2. **Separate `app` from `server`**, and inject dependencies into `createApp`.
3. **Order middleware deliberately**: id, logging, health, rate limit, parsing, routes, 404, errors.
4. **One error handler, one error shape**, with a stable `code` and a `requestId`. Hide unknown error messages.
5. **Validate params, query and body** with schemas, strictly. Store results in `req.valid`.
6. **Give every number a range**, and every list a maximum page size.
7. **Write update schemas without defaults.**
8. **Prefer cursor pagination** with a tie-breaker. Allow-list sort fields.
9. **Version at the edge**; keep one service and one database model.
10. **Uploads:** disk or direct-to-storage, limits, real type check, generated names, cleanup.
11. **Rate limit with a shared store** in production, and set `trust proxy` to the exact number of proxies.
12. **Pin dependency versions** and commit the lock file.

---

## Common mistakes

```text
┌───────────────────────────┬───────────────────────┬────────────────┐
│ Mistake                   │ Result                │ Fix            │
╞═══════════════════════════╪═══════════════════════╪════════════════╡
│ Express 4 habits:         │ Noise                 │ Remove in      │
│ asyncHandler everywhere   │                       │ Express 5      │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Old route syntax /* or    │ Startup error in      │ *splat, {/:id} │
│ :id?                      │ Express 5             │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Error handler with 3      │ Never called as one   │ Declare all 4  │
│ parameters                │                       │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Error handler before      │ Errors not caught     │ Register it    │
│ routes                    │                       │ last           │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Neither responding nor    │ Request hangs         │ End or next on │
│ calling next              │                       │ every path     │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Sending two responses     │ ERR_HTTP_HEADERS_SENT │ return after   │
│                           │                       │ sending        │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Showing err.message for   │ Leaks internals       │ Generic 500    │
│ unknown errors            │                       │ message        │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Trusting req.params types │ '42' !== 42           │ Validate and   │
│                           │                       │ convert        │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Assigning req.query       │ TypeError in Express  │ Use req.valid  │
│                           │ 5                     │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ z.coerce.number for query │ Blank becomes 0       │ Strict         │
│ or env values             │                       │ whole-number   │
│                           │                       │ parser         │
├───────────────────────────┼───────────────────────┼────────────────┤
│ .partial() of the create  │ Defaults overwrite    │ Schema without │
│ schema for PATCH          │ data                  │ defaults       │
├───────────────────────────┼───────────────────────┼────────────────┤
│ z.object for input        │ Unknown fields        │ strictObject   │
│                           │ silently dropped      │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ No maximum limit          │ Whole table in one    │ max(100)       │
│                           │ response              │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Offset pagination for     │ Duplicates and gaps   │ Cursor with    │
│ feeds                     │                       │ tie-breaker    │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Sort field from the       │ Wrong order or data   │ Allow-list     │
│ client used directly      │ leak                  │ with mapping   │
├───────────────────────────┼───────────────────────┼────────────────┤
│ JSON-only gate before     │ Every upload fails    │ Allow          │
│ upload routes             │ with 415              │ multipart      │
├───────────────────────────┼───────────────────────┼────────────────┤
│ memoryStorage for uploads │ Heap exhaustion       │ Disk or        │
│                           │                       │ streaming      │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Using the client's        │ Path traversal        │ Generated      │
│ filename as a path        │                       │ names          │
├───────────────────────────┼───────────────────────┼────────────────┤
│ Trusting the declared     │ Scripts stored as     │ Check magic    │
│ file type                 │ images                │ bytes          │
├───────────────────────────┼───────────────────────┼────────────────┤
│ In-memory rate limit with │ Limit multiplied      │ Redis store or │
│ several instances         │                       │ edge           │
├───────────────────────────┼───────────────────────┼────────────────┤
│ trust proxy true on a     │ Clients choose their  │ Exact proxy    │
│ public app                │ IP                    │ count          │
└───────────────────────────┴───────────────────────┴────────────────┘
```

---

## Key takeaways

- Express = **routing + middleware + helpers** on top of `http`. Express 5 catches async errors and changes route syntax and
  `req.query`.
- Middleware runs **in registration order**. Each must end the response or call `next()`.
- Errors go to the **four-parameter handler**. Show known errors; hide unknown ones; log only 5xx.
- REST: resources, correct methods and status codes, idempotency, a consistent envelope.
- Validate **everything**: strict objects, ranges, allow-lists. Beware defaults in PATCH and coercion of blanks.
- **Cursor pagination** with a tie-breaker is stable and fast; offsets duplicate and skip rows.
- **Version** only for breaking changes, and only in the representation layer.
- Uploads: **disk, limits, real type, generated names, cleanup**.
- Rate limits need the **right client identity** (trust proxy) and a **shared store** across instances.
- Tests caught **three real bugs** in this chapter's first drafts. Mutation testing showed which safeguards were untested.

---

## Practical exercises

**1. Read the stack.** In what order do these run for `GET /api/v1/products/7` when the product exists? Which ones run for `GET
/api/v1/missing`?

```js
app.use(requestId);
app.use('/api', rateLimiter);
app.use('/api/v1/products', productsRouter);   // contains GET /:id with validate()
app.use(notFoundHandler);
app.use(errorHandler);
```

<details>
<summary>Solution</summary>

Product: `requestId`, `rateLimiter`, then inside the router `validate`, the handler. Nothing after, because the handler responds.
Missing route: `requestId`, `rateLimiter`, the router is skipped (its path does not match), `notFoundHandler` calls
`next(err)`, and `errorHandler` responds 404.

</details>

**2. Add `PUT /api/v1/products/:id`** that replaces a product completely. Which schema does it use, and how does it differ from
PATCH? Write tests for: replaced fields, a missing field (422), and a missing product (404).

<details>
<summary>Hint</summary>

PUT sends the complete representation, so it can reuse `createProductBody`, defaults included: an omitted `stock` really
does mean 0 in a full replacement. Check the name conflict as in `update`. Add `replace(id, data)` to the repository, which
keeps `id` and `createdAt`.

</details>

**3. Multi-select filter.** Allow `?category=books&category=games` and `?category=books,games`. Change the schema and the
repository; keep rejecting unknown categories.

<details>
<summary>Solution</summary>

```js
const categoryList = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(',')))
  .pipe(z.array(z.enum(CATEGORIES)).min(1).max(CATEGORIES.length));
```

In the repository: `(!filters.category || filters.category.includes(r.category))`. Update the test that expected a 422 for
repeated keys.

</details>

**4. Deprecate v1.** Add middleware to the v1 routers that sets `Deprecation`, `Sunset` and `Link` headers, and logs the
caller (`user-agent`) once per minute per client. Where do you register it so that v2 is not affected?

<details>
<summary>Solution</summary>

Register it on the v1 mount: `app.use('/api/v1', deprecateV1)` before the v1 routers. A sample:

```js
const deprecateV1 = (req, res, next) => {
  res.set('Deprecation', '@1798761600');                      // RFC 9745: a Unix time
  res.set('Sunset', 'Thu, 31 Dec 2026 23:59:59 GMT');
  res.set('Link', '</docs/migrate-to-v2>; rel="deprecation"');
  next();
};
```

Use an LRU ([section 2.10](02-JavaScript-for-NodeJS.md#210-memory-management-and-garbage-collection)) keyed by client to log
once per minute without unbounded memory.

</details>

**5. Find the bugs** in this Express 5 handler:

```js
router.get('/orders', async (req, res) => {
  const page = req.query.page || 1;
  const orders = await db.orders.find({ userId: req.query.userId }).skip((page - 1) * 20).limit(req.query.limit);
  if (!orders.length) res.status(404).json({ error: 'none' });
  res.json(orders);
});
```

<details>
<summary>Solution</summary>

1. `req.query.userId` comes from the client: any user can read anyone's orders. Use the authenticated user (chapter 6).
2. `limit` is unvalidated: missing means no limit in many drivers, and a string may be rejected or misused.
3. `page` is a string; `('2' - 1)` works by accident, `'abc'` gives `NaN`.
4. After the 404 there is no `return`, so `res.json` runs too: `ERR_HTTP_HEADERS_SENT`.
5. An empty list is not "not found": return `200` with `[]`.
6. Offset pagination on a growing table; and no stable sort, so pages are not even well defined.

</details>

**6. Measure.** Start the server, create 10,000 products with a script, then compare the time of `GET
/api/v1/products?limit=20` with a cursor from deep in the list, against an offset query (`listByOffset`) at the same position. Why is
the difference small here, and large in a database?

<details>
<summary>Solution</summary>

The in-memory repository sorts and filters everything for every request, cursor or not, so both are equally slow. In a database
with an index on `(created_at, id)`, the cursor query jumps straight to the position, while `OFFSET 9980` must read and throw
away 9980 rows. Always measure with the real storage.

</details>

---

## Related files

- Previous: [04-Core-Modules.md](04-Core-Modules.md)
- [00-README.md](00-README.md): roadmap
- [examples/05-express/](examples/05-express/): the complete project; `sh run-all.sh`
- Next: [06-Authentication-and-Security.md](06-Authentication-and-Security.md): sessions, JWT, OAuth/OIDC, hashing, CORS, CSRF, injection, Helmet
- [PostgreSQL with Node.js](../postgreSQL/13-PostgreSQL-with-Node.js.md): an Express API on a real database

## Sources

- [Express 5 documentation](https://expressjs.com/) and [migrating to Express 5](https://expressjs.com/en/guide/migrating-5.html)
- [Zod documentation](https://zod.dev/)
- [Multer](https://github.com/expressjs/multer) and [express-rate-limit](https://express-rate-limit.mintlify.app/)
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110) (methods, status codes)
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457)
- [IETF draft: RateLimit header fields for HTTP](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/)
- [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
