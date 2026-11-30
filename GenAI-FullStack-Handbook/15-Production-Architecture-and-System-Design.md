# Part 15 — Production Architecture and System Design

> **Goal of this Part:** design GenAI systems that stay up, scale and are easy to change. You'll learn
> the layers of a production GenAI system and who owns what, then build the infrastructure pieces that
> earlier Parts left out: a resilient LLM client with circuit breakers, bulkheads and stream-aware
> fallback, versioned prompts with gradual rollout, resumable streaming through a queue and Redis,
> graceful shutdown and capacity planning. The Part ends with five reference architectures: AI chat,
> RAG document assistant, AI-powered search, agent with tools, and a complete production backend.
>
> **Prerequisites:** [04](04-LLM-API-Integration.md) (provider adapters, retries, fallback), [06](06-FullStack-GenAI-Development.md) (layers, SSE, BullMQ),
> [08](08-RAG.md) (RAG pipeline), [09](09-AI-Agents-and-Tool-Calling.md) (agent loop), [12](12-Database-and-AI-Data-Management.md) (data stores, caching),
> [14](14-GenAI-Security.md) (security layers).
> **Next:** [16-Cost-and-Performance-Optimization.md](16-Cost-and-Performance-Optimization.md)

**Labels:** `[Concept]` · `[Provider API]` · `[Library]` · `[App engineering]`.

> **Verified November 2026, and every code sample was executed.** The code type-checks with
> TypeScript 7.0 and runs on Node 22 with Vitest 5.1, Express 5.3, `ioredis` 6.1, BullMQ 6.7,
> `@anthropic-ai/sdk` 1.14 and `openai` 7.65. Streaming tests ran against a **real Redis 7** (in Docker)
> with a real BullMQ worker and two API instances. Model calls use fake providers that implement Part
> 4's `LLMProvider` interface, so no API key was needed. Part 4's real adapters were re-checked against
> the current SDKs and still type-check. All outputs shown are real.

---

## Table of contents

