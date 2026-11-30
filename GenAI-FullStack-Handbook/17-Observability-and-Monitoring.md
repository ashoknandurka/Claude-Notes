# Part 17 — Observability and Production Monitoring

> **Goal of this Part:** see what your GenAI features are doing in production, and find out quickly why
> an answer was wrong, slow or expensive. You'll learn what GenAI adds to classic observability, how to
> log prompts and responses safely, which token, cost, latency, error, quality and retrieval metrics to
> collect, how distributed tracing with OpenTelemetry works across your API, retrieval, model calls and
> queue workers (including the spans the Anthropic SDK emits itself), which LLM observability tools exist,
> how to build dashboards and SLO-based alerts, and how to debug and run incidents for AI features.
>
> **Prerequisites:** [06](06-FullStack-GenAI-Development.md) (logging, usage events), [13](13-AI-Evaluation-and-Testing.md) (evals, golden datasets, judges),
> [14](14-GenAI-Security.md) (secure logging), [15](15-Production-Architecture-and-System-Design.md) (workers, prompt rollout), [16](16-Cost-and-Performance-Optimization.md) (cost, latency metrics).
> **Next:** [18-Senior-FullStack-GenAI-Interview-Reference.md](18-Senior-FullStack-GenAI-Interview-Reference.md)

**Labels:** `[Concept]` · `[Provider API]` · `[Library]` · `[App engineering]`.

> **Verified November 2026, and every code sample was executed.** The code type-checks with
> TypeScript 7.0 and runs on Node 22 with Vitest 5.1, the OpenTelemetry JS SDK 2.12 (API 1.9),
> pino 10.4 and `@anthropic-ai/sdk` 1.14, whose built-in OpenTelemetry tracing (beta) was exercised
> through a fake HTTP layer. The OpenTelemetry GenAI semantic conventions were checked in their new
> repository (`open-telemetry/semantic-conventions-genai`) on 2026-11-28; they are still marked
> **Development**, so names can change. All outputs shown are real.

---

## Table of contents

- [17.1 What GenAI observability adds](#171-what-genai-observability-adds)
- [17.2 Structured logs](#172-structured-logs)
- [17.3 Prompt and response logging, safely](#173-prompt-and-response-logging-safely)
- [17.4 Token and cost tracking](#174-token-and-cost-tracking)
- [17.5 Latency and error metrics](#175-latency-and-error-metrics)
- [17.6 Quality and retrieval metrics](#176-quality-and-retrieval-metrics)
- [17.7 Distributed tracing and OpenTelemetry](#177-distributed-tracing-and-opentelemetry)
- [17.8 LLM observability tools](#178-llm-observability-tools)
- [17.9 Dashboards, SLOs and alerts](#179-dashboards-slos-and-alerts)
- [17.10 Production debugging playbook](#1710-production-debugging-playbook)
- [17.11 Incident management for AI features](#1711-incident-management-for-ai-features)
- [Common mistakes](#common-mistakes) · [Summary](#summary) · [Revision checklist](#revision-checklist) · [Related files](#related-files)

---

## 17.1 What GenAI observability adds

🟢 **Essential** · `[Concept]`

**What it is:** **observability** is being able to answer new questions about a running system from the
data it emits, without shipping new code. Classic observability rests on three signals:

- **Logs:** timestamped records of events ("answer_sent", "tool_failed").
- **Metrics:** numbers aggregated over time (requests per second, p95 latency, error rate).
- **Traces:** the path of one request through every component, as a tree of timed **spans**.

**Why GenAI needs more:** a classic API either works or throws. An LLM feature can return `200 OK`,
quickly and cheaply, and still be **wrong**: a hallucinated policy, a refusal, an answer built on the
wrong document, a tool call that did nothing. So GenAI observability adds questions classic tools don't
ask:

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Classic question │ GenAI question it adds                          │
╞══════════════════╪═════════════════════════════════════════════════╡
│ Did the request  │ Was the answer good? Refused, truncated,        │
│ succeed?         │ unsupported by sources, disliked?               │
├──────────────────┼─────────────────────────────────────────────────┤
│ How long did it  │ Where did the time go: retrieval, prompt        │
│ take?            │ processing, thinking, generation, tools?        │
├──────────────────┼─────────────────────────────────────────────────┤
│ How much CPU or  │ How many tokens, how much money, how much       │
│ memory?          │ served from cache?                              │
├──────────────────┼─────────────────────────────────────────────────┤
│ Which code path  │ Which prompt version, model, effort, retrieved  │
│ ran?             │ chunks and tool calls?                          │
├──────────────────┼─────────────────────────────────────────────────┤
│ What changed in  │ Did the prompt, the model, the index or the     │
│ the deploy?      │ provider change?                                │
├──────────────────┼─────────────────────────────────────────────────┤
│ Which user hit   │ Can we replay this exact request in an eval,    │
│ the bug?         │ safely, without leaking their data?             │
└──────────────────┴─────────────────────────────────────────────────┘
```

```mermaid
flowchart LR
    REQ["One chat request"] --> T["Trace: API span → retrieval span →<br/>model span (tokens, model) → tool spans → worker span"]
    REQ --> M["Metrics: latency, tokens, cost,<br/>errors, refusals, cache share"]
    REQ --> L["Logs: events with trace_id,<br/>prompt version, outcome"]
    REQ --> Q["Quality signals: feedback, citations,<br/>escalations, judge scores"]
    T --> DBG["Debugging one request"]
    M --> DASH["Dashboards and alerts"]
    L --> DBG
    Q --> DASH
    Q --> EVAL["Golden dataset (Part 13)"]
```

**How to read it:** each request produces four kinds of data. Traces and logs answer "what happened to
**this** request?"; metrics and quality signals answer "how are **all** requests doing?". The shared
**trace ID** links them, and quality signals feed back into the eval suite.

**🎯 Senior insight:** design observability so that, for any answer a user complains about, you can
find in minutes: the prompt version, model and settings, the retrieved chunk IDs, the tool calls and
their results, the latency breakdown and the cost. If any of these takes a code change to find out,
the system isn't observable yet.

---

## 17.2 Structured logs

🟢 **Essential** · `[Library]` + `[App engineering]`

Part 6.21 set up **pino** with JSON logs, request IDs and redaction. For GenAI features, two additions
matter most.

**1. Every log line carries the trace ID.** Then a log line in your log tool links to the full trace,
and a trace links back to its logs.

```ts
// src/lib/logger.ts (extends Part 6.21's logger)
import { trace } from "@opentelemetry/api";
import { pino, type DestinationStream } from "pino";

/**
 * Every log line carries the active trace and span IDs, so you can jump from a log line to the
 * trace in your backend and back.
 */
export function createLogger(destination?: DestinationStream) {
  return pino(
    {
      level: process.env.LOG_LEVEL ?? "info",
      redact: { paths: ["req.headers.authorization", "req.headers.cookie", "*.apiKey", "*.password", "*.token"], censor: "[REDACTED]" },
      mixin() {
        const ctx = trace.getActiveSpan()?.spanContext();
        return ctx ? { trace_id: ctx.traceId, span_id: ctx.spanId } : {};
      },
    },
    destination,
  );
}
```

`mixin` runs for every log call and adds the IDs of the span that's active at that moment (17.7
explains spans and context). The `@opentelemetry/instrumentation-pino` package can do the same
automatically.

**2. Log events, not prose.** Use a stable event name and fields you can filter and count on:

```text
┌────────────────┬───────────────────────────────────────────────────┐
│ Event          │ Key fields                                        │
╞════════════════╪═══════════════════════════════════════════════════╡
│ `llm_call`     │ feature, prompt version, model, effort, stop      │
│                │ reason, tokens (all four), cost, duration, TTFT,  │
│                │ cache read share                                  │
├────────────────┼───────────────────────────────────────────────────┤
│ `retrieval`    │ k, result count, top and lowest score, chunk IDs, │
│                │ empty or not                                      │
├────────────────┼───────────────────────────────────────────────────┤
│ `tool_call`    │ tool name, decision (allowed, denied, needs       │
│                │ approval, Part 14.7), duration, ok or error code  │
├────────────────┼───────────────────────────────────────────────────┤
│ `output_check` │ findings (blocked link, canary, secret, Part      │
│                │ 14.6)                                             │
├────────────────┼───────────────────────────────────────────────────┤
│ `fallback`     │ from provider, to provider, reason (Part 15.10)   │
├────────────────┼───────────────────────────────────────────────────┤
│ `feedback`     │ rating, comment present, message ID, prompt       │
│                │ version                                           │
├────────────────┼───────────────────────────────────────────────────┤
│ `moderation`   │ categories, action taken (Part 14.11)             │
└────────────────┴───────────────────────────────────────────────────┘
```

**Levels:** `info` for one summary event per model call, `warn` for degraded paths (fallback used,
retrieval empty, output check removed something), `error` for failures that need a person. Don't log
every streamed token.

**🎯 Senior insight:** an `llm_call` event per model call, with the same fields everywhere, is the
single most useful thing you can add. It powers cost reports (Part 16.12), debugging (17.10) and
quality dashboards (17.6) at once. Define its schema once, in shared code, and reject drift in review.

---

## 17.3 Prompt and response logging, safely

🟢 **Essential** · `[Concept]` + `[Provider API]` + `[App engineering]`

**The dilemma:** to debug "why did it say that?", you need the actual prompt and answer. But prompts
contain customer messages, retrieved documents and personal data (Part 14.4). Part 14.12 designed the
split; this is how it looks in an observability setup.

```text
┌───────────────────────────┬────────────────────┬───────────────────┐
│ Data                      │ General logs and   │ Restricted        │
│                           │ traces             │ content store     │
╞═══════════════════════════╪════════════════════╪═══════════════════╡
│ IDs, versions, model,     │ Always             │ Always            │
│ settings, token counts,   │                    │                   │
│ timings                   │                    │                   │
├───────────────────────────┼────────────────────┼───────────────────┤
│ Retrieved chunk IDs, tool │ Always             │ Always            │
│ names and outcomes        │                    │                   │
├───────────────────────────┼────────────────────┼───────────────────┤
│ User message and answer   │ Redacted and       │ Full, short       │
│                           │ truncated, or not  │ retention,        │
│                           │ at all             │ audited access    │
├───────────────────────────┼────────────────────┼───────────────────┤
│ System prompt             │ Version only (the  │ Not needed        │
│                           │ text is in your    │                   │
│                           │ repo)              │                   │
├───────────────────────────┼────────────────────┼───────────────────┤
│ Retrieved chunk text      │ IDs only (the text │ Optional          │
│                           │ is in your index)  │                   │
└───────────────────────────┴────────────────────┴───────────────────┘
```

**Content capture is opt-in everywhere:**

- **OpenTelemetry GenAI conventions:** the attributes that hold content (`gen_ai.input.messages`,
  `gen_ai.output.messages`, `gen_ai.system_instructions`) are marked **opt-in** with a sensitive-data
  warning. Each also has a `_ref` variant for storing the content elsewhere and putting only a reference
  in the span.
- `[Provider API]` **Anthropic SDK tracing** defaults to **metadata only** (IDs, timing, status, token
  counts). Prompts and responses are exported only if you set the content mode to `content`, and then
  your tracing backend stores them under **its own** access and retention rules. Each span also has a
  size limit (0.75 MB by default); longer content is shortened and marked with
  `anthropic.content.truncated`.
- **Conversation IDs** are exported in both modes, so never put personal data in them.

**A good default for a team:**

1. Metadata-only traces and metrics for everything (17.4–17.7).
2. Redacted, truncated message and answer text in the `llm_call` log event (Part 14.12's `buildLogRecord`),
   or none for sensitive products.
3. Full content in a **separate, restricted store** with 7–30 days retention, accessed through an audited
   tool, used to debug reported cases and build eval cases (17.10).
4. If you send full content to an LLM observability vendor (17.8), treat it like your model provider: a
   data processor that needs review, a contract and retention settings (Part 14.4).

**🎯 Senior insight:** you can debug most problems **without** reading the content: the prompt version, the
retrieved chunk IDs, the tool results' status codes and the stop reason usually tell the story. Reserve
content access for the cases that genuinely need it, and make that access visible.

---

## 17.4 Token and cost tracking

🟢 **Essential** · `[Provider API]` + `[App engineering]`

Part 6.16 stored a usage event per call and Part 16 computed exact cost from `usage`. As **metrics**, tokens
and cost let dashboards show trends per feature, model and prompt version without querying the database.

**One trap to know first** `[Provider API]`: two different "input tokens" exist.

```text
┌──────────────────────┬─────────────────────────────┬───────────────┐
│ Where                │ Field                       │ Includes      │
│                      │                             │ cache reads   │
│                      │                             │ and writes?   │
╞══════════════════════╪═════════════════════════════╪═══════════════╡
│ Anthropic Messages   │ `usage.input_tokens`        │ No: uncached  │
│ API response         │                             │ input only    │
│                      │                             │ (Part 16.1)   │
├──────────────────────┼─────────────────────────────┼───────────────┤
│ OpenTelemetry spans  │ `gen_ai.usage.input_tokens` │ Yes: total    │
│ (Anthropic SDK,      │                             │ input         │
│ GenAI conventions)   │                             │               │
└──────────────────────┴─────────────────────────────┴───────────────┘
```

Mixing them double-counts or under-counts. The code below records **total** input in the metric, matching
the OpenTelemetry meaning, and records cache reads separately.

```ts
// src/observability/ai-telemetry.ts
import { metrics, SpanStatusCode, trace, type Attributes, type Span } from "@opentelemetry/api";

const tracer = trace.getTracer("support-api.ai");
const meter = metrics.getMeter("support-api.ai");

/*
 * Metric names follow the OpenTelemetry GenAI conventions (status "Development", checked November
 * 2026). They have been renamed before: many tools still expect the older gen_ai.client.token.usage
 * histogram with a gen_ai.token.type attribute. Check what your backend's GenAI views expect.
 */
const inferenceDuration = meter.createHistogram("gen_ai.client.inference.duration", {
  unit: "s", description: "Duration of a model call",
  advice: { explicitBucketBoundaries: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60] },
});
const timeToFirstChunk = meter.createHistogram("gen_ai.client.inference.time_to_first_chunk", {
  unit: "s", description: "Time to the first streamed chunk",
  advice: { explicitBucketBoundaries: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60] },
});
const inputTokens = meter.createCounter("gen_ai.client.inference.usage.input_tokens", { unit: "{token}" });
const outputTokens = meter.createCounter("gen_ai.client.inference.usage.output_tokens", { unit: "{token}" });
const cacheReadTokens = meter.createCounter("gen_ai.client.inference.usage.cache_read.input_tokens", { unit: "{token}" });
// Application metrics (our own names, under app.*): cost and outcomes per feature.
const costUsd = meter.createCounter("app.ai.cost", { unit: "USD", description: "Model cost computed from usage (Part 16.1)" });
const outcomes = meter.createCounter("app.ai.outcomes", { description: "Model calls by outcome" });

export interface LLMCallRecord {
  feature: string;            // low-cardinality labels only: feature, model, prompt version, outcome
  promptVersion: string;
  model: string;
  outcome: "ok" | "refusal" | "truncated" | "invalid_output" | "error" | "fallback";
  durationS: number;
  ttfcS?: number;             // streaming only
  usage: { input: number; output: number; cacheRead: number };   // input includes cache reads and writes
  costUsd: number;
}

/** Record one model call's metrics. NEVER put user IDs, request IDs or text in metric attributes. */
export function recordLLMCall(r: LLMCallRecord) {
  const attrs: Attributes = {
    "gen_ai.operation.name": "chat",
    "gen_ai.provider.name": "anthropic",
    "gen_ai.request.model": r.model,
    "app.feature": r.feature,
    "app.prompt_version": r.promptVersion,
  };
  inferenceDuration.record(r.durationS, { ...attrs, ...(r.outcome === "error" ? { "error.type": "_OTHER" } : {}) });
  if (r.ttfcS !== undefined) timeToFirstChunk.record(r.ttfcS, attrs);
  inputTokens.add(r.usage.input, { ...attrs, "gen_ai.token.modality": "text" });
  outputTokens.add(r.usage.output, { ...attrs, "gen_ai.token.modality": "text" });
  cacheReadTokens.add(r.usage.cacheRead, attrs);
  costUsd.add(r.costUsd, attrs);
  outcomes.add(1, { ...attrs, "app.outcome": r.outcome });
}

/** A span around one feature operation; the SDK's model spans and our retrieval span nest inside it. */
export async function inFeatureSpan<T>(name: string, attrs: Attributes, fn: (span: Span) => Promise<T>): Promise<T> {
  return tracer.startActiveSpan(name, { attributes: attrs }, async (span) => {
    try {
      return await fn(span);
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: (err as Error).name });
      throw err;
    } finally {
      span.end();
    }
  });
}

export interface RetrievedChunk { id: string; score: number }

/** Retrieval as its own span, with the numbers you need to debug "the answer was wrong". */
export async function tracedRetrieve(search: () => Promise<RetrievedChunk[]>, k: number): Promise<RetrievedChunk[]> {
  return tracer.startActiveSpan("rag.retrieve", async (span) => {
    try {
      const hits = await search();
      span.setAttributes({
        "app.retrieval.k": k,
        "app.retrieval.result_count": hits.length,
        "app.retrieval.top_score": hits[0]?.score ?? 0,
        "app.retrieval.min_score": hits.at(-1)?.score ?? 0,
        // IDs (not text) let you see exactly which chunks an answer was built on.
        "app.retrieval.chunk_ids": hits.map((h) => h.id),
      });
      if (hits.length === 0) span.addEvent("retrieval.empty");
      return hits;
    } finally {
      span.end();
    }
  });
}
```

**Line by line:**

- **Instruments:** a **histogram** records a distribution (durations, so you can compute p95); a
  **counter** only goes up (tokens, cost, outcomes), and your backend computes rates and sums.
- **Names:** the `gen_ai.*` metrics follow the current OpenTelemetry GenAI conventions:
  `gen_ai.client.inference.duration` (seconds), `gen_ai.client.inference.time_to_first_chunk`, and token
  counters per direction (`…usage.input_tokens`, `…usage.output_tokens`, `…usage.cache_read.input_tokens`),
  with `gen_ai.token.modality` (`text`, `image`, `audio`) as an attribute. Our own metrics use an `app.`
  prefix so they never collide with standard names.
- **Bucket boundaries** come from the conventions (10 ms to 60 s), so p95 and p99 are meaningful for
  model calls that range from 200 ms to a minute.
- **Attributes (labels) must have low cardinality:** feature, model, prompt version, outcome. Each
  distinct combination is a separate time series that your backend stores and bills for; a `user_id`
  label on a metric can create millions of series. Per-user analysis belongs in logs or the usage table.
- `inFeatureSpan` and `tracedRetrieve` are for tracing (17.7); they're in the same module because one call
  site usually needs all three.

**Actual output** (from `tracing.test.ts`, after one support answer, collected with an in-memory metric
reader):

```text
metric gen_ai.client.inference.duration = histogram count=1  {feature=support_chat}
metric gen_ai.client.inference.usage.input_tokens = 8500  {feature=support_chat}
metric gen_ai.client.inference.usage.output_tokens = 450  {feature=support_chat}
metric gen_ai.client.inference.usage.cache_read.input_tokens = 6000  {feature=support_chat}
metric app.ai.cost = 0.0202  {feature=support_chat}
metric app.ai.outcomes = 1  {feature=support_chat}
```

The 8,500 input tokens are 2,500 uncached plus 6,000 cache reads, matching the SDK span's
`gen_ai.usage.input_tokens` in 17.7. The cost is the same $0.0202 that Part 16.2 computed for this turn.

**Derived views to build** (17.9): cost per feature per day, cost per successful task (cost ÷ `ok`
outcomes), cache read share per feature (cache reads ÷ input), output tokens per request by prompt version.

**🎯 Senior insight:** your own `app.ai.cost` metric is an estimate from list prices. Reconcile it monthly
with the provider's invoice and usage reports (Part 16.12); a growing gap usually means calls that bypass
your instrumentation, such as a script or a new service calling the API directly.

---

## 17.5 Latency and error metrics

🟢 **Essential** · `[App engineering]`

**Latency** (Part 16.8 explained the parts): record at least the **duration** of each model call and, for
streams, the **time to first chunk**. Add your own spans for retrieval and tools (17.7), so a slow request
shows which part was slow. Alert and set objectives on **p95 and p99**, never on averages.

**Errors in GenAI are more than exceptions.** Count each of these separately, by feature and prompt version:

```text
┌───────────────────┬────────────────────┬───────────────────────────┐
│ Outcome           │ How you detect it  │ Why it matters            │
╞═══════════════════╪════════════════════╪═══════════════════════════╡
│ Provider error    │ Exception from the │ Provider health; fallback │
│ (5xx, timeout,    │ SDK (Part 4.18)    │ rate                      │
│ network)          │                    │                           │
├───────────────────┼────────────────────┼───────────────────────────┤
│ Rate limited      │ `classify429`      │ Capacity; spend cap is an │
│ (429), by kind    │ (Part 16.11)       │ incident                  │
├───────────────────┼────────────────────┼───────────────────────────┤
│ Fallback used     │ Resilient client   │ Quality may differ on the │
│                   │ log (Part 15.10)   │ fallback route            │
├───────────────────┼────────────────────┼───────────────────────────┤
│ Refusal           │ `stop_reason:      │ Over-refusal after a      │
│                   │ "refusal"`         │ prompt or model change;   │
│                   │                    │ abuse                     │
├───────────────────┼────────────────────┼───────────────────────────┤
│ Truncated         │ `stop_reason:      │ Answers cut off;          │
│                   │ "max_tokens"`      │ `max_tokens` too low for  │
│                   │                    │ a new prompt              │
├───────────────────┼────────────────────┼───────────────────────────┤
│ Invalid           │ Schema validation  │ Broken downstream         │
│ structured output │ failure (Part      │ processing                │
│                   │ 13.4)              │                           │
├───────────────────┼────────────────────┼───────────────────────────┤
│ Output check      │ `checkOutput`      │ Possible injection or     │
│ blocked or        │ findings (Part     │ prompt leak               │
│ withheld          │ 14.6)              │                           │
├───────────────────┼────────────────────┼───────────────────────────┤
│ Tool error or     │ Executor decision  │ Broken integrations;      │
│ denial            │ and result (Part   │ attempted misuse          │
│                   │ 14.7)              │                           │
├───────────────────┼────────────────────┼───────────────────────────┤
│ User cancelled    │ Abort signal (Part │ Answers too slow or not   │
│                   │ 6.19)              │ useful                    │
└───────────────────┴────────────────────┴───────────────────────────┘
```

The `app.ai.outcomes` counter in 17.4 records exactly these as its `app.outcome` attribute, so one panel
can show the mix over time. Errors are always relative: graph them as a **rate** (outcome ÷ all calls),
because the count rises with traffic.

**🎯 Senior insight:** a refusal or truncation rate that doubles after a deploy is as much an outage as a 5xx
spike; it's just quieter. Treat "HTTP 200 with a useless answer" as a first-class error in metrics and SLOs.

---

## 17.6 Quality and retrieval metrics

🟢 **Essential** · `[App engineering]`

**What it is:** production signals that approximate "were the answers good?" without a person reading
every answer. Offline evals (Part 13) tell you a version was good **before** release; these tell you whether
it's still good **in production**, on real traffic that drifts.

### Signals you can compute for every answer

```text
┌─────────────┬────────────────────────┬─────────────────────────────┐
│ Signal      │ Computed from          │ What a rise usually means   │
╞═════════════╪════════════════════════╪═════════════════════════════╡
│ Refusal     │ stop reason            │ Prompt or model change made │
│ rate        │                        │ the model more cautious;    │
│             │                        │ abusive traffic             │
├─────────────┼────────────────────────┼─────────────────────────────┤
│ Truncation  │ stop reason            │ Answers got longer;         │
│ rate        │                        │ `max_tokens` too low        │
├─────────────┼────────────────────────┼─────────────────────────────┤
│ Empty       │ retrieval span         │ Users ask about things the  │
│ retrieval   │                        │ index doesn't cover; index  │
│ rate        │                        │ or filter broken            │
├─────────────┼────────────────────────┼─────────────────────────────┤
│ Low         │ retrieval span         │ Weak matches; queries       │
│ top-score   │                        │ drifted from your content   │
│ rate        │                        │                             │
├─────────────┼────────────────────────┼─────────────────────────────┤
│ Uncited     │ answers with context   │ The model answers from      │
│ answer rate │ but no citations (Part │ memory instead of sources:  │
│             │ 8.9)                   │ hallucination risk          │
├─────────────┼────────────────────────┼─────────────────────────────┤
│ Thumbs-down │ feedback (Part 13.15)  │ Users are unhappy; read the │
│ rate        │                        │ comments                    │
├─────────────┼────────────────────────┼─────────────────────────────┤
│ Escalation  │ handoffs to a human    │ The assistant fails to      │
│ rate        │ agent                  │ resolve issues              │
├─────────────┼────────────────────────┼─────────────────────────────┤
│ Regenerate  │ UI events              │ Regenerate =                │
│ and copy    │                        │ dissatisfaction; copy = the │
│ rates       │                        │ answer was useful           │
├─────────────┼────────────────────────┼─────────────────────────────┤
│ Judge score │ LLM-as-a-judge on a    │ Faithfulness or relevance   │
│ on a sample │ few percent of traffic │ dropping                    │
│             │ (Part 13.13)           │                             │
└─────────────┴────────────────────────┴─────────────────────────────┘
```

### Comparing a canary with stable

When Part 15.5 rolls out a new prompt version to 10% of users, compare its signals with the stable
version's, using a significance test so random noise doesn't trigger alarms:

```ts
// src/observability/quality-signals.ts
/** One answered request, as stored by the chat service (Part 6.16) with outcome fields added. */
export interface AnswerEvent {
  promptVersion: string;
  stopReason: "end_turn" | "max_tokens" | "refusal" | "tool_use";
  retrievedCount: number;     // 0 = nothing relevant found
  citedCount: number;         // citations in the answer (Part 8.9)
  outputTokens: number;
  feedback?: "up" | "down";
  escalatedToHuman?: boolean;
}

export interface Signals {
  n: number;
  refusalRate: number;
  truncationRate: number;
  emptyRetrievalRate: number;
  uncitedAnswerRate: number;   // answered with retrieved context but cited nothing
  thumbsDownRate: number;      // of the answers that got feedback
  escalationRate: number;
  p50OutputTokens: number;
}

const rate = (num: number, den: number) => (den === 0 ? 0 : Number((num / den).toFixed(3)));

export function signals(events: AnswerEvent[]): Signals {
  const withFeedback = events.filter((e) => e.feedback);
  const withContext = events.filter((e) => e.retrievedCount > 0 && e.stopReason === "end_turn");
  const lengths = events.map((e) => e.outputTokens).sort((a, b) => a - b);
  return {
    n: events.length,
    refusalRate: rate(events.filter((e) => e.stopReason === "refusal").length, events.length),
    truncationRate: rate(events.filter((e) => e.stopReason === "max_tokens").length, events.length),
    emptyRetrievalRate: rate(events.filter((e) => e.retrievedCount === 0).length, events.length),
    uncitedAnswerRate: rate(withContext.filter((e) => e.citedCount === 0).length, withContext.length),
    thumbsDownRate: rate(withFeedback.filter((e) => e.feedback === "down").length, withFeedback.length),
    escalationRate: rate(events.filter((e) => e.escalatedToHuman).length, events.length),
    p50OutputTokens: lengths[Math.floor(lengths.length / 2)] ?? 0,
  };
}

/**
 * Two-proportion z-test: is the candidate's rate really different from the baseline's, or noise?
 * |z| > 3 is a conservative bar for alerting when you check many signals every hour.
 */
export function proportionZ(baseHits: number, baseN: number, candHits: number, candN: number): number {
  const p1 = baseHits / baseN, p2 = candHits / candN;
  const p = (baseHits + candHits) / (baseN + candN);
  const se = Math.sqrt(p * (1 - p) * (1 / baseN + 1 / candN));
  return se === 0 ? 0 : Number(((p2 - p1) / se).toFixed(2));
}

/** Compare a canary prompt version with the stable one on every rate signal (Part 15.5). */
export function compareVersions(stable: AnswerEvent[], candidate: AnswerEvent[]) {
  const s = signals(stable), c = signals(candidate);
  const keys = ["refusalRate", "truncationRate", "emptyRetrievalRate", "uncitedAnswerRate", "thumbsDownRate", "escalationRate"] as const;
  return keys.map((k) => {
    const den = (x: Signals, ev: AnswerEvent[]) =>
      k === "thumbsDownRate" ? ev.filter((e) => e.feedback).length : k === "uncitedAnswerRate" ? ev.filter((e) => e.retrievedCount > 0 && e.stopReason === "end_turn").length : x.n;
    const sN = den(s, stable), cN = den(c, candidate);
    const z = proportionZ(Math.round(s[k] * sN), sN, Math.round(c[k] * cN), cN);
    return { signal: k, stable: s[k], candidate: c[k], z, verdict: z > 3 ? "WORSE" : z < -3 ? "better" : "same" };
  });
}

/** Deterministic sampling by trace ID: the same request is in or out for every component. */
export function sampledForReview(traceId: string, rate: number): boolean {
  return parseInt(traceId.slice(-8), 16) / 0xffffffff < rate;
}
```

**Line by line:**

- `signals` computes every rate over the right **denominator**: thumbs-down over answers that got
  feedback (most don't), uncited answers over answers that had context and completed normally.
- `proportionZ` is the standard **two-proportion z-test**: the difference between two rates divided by its
  expected random variation. |z| above about 2 is "unlikely to be chance"; with many signals checked
  hourly, 3 keeps false alarms rare.
- `compareVersions` runs the test for each signal and labels it `WORSE`, `better` or `same`.
- `sampledForReview` picks a stable few percent of traffic for an LLM judge or human review, using the
  trace ID, so every component makes the same choice and the sampled set is reproducible.

**Actual output** (from `quality-slo.test.ts`: 9,000 stable and 1,000 canary answers of synthetic traffic,
where the canary prompt answers without citations more often and gets more thumbs-down):

```text
stable: {"n":9000,"refusalRate":0.005,"truncationRate":0,"emptyRetrievalRate":0.04,"uncitedAnswerRate":0.02,"thumbsDownRate":0.126,"escalationRate":0,"p50OutputTokens":420}
canary: {"n":1000,"refusalRate":0.005,"truncationRate":0,"emptyRetrievalRate":0.04,"uncitedAnswerRate":0.125,"thumbsDownRate":0.25,"escalationRate":0,"p50OutputTokens":420}
{"signal":"refusalRate","stable":0.005,"candidate":0.005,"z":0,"verdict":"same"}
{"signal":"truncationRate","stable":0,"candidate":0,"z":0,"verdict":"same"}
{"signal":"emptyRetrievalRate","stable":0.04,"candidate":0.04,"z":0,"verdict":"same"}
{"signal":"uncitedAnswerRate","stable":0.02,"candidate":0.125,"z":17.94,"verdict":"WORSE"}
{"signal":"thumbsDownRate","stable":0.126,"candidate":0.25,"z":3.42,"verdict":"WORSE"}
{"signal":"escalationRate","stable":0,"candidate":0,"z":0,"verdict":"same"}
sampled for human/judge review at 2%: 212 of 10000
```

**What it shows:** the uncited-answer rate is the **loud** signal (z = 17.9): it's computed on nearly every
request. Thumbs-down also worsened, but with only about 100 rated canary answers its z is 3.4, just over the
bar. That's typical: feedback is sparse and slow, so **automatic signals** (citations, refusals, retrieval)
catch regressions first, and feedback confirms them. This canary should be rolled back with the kill
switch (Part 15.5) and its uncited answers turned into eval cases (17.10).

**A test-data lesson:** the first version of this test printed "0 of 10000" sampled. The fake trace IDs
were padded with the same characters, so they weren't random, and sampling by ID assumes random IDs.
Real OpenTelemetry trace IDs are random; IDs you generate yourself must be too.

### Retrieval metrics in production

Offline, Part 13.11 measured retrieval with labelled relevance (hit@k, MRR). In production you have no
labels, so watch **proxies** per index and feature: empty-result rate, top-score distribution (a falling
median means weaker matches), result count after permission filtering (a sudden drop can mean an ACL sync
problem, Part 14.8), and citation rate of answers. Investigate shifts, and add the failing queries to the
retrieval eval set.

**🎯 Senior insight:** pick **one or two leading signals per feature** that move within hours of a problem
(uncited answers, refusals, empty retrieval), and alert on those. Feedback rates are too sparse and slow for
alerting, but they're the best evidence for deciding whether a change was good overall.

---
## 17.7 Distributed tracing and OpenTelemetry

🟢 **Essential** · `[Library]` + `[Provider API]` + `[App engineering]`

**What it is:** a **trace** follows one request across every component it touches: your Express API, the
retrieval service, the model provider, a tool, a queue worker. It's a tree of **spans**; each span is one
timed operation with a name, a parent, attributes and a status.

**OpenTelemetry (OTel)** is the vendor-neutral standard for producing traces, metrics and logs. You
instrument once with the OpenTelemetry SDK and export over **OTLP** to any backend (Jaeger, Grafana Tempo,
Honeycomb, Datadog, Langfuse and others). The **GenAI semantic conventions** define standard attribute
names (`gen_ai.request.model`, `gen_ai.usage.output_tokens`, …) so backends can show model calls without
custom mapping.

**Key terms:**

```text
┌─────────────┬──────────────────────────────────────────────────────┐
│ Term        │ Meaning                                              │
╞═════════════╪══════════════════════════════════════════════════════╡
│ Trace ID    │ 32 hex characters shared by every span of one        │
│             │ request                                              │
├─────────────┼──────────────────────────────────────────────────────┤
│ Span        │ One operation: name, start and end time, parent,     │
│             │ attributes, events, status                           │
├─────────────┼──────────────────────────────────────────────────────┤
│ Span kind   │ `SERVER` (handling a request), `CLIENT` (calling     │
│             │ out), `CONSUMER` (a queue job), `INTERNAL`           │
├─────────────┼──────────────────────────────────────────────────────┤
│ Context     │ The "current span", carried through async code       │
│             │ automatically in Node                                │
├─────────────┼──────────────────────────────────────────────────────┤
│ Propagation │ Passing the trace context to another process, via    │
│             │ the W3C `traceparent` header                         │
├─────────────┼──────────────────────────────────────────────────────┤
│ Sampling    │ Keeping only a share of traces, decided once at the  │
│             │ root and followed downstream                         │
└─────────────┴──────────────────────────────────────────────────────┘
```

### Setting up OpenTelemetry in each process

```ts
// src/telemetry.ts — import this FIRST in server.ts and worker.ts, before anything that makes calls
import { metrics } from "@opentelemetry/api";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { BatchSpanProcessor, NodeTracerProvider, ParentBasedSampler, TraceIdRatioBasedSampler } from "@opentelemetry/sdk-trace-node";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";

/**
 * One tracer provider and one meter provider per process. The Anthropic SDK uses the globally
 * registered tracer provider automatically, so its spans join our traces.
 * The OTLP exporters read OTEL_EXPORTER_OTLP_ENDPOINT (and _HEADERS for vendor API keys) from the env.
 */
export function startTelemetry(serviceName: "support-api" | "support-worker") {
  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: serviceName,
    [ATTR_SERVICE_VERSION]: process.env.GIT_SHA ?? "dev",
    "deployment.environment.name": process.env.NODE_ENV ?? "development",
  });

  const tracerProvider = new NodeTracerProvider({
    resource,
    // Keep 10% of traces that start here; always follow the caller's decision (ParentBased).
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(Number(process.env.TRACE_SAMPLE_RATIO ?? 0.1)) }),
    spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter())], // batches spans off the request path
  });
  tracerProvider.register(); // also installs the async context manager and the W3C propagators

  const meterProvider = new MeterProvider({
    resource,
    readers: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: 30_000 })],
  });
  metrics.setGlobalMeterProvider(meterProvider);

  // Flush buffered telemetry on shutdown, or the last 30 s of data is lost on every deploy (Part 15.12).
  return async () => {
    await Promise.allSettled([tracerProvider.shutdown(), meterProvider.shutdown()]);
  };
}
```

**Line by line:**

- **Resource:** attributes that describe the process (service name, version, environment) and are attached
  to everything it emits. The version lets you compare traces before and after a deploy.
- **Sampler:** `ParentBasedSampler` with a 10% ratio keeps one trace in ten at the root, and downstream
  services follow that decision, so traces are never half-recorded. Metrics are not sampled, so rates and
  totals stay exact. Many backends also offer **tail sampling** (keep all slow or failed traces), configured
  in an OpenTelemetry Collector.
- **`BatchSpanProcessor`** exports in the background; the simple processor used in tests exports
  synchronously and would slow requests down.
- **`register()`** makes this provider global, installs the async **context manager** (so the current span
  follows `await`s) and the W3C **propagators** (`traceparent`, `baggage`).
- **Shutdown** flushes buffered spans and metrics; call it from your `SIGTERM` handler.
- **Auto-instrumentation** `[Library]`: `@opentelemetry/auto-instrumentations-node` adds spans for HTTP,
  Express, ioredis, MongoDB, Postgres and more without code changes. Register it in the same file. The spans
  below are the AI-specific ones you add yourself.

### `[Provider API]` The Anthropic SDK traces itself

The Anthropic TypeScript SDK emits OpenTelemetry spans for API calls when a tracer provider is registered
(beta: span names and attributes may still change, so pin the SDK version). Calling it from inside your own
span nests its span under yours and sends the trace context to the API in a `traceparent` header.

```ts
// test/sdk-spans.test.ts (excerpt)
await trace.getTracer("support-api").startActiveSpan("support.answer", async (span) => {
  await client.messages.create({ model: "claude-opus-5-5", max_tokens: 1000, messages: [{ role: "user", content: "Where is order 4412?" }] });
  span.end();
});
```

**Actual output** (an in-memory span exporter, the real SDK, a fake HTTP response with cache usage):

```text
{
 "name": "anthropic.messages.create",
 "kind": 2,
 "parent": "yes",
 "traceId": "ebf01d5f",
 "attributes": {
  "gen_ai.provider.name": "anthropic",
  "server.address": "api.anthropic.com",
  "server.port": 443,
  "http.route": "/v1/messages",
  "gen_ai.operation.name": "chat",
  "gen_ai.request.model": "claude-opus-5-5",
  "gen_ai.request.max_tokens": 1000,
  "http.request.method": "POST",
  "url.scheme": "https",
  "url.path": "/v1/messages",
  "url.full": "https://api.anthropic.com/v1/messages",
  "gen_ai.usage.input_tokens": 6410,
  "http.response.status_code": 200,
  "anthropic.request.id": "req_011CXYZ",
  "gen_ai.response.id": "msg_01",
  "gen_ai.response.model": "claude-opus-5-5",
  "gen_ai.usage.cache_write.input_tokens": 160,
  "gen_ai.usage.cache_read.input_tokens": 6210,
  "gen_ai.usage.output_tokens": 95,
  "anthropic.message.stop_reason": "end_turn"
 }
}
{
 "name": "support.answer",
 "kind": 0,
 "parent": "root",
 "traceId": "ebf01d5f",
 "attributes": {}
}
traceparent sent: 00-ebf01d5fcf05a1b86235068deb39d68c-909b0e33ab666ba1-01
```

**What it shows:**

- The SDK span (kind 2 = `CLIENT`) is a **child** of our `support.answer` span, in the same trace.
- It carries the GenAI convention attributes (provider, operation `chat`, request and response model,
  response ID, token usage including cache writes and reads) plus the provider's **request ID**, the first
  thing support asks for when you report a problem.
- `gen_ai.usage.input_tokens` is **6,410** = 40 uncached + 6,210 cache reads + 160 cache writes: the
  OpenTelemetry meaning from 17.4, not the API's `usage.input_tokens` (40).
- The request carried `traceparent` with our trace ID. The `-01` at the end is the **sampled** flag.

**More provider options** `[Provider API]` (Anthropic, beta):

- **Content mode:** spans are metadata-only by default; `openTelemetry: { traces: { contentMode: "content" } }`
  on the client adds prompts and responses (17.3 explains when that's acceptable).
- **API tracing:** an organization admin can also add a **destination** (an OTLP endpoint) in the Console or
  Admin API, and the API itself then sends server-side spans: each model request inside an API call, and
  server tools the API runs. With the `traceparent` header the SDK sends, those spans join your trace too.
- **Streams:** a stream's span ends only when the stream is fully read or closed. Close streams you stop
  reading early, or the span never ends.

### One trace across API, retrieval, model and worker

The code in 17.4 added `inFeatureSpan` and `tracedRetrieve`. To continue a trace in a **queue worker**
(Part 15.8), the API stores the trace context on the job and the worker extracts it:

```ts
// src/observability/propagation.ts
import { context, propagation, trace, SpanKind } from "@opentelemetry/api";