- [15.1 The layers of a GenAI system](#151-the-layers-of-a-genai-system)
- [15.2 Frontend vs backend responsibilities](#152-frontend-vs-backend-responsibilities)
- [15.3 API gateway and AI gateways](#153-api-gateway-and-ai-gateways)
- [15.4 AI service layer, provider adapters and the composition root](#154-ai-service-layer-provider-adapters-and-the-composition-root)
- [15.5 Prompt management in production](#155-prompt-management-in-production)
- [15.6 The retrieval service](#156-the-retrieval-service)
- [15.7 Cache layers](#157-cache-layers)
- [15.8 Queues, workers and background jobs](#158-queues-workers-and-background-jobs)
- [15.9 Streaming architecture: resumable runs](#159-streaming-architecture-resumable-runs)
- [15.10 Retries, timeouts, circuit breakers and fallback](#1510-retries-timeouts-circuit-breakers-and-fallback)
- [15.11 Rate limiting, bulkheads and load shedding](#1511-rate-limiting-bulkheads-and-load-shedding)
- [15.12 Horizontal scaling, capacity planning and high availability](#1512-horizontal-scaling-capacity-planning-and-high-availability)
- [15.13 Reference architecture: AI chat](#1513-reference-architecture-ai-chat)
- [15.14 Reference architecture: RAG document assistant](#1514-reference-architecture-rag-document-assistant)
- [15.15 Reference architecture: AI-powered search](#1515-reference-architecture-ai-powered-search)
- [15.16 Reference architecture: agent with tools](#1516-reference-architecture-agent-with-tools)
- [15.17 Reference architecture: production GenAI backend](#1517-reference-architecture-production-genai-backend)
- [Common mistakes](#common-mistakes) · [Summary](#summary) · [Revision checklist](#revision-checklist) · [Related files](#related-files)

---

## 15.1 The layers of a GenAI system

🟢 **Essential** · `[Concept]`

**What it is:** a production GenAI feature is mostly ordinary software. The model call is one step
inside a system of web servers, databases, queues and caches, and most outages, costs and bugs come
from that system, not from the model.

**What's different about the model as a dependency:** treat it like a **slow, expensive, rate-limited,
sometimes-unavailable third-party API whose answers vary**. Each of those words drives an
architectural decision:

```text
┌──────────────┬───────────────────────┬─────────────────────────────┐
│ Property of  │ Typical value         │ Architectural consequence   │
│ an LLM call  │                       │                             │
╞══════════════╪═══════════════════════╪═════════════════════════════╡
│ Slow         │ 1–60 s, agents        │ Streaming, background jobs, │
│              │ minutes               │ resumable connections       │
│              │                       │ (15.8, 15.9)                │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Expensive    │ Cents per call, more  │ Caching, budgets, model     │
│              │ with long context     │ routing (15.7, Part 16)     │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Rate-limited │ Requests and tokens   │ Queues, bulkheads,          │
│              │ per minute per        │ per-tenant fairness (15.11) │
│              │ organization          │                             │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Sometimes    │ Provider incidents,   │ Timeouts, circuit breakers, │
│ unavailable  │ overload errors, 429s │ fallback providers (15.10)  │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Variable     │ Same input, different │ Evals, versioned prompts,   │
│ answers      │ output                │ gradual rollout (15.5, Part │
│              │                       │ 13)                         │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Holds data   │ Prompts contain user  │ Security and data layers    │
│              │ and company data      │ (Part 14, Part 12)          │
└──────────────┴───────────────────────┴─────────────────────────────┘
```

### The layers

```mermaid
flowchart TB
    subgraph L1["1. Client"]
        FE["React app: chat UI, streaming,<br/>optimistic state, cancel, retry"]
    end
    subgraph L2["2. Edge"]
        GW["CDN · WAF · load balancer<br/>API gateway: TLS, auth, coarse rate limits"]
    end
    subgraph L3["3. API tier (stateless)"]
        API["Routes → controllers → feature services<br/>validation · authz · quotas · SSE"]
    end
    subgraph L4["4. AI layer"]
        AIS["AI services: prompts, context building,<br/>retrieval, tools, output validation"]
        LLMC["LLM client: adapters, timeouts,<br/>breakers, fallback, usage tracking"]
    end
    subgraph L5["5. Async tier"]
        Q["Queues + workers: generation runs,<br/>ingestion, agents, batch jobs"]
    end
    subgraph L6["6. Data"]
        DB[("Postgres / MongoDB")]
        VS[("Vector index")]
        RD[("Redis: cache, limits,<br/>queues, run events")]
        OBJ[("Object storage")]
    end
    subgraph L7["7. Providers"]
        P1["Primary LLM"]
        P2["Fallback LLM"]
        EMB["Embeddings · moderation · rerank"]
    end
    FE --> GW --> API --> AIS --> LLMC --> P1
    LLMC -.-> P2
    AIS --> EMB
    API --> Q --> AIS
    AIS --> VS
    API --> DB
    API --> RD
    Q --> RD
    Q --> OBJ
    OBS["8. Cross-cutting: observability, security,<br/>config, secrets, evals (Parts 13, 14, 17)"] -.-> L3
    OBS -.-> L4
    OBS -.-> L5
```

**How to read it:** requests flow top to bottom. The **API tier** is thin and stateless: it
authenticates, validates and either answers quickly or hands work to the **async tier**. The **AI layer**
is shared by both tiers, so a chat request and a nightly batch job use the same prompts, retrieval and
LLM client. All state lives in the **data layer**, which is why any API or worker instance can be
replaced at any time. Cross-cutting concerns (layer 8) apply everywhere.

### Design principles that recur in this Part

1. **The model is behind an interface.** Business code calls `llm.generate()`, never a vendor SDK
   directly (Part 4.21). That's what makes fallback, testing and migration cheap.
2. **Stateless compute, durable state.** No conversation or stream state lives only in a process's
   memory.
3. **Long work is a job, not a request.** Anything that can take more than a few seconds can run in a
   worker and be observed through events.
4. **Every remote call has a deadline**, and every dependency has a limit on how much of your capacity
   it can tie up.
5. **Configuration that changes behaviour (prompts, models, limits) is data**, versioned and rolled
   out gradually, like a feature flag.
6. **Degrade, don't fail.** When the model is down, the rest of the product still works, and the AI
   feature shows a clear, honest message.

**🎯 Senior insight:** in a design review, ask "what happens when the LLM takes 60 seconds, returns
429 for 10 minutes, or returns nonsense?" for every feature. The answers determine most of the
architecture. A design that only describes the happy path isn't finished.

---

## 15.2 Frontend vs backend responsibilities

🟢 **Essential** · `[App engineering]`

**The rule:** the browser is untrusted and unreliable (tabs close, networks drop, users are on
trains). The backend owns **everything that must be correct, secure or billed**. The frontend owns
**everything that makes waiting pleasant**.

```text
┌──────────────────┬─────────────────────┬───────────────────────────┐
│ Concern          │ Frontend (React)    │ Backend (Express +        │
│                  │                     │ workers)                  │
╞══════════════════╪═════════════════════╪═══════════════════════════╡
│ Provider API     │ Never               │ Only here (Part 4.12,     │
│ keys             │                     │ 14.9)                     │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ System prompt,   │ Never sent from     │ Chosen per request by the │
│ model, tools,    │ here                │ server (14.5)             │
│ limits           │                     │                           │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Conversation     │ Display copy,       │ Source of truth in the    │
│ history          │ optimistic updates  │ database (Part 6.15)      │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Streaming        │ Render deltas,      │ Produce events, persist   │
│                  │ reconnect with      │ them, resume (15.9)       │
│                  │ Last-Event-ID       │                           │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Cancel           │ Send cancel, stop   │ Abort the provider call,  │
│                  │ rendering           │ stop billing (Part 6.19)  │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Retry            │ "Retry" button,     │ Retries with deadlines,   │
│                  │ backoff on 429/503  │ fallback, circuit         │
│                  │                     │ breakers (15.10)          │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Rendering        │ Safe Markdown, no   │ Output validation before  │
│                  │ auto-loaded images  │ storing (14.6)            │
│                  │ (14.6)              │                           │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Authorization    │ Hide what the user  │ Enforce it on every       │
│                  │ can't do            │ request and tool call     │
│                  │                     │ (14.7)                    │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Limits and       │ Show remaining      │ Enforce rate, spend and   │
│ quotas           │ quota, disable send │ concurrency (14.10)       │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Feedback         │ Thumbs up/down,     │ Store with prompt version │
│                  │ comments            │ and trace ID (Part 13.15) │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Feature flags    │ Show or hide the AI │ Decide model, prompt      │
│                  │ entry point         │ version and rollout       │
│                  │                     │ (15.5)                    │
└──────────────────┴─────────────────────┴───────────────────────────┘
```

**Backend for frontend (BFF):** the Express API that the React app talks to is a **BFF**: shaped for
your UI, not a generic API. It returns ready-to-render events (`delta`, `done`, `error`) instead of raw
provider events, so the frontend never depends on which provider answered.

**🎯 Senior insight:** a good test of the split is "could a user with DevTools open make this cost
more, see more, or do more than they're allowed?" If yes, the logic is on the wrong side.

---

## 15.3 API gateway and AI gateways

🟡 **Good to know** · `[Concept]` + `[Library]`

**API gateway** (the classic kind): a reverse proxy in front of your services that handles TLS, routing,
authentication, coarse rate limiting and request size limits. Examples: a cloud API gateway, NGINX,
Kong, Envoy. For GenAI it needs two extra settings: **streaming must not be buffered**, and **idle
timeouts must exceed your longest silence** (Part 6.14 sends a heartbeat every 15 s for this reason).

**AI gateway** (newer): a proxy that sits **between your backend and LLM providers**. Products and open
source projects in this category (for example LiteLLM, Portkey, Cloudflare AI Gateway, Kong AI Gateway
and Envoy AI Gateway) offer some combination of:

- one API for many providers, with routing and fallback;
- central provider keys, so services don't each hold them;
- per-team budgets, rate limits and usage reports;
- caching, logging and guardrail hooks.

```mermaid
flowchart LR
    B["Browser"] --> AG["API gateway<br/>(TLS, auth, coarse limits)"] --> API["Your API + workers"]
    API --> AIG["AI gateway (optional)<br/>keys · routing · budgets · logs"]
    AIG --> P1["Provider A"]
    AIG --> P2["Provider B"]
    API -.->|"or direct, via your LLM client"| P1
```

**How to read it:** the API gateway protects *your* API from the internet. The AI gateway, if you use
one, protects *your providers and budget* from your own services. Small teams usually call providers
directly through their own LLM client (15.4); the AI gateway becomes attractive when many teams or
services share providers.

```text
┌─────────────────────┬──────────────────────────────────────────────┐
│ Choose              │ When                                         │
╞═════════════════════╪══════════════════════════════════════════════╡
│ Your own LLM client │ One or a few services; you want full control │
│ only (15.4, 15.10)  │ and fewer moving parts                       │
├─────────────────────┼──────────────────────────────────────────────┤
│ A self-hosted AI    │ Many services or teams; central keys,        │
│ gateway             │ budgets and audit; you can run it highly     │
│                     │ available                                    │
├─────────────────────┼──────────────────────────────────────────────┤
│ A managed AI        │ Same needs, no ops; accept another data      │
│ gateway             │ processor in the path (Part 14.4)            │
└─────────────────────┴──────────────────────────────────────────────┘
```

**Trade-offs of an AI gateway:** it's an extra network hop, an extra component that can fail (run it
redundantly), and an extra place where prompts are visible (review it like a provider). Provider
features often arrive in the provider SDK before the gateway supports them.

**🎯 Senior insight:** an AI gateway centralizes **policy**; it doesn't replace application-level
resilience. Your service still needs deadlines, cancellation and graceful degradation, because the
gateway itself can be slow or down.

---

## 15.4 AI service layer, provider adapters and the composition root

🟢 **Essential** · `[App engineering]`

Part 6.11 introduced the layers *route → controller → service → AI layer → LLM client*, and Part 4.21
built provider adapters behind the `LLMProvider` interface. In production one more idea keeps this
maintainable: a **composition root**, the single place where concrete classes are created and wired
together. Everything else depends on interfaces, so tests pass fakes and operations can swap providers
by configuration.

```text
┌────────────────────────┬───────────────────────────┬───────────────┐
│ Layer                  │ Owns                      │ Must not know │
│                        │                           │ about         │
╞════════════════════════╪═══════════════════════════╪═══════════════╡
│ Route / controller     │ HTTP, SSE, status codes   │ Providers,    │
│                        │                           │ prompts       │
├────────────────────────┼───────────────────────────┼───────────────┤
│ Feature service (e.g.  │ Business rules,           │ Which         │
│ `SupportService`)      │ ownership, persistence    │ provider      │
│                        │                           │ answered      │
├────────────────────────┼───────────────────────────┼───────────────┤
│ AI service (prompts,   │ Prompt versions, context  │ HTTP,         │
│ context, retrieval,    │ building, output          │ provider SDKs │
│ tools)                 │ validation                │               │
├────────────────────────┼───────────────────────────┼───────────────┤
│ LLM client (resilient) │ Timeouts, breakers,       │ Business      │
│                        │ fallback, usage           │ rules         │
├────────────────────────┼───────────────────────────┼───────────────┤
│ Provider adapters      │ One vendor's SDK and      │ Everything    │
│                        │ error mapping             │ above         │
├────────────────────────┼───────────────────────────┼───────────────┤
│ Composition root       │ Creating and wiring all   │ Nothing else; │
│                        │ of the above from config  │ it only wires │
└────────────────────────┴───────────────────────────┴───────────────┘
```

### The composition root

```ts
// src/app/composition.ts
import express, { type NextFunction, type Request, type Response } from "express";
import { Redis } from "ioredis";
import { z } from "zod";
import { AnthropicProvider } from "../llm/anthropic-provider.js";
import { OpenAIProvider } from "../llm/openai-provider.js";
import { Lifecycle } from "../ops/lifecycle.js";
import { Bulkhead } from "../resilience/bulkhead.js";
import { CircuitBreaker } from "../resilience/circuit-breaker.js";
import { ResilientLLMClient, type Route } from "../resilience/resilient-client.js";
import { createGenerationQueue } from "../streaming/generation-worker.js";
import { createRunsRouter } from "../streaming/runs-router.js";

export const Config = z.object({
  REDIS_URL: z.url(),
  ANTHROPIC_API_KEY: z.string().min(1),
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-5.5"),
  LLM_MAX_CONCURRENCY: z.coerce.number().int().positive().default(50),
});
export type Config = z.infer<typeof Config>;

/** The only place that knows concrete classes. Everything else depends on interfaces. */
export function buildLLM(config: Config): ResilientLLMClient {
  const route = (provider: Route["provider"], timeoutMs: number): Route => ({
    provider,
    breaker: new CircuitBreaker(provider.name, { failureThreshold: 5, windowMs: 30_000, openMs: 30_000, halfOpenMaxCalls: 2 },
      (name, from, to) => console.warn(JSON.stringify({ event: "circuit_change", name, from, to }))),
    bulkhead: new Bulkhead(provider.name, config.LLM_MAX_CONCURRENCY, config.LLM_MAX_CONCURRENCY, 2_000),
    timeoutMs,
  });
  const routes = [route(new AnthropicProvider(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL), 20_000)];
  if (config.OPENAI_API_KEY) routes.push(route(new OpenAIProvider(config.OPENAI_API_KEY, config.OPENAI_MODEL), 20_000));
  return new ResilientLLMClient(routes, (e) => console.info(JSON.stringify({ event: "llm_attempt", ...e })));
}

export function buildApi(config: Config, requireAuth: (req: Request, res: Response, next: NextFunction) => void) {
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null }); // BullMQ requires null
  const queue = createGenerationQueue(redis);
  const lifecycle = new Lifecycle([{ name: "redis", check: async () => { await redis.ping(); } }]);

  const app = express();
  app.use(express.json({ limit: "64kb" }));
  app.use(lifecycle.router());                        // health checks: no auth
  app.use(requireAuth);                               // Part 6.17
  app.use("/api/runs/:runId/events", lifecycle.trackStreams);
  app.use(createRunsRouter(redis, queue));
  return { app, redis, queue, lifecycle };
}
```

**Line by line:**

- `Config` validates environment variables once at startup (as in Part 4.12) and gives typed defaults.
- `buildLLM` creates one **route** per provider: the Part 4 adapter plus its own circuit breaker,
  bulkhead and deadline (all explained in 15.10 and 15.11). The order of `routes` is the fallback
  order. The OpenAI route exists only if its key is configured.
- `buildApi` wires the HTTP side: health endpoints first (the load balancer calls them without
  credentials), then authentication, then the routes. The resumable runs router is built in 15.9.
- Nothing outside this file imports `AnthropicProvider` or `Redis` directly. Swapping a provider, or
  running everything in memory for tests, means changing only this file.

### Two processes, one codebase

The API and the workers are built from the same code but deployed as **separate processes**, so they
scale independently: API instances scale on open connections, workers scale on queue depth.

```ts
// src/server.ts — the API process (scale on open streams / CPU)
import type { NextFunction, Request, Response } from "express";
import { buildApi, Config } from "./composition.js";

const config = Config.parse(process.env);
// Stand-in: use Part 6.17's real requireAuth (session or JWT verification) here.
const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  const id = req.header("x-demo-user");
  if (!id) { res.status(401).json({ error: { code: "unauthenticated" } }); return; }
  req.user = { id };
  next();
};

const { app, redis, queue, lifecycle } = buildApi(config, requireAuth);
const server = app.listen(Number(process.env.PORT ?? 3000));
server.headersTimeout = 65_000; // above the load balancer's idle timeout
server.keepAliveTimeout = 61_000;

process.on("SIGTERM", async () => {
  const { endedStreams } = await lifecycle.shutdown(server, { lbDeregisterMs: 5_000, drainMs: 20_000 });
  await queue.close();
  redis.disconnect();
  console.info(JSON.stringify({ event: "shutdown", endedStreams }));
  process.exit(0);
});
```

```ts
// src/worker.ts — the worker process (scale on queue depth / provider concurrency)
import { Redis } from "ioredis";
import { buildLLM, Config } from "./composition.js";
import { startGenerationWorker } from "../streaming/generation-worker.js";

const config = Config.parse(process.env);
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
const worker = startGenerationWorker(redis, buildLLM(config), 20);

process.on("SIGTERM", async () => {
  await worker.close(); // stops taking new jobs and waits for running ones to finish
  redis.disconnect();
  process.exit(0);
});
```

**Key points:**

- **Keep-alive timeouts:** Node's default `keepAliveTimeout` is 5 seconds. Behind a load balancer whose
  idle timeout is longer (for example 60 seconds, the AWS Application Load Balancer default), Node may
  close a connection the balancer is about to reuse, which shows up as random 502 errors. Set Node's
  timeout **above** the balancer's, and `headersTimeout` above that.
- **SIGTERM** is what Kubernetes and most platforms send before stopping a container. The API drains
  streams (15.12); the worker finishes running jobs. Give the platform a termination grace period
  longer than these drains.

**Actual output** (the API process started against the test Redis with a dummy API key; no model call
is made until a worker picks up the job):

```text
$ curl -s localhost:3000/readyz
{"ok":true,"failed":[]}
$ curl -s -o /dev/null -w "%{http_code}\n" -X POST localhost:3000/api/runs
401
$ curl -s -X POST -H "x-demo-user: u_42" -H "content-type: application/json" -d '{"message":"Where is order 4412?"}' localhost:3000/api/runs
{"runId":"839160ba-25b5-4d68-8901-4af25c797c27","eventsUrl":"/api/runs/839160ba-25b5-4d68-8901-4af25c797c27/events"}
$ kill -TERM <pid>
{"event":"shutdown","endedStreams":0}
```

The process exits about 5 seconds after `SIGTERM`: that's `lbDeregisterMs`, the time the load balancer
gets to notice the failed readiness check before the server stops accepting connections.

**🎯 Senior insight:** when someone proposes "let's switch to provider X" or "let's add a cache", the
composition root tells you how big the change is. If the answer is "one file plus config", the
architecture is doing its job.

---

## 15.5 Prompt management in production

🟢 **Essential** · `[App engineering]`

Part 5.13 covered versioning prompts in code (`support@2026-11-20.3`) and Part 13 covered evaluating
them. In production you also need to **roll a new version out gradually** and **roll back instantly**,
without a deploy. Treat a prompt version like a feature flag.

**The lifecycle of a prompt change:**

```mermaid
flowchart LR
    E["Edit prompt<br/>(new version)"] --> EV["Offline evals<br/>(Part 13.9)"]
    EV -->|pass| C["Canary: 5–10%<br/>of users"]
    C --> M{"Online metrics OK?<br/>errors · feedback ·<br/>cost · latency"}
    M -->|yes| R["Ramp 25% → 50% → 100%"]
    M -->|no| K["Kill switch:<br/>back to stable"]
    R --> S["New stable"]
```

**How to read it:** offline evals catch most regressions; the canary catches what evals missed on real
traffic. Because each user is pinned to a bucket, a user sees one version consistently, and the canary
group's metrics can be compared with everyone else's.

### A prompt registry with gradual rollout

```ts
// src/prompts/registry.ts
import { createHash } from "node:crypto";

export interface PromptVersion {
  name: string;                 // e.g. "support"
  version: string;              // e.g. "support@2026-11-20.3" (Part 5.13 naming)
  model: string;
  system: string;
  maxOutputTokens: number;
}

/** Stored in the database or a config service, so changing it needs no deploy. */
export interface PromptRollout {
  name: string;
  stable: string;                                 // version most users get
  candidate?: { version: string; percent: number }; // gradual rollout of a new version
  killSwitch?: boolean;                           // true: everyone gets `stable`, immediately
}

export interface PromptStore {
  getRollout(name: string): Promise<PromptRollout>;
  getVersion(version: string): Promise<PromptVersion>;
}

/** 0–99, stable per user and prompt: the same user always lands in the same bucket. */
export function bucketOf(userId: string, promptName: string): number {
  const h = createHash("sha256").update(`${promptName}:${userId}`).digest();
  return h.readUInt32BE(0) % 100;
}

/**
 * Resolves which prompt version a request uses. Cached briefly so a database outage or a slow
 * config service doesn't add latency to every model call.
 */
export class PromptRegistry {
  private cache = new Map<string, { value: PromptRollout; expiresAt: number }>();

  constructor(private store: PromptStore, private ttlMs = 30_000, private now: () => number = Date.now) {}

  async resolve(name: string, userId: string): Promise<PromptVersion> {
    const rollout = await this.rollout(name);
    const c = rollout.candidate;
    const useCandidate = !rollout.killSwitch && c !== undefined && bucketOf(userId, name) < c.percent;
    return this.store.getVersion(useCandidate ? c.version : rollout.stable);
  }

  private async rollout(name: string): Promise<PromptRollout> {
    const hit = this.cache.get(name);
    if (hit && hit.expiresAt > this.now()) return hit.value;
    try {
      const value = await this.store.getRollout(name);
      this.cache.set(name, { value, expiresAt: this.now() + this.ttlMs });
      return value;
    } catch (err) {
      if (hit) return hit.value; // serve the last known config rather than failing the request
      throw err;
    }
  }
}
```

**Line by line:**

- A **version** bundles everything that changes behaviour together: the system prompt, the model and
  the output limit. Changing the model is a prompt change too, and goes through the same rollout.
- `bucketOf` hashes the prompt name plus the user ID and takes the result modulo 100. Including the
  prompt name means a user who is in the canary for one prompt isn't automatically in every canary.
- A user is in the candidate group when their bucket is **below** `percent`. Raising the percentage from
  10 to 50 keeps the first 10% in the group and adds more, so nobody flips back and forth while ramping.
- The rollout config is cached for 30 seconds. If the store is down, the last known config is served
  (**stale on error**), so a config outage doesn't take down the AI feature.
- Every response should record `version.version` with its logs, usage and user feedback (Part 14.12,
  Part 17), so you can compare the groups.

**Actual output** (from `registry.test.ts`, 10,000 simulated users):

```text
candidate share at 10%: 9.9%
u_42 sticky: true support@2026-11-20.3
after editing to 50%, before cache expiry: 9.9%
after cache expiry: 50.3%
kill switch: 0.0%
config store down, cached value served: support@2026-11-20.3
```

**What it shows:** the hash splits users almost exactly at the configured percentage, a user stays in
the same group, an edit takes effect within the cache TTL (30 seconds here), and the kill switch sends
everyone back to the stable version. The TTL is the trade-off: shorter means faster kill switches but
more reads from the store.

**Where to store prompts:**

```text
┌─────────────────────┬────────────────────┬─────────────────────────┐
│ Option              │ Pros               │ Cons                    │
╞═════════════════════╪════════════════════╪═════════════════════════╡
│ In the code         │ Reviewed in PRs,   │ Changing needs a deploy │
│ repository          │ versioned with     │                         │
│                     │ code, evals in CI  │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Repository +        │ Reviewed text,     │ Two places to look      │
│ rollout config in   │ instant ramp and   │                         │
│ the database (this  │ rollback           │                         │
│ section)            │                    │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ A prompt management │ Non-engineers can  │ Another dependency in   │
│ platform            │ edit; built-in     │ the request path (cache │
│                     │ versioning and     │ it), another data       │
│                     │ analytics          │ processor               │
└─────────────────────┴────────────────────┴─────────────────────────┘
```

**🎯 Senior insight:** prompts are **code that runs on someone else's computer with non-deterministic
results**. Give them the same safety net as a risky deploy: review, tests (evals), a canary, metrics and
a one-click rollback.

---

## 15.6 The retrieval service

🟢 **Essential** · `[App engineering]`

Part 8 built the RAG pipeline and Part 14.8 made retrieval permission-aware. Architecturally, the
question is **where retrieval lives** and how it's split between online and offline work.

**Two paths:**

- **Indexing path (offline, async):** load → extract → clean and scan → chunk → embed → upsert. It's
  slow, bursty and retryable, so it runs in **workers** triggered by uploads or change events (Part 12.9).
- **Query path (online, latency-critical):** rewrite query (optional) → embed → hybrid search with
  permission filter → rerank → build context. It runs in the request, usually in **under a second**.

```mermaid
flowchart LR
    subgraph Offline["Indexing path (workers)"]
        SRC["Sources: uploads,<br/>CMS, tickets, drives"] --> ING["Ingestion jobs<br/>extract · scan · chunk"]
        ING --> EMBW["Embed (batched)"] --> IDX[("Vector + keyword index<br/>with ACL metadata")]
    end
    subgraph Online["Query path (in request)"]
        QRY["Question + user scope"] --> RW["Rewrite (optional)"] --> EQ["Embed query"]
        EQ --> HS["Hybrid search<br/>+ permission filter"] --> RR["Rerank"] --> CTX["Context for the LLM"]
    end
    IDX --> HS
```

**How to read it:** the two paths share only the index and its schema. That separation lets you
re-index everything (a new embedding model, a new chunking strategy) in the background while queries
keep working, by building a new index and switching an alias when it's ready.

**Module or separate service?**

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Keep retrieval as a       │ Make it a separate service             │
│ module in your API        │                                        │
╞═══════════════════════════╪════════════════════════════════════════╡
│ One team, one product     │ Several products or teams share the    │
│                           │ same knowledge base                    │
├───────────────────────────┼────────────────────────────────────────┤
│ Same language and deploy  │ Different stack (e.g. a Python team    │
│ cadence                   │ owns ingestion and ranking)            │
├───────────────────────────┼────────────────────────────────────────┤
│ Latency matters most (no  │ Independent scaling (heavy reranking   │
│ extra hop)                │ on GPUs)                               │
├───────────────────────────┼────────────────────────────────────────┤
│ Simpler security (one     │ You can enforce ACLs at the service    │
│ codebase enforces ACLs)   │ boundary with the caller's identity    │
└───────────────────────────┴────────────────────────────────────────┘
```

Start as a module with a clean interface (`ScopedRetriever.search(scope, query)` from Part 14.8). Turn it
into a service only when one of the right-hand reasons appears; the interface stays the same.

**Latency budget for the query path** (typical targets for a chat answer):

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Step                            │ Target                           │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Query rewrite (small model,     │ 200–500 ms, or skip for simple   │
│ optional)                       │ queries                          │
├─────────────────────────────────┼──────────────────────────────────┤
│ Query embedding                 │ 50–150 ms                        │
├─────────────────────────────────┼──────────────────────────────────┤
│ Hybrid search with filters      │ 20–100 ms                        │
├─────────────────────────────────┼──────────────────────────────────┤
│ Rerank top 50                   │ 100–300 ms                       │
├─────────────────────────────────┼──────────────────────────────────┤
│ Total before the main model     │ Under 1 s                        │
│ starts                          │                                  │
└─────────────────────────────────┴──────────────────────────────────┘
```

**🎯 Senior insight:** most "the AI is slow" complaints in RAG products come from the steps **before**
the first token. Measure each step separately (Part 17) and cut the slowest first: skip rewriting for
short queries, cache query embeddings, rerank fewer candidates.

---

## 15.7 Cache layers

🟡 **Good to know** · `[App engineering]`

Part 12.11 implemented response caching with permission-aware keys, and Part 16 covers caching for cost
(semantic caching, provider prompt caching) in depth. Here is the architectural view: **which cache sits
where, and what it's allowed to hold**.

```text
┌────────────┬─────────────────────────┬────────────┬────────────────┐
│ Layer      │ What it caches          │ Typical    │ Invalidation   │
│            │                         │ store      │                │
╞════════════╪═════════════════════════╪════════════╪════════════════╡
│ Browser    │ Conversation list,      │ Memory,    │ On new         │
│            │ rendered messages       │ IndexedDB  │ message; on    │
│            │                         │            │ logout         │
├────────────┼─────────────────────────┼────────────┼────────────────┤
│ CDN        │ Static assets; public,  │ CDN        │ Deploy, TTL    │
│            │ non-personalized AI     │            │                │
│            │ content only            │            │                │
├────────────┼─────────────────────────┼────────────┼────────────────┤
│ Config     │ Prompt rollouts,        │ In-process │ TTL (seconds)  │
│            │ feature flags, model    │ + TTL      │                │
│            │ routing                 │ (15.5)     │                │
├────────────┼─────────────────────────┼────────────┼────────────────┤
│ Embeddings │ Vectors for repeated    │ Redis,     │ Key includes   │
│            │ texts and queries       │ database   │ model and      │
│            │                         │            │ version        │
├────────────┼─────────────────────────┼────────────┼────────────────┤
│ Retrieval  │ Top-k chunk IDs for a   │ Redis,     │ ACL or         │
│ results    │ query and scope         │ short TTL  │ document       │
│            │                         │            │ changes        │
├────────────┼─────────────────────────┼────────────┼────────────────┤
│ Response   │ Full answers for        │ Redis      │ Prompt         │
│ cache      │ identical requests      │ (Part      │ version,       │
│            │                         │ 12.11)     │ source data,   │
│            │                         │            │ TTL            │
├────────────┼─────────────────────────┼────────────┼────────────────┤
│ Semantic   │ Answers for similar     │ Vector     │ Prompt         │
│ cache      │ questions               │ store      │ version, TTL;  │
│            │                         │ (Part 16)  │ high-risk      │
├────────────┼─────────────────────────┼────────────┼────────────────┤
│ Provider   │ The provider's          │ Provider   │ Automatic;     │
│ prompt     │ processing of a         │ side       │ cheaper and    │
│ cache      │ repeated prompt prefix  │            │ faster input   │
└────────────┴─────────────────────────┴────────────┴────────────────┘
```

**Rules that prevent the classic cache bugs:**

1. **Every key includes everything that changes the answer:** prompt version, model, the user's or
   tenant's permission scope, and the inputs. A missing scope in the key leaks data between users
   (Part 14.8).
2. **Never cache in a process's memory what must be consistent across instances**, except short-TTL
   config where staleness is acceptable.
3. **Personalized AI responses never go into a shared CDN cache.**
4. **Provider prompt caching is free performance:** keep the stable part of the prompt (system prompt,
   tool definitions, long documents) at the start and unchanged, and put per-request content last
   (Part 16).

**🎯 Senior insight:** caching AI output is attractive because calls are slow and expensive, but the
hit rate is often low (every question is phrased differently) and the risk is high (wrong or someone
else's answer). Cache **inputs and intermediate results** (embeddings, retrieval, config) first; cache
**final answers** only for genuinely repeated, non-personal questions.

---

## 15.8 Queues, workers and background jobs

🟢 **Essential** · `[Library]` + `[App engineering]`

Part 6.20 introduced BullMQ for small background tasks (conversation titles). At scale, the queue
becomes the backbone of the system: it absorbs bursts, enforces provider concurrency, survives
restarts, and decouples "accept the work" from "do the work".

**When to run AI work in the request vs in a job:**

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ In the request (synchronous)     │ In a job (asynchronous)         │
╞══════════════════════════════════╪═════════════════════════════════╡
│ Short answers the user is        │ Long generations, agents,       │
│ waiting for, under ~30 s         │ multi-step pipelines            │
├──────────────────────────────────┼─────────────────────────────────┤
│ Classification or extraction     │ Document ingestion and          │
│ inside a form submit             │ re-indexing                     │
├──────────────────────────────────┼─────────────────────────────────┤
│ Autocomplete and inline          │ Batch work: summaries of 10,000 │
│ suggestions                      │ tickets                         │
├──────────────────────────────────┼─────────────────────────────────┤
│ The connection is reliable and   │ Results that must survive a     │
│ short                            │ closed tab or a deploy          │
└──────────────────────────────────┴─────────────────────────────────┘
```

**Patterns:**

- **Accept → enqueue → 202 → events.** The API validates, records the run, enqueues and returns
  `202 Accepted` with a run ID. The client follows progress through events (15.9) or polling.
- **Concurrency per worker = provider capacity.** Set worker concurrency so that the total across all
  workers stays within your provider rate limits. This turns a 429 storm into a short queue.
- **Separate queues by priority:** interactive generations must never wait behind a 10,000-document
  re-index. Use separate queues (and ideally separate worker pools).
- **Idempotency:** a job may run twice (a worker crashes after finishing but before acknowledging).
  Make writes idempotent with the run ID (upserts, unique keys). For streaming runs, 15.9 disables
  automatic retries instead, because a retry would append a second answer.
- **Dead-letter handling:** failed jobs stay in the failed set with their error, so you can inspect and
  replay them. Alert on failure rates, not on single failures.
- **Use the provider's batch API for big offline jobs** `[Provider API]`: Anthropic's Message Batches
  API (and OpenAI's Batch API) process large sets of requests asynchronously at a discount (50% at
  Anthropic). Results can arrive in any order, so key them by your own `custom_id`.

```mermaid
flowchart LR
    API["API: validate,<br/>record run, enqueue"] -->|202 + runId| C["Client"]
    API --> QI[("Queue: interactive")]
    API --> QB[("Queue: bulk")]
    QI --> WI["Workers (interactive)<br/>concurrency = provider share"]
    QB --> WB["Workers (bulk)<br/>or provider batch API"]
    WI --> EV[("Run events<br/>(15.9)")]
    WB --> DB[("Results in DB")]
    EV --> C
```

**How to read it:** the API never waits for the model. Interactive and bulk work have separate queues,
so a big import can't slow down chat. Interactive workers publish events the client streams; bulk
results go straight to the database.

**🎯 Senior insight:** a queue doesn't add capacity, it adds **patience**. If work arrives faster than
your provider limits allow for a long time, the queue only grows. Watch queue depth and wait time, and
have a plan (shed load, degrade to a smaller model, raise limits) before the queue becomes the outage.

---
## 15.9 Streaming architecture: resumable runs

🟢 **Essential** · `[Library]` + `[App engineering]`

**The problem with Part 6.14's direct streaming in production:** the answer is generated *inside the
HTTP request*. The stream lives in one process and one TCP connection, so:

```text
┌──────────────────┬─────────────────────┬───────────────────────────┐
│ Event            │ Direct streaming    │ Resumable runs (this      │
│                  │ (Part 6.14)         │ section)                  │
╞══════════════════╪═════════════════════╪═══════════════════════════╡
│ Phone switches   │ Answer lost; user   │ Browser reconnects and    │
│ from Wi-Fi to 4G │ must regenerate     │ continues where it        │
│                  │ (and you pay twice) │ stopped                   │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ You deploy       │ Every in-flight     │ Generation continues in   │
│ (instances       │ answer is cut off   │ workers; clients          │
│ restart)         │                     │ reconnect to new          │
│                  │                     │ instances                 │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ User opens the   │ Can't see the       │ Both tabs follow the same │
│ chat in a second │ answer in progress  │ run                       │
│ tab              │                     │                           │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Long agent run   │ Proxies and         │ Runs as long as needed;   │
│ (minutes)        │ timeouts kill it    │ client follows events     │
├──────────────────┼─────────────────────┼───────────────────────────┤
│ Load balancer    │ Different instance  │ Any instance can serve    │
│ routes the       │ knows nothing       │ any run                   │
│ reconnect        │                     │                           │
│ elsewhere        │                     │                           │
└──────────────────┴─────────────────────┴───────────────────────────┘
```

**The idea:** separate **producing** an answer from **delivering** it. A worker produces events into
a durable, ordered **event log** (a Redis Stream). Any API instance delivers them to the browser over
SSE, starting after the last event the browser has seen.

```mermaid
sequenceDiagram
    participant B as Browser (EventSource)
    participant A as API instance A
    participant W as Worker
    participant R as Redis Stream run:{id}:events
    participant C as API instance B
    B->>A: POST /api/runs
    A->>W: enqueue job (BullMQ)
    A-->>B: 202 { runId, eventsUrl }
    B->>A: GET eventsUrl (SSE)
    W->>R: XADD delta, delta, ...
    A->>R: XREAD BLOCK after 0
    A-->>B: id: 1764...-0 event: delta ...
    Note over B,A: Connection drops (network or deploy)
    W->>R: XADD continues while nobody is connected
    B->>C: GET eventsUrl, Last-Event-ID: 1764...-0
    C->>R: XREAD after 1764...-0
    C-->>B: remaining deltas, then done
```

**How to read it:** the worker never knows whether anyone is listening; it just appends events. Each
event's Redis ID becomes the SSE `id:` field. When the browser reconnects, the standard `EventSource`
sends that ID back as the `Last-Event-ID` header, and whichever instance receives the request reads the
log from that point. Nothing is lost and nothing is repeated.

### The event log

```ts
// src/streaming/run-events.ts
import type { Redis } from "ioredis";

export type RunEvent =
  | { type: "delta"; text: string }
  | { type: "done"; finishReason: string; usage: { inputTokens: number; outputTokens: number } }
  | { type: "error"; code: string; retryable: boolean };

export interface StoredEvent {
  id: string;        // Redis stream entry id, e.g. "1764312000000-0"; sent to the browser as the SSE id
  event: RunEvent;
}

const key = (runId: string) => `run:${runId}:events`;
const TTL_SECONDS = 3_600; // events are only needed while someone may reconnect

/**
 * The event log of one generation run, in a Redis Stream.
 * Producer (worker) and consumers (SSE connections on any API instance) never talk directly.
 */
export class RunEventLog {
  constructor(private redis: Redis) {}

  async append(runId: string, event: RunEvent): Promise<string> {
    const id = await this.redis.xadd(key(runId), "MAXLEN", "~", "10000", "*", "e", JSON.stringify(event));
    await this.redis.expire(key(runId), TTL_SECONDS);
    return id!;
  }

  /**
   * Read events after `afterId` ("0" = from the start), waiting up to blockMs for new ones.
   * XREAD BLOCK holds the connection, so pass a dedicated connection (see the SSE route).
   */
  static async read(conn: Redis, runId: string, afterId: string, blockMs: number): Promise<StoredEvent[]> {
    const res = await conn.xread("COUNT", 100, "BLOCK", blockMs, "STREAMS", key(runId), afterId);
    if (!res) return []; // timed out with nothing new
    const [, entries] = res[0];
    return entries.map(([id, fields]) => ({ id, event: JSON.parse(fields[1]) as RunEvent }));
  }
}
```

**Line by line:**

- A **Redis Stream** is an append-only log. `XADD … * …` appends an entry and Redis assigns an
  increasing ID (`<milliseconds>-<sequence>`). `MAXLEN ~ 10000` caps the length cheaply.
- `EXPIRE` deletes the log an hour after the last event; the final answer is saved to the conversation
  in the database (Part 6.15), so the log is only for delivery.
- `XREAD BLOCK 15000 STREAMS key afterId` returns entries **after** `afterId`, waiting up to 15 seconds
  if there are none yet. `COUNT 100` returns events in small batches when a client catches up.

### The worker produces events

```ts
// src/streaming/generation-worker.ts
import { Queue, Worker } from "bullmq";
import type { Redis } from "ioredis";
import type { LLMRequest, LLMStreamEvent } from "../llm/types.js";
import { RunEventLog } from "./run-events.js";

export interface GenerationJob {
  runId: string;
  userId: string;
  request: Omit<LLMRequest, "signal">; // must be JSON-serializable: no AbortSignal in a queue
}

export interface StreamingLLM {
  stream(req: LLMRequest): AsyncIterable<LLMStreamEvent>;
}

export const GENERATION_QUEUE = "generation";

export function createGenerationQueue(connection: Redis) {
  return new Queue<GenerationJob>(GENERATION_QUEUE, {
    connection,
    // No automatic retries: a retry would append a second answer to the same run.
    defaultJobOptions: { attempts: 1, removeOnComplete: 1_000, removeOnFail: 5_000 },
  });
}

/** Runs on the worker tier. Writes every event to the run's log; never talks to HTTP clients. */
export function startGenerationWorker(connection: Redis, llm: StreamingLLM, concurrency = 20) {
  const log = new RunEventLog(connection);
  return new Worker<GenerationJob>(
    GENERATION_QUEUE,
    async (job) => {
      const { runId, request } = job.data;
      const cancel = new AbortController();
      // Cancellation arrives through Redis, because the user's request may be on another API instance.
      const poll = setInterval(async () => {
        if (await connection.exists(`run:${runId}:cancel`)) cancel.abort();
      }, 500);
      try {
        for await (const e of llm.stream({ ...request, signal: cancel.signal })) {
          if (e.type === "text") await log.append(runId, { type: "delta", text: e.text });
          else await log.append(runId, { type: "done", finishReason: e.result.finishReason, usage: e.result.usage });
        }
      } catch (err) {
        const code = cancel.signal.aborted ? "cancelled" : "generation_failed";
        await log.append(runId, { type: "error", code, retryable: code !== "cancelled" });
        if (code !== "cancelled") throw err; // mark the job failed for monitoring
      } finally {
        clearInterval(poll);
      }
    },
    { connection, concurrency },
  );
}
```

**Key points:**

- `llm` is any object with a `stream()` method, so in production it's the `ResilientLLMClient` from 15.10
  (see `worker.ts` in 15.4): the worker gets timeouts, circuit breakers and pre-first-token fallback for
  free.
- `attempts: 1`: retrying a half-streamed answer would append a second answer to the same log. The user
  retries explicitly instead, which starts a new run.
- **Cancellation crosses instances:** the user's "Stop" button hits any API instance, which sets a Redis
  key; the worker polls it every 500 ms and aborts the provider call, which stops token billing
  (Part 6.19).
- A real worker also saves the final message to the conversation, records usage (Part 6.16) and runs
  output checks (Part 14.6). For a stricter design, buffer deltas and run `checkOutput` on each sentence
  before appending it (Part 14.15).

### Any API instance delivers events

```ts
// src/routes/runs.ts
import { randomUUID } from "node:crypto";
import type { Queue } from "bullmq";
import { Router, type Request, type Response } from "express";
import type { Redis } from "ioredis";
import type { GenerationJob } from "./generation-worker.js";
import { RunEventLog } from "./run-events.js";

const SSE_ID = /^\d+-\d+$/; // Redis stream ids; anything else from the client is ignored

export function createRunsRouter(redis: Redis, queue: Queue<GenerationJob>) {
  const router = Router();

  /** Start a generation. Returns at once; the answer is produced by the worker tier. */
  router.post("/api/runs", async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const runId = randomUUID();
    await redis.set(`run:${runId}:owner`, userId, "EX", 3_600);
    // In the real app the request is built by the chat service (history, prompt version, limits).
    const message = String(req.body?.message ?? "").slice(0, 8_000);
    await queue.add("generate", { runId, userId, request: { messages: [{ role: "user", content: message }], maxOutputTokens: 2_000 } }, { jobId: runId });
    res.status(202).json({ runId, eventsUrl: `/api/runs/${runId}/events` });
  });

  /** Stream a run's events. Reconnects resume after Last-Event-ID, on any API instance. */
  router.get("/api/runs/:runId/events", async (req: Request, res: Response) => {
    const { runId } = req.params as { runId: string };
    if ((await redis.get(`run:${runId}:owner`)) !== req.user!.id) {
      res.status(404).json({ error: { code: "not_found" } }); // same answer for "missing" and "not yours"
      return;
    }
    const lastId = req.header("last-event-id");
    let cursor = lastId && SSE_ID.test(lastId) ? lastId : "0";

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const conn = redis.duplicate(); // XREAD BLOCK needs its own connection
    let open = true;
    res.on("close", () => {
      open = false;
      conn.disconnect(); // also interrupts a pending XREAD BLOCK
    });

    try {
      while (open) {
        const events = await RunEventLog.read(conn, runId, cursor, 15_000);
        if (events.length === 0) {
          res.write(": ping\n\n"); // heartbeat while the model is thinking (Part 6.14)
          continue;
        }
        for (const { id, event } of events) {
          res.write(`id: ${id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
          cursor = id;
          if (event.type === "done" || event.type === "error") open = false;
        }
      }
    } catch (err) {
      if (open) throw err; // a read error while the client is still connected is a real error
    } finally {
      conn.disconnect();
      if (!res.writableEnded) res.end();
    }
  });

  /** Cancel works from any instance: the worker polls this key. */
  router.post("/api/runs/:runId/cancel", async (req: Request, res: Response) => {
    const { runId } = req.params as { runId: string };
    if ((await redis.get(`run:${runId}:owner`)) !== req.user!.id) {
      res.status(404).json({ error: { code: "not_found" } });
      return;
    }
    await redis.set(`run:${runId}:cancel`, "1", "EX", 600);
    res.status(202).json({ ok: true });
  });

  return router;
}
```

**Line by line:**

- **POST** records the owner, enqueues the job with `jobId: runId` (so a duplicate POST with the same ID
  can't create two jobs), and returns `202 Accepted` immediately.
- **GET** checks ownership first and answers `404` for both "doesn't exist" and "not yours", so run IDs
  can't be probed. It validates `Last-Event-ID` against the Redis ID format; anything else starts from
  the beginning.
- Each SSE event carries `id: <redis id>`. That single line is what makes reconnects work: the browser
  remembers the last `id` it received.
- `redis.duplicate()` opens a **dedicated connection**, because `XREAD BLOCK` blocks the connection it
  runs on. Closing it on `close` also interrupts a pending blocking read.
- When no event arrives within 15 seconds, the route sends a `: ping` comment: a heartbeat that keeps
  proxies from closing an idle connection while the model is thinking.

**Actual output** (from `runs.test.ts`: real Redis, a real BullMQ worker, two API instances, and a fake
model that writes one word every 80 ms):

```text
POST /api/runs -> {"runId":"f487ec99-376a-4336-a6ec-1c7259cfb869","eventsUrl":"/api/runs/f487ec99-376a-4336-a6ec-1c7259cfb869/events"}
instance A: 4 events, last id <ms>-0, then disconnected
instance B: resumed with 10 events, last type "done"
full text: "Your order 4412 left our warehouse this morning and should arrive on Monday."
another user -> 404
cancelled after 6 deltas; final event: {"type":"error","code":"cancelled","retryable":false}
```

**What it shows:** the client read four words from instance A and disconnected. Generation continued for
half a second with nobody connected. The client then resumed on **instance B** with `Last-Event-ID`,
received exactly the remaining ten events (nine words plus `done`), and the text is complete with no
duplicate IDs. Another user gets `404`, and a cancel sent to a *different* instance stopped the worker.

### The browser side

The browser's built-in `EventSource` already implements reconnection: it remembers the last `id:`,
waits a few seconds after a drop, reconnects, and sends `Last-Event-ID`. It only supports `GET`, which is
why the run is started with a `POST` and followed with a separate `GET`.

```ts
// client/src/hooks/useRun.ts
import { useEffect, useState } from "react";

type RunStatus = "idle" | "streaming" | "done" | "failed";

/**
 * Follows a run's events with the browser's EventSource. If the connection drops (network change,
 * a deploy ending the stream), EventSource reconnects by itself and sends Last-Event-ID, and the
 * server resumes right after the last event this tab received.
 */
export function useRun(eventsUrl: string | null) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<RunStatus>("idle");

  useEffect(() => {
    if (!eventsUrl) return;
    setText("");
    setStatus("streaming");
    const es = new EventSource(eventsUrl, { withCredentials: true }); // sends the session cookie

    es.addEventListener("delta", (e) => setText((t) => t + JSON.parse(e.data).text));
    es.addEventListener("done", () => {
      setStatus("done");
      es.close(); // otherwise EventSource would reconnect after the server ends the stream
    });
    es.addEventListener("error", (e) => {
      // Two different things arrive as "error": our server's `event: error` (a MessageEvent with data)
      // and a network drop (a plain Event). Only the first is final; on the second, EventSource retries.
      if (e instanceof MessageEvent) {
        setStatus("failed");
        es.close();
      }
    });
    return () => es.close(); // unmount or new run: stop listening (the run itself keeps going)
  }, [eventsUrl]);

  return { text, status };
}
```

**Key points:**

- Call `es.close()` after `done`. When the server ends the response, `EventSource` treats it as a drop
  and reconnects, which is exactly what you want mid-run and exactly what you don't want after the end.
- **The `error` name collision:** `EventSource` fires `error` for network problems too. Our server's
  `event: error` arrives as a `MessageEvent` with `data`; a network drop arrives as a plain `Event`.
  Checking `instanceof MessageEvent` tells them apart.
- `EventSource` can't set custom headers, so authentication uses the session cookie
  (`withCredentials: true` for a cross-origin API). If you use bearer tokens, use a fetch-based SSE
  reader (Part 6.3) and send `Last-Event-ID` yourself on reconnect.

**Checking reconnects with a real `EventSource`:** Node 22 ships the same spec-compliant
`EventSource` behind a flag (`--experimental-eventsource`). A script started a run, then made the
server end the stream mid-answer, as a deploy would:

```text
GET events, Last-Event-ID: (none)
-- server ends 1 stream (simulated deploy) after "Refunds are processed within"
GET events, Last-Event-ID: <ms>-0
final text: "Refunds are processed within five business days of approval." | 9 deltas, 9 unique ids
```

**What it shows:** no client code handled the reconnect. `EventSource` reconnected on its own, sent the
last ID, and the server continued from there.

### Trade-offs and scaling notes

```text
┌──────────────┬─────────────────────────────────────────────────────┐
│ Concern      │ Note                                                │
╞══════════════╪═════════════════════════════════════════════════════╡
│ Extra        │ One Redis write and read per event: typically a     │
│ latency      │ millisecond or two, far below token intervals       │
├──────────────┼─────────────────────────────────────────────────────┤
│ Redis load   │ One entry per delta; for very high volume, batch    │
│              │ deltas (e.g. every 50 ms) into one event            │
├──────────────┼─────────────────────────────────────────────────────┤
│ Connections  │ One blocking Redis connection per open SSE stream;  │
│              │ at tens of thousands of streams, use one reader per │
│              │ instance that multiplexes many runs, or pub/sub     │
│              │ fan-out plus the stream for catch-up                │
├──────────────┼─────────────────────────────────────────────────────┤
│ Redis        │ The log is now on the critical path: use a highly   │
│ availability │ available Redis (replicas, managed service)         │
├──────────────┼─────────────────────────────────────────────────────┤
│ Simplicity   │ More moving parts than Part 6.14; for an internal   │
│              │ tool with short answers, direct streaming is fine   │
└──────────────┴─────────────────────────────────────────────────────┘
```

**🎯 Senior insight:** "the stream is the request" couples three things with different lifetimes: the
user's connection (seconds, unreliable), the server process (hours, replaced on every deploy) and the
generation (seconds to minutes, expensive). Giving the generation its own identity and log is what
makes deploys, reconnects and multi-tab work boring.

---

## 15.10 Retries, timeouts, circuit breakers and fallback

🟢 **Essential** · `[Provider API]` + `[App engineering]`

Part 4.19 and 4.20 added retries with backoff and a client that falls back to a second provider. Under
real production load, two more problems appear:

1. **Waiting on a dead provider.** During an outage, every request still tries the primary first and
   waits for its timeout before falling back. With a 20-second timeout, every user waits 20 seconds,
   and your servers hold thousands of open requests.
2. **Retry storms.** When a provider struggles, every layer retrying (browser, gateway, your client, the
   SDK) multiplies the load on it and makes recovery slower.

### The tools

```text
┌──────────────┬────────────────────────────────────┬────────────────┐
│ Tool         │ What it does                       │ Where          │
╞══════════════╪════════════════════════════════════╪════════════════╡
│ Deadline     │ Gives up on an attempt after a     │ Every remote   │
│ (timeout)    │ fixed time; for streams, time to   │ call           │
│              │ first token                        │                │
├──────────────┼────────────────────────────────────┼────────────────┤
│ Retry with   │ Repeats retryable failures,        │ One layer only │
│ backoff and  │ waiting longer each time           │ (Part 4.19)    │
│ jitter       │                                    │                │
├──────────────┼────────────────────────────────────┼────────────────┤
│ Circuit      │ After repeated failures, stops     │ Per provider   │
│ breaker      │ calling a provider for a while,    │ (or provider + │
│              │ then tests it                      │ model)         │
├──────────────┼────────────────────────────────────┼────────────────┤
│ Fallback     │ Uses another route when one fails  │ Ordered list   │
│              │ or its circuit is open             │ of routes      │
├──────────────┼────────────────────────────────────┼────────────────┤
│ Bulkhead     │ Caps concurrent calls per          │ Per provider   │
│              │ provider, so one slow dependency   │ (15.11)        │
│              │ can't use all capacity             │                │
└──────────────┴────────────────────────────────────┴────────────────┘
```

**Retry layering** `[Provider API]`: the Anthropic TypeScript SDK retries by default (`maxRetries: 2`)
on connection errors, 408, 409, 429 and 5xx responses, and its default timeout is 10 minutes. Part 4's
adapter keeps `maxRetries: 2`. The resilient client below sets its own **attempt deadline** with an
abort signal, which cancels the SDK's request and any SDK retries in progress, so the deadline bounds the
total time no matter how many retries happen underneath. Don't add another retry loop on top: choose
**one** layer that owns retries.

### Circuit breaker states

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: N health failures within the window
    Open --> HalfOpen: after openMs
    HalfOpen --> Closed: trial call succeeds
    HalfOpen --> Open: trial call fails
```

**How to read it:** **closed** is normal operation. Health failures (timeouts, 5xx, 429, network errors)
are counted within a rolling window; reaching the threshold **opens** the circuit, and calls skip this
provider instantly. After `openMs`, the circuit becomes **half-open** and lets a few trial calls
through. Success closes it; failure opens it again. Bad requests and refusals don't count, because they
say nothing about the provider's health.

```ts
// src/resilience/circuit-breaker.ts
export type BreakerState = "closed" | "open" | "half_open";

export interface BreakerOptions {
  failureThreshold: number;   // failures within the window that open the circuit
  windowMs: number;           // rolling window for counting failures
  openMs: number;             // how long to stay open before trying again
  halfOpenMaxCalls: number;   // trial requests allowed while half-open
  now?: () => number;         // injectable clock for tests
}

/**
 * A circuit breaker per provider (or per provider + model).
 * closed: requests flow; failures are counted.
 * open: requests are rejected immediately (no waiting on a provider that is down).
 * half_open: after openMs, a few trial requests test whether the provider recovered.
 */
export class CircuitBreaker {
  private failures: number[] = [];
  private openedAt = 0;
  private current: BreakerState = "closed";
  private trialsInFlight = 0;
  private readonly now: () => number;

  constructor(readonly name: string, private opts: BreakerOptions, private onChange?: (name: string, from: BreakerState, to: BreakerState) => void) {
    this.now = opts.now ?? Date.now;
  }

  get state(): BreakerState {
    if (this.current === "open" && this.now() - this.openedAt >= this.opts.openMs) this.transition("half_open");
    return this.current;
  }

  /** Ask before each call. Returns false if the call must not be attempted. */
  tryAcquire(): boolean {
    const s = this.state;
    if (s === "closed") return true;
    if (s === "half_open" && this.trialsInFlight < this.opts.halfOpenMaxCalls) {
      this.trialsInFlight++;
      return true;
    }
    return false;
  }

  onSuccess() {
    if (this.current === "half_open") {
      this.trialsInFlight = Math.max(0, this.trialsInFlight - 1);
      this.failures = [];
      this.transition("closed");
    }
  }

  /** Report only failures that say something about provider health (timeouts, 5xx, 429, network). */
  onFailure() {
    const t = this.now();
    if (this.current === "half_open") {
      this.trialsInFlight = Math.max(0, this.trialsInFlight - 1);
      this.open(t);
      return;
    }
    this.failures = this.failures.filter((f) => t - f < this.opts.windowMs);
    this.failures.push(t);
    if (this.failures.length >= this.opts.failureThreshold) this.open(t);
  }

  /** A call that ended without telling us anything (e.g. the user cancelled). Frees a trial slot. */
  onNeutral() {
    if (this.current === "half_open") this.trialsInFlight = Math.max(0, this.trialsInFlight - 1);
  }

  private open(t: number) {
    this.openedAt = t;
    this.failures = [];
    this.transition("open");
  }

  private transition(to: BreakerState) {
    if (to === this.current) return;
    const from = this.current;
    this.current = to;
    this.onChange?.(this.name, from, to);
  }
}
```

**Key points:**

- The state is computed lazily: the `state` getter moves *open* to *half-open* once `openMs` has
  passed, so no timers are needed.
- `trialsInFlight` limits half-open traffic to `halfOpenMaxCalls`, so a recovering provider isn't hit
  by the full load at once.
- `onNeutral` exists so that a cancelled or rejected call doesn't leave a trial slot occupied forever.
  Forgetting this is a classic breaker bug: the circuit stays half-open with no free slots.
- The injectable clock (`now`) makes the breaker testable without waiting real seconds.
- `onChange` is where you log and alert. A circuit opening is an incident signal (Part 17).

**Libraries** `[Library]`: `opossum` is a widely used Node circuit breaker, and resilience libraries
such as `cockatiel` combine breakers, retries, timeouts and bulkheads. They work well; the class above
is small enough to show every decision, and it understands which LLM errors are health failures.

### The resilient client

```ts
// src/resilience/resilient-client.ts
import { LLMError } from "../errors.js";
import type { LLMProvider, LLMRequest, LLMResult, LLMStreamEvent } from "../llm/types.js";
import { Bulkhead, OverloadedError } from "./bulkhead.js";
import { CircuitBreaker } from "./circuit-breaker.js";

export interface Route {
  provider: LLMProvider;
  breaker: CircuitBreaker;
  bulkhead: Bulkhead;
  timeoutMs: number;            // whole call (generate) or time to first token (stream)
}

export type AttemptLog = (e: { provider: string; outcome: string; ms: number }) => void;

/** Errors that say "this provider is unhealthy right now": open the breaker and try the next route. */
const isHealthFailure = (err: unknown) =>
  err instanceof LLMError && (err.kind === "timeout" || err.kind === "rate_limit" || (err.kind === "provider" && err.retryable));

/**
 * Replaces Part 4.21's LLMClient in production: same interface, plus
 * per-route circuit breakers, bulkheads, attempt timeouts, and stream fallback before the first token.
 */
export class ResilientLLMClient {
  constructor(private routes: Route[], private log: AttemptLog = () => {}) {
    if (routes.length === 0) throw new Error("at least one route is required");
  }

  async generate(req: LLMRequest): Promise<LLMResult> {
    let lastError: unknown = new LLMError("all providers unavailable", "provider", true);
    for (const route of this.routes) {
      if (!route.breaker.tryAcquire()) {
        this.log({ provider: route.provider.name, outcome: "skipped_open_circuit", ms: 0 });
        continue;
      }
      const started = Date.now();
      const attempt = this.attemptSignal(req.signal, route.timeoutMs);
      try {
        const result = await route.bulkhead.run(() => route.provider.generate({ ...req, signal: attempt.signal }));
        route.breaker.onSuccess();
        this.log({ provider: route.provider.name, outcome: "ok", ms: Date.now() - started });
        return result;
      } catch (raw) {
        const err = this.classify(raw, req.signal, attempt);
        this.log({ provider: route.provider.name, outcome: err instanceof LLMError ? err.kind : (err as Error).name, ms: Date.now() - started });
        lastError = err;
        if (err instanceof OverloadedError) { route.breaker.onNeutral(); continue; } // busy locally, not unhealthy
        if (isHealthFailure(err)) { route.breaker.onFailure(); continue; }
        route.breaker.onNeutral();
        throw err; // bad request, auth, refusal, user abort: another provider won't help
      } finally {
        attempt.dispose();
      }
    }
    throw lastError;
  }

  /**
   * Streams from the first healthy route. Falls back ONLY before the first text event:
   * once the user has seen part of an answer, switching models would produce a mixed answer.
   */
  async *stream(req: LLMRequest): AsyncIterable<LLMStreamEvent> {
    let lastError: unknown = new LLMError("all providers unavailable", "provider", true);
    for (const route of this.routes) {
      if (!route.breaker.tryAcquire()) continue;
      let releaseSlot: (() => void) | undefined;
      const attempt = this.attemptSignal(req.signal, route.timeoutMs); // time-to-first-token deadline
      let started = false;
      try {
        releaseSlot = await route.bulkhead.acquireSlot();
        for await (const event of route.provider.stream({ ...req, signal: attempt.signal })) {
          if (!started) {
            started = true;
            attempt.clearDeadline(); // first token arrived: the deadline no longer applies
          }
          yield event;
        }
        route.breaker.onSuccess();
        return;
      } catch (raw) {
        const err = this.classify(raw, req.signal, attempt);
        lastError = err;
        if (started) {
          if (isHealthFailure(err)) route.breaker.onFailure(); else route.breaker.onNeutral();
          throw err; // mid-stream failure: surface it; the UI offers "retry"
        }
        if (err instanceof OverloadedError) { route.breaker.onNeutral(); continue; }
        if (isHealthFailure(err)) { route.breaker.onFailure(); continue; }
        route.breaker.onNeutral();
        throw err;
      } finally {
        releaseSlot?.();
        attempt.dispose();
      }
    }
    throw lastError;
  }

  /** Combine the caller's signal (user cancelled) with our own deadline, and remember which fired. */
  private attemptSignal(userSignal: AbortSignal | undefined, timeoutMs: number) {
    const controller = new AbortController();
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const signal = userSignal ? AbortSignal.any([userSignal, controller.signal]) : controller.signal;
    const clear = () => { if (timer) clearTimeout(timer); timer = undefined; };
    return { signal, timedOut: () => timedOut, clearDeadline: clear, dispose: clear };
  }

  private classify(raw: unknown, userSignal: AbortSignal | undefined, attempt: { timedOut: () => boolean }) {
    if (userSignal?.aborted) return new LLMError("Request aborted", "aborted", false, raw);
    if (attempt.timedOut()) return new LLMError("Attempt deadline exceeded", "timeout", true, raw);
    return raw;
  }
}
```

**Line by line:**

- **Same interface as Part 4.21's `LLMClient`** (`generate` and `stream`), so feature code doesn't change
  when you switch to it. Routes are tried in order.
- **Skip open circuits** without waiting: that's the whole point during an outage.
- **`attemptSignal`** combines the user's cancel signal with our own deadline using `AbortSignal.any`,
  and remembers *which one* fired. Part 4's adapter maps any abort to `aborted` (not retryable);
  `classify` turns *our* deadline into a retryable `timeout`, so the client falls back, while a *user*
  cancel stops everything.
- **What counts as a health failure:** timeouts, rate limits and retryable provider errors open the
  breaker and move to the next route. A bad request, auth error or refusal is thrown immediately:
  another provider won't fix your request, and an auth error needs a human.
- **Bulkhead rejection** (15.11) moves to the next route without counting against the provider's health:
  *we* are busy, the provider isn't sick.
- **Streams fall back only before the first token.** The deadline in streaming mode is the time to first
  token; once text has arrived, `clearDeadline()` removes it (long answers are fine). A failure after
  that is surfaced to the caller, because stitching a second model's answer onto the first one's
  half-sentence would produce nonsense.

**Actual output** (from `resilience.test.ts`, with fake providers named after the real adapters;
`tick()` advances a fake clock):

```text
request 1: served by openai | attempts: anthropic:provider, openai:ok
request 2: served by openai | attempts: anthropic:provider, openai:ok
request 3: served by openai | attempts: anthropic:provider, openai:ok
request 4: served by openai | attempts: anthropic:skipped_open_circuit, openai:ok
request 5: served by openai | attempts: anthropic:skipped_open_circuit, openai:ok
request 6: served by anthropic | attempts: anthropic:ok
anthropic: closed -> open
anthropic: open -> half_open
anthropic: half_open -> closed
hang: served by openai after 200 ms | anthropic:timeout, openai:ok
bad request: anthropic:bad_request (no fallback)
fails before first token -> ok: "Your order ships tomorrow."
fails mid-stream          -> error after "Your order ": connection reset
```

**What it shows:**

- **Requests 1–3** each tried the failing primary first. After the third failure the circuit opened.
- **Requests 4–5** skipped the primary instantly (`skipped_open_circuit`), with no waiting.
- After 21 simulated seconds the circuit went half-open, **request 6** was the trial, it succeeded,
  and the circuit closed. The primary was called only 4 times in total.
- **A hanging provider** was abandoned at the 200 ms deadline. **A bad request** wasn't retried on the
  other provider.
- **Streams:** a failure before the first token fell back invisibly; a failure after two words was
  surfaced, not patched over.

### Fallback options

```text
┌──────────────────────────────┬─────────────────┬───────────────────┐
│ Fallback route               │ Good for        │ Watch out for     │
╞══════════════════════════════╪═════════════════╪═══════════════════╡
│ Same model on another        │ Provider-side   │ Model IDs and     │
│ platform (e.g. Claude via    │ incidents in    │ features differ   │
│ the Anthropic API, Amazon    │ one platform;   │ per platform;     │
│ Bedrock, Google Cloud Vertex │ same behaviour  │ separate quotas   │
│ AI or Microsoft Foundry)     │ and prompts     │ and contracts     │
├──────────────────────────────┼─────────────────┼───────────────────┤
│ Another provider's model     │ Full provider   │ Prompts tuned for │
│                              │ outages         │ one model; run    │
│                              │                 │ your evals on the │
│                              │                 │ fallback route    │
│                              │                 │ too (Part 13)     │
├──────────────────────────────┼─────────────────┼───────────────────┤
│ A smaller, faster model      │ Overload,       │ Lower quality;    │
│                              │ latency spikes, │ tell the user if  │
│                              │ budget pressure │ it matters        │
├──────────────────────────────┼─────────────────┼───────────────────┤
│ A cached or precomputed      │ FAQ-style       │ Staleness;        │
│ answer                       │ questions       │ permission scope  │
│                              │                 │ (15.7)            │
├──────────────────────────────┼─────────────────┼───────────────────┤
│ A non-AI path                │ Everything else │ "Search the help  │
│                              │ is down         │ center" or        │
│                              │                 │ "contact support" │
│                              │                 │ instead of an     │
│                              │                 │ error page        │
└──────────────────────────────┴─────────────────┴───────────────────┘
```

**🎯 Senior insight:** fallback is a **product decision with a quality cost**. Decide per feature which
fallbacks are acceptable, run the eval suite on every fallback route, and record which route served each
answer (`result.provider` and `result.model`) so a quality drop during an incident is explainable.

---

## 15.11 Rate limiting, bulkheads and load shedding

🟢 **Essential** · `[App engineering]`

Rate limits appear at several layers. Each protects something different:

```text
┌──────────────────────┬──────────────────────────────┬──────────────┐
│ Layer                │ Protects                     │ Section      │
╞══════════════════════╪══════════════════════════════╪══════════════╡
│ Edge (WAF, gateway)  │ Your API from floods and     │ 15.3         │
│                      │ bots, by IP                  │              │
├──────────────────────┼──────────────────────────────┼──────────────┤
│ Per user: rate,      │ Fairness between users; your │ Part 6.18,   │
│ spend, concurrency   │ bill                         │ Part 14.10   │
├──────────────────────┼──────────────────────────────┼──────────────┤
│ Per tenant           │ One customer using all your  │ Below        │
│                      │ provider capacity            │              │
├──────────────────────┼──────────────────────────────┼──────────────┤
│ Per provider:        │ Your servers from a slow or  │ Below        │
│ bulkhead             │ saturated dependency         │              │
├──────────────────────┼──────────────────────────────┼──────────────┤
│ Provider limits      │ The provider's capacity; you │ Part 4.11    │
│                      │ see them as 429s             │              │
└──────────────────────┴──────────────────────────────┴──────────────┘
```

`[Provider API]` Providers limit **requests per minute** and **tokens per minute** (Anthropic counts
input and output tokens separately) per organization, often per model, and raise limits with usage
tiers. A `429` response includes a `retry-after` header; respect it rather than retrying immediately.
Rate-limit response headers tell you how much capacity remains, which lets you slow down *before* you
hit the limit.

### Bulkheads: limit how much of your capacity one dependency can hold

The term comes from ships: watertight compartments keep one leak from sinking the whole ship. Without
a bulkhead, a provider that suddenly takes 60 seconds per call ties up every connection and every
worker slot, and even unrelated endpoints stop responding.

```ts
// src/resilience/bulkhead.ts
export class OverloadedError extends Error {
  constructor(readonly bulkhead: string, readonly retryAfterSeconds: number) {
    super(`${bulkhead} is overloaded`);
    this.name = "OverloadedError";
  }
}

/**
 * Limits concurrent calls to one dependency, with a small bounded queue.
 * When the queue is full or a waiter times out, it rejects fast ("load shedding") instead of
 * letting requests pile up until everything times out.
 */
export class Bulkhead {
  private active = 0;
  private queue: { resolve: () => void; timer: NodeJS.Timeout }[] = [];

  constructor(readonly name: string, private maxConcurrent: number, private maxQueue: number, private queueTimeoutMs: number) {}

  get stats() {
    return { active: this.active, queued: this.queue.length };
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  /** For streams: hold the slot until the caller calls the returned release function. */
  async acquireSlot(): Promise<() => void> {
    await this.acquire();
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.release();
      }
    };
  }

  private acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active++;
      return Promise.resolve();
    }
    if (this.queue.length >= this.maxQueue) return Promise.reject(new OverloadedError(this.name, 2));
    return new Promise((resolve, reject) => {
      const entry = {
        resolve: () => {
          clearTimeout(entry.timer);
          this.active++;
          resolve();
        },
        timer: setTimeout(() => {
          this.queue = this.queue.filter((e) => e !== entry);
          reject(new OverloadedError(this.name, 5));
        }, this.queueTimeoutMs),
      };
      this.queue.push(entry);
    });
  }

  private release() {
    this.active--;
    this.queue.shift()?.resolve();
  }
}
```

**Key points:**

- `maxConcurrent` calls run; up to `maxQueue` more wait, each for at most `queueTimeoutMs`. Anything
  beyond that is rejected **immediately** with `OverloadedError`. That's **load shedding**: when you
  can't serve everyone, failing some requests fast is better than serving everyone slowly and then
  timing out.
- `acquireSlot` holds a slot for the whole duration of a stream, released exactly once (the same
  idempotent-release lesson as Part 14.10's concurrency gate).
- `stats` belongs on a dashboard: a queue that's often non-empty means you need more provider capacity
  or fewer concurrent features.
- **Per-tenant fairness:** in a multi-tenant product, put a second, smaller limit per tenant in front of
  the provider bulkhead (for example, one tenant may use at most 30% of the slots), so one customer's
  batch import can't starve everyone else's chat.

**Actual output** (from `resilience.test.ts`: 2 slots, a queue of 2, 6 simultaneous calls):

```text
ran, ran, ran, ran, OverloadedError, OverloadedError
```

Two ran at once, two waited and ran next, and two were rejected instantly.

### Turning overload into a useful response

```ts
// src/middleware/overload-handler.ts
import type { NextFunction, Request, Response } from "express";
import { LLMError } from "../errors.js";
import { OverloadedError } from "../resilience/bulkhead.js";

/**
 * Register before Part 6.21's central error handler. Turns "we're full" and "every provider is
 * unavailable" into fast, honest 503s that clients can back off from, instead of slow timeouts.
 */
export function overloadHandler(err: unknown, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  if (err instanceof OverloadedError) {
    res.setHeader("Retry-After", String(err.retryAfterSeconds));
    res.status(503).json({ error: { code: "overloaded", message: "The assistant is busy. Please try again in a few seconds.", retryable: true } });
    return;
  }
  if (err instanceof LLMError && err.retryable) {
    res.setHeader("Retry-After", "10");
    res.status(503).json({ error: { code: "ai_unavailable", message: "The assistant is temporarily unavailable. The rest of the app still works.", retryable: true } });
    return;
  }
  next(err);
}
```

**Actual output** (from `overload.test.ts`: a bulkhead with one slot and no queue, two simultaneous
requests, and a route whose providers are all down):

```text
200 - {"ok":true}
503 2 {"error":{"code":"overloaded","message":"The assistant is busy. Please try again in a few seconds.","retryable":true}}
503 10 {"error":{"code":"ai_unavailable","message":"The assistant is temporarily unavailable. The rest of the app still works.","retryable":true}}
```

The second column is the `Retry-After` header. The React client (Part 6.5) shows the message and retries
after that many seconds, with jitter, instead of hammering the server.

**🎯 Senior insight:** the most dangerous moment for an AI system is when the provider gets **slow**,
not when it goes down. Down is fast: errors, breakers open, fallback works. Slow holds every resource
for its full timeout. Deadlines plus bulkheads are what turn "slow" back into "fast failure".

---

## 15.12 Horizontal scaling, capacity planning and high availability

🟢 **Essential** · `[App engineering]`

### Make instances replaceable

Horizontal scaling means running more copies of the API and worker processes behind a load balancer.
It only works if **any instance can serve any request**:

- No conversation, stream, rate-limit counter or cache that must be shared lives only in process memory
  (Redis and the database hold them; 15.9 moved streams out).
- No local files that other instances need (use object storage).
- Configuration comes from the environment or a config service, the same for every instance.
- Each instance can start and stop at any time (graceful shutdown, below).

### Capacity planning with Little's law

LLM requests are slow, so the number of **requests in progress at the same time** is what sizes your
API tier, and **tokens per minute** is what you check against provider limits. **Little's law** relates
them: *concurrent requests = arrival rate × time per request*.

```ts
// src/ops/capacity.ts
export interface Workload {
  peakRequestsPerMinute: number;
  avgInputTokens: number;          // system prompt + history + retrieved context + question
  avgOutputTokens: number;
  outputTokensPerSecond: number;   // measured streaming speed for your model
  timeToFirstTokenSeconds: number; // measured, includes retrieval and reasoning
  streamsPerInstance: number;      // what one API instance handles comfortably (load-test it)
  minInstances: number;            // for availability, never 1
}

/**
 * Little's law: concurrent requests = arrival rate × time each request takes.
 * LLM requests are slow, so concurrency (open streams) is what sizes your API tier,
 * and tokens per minute is what you must check against provider rate limits.
 */
export function capacityPlan(w: Workload) {
  const requestsPerSecond = w.peakRequestsPerMinute / 60;
  const secondsPerRequest = w.timeToFirstTokenSeconds + w.avgOutputTokens / w.outputTokensPerSecond;
  const concurrentStreams = Math.ceil(requestsPerSecond * secondsPerRequest);
  return {
    requestsPerSecond: Number(requestsPerSecond.toFixed(1)),
    secondsPerRequest: Number(secondsPerRequest.toFixed(1)),
    concurrentStreams,
    instances: Math.max(w.minInstances, Math.ceil(concurrentStreams / w.streamsPerInstance)),
    inputTokensPerMinute: w.peakRequestsPerMinute * w.avgInputTokens,
    outputTokensPerMinute: w.peakRequestsPerMinute * w.avgOutputTokens,
  };
}
```

**Actual output** (600 requests per minute at peak, 6,000 input and 450 output tokens per request,
60 output tokens per second, 1.5 s to the first token, 200 streams per instance, at least 3 instances):

```text
{"requestsPerSecond":10,"secondsPerRequest":9,"concurrentStreams":90,"instances":3,"inputTokensPerMinute":3600000,"outputTokensPerMinute":270000}
```

**Reading the plan:**

- Each request takes 1.5 + 450 / 60 = **9 seconds**, so at 10 requests per second about **90 streams**
  are open at any moment. A traditional API at the same request rate with 50 ms responses would have
  0.5 requests open. That's why LLM backends run out of connections and worker slots long before CPU.
- 90 streams fit on one instance, but `minInstances: 3` keeps the service up when an instance or an
  availability zone fails. **Minimums are for availability; maximums are for load.**
- **3.6 million input tokens per minute** is the clearest sign that input dominates. Compare the
  *uncached* part with your provider's rate limits: on Anthropic, cache reads don't count toward the
  input-tokens-per-minute limit (Part 16.11). Prompt caching and shorter context (Part 16) cut this
  number, and with it both cost and rate-limit pressure.
- Measure the inputs (time to first token, tokens per second) from your own traffic (Part 17); they
  vary by model, effort level and prompt length.

**Autoscaling signals:** scale the API tier on **open connections or streams per instance** (CPU is
usually low while streaming), and workers on **queue depth and wait time**. Provider limits cap how far
scaling helps: beyond them, more instances only produce more 429s.

### Health checks and graceful shutdown

```ts
// src/ops/lifecycle.ts
import type { Server } from "node:http";
import { Router, type NextFunction, type Request, type Response } from "express";

export interface Dependency {
  name: string;
  check: () => Promise<void>; // throws if unhealthy; must be fast (< 1 s)
}

/**
 * Health endpoints and graceful shutdown for an API instance that serves long-lived streams.
 * - /livez: the process is alive (restart it if this fails).
 * - /readyz: send traffic here? Checks OUR dependencies (DB, Redis), never the LLM provider:
 *   if the provider is down, every instance would fail readiness and the whole API would vanish.
 */
export class Lifecycle {
  private ready = true;
  private streams = new Set<Response>();

  constructor(private deps: Dependency[]) {}

  router() {
    const r = Router();
    r.get("/livez", (_req, res) => { res.json({ ok: true }); });
    r.get("/readyz", async (_req, res) => {
      if (!this.ready) { res.status(503).json({ ok: false, reason: "shutting_down" }); return; }
      const results = await Promise.allSettled(this.deps.map((d) => d.check()));
      const failed = this.deps.filter((_, i) => results[i].status === "rejected").map((d) => d.name);
      res.status(failed.length ? 503 : 200).json({ ok: failed.length === 0, failed });
    });
    return r;
  }

  /** Middleware for streaming routes: remembers open streams so shutdown can end them cleanly. */
  trackStreams = (_req: Request, res: Response, next: NextFunction) => {
    this.streams.add(res);
    res.on("close", () => this.streams.delete(res));
    next();
  };

  get openStreams() {
    return this.streams.size;
  }

  /**
   * On SIGTERM: fail readiness (the load balancer stops sending new requests), wait for in-flight
   * streams up to drainMs, then end the rest. With resumable runs (15.9) ending a stream is safe:
   * the browser reconnects with Last-Event-ID and another instance continues it.
   */
  async shutdown(server: Server, opts: { lbDeregisterMs: number; drainMs: number }) {
    this.ready = false;
    await new Promise((r) => setTimeout(r, opts.lbDeregisterMs)); // let the LB notice /readyz = 503
    const closed = new Promise<void>((resolve) => server.close(() => resolve())); // stop accepting connections
    const deadline = Date.now() + opts.drainMs;
    while (this.streams.size > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    const ended = this.streams.size;
    for (const res of this.streams) res.end(); // clients reconnect elsewhere
    server.closeIdleConnections();
    await closed;
    return { endedStreams: ended };
  }
}
```

**Key points:**

- **Liveness vs readiness:** a failing `/livez` makes the platform **restart** the instance; a failing
  `/readyz` only stops **new traffic** to it. Keep liveness trivial, or a slow database will cause a
  restart loop.
- **Never include the LLM provider in readiness.** If it were included, a provider outage would mark
  every instance unready, the load balancer would have nowhere to send traffic, and your whole app
  (including the non-AI parts) would go down. Expose provider health through circuit-breaker metrics
  instead.
- **Shutdown order:** fail readiness, wait for the load balancer to notice, stop accepting connections,
  drain streams up to a deadline, then end the rest. With resumable runs, ending a stream costs the user
  nothing: `EventSource` reconnects to another instance.

**Actual output** (from `ops.test.ts`):

```text
readyz: 200
readyz with Redis down: 503 {"ok":false,"failed":["redis"]}
open streams: 1
readyz during shutdown: 503
shutdown: {"endedStreams":1} | client saw end of stream: true
```

### High availability: what fails and what to do

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Failure       │ Mitigation                                         │
╞═══════════════╪════════════════════════════════════════════════════╡
│ One instance  │ Several instances across availability zones;       │
│ crashes       │ health checks; resumable streams                   │
├───────────────┼────────────────────────────────────────────────────┤
│ An            │ Instances, Redis replicas and database replicas in │
│ availability  │ at least two zones                                 │
│ zone fails    │                                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Deploy        │ Rolling deploys with graceful shutdown; resumable  │
│               │ streams                                            │
├───────────────┼────────────────────────────────────────────────────┤
│ Redis primary │ Managed Redis with automatic failover; clients     │
│ fails         │ reconnect (ioredis does)                           │
├───────────────┼────────────────────────────────────────────────────┤
│ Database      │ Managed database with failover; retry idempotent   │
│ primary fails │ writes                                             │
├───────────────┼────────────────────────────────────────────────────┤
│ LLM provider  │ Deadlines, circuit breakers, fallback routes,      │
│ slow or down  │ honest degraded UI (15.10)                         │
├───────────────┼────────────────────────────────────────────────────┤
│ Provider rate │ Queue + bulkhead; per-tenant fairness; higher      │
│ limits        │ tier; second platform or provider                  │
├───────────────┼────────────────────────────────────────────────────┤
│ A whole       │ Multi-region active-passive (or active-active)     │
│ region fails  │ with data replication; usually only for critical   │
│               │ products                                           │
└───────────────┴────────────────────────────────────────────────────┘
```

**Set an availability target per feature.** "The app is up" and "the AI assistant answers" are
different service level objectives (SLOs). The AI feature depends on a third party, so its SLO can't be
higher than the provider's availability unless you have a fallback route, and your status page and UI
should be able to say "AI features are degraded" while everything else works.

**🎯 Senior insight:** for LLM systems, the expensive resources are **concurrency and provider quota**,
not CPU. Plan with Little's law, autoscale on open streams and queue depth, and treat the provider rate
limit as the ceiling that no amount of horizontal scaling will raise.

---

## 15.13 Reference architecture: AI chat

🟢 **Essential** · `[App engineering]`

**Use case:** a customer-facing assistant in your web app that answers questions in a multi-turn
conversation, with history, streaming, feedback and usage limits (Parts 4–6, 12, 14).

```mermaid
flowchart LR
    U["React chat UI<br/>useRun · SafeMarkdown"] -->|"POST /api/chat/runs"| GW["Gateway / LB"]
    GW --> API["Chat API<br/>auth · validation · quotas"]
    API -->|"load history"| DB[("Conversations<br/>(MongoDB)")]
    API -->|"resolve prompt version"| PR["Prompt registry"]
    API -->|enqueue| Q[("Queue")]
    Q --> W["Generation worker"]
    W --> LLM["Resilient LLM client"]
    LLM --> P1["Primary model"]
    LLM -.-> P2["Fallback model"]
    W -->|"XADD events"| RS[("Redis run events")]
    W -->|"save answer + usage"| DB
    U -->|"GET events (SSE, Last-Event-ID)"| API
    API -->|XREAD| RS
    U -->|"thumbs up/down"| API
```

**How to read it:** the API does the cheap, trusted work (authentication, validation, quotas, loading
history, choosing the prompt version), then hands generation to a worker. The browser follows the run's
events from any API instance. The worker saves the final answer and token usage, so the conversation is
complete even if the browser closed.

```text
┌───────────┬──────────────────────────────────────┬─────────────────┐
│ Decision  │ Recommendation                       │ Why             │
╞═══════════╪══════════════════════════════════════╪═════════════════╡
│ Streaming │ Resumable runs (15.9); direct SSE    │ Survives        │
│           │ (Part 6.14) for internal tools       │ reconnects and  │
│           │                                      │ deploys         │
├───────────┼──────────────────────────────────────┼─────────────────┤
│ History   │ Server-side, trimmed or summarized   │ Cost and        │
│           │ to a token budget (Part 6.15, Part   │ context limits  │
│           │ 12.5)                                │                 │
├───────────┼──────────────────────────────────────┼─────────────────┤
│ Model     │ One strong default model, with       │ Simplicity;     │
│ choice    │ effort set per feature; fallback     │ resilience      │
│           │ route                                │                 │
├───────────┼──────────────────────────────────────┼─────────────────┤
│ Limits    │ Per-user rate, spend and concurrency │ Abuse and cost  │
│           │ (Part 14.10)                         │                 │
├───────────┼──────────────────────────────────────┼─────────────────┤
│ Safety    │ Input moderation, output checks,     │ Untrusted input │
│           │ safe rendering (Part 14)             │ and output      │
├───────────┼──────────────────────────────────────┼─────────────────┤
│ Feedback  │ Store with run ID, prompt version    │ Turns           │
│           │ and model (Part 13.15)               │ complaints into │
│           │                                      │ evals           │
├───────────┼──────────────────────────────────────┼─────────────────┤
│ Degraded  │ Clear "assistant unavailable"        │ Honest failure  │
│ mode      │ message; the rest of the app works   │                 │
└───────────┴──────────────────────────────────────┴─────────────────┘
```

---

## 15.14 Reference architecture: RAG document assistant

🟢 **Essential** · `[App engineering]`

**Use case:** employees ask questions about company documents (policies, contracts, wikis) and get
answers with citations, seeing only documents they're allowed to see (Parts 7, 8, 12, 14).

```mermaid
flowchart TB
    subgraph Ingest["Indexing (async)"]
        SRC["Uploads · Drive · Confluence · CMS"] -->|"change events"| IQ[("Ingestion queue")]
        IQ --> IW["Ingestion workers<br/>extract · clean · scan · chunk"]
        IW --> EB["Embedding (batched)"]
        IW --> OBJ[("Object storage:<br/>originals")]
        EB --> IDX[("Postgres + pgvector<br/>chunks · ACLs · RLS")]
    end
    subgraph Query["Answering (online)"]
        UI["React: question,<br/>answer + citations"] --> API["RAG API"]
        API --> RET["Scoped retriever<br/>hybrid search · rerank"]
        RET --> IDX
        API --> GEN["Generation run<br/>(15.9)"]
        GEN --> LLM["Resilient LLM client"]
        GEN -->|"answer + citations"| UI
    end
    ACL["Identity provider<br/>groups · permissions"] -.->|"sync"| IDX
    ACL -.-> API
```

**How to read it:** the two halves meet only at the index. Ingestion is event-driven and retryable;
ACLs are synchronized from the identity provider into chunk metadata, and every query is scoped to the
user's principals (Part 14.8), enforced in the database with row-level security (Part 12.8).

```text
┌─────────────┬────────────────────────────────────┬─────────────────┐
│ Decision    │ Recommendation                     │ Why             │
╞═════════════╪════════════════════════════════════╪═════════════════╡
│ Index       │ pgvector in your existing Postgres │ One database,   │
│             │ until scale demands a dedicated    │ transactions,   │
│             │ store (Part 7.19)                  │ RLS             │
├─────────────┼────────────────────────────────────┼─────────────────┤
│ Ingestion   │ Workers on a queue; idempotent     │ Bursty,         │
│             │ upserts keyed by document version  │ retryable,      │
│             │                                    │ re-indexable    │
├─────────────┼────────────────────────────────────┼─────────────────┤
│ Permissions │ Pre-filter in the query + re-check │ Retrieval must  │
│             │ (Part 14.8); sync ACL changes      │ not bypass      │
│             │ quickly                            │ sharing         │
├─────────────┼────────────────────────────────────┼─────────────────┤
│ Search      │ Hybrid (keyword + vector) with     │ Quality on      │
│             │ reranking (Part 8.11, 8.12)        │ names, codes    │
│             │                                    │ and jargon      │
├─────────────┼────────────────────────────────────┼─────────────────┤
│ Answers     │ Citations to chunk IDs; "not       │ Trust and       │
│             │ found" allowed (Part 8.9)          │ verifiability   │
├─────────────┼────────────────────────────────────┼─────────────────┤
│ Re-indexing │ Build a new index version          │ New embedding   │
│             │ alongside; switch an alias         │ models without  │
│             │                                    │ downtime        │
├─────────────┼────────────────────────────────────┼─────────────────┤
│ Evals       │ Retrieval and generation measured  │ Know which half │
│             │ separately (Part 13.11)            │ regressed       │
└─────────────┴────────────────────────────────────┴─────────────────┘
```

---

## 15.15 Reference architecture: AI-powered search

🟡 **Good to know** · `[App engineering]`

**Use case:** a product search box (an online store, a knowledge base) that understands meaning
("waterproof shoes for hiking in the rain"), with an optional AI summary above the results.

**The key constraint is latency.** Users expect results in a few hundred milliseconds. A full LLM
generation takes seconds, so the LLM must **not** be on the critical path of the results.

```mermaid
flowchart LR
    Q["Search box"] --> API["Search API"]
    API --> QC{"Query cache"}
    QC -->|miss| EMB["Embed query<br/>(~50–150 ms)"]
    EMB --> HS["Hybrid search + filters<br/>(facets, stock, permissions)"]
    QC -->|hit| HS
    HS --> RES["Results in &lt; 300 ms"]
    RES --> UI["Results page"]
    API -.->|"in parallel, optional"| SUM["AI summary run<br/>(streamed, cached per query)"]
    SUM -.-> UI
    OFF["Offline: enrich catalog<br/>with LLM (tags, descriptions)"] --> IDX[("Search index")]
    HS --> IDX
```

**How to read it:** the results path uses only fast steps: a cached or fresh query embedding and a
hybrid index query. The LLM helps in two places that don't block results: **offline**, enriching the
catalog (generated tags, normalized attributes, better descriptions) through batch jobs, and
**optionally online**, streaming a summary that appears after the results.

```text
┌───────────────┬──────────────────────────────────┬─────────────────┐
│ Decision      │ Recommendation                   │ Why             │
╞═══════════════╪══════════════════════════════════╪═════════════════╡
│ Ranking       │ Hybrid keyword + vector;         │ Exact matches   │
│               │ business signals (stock,         │ still matter    │
│               │ popularity) in the ranker        │                 │
├───────────────┼──────────────────────────────────┼─────────────────┤
│ Query         │ Rules and a small fast model for │ Keep latency    │
│ understanding │ filters ("under $100"), cached   │ low             │
│               │ per query                        │                 │
├───────────────┼──────────────────────────────────┼─────────────────┤
│ LLM use       │ Offline enrichment via batch     │ Quality without │
│               │ APIs; optional streamed summary  │ latency         │
├───────────────┼──────────────────────────────────┼─────────────────┤
│ Caching       │ Popular queries' embeddings and  │ Search traffic  │
│               │ summaries                        │ is highly       │
│               │                                  │ repetitive      │
├───────────────┼──────────────────────────────────┼─────────────────┤
│ Fallback      │ Keyword search alone if          │ Search must     │
│               │ embeddings fail                  │ never be down   │
├───────────────┼──────────────────────────────────┼─────────────────┤
│ Evaluation    │ Click-through, zero-result rate, │ Search has      │
│               │ NDCG on judged queries           │ mature metrics  │
└───────────────┴──────────────────────────────────┴─────────────────┘
```

**🎯 Senior insight:** in search, the best use of an LLM is often **before** the query arrives: improving
the data you search over. That moves cost offline, removes latency from the request, and makes even
plain keyword search better.

---

## 15.16 Reference architecture: agent with tools

🟢 **Essential** · `[App engineering]`

**Use case:** a support agent that looks up orders, checks policies, drafts replies and (with
approval) issues refunds, running for seconds to minutes (Parts 9, 10, 14).

```mermaid
flowchart TB
    UI["React: task, live steps,<br/>approval cards"] -->|"start / approve / cancel"| API["Agent API"]
    API --> Q[("Agent run queue")]
    Q --> AW["Agent worker<br/>loop · limits · budgets"]
    AW --> LLM["Resilient LLM client"]
    AW --> EXE["Tool executor<br/>validation · policy (14.7)"]
    EXE --> T1["Internal APIs<br/>(user's own credentials)"]
    EXE --> MCP["MCP servers<br/>(allowlisted, Part 10)"]
    EXE --> SBX["Sandbox for code"]
    AW -->|"checkpoint after each step"| ST[("Run state<br/>(Postgres)")]
    AW -->|"step events"| RS[("Run events (15.9)")]
    RS --> UI
    EXE -->|"needs approval"| AP["Pause: approval request"]
    AP --> UI
    UI -->|"approve"| API -->|"resume job"| Q
```

**How to read it:** an agent run is a **durable job**, not a request. After every step, the worker saves
a checkpoint (messages, tool results, counters). When a tool call needs approval, the run **pauses**:
the state is saved, the worker slot is freed, and an approval card appears in the UI. Approval enqueues a
**resume** job, which can run on any worker, hours later if needed. Step events stream to the UI through
the same resumable event log as chat.

```text
┌───────────────┬────────────────────────────────┬───────────────────┐
│ Decision      │ Recommendation                 │ Why               │
╞═══════════════╪════════════════════════════════╪═══════════════════╡
│ Execution     │ Queue + workers; checkpoint    │ Survives crashes, │
│               │ after each step                │ deploys, long     │
│               │ (LangGraph-style, Part 11.6)   │ approvals         │
├───────────────┼────────────────────────────────┼───────────────────┤
│ Limits        │ Iterations, tool calls,        │ Cost and loop     │
│               │ tokens, wall-clock time per    │ protection        │
│               │ run (Part 9.11)                │                   │
├───────────────┼────────────────────────────────┼───────────────────┤
│ Permissions   │ User-scoped credentials,       │ Contain prompt    │
│               │ effect classes, taint tracking │ injection         │
│               │ (Part 14.7)                    │                   │
├───────────────┼────────────────────────────────┼───────────────────┤
│ Approvals     │ Pause and resume, never block  │ Humans are slow   │
│               │ a worker waiting for a human   │                   │
├───────────────┼────────────────────────────────┼───────────────────┤
│ Tools         │ Narrow internal tools first;   │ Least             │
│               │ MCP for external systems (Part │ functionality     │
│               │ 10)                            │                   │
├───────────────┼────────────────────────────────┼───────────────────┤
│ Code          │ Isolated sandbox, no secrets,  │ Model-written     │
│ execution     │ no internal network            │ code is untrusted │
├───────────────┼────────────────────────────────┼───────────────────┤
│ Observability │ One trace per run with a span  │ Debugging         │
│               │ per step and tool call (Part   │ multi-step        │
│               │ 17)                            │ behaviour         │
├───────────────┼────────────────────────────────┼───────────────────┤
│ Simpler       │ A fixed workflow when the      │ Cheaper and more  │
│ alternative   │ steps are known (Part 9.19)    │ predictable       │
└───────────────┴────────────────────────────────┴───────────────────┘
```

`[Provider API]` **Managed agents:** some providers can host the agent loop and its tool sandbox for you
(Anthropic's Managed Agents, for example, in beta). You trade control and portability for not having to
run the loop, the sandbox and the session state yourself (Part 9.17).

---

## 15.17 Reference architecture: production GenAI backend

🟢 **Essential** · `[App engineering]`

This is the complete picture: every component from Parts 4–15 in one system, as a team of full stack
engineers would run it.

```mermaid
flowchart TB
    subgraph Client["Clients"]
        WEB["React web app"]
        MOB["Mobile app"]
    end
    subgraph Edge["Edge"]
        CDN["CDN"]
        WAF["WAF + API gateway<br/>TLS · IP limits · size limits"]
        LB["Load balancer<br/>(SSE-friendly)"]
    end
    subgraph APIT["API tier (stateless, ≥ 3 instances, multi-AZ)"]
        MW["Middleware: request ID · auth · validation ·<br/>rate / spend / concurrency limits · moderation"]
        SVC["Feature services: chat · RAG · search · agents"]
        AIL["AI layer: prompt registry · context builder ·<br/>scoped retriever · output checks"]
        RUNS["Runs router: start · events (SSE) · cancel"]
    end
    subgraph WT["Worker tier (autoscaled on queue depth)"]
        GW["Generation workers"]
        AGW["Agent workers"]
        IW["Ingestion workers"]
        BW["Batch jobs<br/>(provider batch APIs)"]
    end
    subgraph LLMT["LLM access"]
        RC["Resilient LLM client:<br/>deadlines · breakers · bulkheads · fallback"]
        AIG["AI gateway (optional)"]
    end
    subgraph Data["Data (managed, replicated)"]
        PG[("Postgres + pgvector:<br/>documents · chunks · RLS · runs")]
        MG[("MongoDB:<br/>conversations · messages · usage")]
        RD[("Redis: queues · run events ·<br/>limits · caches")]
        S3[("Object storage")]
        CFG[("Config: prompt rollouts ·<br/>feature flags")]
    end
    subgraph Prov["Providers"]
        P1["Primary LLM"]
        P2["Fallback LLM / platform"]
        AUX["Embeddings · moderation · rerank"]
    end
    subgraph Ops["Operations (Parts 13, 14, 17)"]
        OBS["Traces · metrics · logs<br/>(OpenTelemetry)"]
        EVAL["Evals in CI · red-team suite"]
        SEC["Secrets manager · KMS"]
    end
    WEB --> CDN
    WEB --> WAF
    MOB --> WAF
    WAF --> LB --> MW --> SVC --> AIL
    SVC --> RUNS
    RUNS --> RD
    SVC --> MG
    AIL --> PG
    AIL --> CFG
    SVC -->|enqueue| RD
    RD --> GW
    RD --> AGW
    RD --> IW
    GW --> RC
    AGW --> RC
    IW --> AUX
    BW --> P1
    RC --> AIG
    RC --> P1
    RC -.-> P2
    AIG -.-> P1
    IW --> PG
    IW --> S3
    GW --> MG
    AGW --> PG
    APIT -.-> OBS
    WT -.-> OBS
    SEC -.-> APIT
    SEC -.-> WT
```

**How to read it, following one chat message:**

1. The **React app** posts the message. The **WAF and gateway** apply IP limits and size limits; the
   **load balancer** picks any healthy API instance.
2. **Middleware** assigns a request ID, authenticates, validates, applies the user's rate, spend and
   concurrency limits, and moderates the input (Part 14).
3. The **chat service** checks ownership, loads history from MongoDB, and asks the **AI layer** for the
   prompt version (registry, from config) and the context (scoped retrieval from Postgres, if the
   feature uses documents).
4. The service records a run and **enqueues** it in Redis, returning `202` with the events URL. The
   browser opens the **SSE** stream through the runs router.
5. A **generation worker** picks up the job and calls the **resilient LLM client**, which applies the
   deadline, breaker and bulkhead, and falls back if the primary is unhealthy.
6. The worker appends **events** to the Redis stream; whichever API instance holds the browser's
   connection relays them. Output checks run on the text before it's appended.
7. On completion the worker saves the answer, usage and prompt version to MongoDB. Traces and metrics
   for every step go to **observability** (Part 17), where cost and quality dashboards and alerts live.

### Responsibilities by component

```text
┌───────────────┬─────────────┬───────────┬────────────────┬─────────┐
│ Component     │ Scales on   │ Stateful? │ Failure impact │ Covered │
│               │             │           │                │ in      │
╞═══════════════╪═════════════╪═══════════╪════════════════╪═════════╡
│ API instances │ Open        │ No        │ Reconnect to   │ 15.4,   │
│               │ streams,    │           │ another        │ 15.12   │
│               │ CPU         │           │ instance       │         │
├───────────────┼─────────────┼───────────┼────────────────┼─────────┤
│ Generation    │ Queue       │ No (state │ Job fails or   │ 15.8,   │
│ and agent     │ depth,      │ in DB and │ resumes from   │ 15.16   │
│ workers       │ provider    │ Redis)    │ checkpoint     │         │
│               │ quota       │           │                │         │
├───────────────┼─────────────┼───────────┼────────────────┼─────────┤
│ Ingestion     │ Ingestion   │ No        │ Indexing       │ 15.6,   │
│ workers       │ queue depth │           │ delayed,       │ Part 8  │
│               │             │           │ queries still  │         │
│               │             │           │ work           │         │
├───────────────┼─────────────┼───────────┼────────────────┼─────────┤
│ Redis         │ Memory,     │ Yes       │ Streams,       │ 15.9,   │
│               │ connections │           │ limits and     │ 15.11   │
│               │             │           │ queues         │         │
│               │             │           │ affected; use  │         │
│               │             │           │ HA             │         │
├───────────────┼─────────────┼───────────┼────────────────┼─────────┤
│ Postgres /    │ Storage,    │ Yes       │ Core outage;   │ Part 12 │
│ MongoDB       │ IOPS        │           │ use managed HA │         │
├───────────────┼─────────────┼───────────┼────────────────┼─────────┤
│ Resilient LLM │ (in         │ Breaker   │ Falls back or  │ 15.10   │
│ client        │ process)    │ state per │ degrades       │         │
│               │             │ instance  │                │         │
├───────────────┼─────────────┼───────────┼────────────────┼─────────┤
│ LLM providers │ Your        │ External  │ AI features    │ 15.10,  │
│               │ rate-limit  │           │ degraded, app  │ 15.12   │
│               │ tier        │           │ still works    │         │
├───────────────┼─────────────┼───────────┼────────────────┼─────────┤
│ Prompt        │ (cached)    │ Yes       │ Last known     │ 15.5    │
│ registry +    │             │ (small)   │ config served  │         │
│ config        │             │           │                │         │
├───────────────┼─────────────┼───────────┼────────────────┼─────────┤
│ Observability │ Data volume │ Yes       │ Blind but      │ Part 17 │
│               │             │           │ running; alert │         │
│               │             │           │ on it          │         │
└───────────────┴─────────────┴───────────┴────────────────┴─────────┘
```

### A sensible path from small to large

You don't need all of this on day one. A typical evolution:

```text
┌────────────┬───────────────────────────────────────────────────────┐
│ Stage      │ Architecture                                          │
╞════════════╪═══════════════════════════════════════════════════════╡
│ Prototype  │ One Express app, direct SSE (Part 6.14), one          │
│            │ provider, MongoDB                                     │
├────────────┼───────────────────────────────────────────────────────┤
│ First      │ Several API instances, Redis for limits, BullMQ for   │
│ production │ background jobs, the resilient client with one        │
│            │ fallback, prompt versions with a kill switch, evals   │
│            │ in CI                                                 │
├────────────┼───────────────────────────────────────────────────────┤
│ Growing    │ Resumable runs, separate worker tier, pgvector RAG    │
│            │ with RLS, per-tenant fairness, dashboards and alerts  │
├────────────┼───────────────────────────────────────────────────────┤
│ Large /    │ AI gateway for shared keys and budgets, retrieval as  │
│ multi-team │ a service, multi-region, dedicated vector store if    │
│            │ needed                                                │
└────────────┴───────────────────────────────────────────────────────┘
```

**🎯 Senior insight:** add a component only when you can name the failure or bottleneck it removes.
Each box in the big diagram exists because something went wrong without it. In a design interview or a
real design review, the strongest answer starts simple and explains which signal (latency, reconnect
complaints, 429s, cost, team count) would trigger each next step.

---

## Common mistakes

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Mistake                         │ Fix                              │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Treating the LLM like a fast    │ Design for slow, expensive,      │
│ internal service                │ rate-limited and sometimes down  │
│                                 │ (15.1)                           │
├─────────────────────────────────┼──────────────────────────────────┤
│ Generating answers inside the   │ Runs in workers with a resumable │
│ HTTP request for long or        │ event log (15.8, 15.9)           │
│ important work                  │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Retrying at every layer         │ One layer owns retries;          │
│                                 │ deadlines bound the total        │
│                                 │ (15.10)                          │
├─────────────────────────────────┼──────────────────────────────────┤
│ Falling back mid-stream to      │ Fall back only before the first  │
│ another model                   │ token; surface later failures    │
│                                 │ (15.10)                          │
├─────────────────────────────────┼──────────────────────────────────┤
│ Waiting on a dead provider for  │ Circuit breakers skip it         │
│ every request                   │ instantly (15.10)                │
├─────────────────────────────────┼──────────────────────────────────┤
│ No limit on concurrent provider │ Bulkheads and load shedding with │
│ calls                           │ 503 + Retry-After (15.11)        │
├─────────────────────────────────┼──────────────────────────────────┤
│ Including the LLM provider in   │ Readiness checks your own        │
│ readiness checks                │ dependencies only (15.12)        │
├─────────────────────────────────┼──────────────────────────────────┤
│ Sizing servers by CPU or        │ Little's law: size by concurrent │
│ requests per second             │ streams and tokens per minute    │
│                                 │ (15.12)                          │
├─────────────────────────────────┼──────────────────────────────────┤
│ Killing streams on every deploy │ Graceful shutdown plus resumable │
│                                 │ runs (15.9, 15.12)               │
├─────────────────────────────────┼──────────────────────────────────┤
│ Prompt and model changes        │ Versioned prompts, canary,       │
│ shipped to 100% at once         │ metrics, kill switch (15.5)      │
├─────────────────────────────────┼──────────────────────────────────┤
│ Putting the LLM on the critical │ Results first; LLM offline or    │
│ path of search results          │ streamed beside them (15.15)     │
├─────────────────────────────────┼──────────────────────────────────┤
│ Agents blocking a worker while  │ Checkpoint, pause and resume as  │
│ waiting for approval            │ a new job (15.16)                │
├─────────────────────────────────┼──────────────────────────────────┤
│ Building the "big diagram" on   │ Grow by stages, each justified   │
│ day one                         │ by a real signal (15.17)         │
└─────────────────────────────────┴──────────────────────────────────┘
```

---

## Summary

- A production GenAI system is mostly ordinary distributed-systems engineering around a dependency that
  is **slow, expensive, rate-limited, sometimes unavailable and non-deterministic**.
- **Layers:** client, edge, stateless API, AI layer, async workers, data, providers, plus cross-cutting
  observability and security. The backend owns everything that must be correct, secure or billed.
- **Gateways:** an API gateway protects your API; an optional AI gateway centralizes provider keys,
  routing and budgets for many services.
- A **composition root** wires concrete providers, stores and policies in one place; API and workers are
  separate processes from one codebase.
- **Prompt versions** roll out like feature flags: stable buckets, canary percentages, kill switch,
  cached config with stale-on-error.
- **Retrieval** splits into an async indexing path and a latency-critical query path; **caches** must key
  on everything that changes the answer, including permissions.
- **Queues** absorb bursts and enforce provider concurrency; separate interactive and bulk work; use
  provider batch APIs for big offline jobs.
- **Resumable runs** (worker → Redis Stream → SSE with `Last-Event-ID`) survive reconnects, deploys and
  multiple tabs.
- **Resilience:** deadlines on every call, one retry layer, circuit breakers per provider, fallback routes
  with evaluated quality, and streams that fall back only before the first token.
- **Bulkheads and load shedding** turn a slow provider into fast, honest 503s.
- **Scaling:** stateless instances, Little's law for capacity, autoscaling on streams and queue depth,
  readiness without the LLM, graceful shutdown, and per-feature availability targets.
- Five **reference architectures** (chat, RAG assistant, search, agent, full backend) show how the pieces
  combine, and how to grow into them in stages.

---

## Revision checklist

- [ ] I can list the properties of an LLM call that drive architecture, and the consequence of each.
- [ ] I can draw the layers of a GenAI system and say what each owns.
- [ ] I can split responsibilities between the React frontend and the Express backend.
- [ ] I can explain the difference between an API gateway and an AI gateway, and when to use each.
- [ ] I can write a composition root and explain why API and workers are separate processes.
- [ ] I can roll out a prompt version to 10% of users with stable buckets and a kill switch.
- [ ] I can describe the indexing and query paths of a retrieval service and their latency budgets.
- [ ] I can list cache layers and the key rule that prevents cross-user leaks.
- [ ] I can decide when AI work belongs in a request and when in a job.
- [ ] I can build resumable streaming with a Redis Stream, SSE ids and `Last-Event-ID`.
- [ ] I can explain the circuit breaker states and which errors should count as failures.
- [ ] I can explain why streams may fall back only before the first token.
- [ ] I can protect a service with a bulkhead and return 503 with Retry-After.
- [ ] I can estimate concurrent streams and tokens per minute with Little's law.
- [ ] I can implement liveness, readiness and graceful shutdown for a streaming API.
- [ ] I can draw the AI chat, RAG assistant, AI search, agent and full backend architectures.
- [ ] I can describe how an architecture should grow from prototype to large scale, and what triggers each step.

---

## Related files

- Previous: [14-GenAI-Security.md](14-GenAI-Security.md) (the security layers placed in this architecture)
- Next: [16-Cost-and-Performance-Optimization.md](16-Cost-and-Performance-Optimization.md): caching, model routing and token budgets in depth
- Provider adapters, retries, fallback: [04-LLM-API-Integration.md](04-LLM-API-Integration.md) (4.11, 4.19–4.21)
- Layers, SSE, background jobs: [06-FullStack-GenAI-Development.md](06-FullStack-GenAI-Development.md) (6.11, 6.14, 6.20, 6.22)
- RAG pipeline: [08-RAG.md](08-RAG.md) · Agents: [09-AI-Agents-and-Tool-Calling.md](09-AI-Agents-and-Tool-Calling.md) · MCP: [10-MCP.md](10-MCP.md)
- Frameworks and durable agent graphs: [11-GenAI-Frameworks.md](11-GenAI-Frameworks.md)
- Data stores, RLS, caching: [12-Database-and-AI-Data-Management.md](12-Database-and-AI-Data-Management.md)
- Evals in CI: [13-AI-Evaluation-and-Testing.md](13-AI-Evaluation-and-Testing.md)
- Monitoring these components: [17-Observability-and-Monitoring.md](17-Observability-and-Monitoring.md)
- Back to: [00-README.md](00-README.md)

**Sources (checked November 2026)**

- Anthropic docs: rate limits, errors and retries, Message Batches, streaming, platform availability (Amazon Bedrock, Google Cloud Vertex AI, Microsoft Foundry) — https://platform.claude.com/docs
- Anthropic TypeScript SDK (retries, timeouts, abort signals) — https://github.com/anthropics/anthropic-sdk-typescript
- OpenAI docs: rate limits, Batch API — https://developers.openai.com/api/docs
- HTML Living Standard, server-sent events (`EventSource`, `id`, `Last-Event-ID`, reconnection) — https://html.spec.whatwg.org/multipage/server-sent-events.html
- Redis Streams (`XADD`, `XREAD`) — https://redis.io/docs/latest/develop/data-types/streams/
- ioredis — https://github.com/redis/ioredis · BullMQ — https://docs.bullmq.io
- Node.js `http.Server` (`keepAliveTimeout`, `headersTimeout`, `closeIdleConnections`) — https://nodejs.org/api/http.html
- Kubernetes liveness, readiness and startup probes — https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/
- Martin Fowler, *CircuitBreaker* — https://martinfowler.com/bliki/CircuitBreaker.html
- Michael Nygard, *Release It!* (circuit breakers, bulkheads, timeouts, 2nd ed. 2018)
- Google SRE Book: handling overload, addressing cascading failures — https://sre.google/sre-book/table-of-contents/
- Little's law (J. D. C. Little, 1961) — any queueing theory reference
- opossum — https://nodeshift.dev/opossum/ · cockatiel — https://github.com/connor4312/cockatiel
- roadmap.sh AI Engineer — https://roadmap.sh/ai-engineer