/** Carrier stored on a queue job (Part 15.8), so the worker's spans join the API request's trace. */
export interface TraceCarrier { traceparent?: string; tracestate?: string; baggage?: string }

export function injectTraceContext(): TraceCarrier {
  const carrier: TraceCarrier = {};
  propagation.inject(context.active(), carrier);
  return carrier;
}

/** In the worker: continue the trace that enqueued the job. */
export async function runWithTraceContext<T>(carrier: TraceCarrier, spanName: string, fn: () => Promise<T>): Promise<T> {
  const parent = propagation.extract(context.active(), carrier);
  const tracer = trace.getTracer("support-worker");
  return tracer.startActiveSpan(spanName, { kind: SpanKind.CONSUMER }, parent, async (span) => {
    try {
      return await fn();
    } finally {
      span.end();
    }
  });
}
```

In the API, add `trace: injectTraceContext()` to the job data when enqueueing (for example in Part 15.9's
`queue.add`); in the worker, wrap the job handler in `runWithTraceContext(job.data.trace, "job.generate", …)`.
The carrier is plain JSON, so it survives Redis.

**Actual output** (from `tracing.test.ts`: a feature span with retrieval and a model call, a log line, and a
"queue job" run later from the stored carrier; spans printed as a tree):

```text
support.answer  {"app.feature":"support_chat","app.prompt_version":"support@2026-11-20.3"}
  rag.retrieve  {"app.retrieval.k":8,"app.retrieval.result_count":3,"app.retrieval.top_score":0.91,"app.retrieval.min_score":0.62,"app.retrieval.chunk_ids":["returns#2","returns#3","faq#7"]}
  anthropic.messages.create  {"gen_ai.request.model":"claude-opus-5-5","gen_ai.usage.input_tokens":8500,"gen_ai.usage.cache_write.input_tokens":0,"gen_ai.usage.cache_read.input_tokens":6000,"gen_ai.usage.output_tokens":450}
  job.conversation_title  {}
one trace: true | carrier: {"traceparent":"00-<trace-id>-<span-id>-01"}
log: {"msg":"answered","event":"answer_sent","trace_id":"7b884e81…","span_id":"set"}
log: {"msg":"title","event":"title_generated","trace_id":"7b884e81…","span_id":"set"}
```

**What it shows:** one trace contains the feature span, the retrieval span with chunk IDs and scores, the
SDK's model span with token usage, and the worker's job span, continued from the carrier. Both log lines,
one from the API and one from the worker, carry the same trace ID.

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API (support.answer)
    participant R as Retrieval (rag.retrieve)
    participant S as Anthropic SDK (anthropic.messages.create)
    participant P as Claude API
    participant Q as Queue (Redis)
    participant W as Worker (job.*)
    B->>A: POST /api/chat
    A->>R: search (child span)
    A->>S: messages.create (child span)
    S->>P: HTTP + traceparent
    P-->>S: response + usage
    A->>Q: enqueue job { trace: traceparent }
    W->>Q: take job
    W->>W: runWithTraceContext → child span in the same trace
```

**How to read it:** the trace context travels in-process through Node's async context, to the provider in
the `traceparent` header, and to the worker inside the job data. Each hop creates a child span, so the
backend can draw the whole request as one timeline.

**🎯 Senior insight:** name spans after **operations** (`support.answer`, `rag.retrieve`), not URLs or user
input, and put IDs and versions in attributes. Span names are grouped and counted by backends; a span name
containing a user's question creates unbounded cardinality and leaks data.

---

## 17.8 LLM observability tools

🟡 **Good to know** · `[Library]`

**Two families**, which you often combine:

```text
┌───────────────┬────────────────┬────────────────────┬──────────────┐
│ Family        │ Examples       │ Strengths          │ Watch out    │
│               │                │                    │ for          │
╞═══════════════╪════════════════╪════════════════════╪══════════════╡
│ General       │ Datadog,       │ Your whole system  │ GenAI views  │
│ observability │ Grafana        │ in one place;      │ vary;        │
│ backends with │ (Tempo,        │ mature alerting    │ content      │
│ GenAI views   │ Prometheus,    │ and on-call; OTLP  │ capture and  │
│               │ Loki),         │ in                 │ retention    │
│               │ Honeycomb, New │                    │ need care    │
│               │ Relic, Sentry, │                    │              │
│               │ Splunk         │                    │              │
├───────────────┼────────────────┼────────────────────┼──────────────┤
│ LLM-specific  │ Langfuse (open │ Conversation       │ Another data │
│ platforms     │ source),       │ views, prompt      │ processor    │
│               │ LangSmith,     │ versions, eval     │ for prompts; │
│               │ Arize Phoenix  │ datasets from      │ may not see  │
│               │ (open source), │ traces, judges,    │ the rest of  │
│               │ Braintrust,    │ annotation queues, │ your system  │
│               │ Helicone       │ cost per trace     │              │
└───────────────┴────────────────┴────────────────────┴──────────────┘
```

**How they collect data:**

- **OpenTelemetry (OTLP):** most accept it now, so the setup in 17.7 can send to them, and you can switch
  vendors without re-instrumenting. Prefer this.
- **Their own SDK or decorators:** richer LLM-specific features, but you're coupled to the vendor.
- **Proxy:** your app calls the provider through the tool's proxy (Helicone's original model; AI gateways in
  Part 15.3 do the same). Zero code change, but every call depends on the proxy's availability.

**Choosing:**

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ If you need             │ Lean towards                             │
╞═════════════════════════╪══════════════════════════════════════════╡
│ One place for API,      │ Your existing general backend, over OTLP │
│ database and AI         │                                          │
│ telemetry, with on-call │                                          │
│ alerting                │                                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ Reading conversations,  │ An LLM-specific platform (self-hosted if │
│ annotating them,        │ data must stay in-house)                 │
│ building eval sets from │                                          │
│ traces                  │                                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ Both                    │ OTLP to an OpenTelemetry Collector that  │
│                         │ sends metadata to the general backend    │
│                         │ and content-enabled traces to the LLM    │
│                         │ platform                                 │
└─────────────────────────┴──────────────────────────────────────────┘
```

**🎯 Senior insight:** instrument with **OpenTelemetry and your own attribute names**, then pick tools. The
instrumentation lasts for years; tools change. An OpenTelemetry Collector between your services and your
backends lets you add, split or replace destinations, filter content and sample, without redeploying apps.

---

## 17.9 Dashboards, SLOs and alerts

🟢 **Essential** · `[App engineering]`

### Dashboards: one per audience

```text
┌────────────┬───────────────────────────────────────────────────────┐
│ Dashboard  │ Panels                                                │
╞════════════╪═══════════════════════════════════════════════════════╡
│ AI feature │ Requests; outcome mix (ok, refusal, truncated, error, │
│ health     │ fallback); p50/p95/p99 duration and time to first     │
│ (on-call)  │ chunk; provider errors and 429s by kind;              │
│            │ circuit-breaker state (Part 15.10); queue depth (Part │
│            │ 15.8)                                                 │
├────────────┼───────────────────────────────────────────────────────┤
│ Cost       │ Cost per feature per day; cost per successful task;   │
│ (owners,   │ tokens by type; cache read share; top tenants by      │
│ finance)   │ cost; batch vs interactive (Part 16)                  │
├────────────┼───────────────────────────────────────────────────────┤
│ Quality    │ Uncited answer, empty retrieval, refusal and          │
│ (product,  │ thumbs-down rates by prompt version; judge scores on  │
│ AI         │ the sample; escalations; canary vs stable (17.6)      │
│ engineers) │                                                       │
├────────────┼───────────────────────────────────────────────────────┤
│ Retrieval  │ Empty-result rate; top-score distribution; result     │
│ (AI        │ count after permission filtering; index freshness     │
│ engineers) │ (Part 12.9)                                           │
└────────────┴───────────────────────────────────────────────────────┘
```

Put the **prompt version** and **model** on every chart as a filter or series, and mark deploys and prompt
rollouts on the time axis. Most AI regressions line up with one of them.

### SLOs: the objectives that alerts protect

A **service level objective (SLO)** states what "good enough" means for users, for example *99% of chat answers
complete successfully* or *95% show the first text within 2 seconds*. "Successfully" is yours to define:
not an error, not truncated, not refused unexpectedly. The **error budget** is what the SLO allows to fail (1% for a
99% SLO). The **burn rate** is how fast you're using it: a burn rate of 1 uses exactly the whole budget over
the SLO period; 14.4 would use 2% of a 30-day budget in a single hour.

```ts
// src/observability/slo.ts
/**
 * Service level objective for an AI feature, e.g. "99% of chat answers complete successfully".
 * "Good" is defined by you: no error, not truncated, first visible text within 3 s, and so on.
 */
export interface SLO { name: string; target: number }               // target 0.99 -> 1% error budget

export interface WindowCounts { total: number; bad: number }

/** Burn rate = how fast the error budget is being used. 1 = exactly on budget for the period. */
export const burnRate = (w: WindowCounts, slo: SLO) => (w.total === 0 ? 0 : w.bad / w.total / (1 - slo.target));

/**
 * Multi-window, multi-burn-rate alerting (Google SRE Workbook, "Alerting on SLOs").
 * Page when a fast burn shows in both a long and a short window (real and still happening);
 * open a ticket for a slow burn. The thresholds are the workbook's values for a 30-day period.
 */
export function evaluateSLO(slo: SLO, w: { m5: WindowCounts; h1: WindowCounts; m30: WindowCounts; h6: WindowCounts }) {
  const r = { m5: burnRate(w.m5, slo), h1: burnRate(w.h1, slo), m30: burnRate(w.m30, slo), h6: burnRate(w.h6, slo) };
  const round = (x: number) => Number(x.toFixed(1));
  let action: "page" | "ticket" | "none" = "none";
  if (r.h1 > 14.4 && r.m5 > 14.4) action = "page";        // 2% of a 30-day budget in 1 hour
  else if (r.h6 > 6 && r.m30 > 6) action = "page";        // 5% of the budget in 6 hours
  else if (r.h6 > 1) action = "ticket";                     // burning faster than sustainable
  return { slo: slo.name, burn: { m5: round(r.m5), h1: round(r.h1), m30: round(r.m30), h6: round(r.h6) }, action };
}
```

**Why two windows:** a long window (1 hour) proves the problem is significant; a short one (5 minutes) proves
it's **still happening**, so the page stops soon after recovery. The thresholds come from the Google SRE
Workbook's recommendations for a 30-day SLO period.

**Actual output** (from `quality-slo.test.ts`, three scenarios against a 99% SLO):

```text
provider outage                   {"slo":"support_chat answers succeed","burn":{"m5":40,"h1":17.5,"m30":21.7,"h6":3.1},"action":"page"}
slow leak (new prompt truncates)  {"slo":"support_chat answers succeed","burn":{"m5":1.5,"h1":1.6,"m30":1.6,"h6":1.5},"action":"ticket"}
normal day                        {"slo":"support_chat answers succeed","burn":{"m5":0.4,"h1":0.4,"m30":0.5,"h6":0.6},"action":"none"}
```

**Reading it:** the outage burns budget 40 times too fast in the last 5 minutes and 17.5 times over the hour:
page someone. The slow leak (1.5% of answers truncated by a new prompt) never trips a page, but a burn rate of 1.5
for six hours would exhaust the month's budget in 20 days, so it opens a ticket. A normal day does nothing.

### Alerts worth having

```text
┌───────────────────────────────────┬─────────────┬──────────────────┐
│ Alert                             │ Type        │ Why              │
╞═══════════════════════════════════╪═════════════╪══════════════════╡
│ SLO burn rate (success, latency)  │ Page /      │ Protects users;  │
│                                   │ ticket      │ few, meaningful  │
│                                   │             │ alerts           │
├───────────────────────────────────┼─────────────┼──────────────────┤
│ Spend cap or budget projection    │ Page        │ Spend caps stop  │
│ (Part 16.12)                      │             │ the feature      │
│                                   │             │ completely       │
├───────────────────────────────────┼─────────────┼──────────────────┤
│ Cache read share collapse (Part   │ Ticket      │ Silent cost      │
│ 16.12)                            │             │ doubling after a │
│                                   │             │ prompt change    │
├───────────────────────────────────┼─────────────┼──────────────────┤
│ Canary signal worse than stable   │ Ticket, or  │ Quality          │
│ (17.6)                            │ automatic   │ regression in a  │
│                                   │ rollback    │ rollout          │
├───────────────────────────────────┼─────────────┼──────────────────┤
│ Circuit breaker open (Part 15.10) │ Info / page │ Provider         │
│                                   │ if all      │ incident;        │
│                                   │ routes      │ fallback quality │
├───────────────────────────────────┼─────────────┼──────────────────┤
│ Security events: canary leak,     │ Page        │ Possible attack  │
│ retrieval filter violation,       │             │ or data exposure │
│ denied tool spikes (Part 14)      │             │                  │
├───────────────────────────────────┼─────────────┼──────────────────┤
│ Telemetry itself missing          │ Ticket      │ No data looks    │
│                                   │             │ like no problems │
└───────────────────────────────────┴─────────────┴──────────────────┘
```

**🎯 Senior insight:** alert on **symptoms users feel** (SLO burn), not on every cause (one 503 from the provider).
Causes belong on dashboards for the person who was paged. A team that gets 30 AI alerts a day stops reading them,
and then misses the one that matters.

---

## 17.10 Production debugging playbook

🟢 **Essential** · `[App engineering]`

**Start from the symptom**, find the request's trace, and follow the steps for that symptom:

```text
┌───────────────┬───────────────────────────────┬────────────────────┐
│ Symptom       │ Look at, in this order        │ Common causes      │
╞═══════════════╪═══════════════════════════════╪════════════════════╡
│ "The answer   │ Prompt version and model on   │ Wrong or missing   │
│ was wrong"    │ the span → retrieval span     │ chunks; stale      │
│               │ (chunk IDs, scores, count) →  │ index; failed tool │
│               │ tool results' status → output │ presented as an    │
│               │ checks → content (restricted  │ answer; new prompt │
│               │ store)                        │ version            │
├───────────────┼───────────────────────────────┼────────────────────┤
│ "It made      │ Retrieval count and citations │ Empty retrieval    │
│ something up" │ → whether the question is     │ with no "I don't   │
│               │ covered by the index          │ know" path;        │
│               │                               │ uncited answer     │
├───────────────┼───────────────────────────────┼────────────────────┤
│ "It's slow"   │ Span timeline: retrieval vs   │ Cache miss on a    │
│               │ time to first token vs        │ long prompt; long  │
│               │ generation vs tools; queue    │ answers; slow      │
│               │ wait for runs                 │ tool; queue        │
│               │                               │ backlog; provider  │
│               │                               │ latency            │
├───────────────┼───────────────────────────────┼────────────────────┤
│ "It stopped   │ Stop reason (`max_tokens`?) → │ `max_tokens` too   │
│ mid-sentence" │ stream events → client errors │ low; dropped       │
│               │                               │ connection without │
│               │                               │ resume (Part 15.9) │
├───────────────┼───────────────────────────────┼────────────────────┤
│ "It refused"  │ Stop reason, refusal details  │ Prompt too         │
│               │ if present, moderation logs   │ restrictive;       │
│               │                               │ provider safety    │
│               │                               │ classifier;        │
│               │                               │ injected content   │
├───────────────┼───────────────────────────────┼────────────────────┤
│ "It cost too  │ Tokens by type on the span;   │ Cache-breaker;     │
│ much"         │ cache read share; number of   │ runaway agent      │
│               │ calls in the trace            │ loop; huge         │
│               │                               │ retrieved context  │
├───────────────┼───────────────────────────────┼────────────────────┤
│ "It did       │ Tool spans and executor       │ Prompt injection;  │
│ something it  │ decisions; tainted context;   │ missing permission │
│ shouldn't"    │ approvals                     │ check (Part 14.7)  │
└───────────────┴───────────────────────────────┴────────────────────┘
```

### From a bad answer to a regression test

Every reported failure should end as an eval case, so it can't come back unnoticed:

```ts
// src/observability/replay.ts
/**
 * Everything needed to reproduce one answer, recorded per request (Part 14.12: IDs and versions in
 * the general store; content only in the restricted store, behind an access check).
 */
export interface RequestRecord {
  traceId: string;
  feature: string;
  promptVersion: string;
  model: string;
  effort: string;
  retrievedChunkIds: string[];
  historyMessageIds: string[];
  toolCalls: { name: string; ok: boolean }[];
  stopReason: string;
  userComplaint?: string;       // e.g. thumbs-down comment
}

export interface ReplayCase {
  id: string;
  tags: string[];
  input: { promptVersion: string; model: string; effort: string; chunkIds: string[]; historyIds: string[] };
  expectation: string;          // written by the person who triages the case
}

/**
 * Turn a production failure into a golden-dataset case (Part 13.7): pin the exact versions and
 * context, so the eval reproduces the same conditions and the fix can be verified before release.
 */
export function toReplayCase(r: RequestRecord, expectation: string): ReplayCase {
  const tags = [r.feature, `stop:${r.stopReason}`];
  if (r.retrievedChunkIds.length === 0) tags.push("empty-retrieval");
  if (r.toolCalls.some((t) => !t.ok)) tags.push("tool-error");
  if (r.userComplaint) tags.push("user-reported");
  return {
    id: `prod-${r.traceId.slice(0, 12)}`,
    tags,
    input: { promptVersion: r.promptVersion, model: r.model, effort: r.effort, chunkIds: r.retrievedChunkIds, historyIds: r.historyMessageIds },
    expectation,
  };
}
```

**Actual output** (from `quality-slo.test.ts`: a user reported "It said my order doesn't exist"; the trace showed
the order-search tool failed and retrieval found nothing):

```text
{
 "id": "prod-7b884e81c3f0",
 "tags": [
  "support_chat",
  "stop:end_turn",
  "empty-retrieval",
  "tool-error",
  "user-reported"
 ],
 "input": {
  "promptVersion": "support@2026-11-27.1",
  "model": "claude-opus-5-5",
  "effort": "low",
  "chunkIds": [],
  "historyIds": [
   "m_881",
   "m_882"
  ]
 },
 "expectation": "When order search fails, say the lookup failed and offer to retry; never claim the order doesn't exist."
}
```

**The loop:** the case pins the prompt version, model, effort and context IDs, so the eval runner (Part 13.8) can
rebuild the same request; the expectation is written by the person who triaged it; the fix (a prompt rule, a tool
error message the model can't misread, Part 9.7) is merged only when this case passes. Content is resolved from
IDs inside the eval environment, under the same access rules as the restricted store, and personal data is
redacted before the case joins a shared dataset (Part 13.7).

**🎯 Senior insight:** the fastest debugging tool for LLM features is **diffing**: this answer vs a good one for
the same question, this prompt version vs the previous one, this trace vs a fast one. Store enough IDs and versions
to make those comparisons possible, and debugging turns from guesswork into reading.

---

## 17.11 Incident management for AI features

🟢 **Essential** · `[App engineering]`

**What it is:** the process for detecting, responding to and learning from production problems. You already have
one for your web app; AI features need a few extra incident types and playbooks.

### AI incident types

```text
┌──────────────┬───────────────────────┬─────────────────────────────┐
│ Incident     │ Detected by           │ First actions               │
╞══════════════╪═══════════════════════╪═════════════════════════════╡
│ Provider     │ SLO burn, breaker     │ Confirm fallback is         │
│ outage or    │ open, provider status │ serving; show degraded-mode │
│ degradation  │ page                  │ message; communicate (Part  │
│              │                       │ 15.10)                      │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Rate limits  │ 429 kinds (Part       │ Spend cap: raise limit or   │
│ or spend cap │ 16.11), budget alert  │ pause features by priority; │
│              │                       │ rate: shed bulk work, move  │
│              │                       │ to batches                  │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Quality      │ Canary signals,       │ Kill switch back to the     │
│ regression   │ feedback spike,       │ stable prompt (Part 15.5);  │
│              │ support tickets       │ collect examples as eval    │
│              │                       │ cases                       │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Cost         │ Spike or cache-drop   │ Find feature and version;   │
│ explosion    │ alert (Part 16.12)    │ roll back; cap the feature; │
│              │                       │ check for loops or abuse    │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Prompt       │ Canary leak, filter   │ Disable the affected tool   │
│ injection or │ violation,            │ or feature; preserve logs;  │
│ data         │ denied-tool spikes,   │ security and privacy        │
│ exposure     │ reports (Part 14)     │ process                     │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Harmful or   │ Moderation alerts,    │ Block the pattern           │
│ embarrassing │ social media, support │ (moderation, output         │
│ output       │                       │ checks); review similar     │
│              │                       │ traces; communicate         │
├──────────────┼───────────────────────┼─────────────────────────────┤
│ Retrieval or │ Empty-retrieval       │ Fall back to the previous   │
│ index        │ spike, freshness lag  │ index alias; fix ingestion  │
│ failure      │                       │ (Part 15.6)                 │
└──────────────┴───────────────────────┴─────────────────────────────┘
```

### Prepare before the incident

- **Kill switches** per feature and per prompt version, usable without a deploy (Part 15.5).
- **Degraded modes** designed in advance: "assistant unavailable, search the help center" (Part 15.12).
- **Runbooks** for each incident type above, linked from the alert.
- **Access paths:** who can read restricted content during an incident, and how that access is logged.
- **Provider contacts and status pages**, and the request IDs your traces record (support needs them).

### During and after

```mermaid
flowchart LR
    D["Detect<br/>(SLO burn, alert, report)"] --> T["Triage: user impact,<br/>severity, owner"]
    T --> M["Mitigate first:<br/>kill switch, fallback,<br/>degrade, cap"]
    M --> I["Investigate:<br/>traces, versions, diffs"]
    I --> F["Fix + eval cases<br/>(17.10)"]
    F --> R["Review: blameless,<br/>actions with owners"]
    R -.-> P["Prevent: new alert,<br/>test, guardrail"]
```

**How to read it:** **mitigate before you investigate**: switching back to the stable prompt or the fallback
provider takes a minute and stops the harm, while finding the root cause can take hours. The review produces
concrete actions, usually a new eval case, a new alert or a new guardrail, so the same incident can't recur
silently.

**Severity, adapted for AI:** weigh **harm** as well as availability. A wrong refund policy shown to thousands of
customers, or another customer's data in an answer, is a top-severity incident even if every request returned
`200 OK`.

**🎯 Senior insight:** many AI incidents are **gradual** rather than sudden: a model update that slowly raises
refusals, an index that drifts out of date, a cost that creeps up. Schedule a short weekly review of the quality
and cost dashboards per feature; it catches the incidents that never trip an alert.

---

## Common mistakes

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Mistake                     │ Fix                                  │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Only monitoring HTTP status │ Track outcomes (refusal, truncation, │
│ and latency                 │ fallback), quality signals and cost  │
│                             │ (17.5, 17.6)                         │
├─────────────────────────────┼──────────────────────────────────────┤
│ No trace ID in logs         │ Logger mixin with trace and span IDs │
│                             │ (17.2)                               │
├─────────────────────────────┼──────────────────────────────────────┤
│ Logging full prompts in the │ Metadata everywhere; content in a    │
│ general log tool            │ restricted store (17.3)              │
├─────────────────────────────┼──────────────────────────────────────┤
│ Mixing the API's            │ The API excludes cache tokens; the   │
│ `input_tokens` with         │ span includes them (17.4)            │
│ `gen_ai.usage.input_tokens` │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ User IDs or request IDs as  │ Low-cardinality labels only;         │
│ metric labels               │ per-user analysis in logs (17.4)     │
├─────────────────────────────┼──────────────────────────────────────┤
│ Span names containing user  │ Operation names; data in attributes  │
│ input                       │ (17.7)                               │
├─────────────────────────────┼──────────────────────────────────────┤
│ Queue workers starting new  │ Inject the trace context into job    │
│ traces                      │ data; extract in the worker (17.7)   │
├─────────────────────────────┼──────────────────────────────────────┤
│ Hard-coding the GenAI       │ They're still "Development"; check   │
│ metric names as permanent   │ your backend's expectations (17.4)   │
├─────────────────────────────┼──────────────────────────────────────┤
│ Alerting on every provider  │ SLO burn-rate alerts; causes on      │
│ error                       │ dashboards (17.9)                    │
├─────────────────────────────┼──────────────────────────────────────┤
│ Relying on thumbs-down to   │ Leading automatic signals first;     │
│ detect regressions          │ feedback confirms (17.6)             │
├─────────────────────────────┼──────────────────────────────────────┤
│ Fixing reported bad answers │ Turn each into a replayable eval     │
│ without a test              │ case (17.10)                         │
├─────────────────────────────┼──────────────────────────────────────┤
│ Investigating before        │ Kill switch or fallback first        │
│ mitigating                  │ (17.11)                              │
├─────────────────────────────┼──────────────────────────────────────┤
│ Not flushing telemetry on   │ Shut down tracer and meter providers │
│ shutdown                    │ in the `SIGTERM` handler (17.7)      │
└─────────────────────────────┴──────────────────────────────────────┘
```

---

## Summary

- GenAI observability adds **answer quality, tokens and cost, prompt and model versions, retrieval and tool
  context** to the classic logs, metrics and traces, all linked by the **trace ID**.
- **Logs:** one structured `llm_call` event per model call with a fixed schema, plus trace IDs on every line.
- **Content:** metadata everywhere; prompts and answers only redacted or in a restricted, short-retention store.
  Content capture is opt-in in the OpenTelemetry conventions and in Anthropic's SDK tracing.
- **Metrics:** duration and time to first chunk as histograms; tokens, cost and outcomes as counters; labels with low
  cardinality. Know which "input tokens" a number means.
- **Errors** include refusals, truncation, invalid output, fallbacks and blocked outputs, graphed as rates.
- **Quality:** uncited answers, refusals and empty retrieval as leading signals; feedback and sampled judge scores to
  confirm; significance tests for canary vs stable.
- **Tracing:** OpenTelemetry with a resource, a parent-based sampler and batch export; the Anthropic SDK's own spans
  nest under yours and propagate `traceparent`; trace context travels to workers in job data.
- **Tools:** instrument with OpenTelemetry, then choose general and LLM-specific backends, ideally behind a Collector.
- **SLOs and burn-rate alerts** protect users with few, meaningful pages; dashboards serve each audience.
- **Debugging** follows the symptom through the trace and ends with a replayable eval case.
- **Incidents:** mitigate first (kill switch, fallback, degrade), then investigate, then add tests and alerts.

---

## Revision checklist

- [ ] I can explain what GenAI observability adds to logs, metrics and traces.
- [ ] I can add trace and span IDs to every log line.
- [ ] I can define a structured `llm_call` log event and list its fields.
- [ ] I can explain how to log prompts and responses without creating a privacy problem.
- [ ] I can record GenAI duration, token and cost metrics with low-cardinality labels.
- [ ] I can explain the difference between the API's `usage.input_tokens` and `gen_ai.usage.input_tokens`.
- [ ] I can list the GenAI-specific error outcomes and why each matters.
- [ ] I can compute quality signals and compare a canary with stable using a significance test.
- [ ] I can set up OpenTelemetry tracing and metrics in an Express API and a worker.
- [ ] I can explain the spans the Anthropic SDK emits and how `traceparent` links them.
- [ ] I can propagate a trace through a queue job.
- [ ] I can compare general observability backends with LLM-specific platforms.
- [ ] I can define an SLO, compute burn rates and choose between paging and a ticket.
- [ ] I can debug a wrong, slow, truncated, refused or expensive answer from its trace.
- [ ] I can turn a production failure into a replayable eval case.
- [ ] I can run an AI incident: detect, mitigate, investigate, fix, review.

---

## Related files

- Previous: [16-Cost-and-Performance-Optimization.md](16-Cost-and-Performance-Optimization.md) (cost and latency metrics)
- Next: [18-Senior-FullStack-GenAI-Interview-Reference.md](18-Senior-FullStack-GenAI-Interview-Reference.md)
- Logging, usage events, cancellation: [06-FullStack-GenAI-Development.md](06-FullStack-GenAI-Development.md) (6.16, 6.19, 6.21)
- Citations and retrieval: [08-RAG.md](08-RAG.md) (8.9)
- Tool errors: [09-AI-Agents-and-Tool-Calling.md](09-AI-Agents-and-Tool-Calling.md) (9.7)
- Evals, golden datasets, judges, feedback: [13-AI-Evaluation-and-Testing.md](13-AI-Evaluation-and-Testing.md) (13.7, 13.8, 13.13, 13.15)
- Secure logging and security events: [14-GenAI-Security.md](14-GenAI-Security.md) (14.6, 14.7, 14.12)
- Prompt rollout, workers, fallback, shutdown: [15-Production-Architecture-and-System-Design.md](15-Production-Architecture-and-System-Design.md) (15.5, 15.8–15.12)
- Back to: [00-README.md](00-README.md)

**Sources (checked 2026-11-28)**

- OpenTelemetry GenAI semantic conventions (spans, metrics, token metrics; status Development) — https://github.com/open-telemetry/semantic-conventions-genai
- OpenTelemetry JavaScript (tracing, metrics, exporters, auto-instrumentation) — https://opentelemetry.io/docs/languages/js/
- W3C Trace Context (`traceparent`) — https://www.w3.org/TR/trace-context/
- Anthropic OpenTelemetry tracing (SDK tracing, content modes, API tracing destinations; beta) — https://platform.claude.com/docs
- Anthropic TypeScript SDK — https://github.com/anthropics/anthropic-sdk-typescript
- pino — https://getpino.io
- Google SRE Workbook, *Alerting on SLOs* (multi-window, multi-burn-rate alerts) — https://sre.google/workbook/alerting-on-slos/
- Google SRE Book, *Postmortem Culture* — https://sre.google/sre-book/postmortem-culture/
- Langfuse — https://langfuse.com · LangSmith — https://docs.smith.langchain.com · Arize Phoenix — https://phoenix.arize.com · Braintrust — https://www.braintrust.dev · Helicone — https://www.helicone.ai
- roadmap.sh AI Engineer (AI observability) — https://roadmap.sh/ai-engineer
