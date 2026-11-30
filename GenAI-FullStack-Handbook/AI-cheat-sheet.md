# AI Cheat Sheet — GenAI for Full Stack Engineers

> Short notes for a quick glance. Each section links to the handbook Part with the full explanation and code.
> Numbers (prices, limits) were checked in November 2026 and change often; verify before relying on them.

**Contents:** [Core terms](#1-core-terms) · [How an LLM call works](#2-how-an-llm-call-works) · [What to build](#3-what-to-build-call-workflow-agent) · [API integration](#4-api-integration) · [Prompting](#5-prompting) · [Embeddings and vector DBs](#6-embeddings-and-vector-databases) · [RAG](#7-rag) · [Agents and tools](#8-agents-and-tool-calling) · [MCP](#9-mcp) · [Security](#10-security) · [Evaluation](#11-evaluation-and-testing) · [Architecture](#12-production-architecture) · [Reliability](#13-reliability) · [Cost](#14-cost) · [Latency](#15-latency) · [Scale and rate limits](#16-scale-and-rate-limits) · [Observability](#17-observability) · [Key numbers](#18-key-numbers) · [Top mistakes](#19-top-mistakes) · [Interview one-liners](#20-interview-one-liners)

---

## 1. Core terms

→ Parts [01](01-GenAI-Fundamentals.md), [02](02-AI-and-ML-Foundations.md), [03](03-LLM-Fundamentals.md)

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Term          │ In one line                                        │
╞═══════════════╪════════════════════════════════════════════════════╡
│ LLM           │ Model that predicts the next token, trained on     │
│               │ huge text, then tuned to follow instructions       │
├───────────────┼────────────────────────────────────────────────────┤
│ Token         │ Sub-word piece of text (about 3/4 of an English    │
│               │ word); you pay per token                           │
├───────────────┼────────────────────────────────────────────────────┤
│ Context       │ Everything the model sees in one request: system,  │
│ window        │ history, documents, question                       │
├───────────────┼────────────────────────────────────────────────────┤
│ Inference     │ Using a trained model (what apps do); training is  │
│               │ building it (rarely your job)                      │
├───────────────┼────────────────────────────────────────────────────┤
│ Temperature / │ Randomness of generation; same input can give      │
│ sampling      │ different outputs                                  │
├───────────────┼────────────────────────────────────────────────────┤
│ Reasoning     │ Model spends extra output tokens thinking first;   │
│ (thinking)    │ better on hard tasks, slower, costlier             │
├───────────────┼────────────────────────────────────────────────────┤
│ Effort        │ Setting that controls how much a reasoning model   │
│               │ thinks                                             │
├───────────────┼────────────────────────────────────────────────────┤
│ Hallucination │ Fluent, confident text that isn't grounded in      │
│               │ facts                                              │
├───────────────┼────────────────────────────────────────────────────┤
│ Knowledge     │ Model knows nothing after its training data ends   │
│ cutoff        │                                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Embedding     │ Vector of numbers representing meaning; similar    │
│               │ texts are close together                           │
├───────────────┼────────────────────────────────────────────────────┤
│ RAG           │ Retrieve relevant documents and put them in the    │
│               │ prompt so answers are grounded                     │
├───────────────┼────────────────────────────────────────────────────┤
│ Tool calling  │ Model returns a structured request to run a        │
│               │ function; your code runs it                        │
├───────────────┼────────────────────────────────────────────────────┤
│ Agent         │ Loop where the model chooses the next tool call    │
│               │ until the task is done                             │
├───────────────┼────────────────────────────────────────────────────┤
│ MCP           │ Standard protocol to connect AI apps to external   │
│               │ tools and data                                     │
├───────────────┼────────────────────────────────────────────────────┤
│ Fine-tuning   │ Extra training to change behaviour or style; not   │
│               │ for adding changing facts                          │
├───────────────┼────────────────────────────────────────────────────┤
│ Eval          │ Statistical test of model behaviour on a dataset   │
│               │ for your task                                      │
└───────────────┴────────────────────────────────────────────────────┘
```

---

## 2. How an LLM call works

→ Parts [03](03-LLM-Fundamentals.md), [04](04-LLM-API-Integration.md)

```text
Browser → your backend
        → builds [system + history + context + question]
        → provider API → model generates tokens
        → stream back → validate → show
```

- **Roles:** `system` (your rules), `user` (input), `assistant` (model replies), tool results.
- **Usage fields** on every response: uncached input, cache writes, cache reads, output. Store them.
- **Always check the stop reason** before using the content:

```text
┌────────────┬──────────────────┬────────────────────────────────────┐
│ Stop       │ Meaning          │ Do                                 │
│ reason     │                  │                                    │
╞════════════╪══════════════════╪════════════════════════════════════╡
│ end_turn   │ Finished         │ Use the answer                     │
│            │ normally         │                                    │
├────────────┼──────────────────┼────────────────────────────────────┤
│ max_tokens │ Cut off at the   │ Treat as failure; raise limit or   │
│            │ limit            │ shorten answers                    │
├────────────┼──────────────────┼────────────────────────────────────┤
│ tool_use   │ Model wants a    │ Validate, authorize, execute,      │
│            │ tool run         │ return result                      │
├────────────┼──────────────────┼────────────────────────────────────┤
│ refusal    │ Model declined   │ Show a polite message; log it      │
└────────────┴──────────────────┴────────────────────────────────────┘
```

---

## 3. What to build: call, workflow, agent

→ Parts [08](08-RAG.md), [09](09-AI-Agents-and-Tool-Calling.md)

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Situation                       │ Build                            │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Classify, extract, summarize,   │ Single call (with structured     │
│ answer one question             │ output)                          │
├─────────────────────────────────┼──────────────────────────────────┤
│ Steps are known in advance      │ Workflow in code with a few      │
│                                 │ model calls                      │
├─────────────────────────────────┼──────────────────────────────────┤
│ Path depends on what it finds;  │ Agent with limits and approvals  │
│ mistakes recoverable            │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Needs your private or fresh     │ RAG                              │
│ knowledge                       │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Needs consistent style or       │ Consider fine-tuning (after      │
│ narrow skill at scale           │ prompting + RAG + evals)         │
├─────────────────────────────────┼──────────────────────────────────┤
│ Deterministic rule or           │ No LLM: plain code               │
│ calculation                     │                                  │
└─────────────────────────────────┴──────────────────────────────────┘
```

```text
┌─────────────┬─────────────────────────┬────────────────────────────┐
│ Option      │ Good for                │ Weak at                    │
╞═════════════╪═════════════════════════╪════════════════════════════╡
│ RAG         │ Fresh, private, citable │ Depends on retrieval       │
│             │ facts                   │ quality                    │
├─────────────┼─────────────────────────┼────────────────────────────┤
│ Long        │ Small sets of           │ Cost, latency, precision   │
│ context     │ documents, simple setup │ at scale                   │
├─────────────┼─────────────────────────┼────────────────────────────┤
│ Fine-tuning │ Behaviour, format,      │ Changing facts; needs data │
│             │ narrow tasks            │ and retraining             │
└─────────────┴─────────────────────────┴────────────────────────────┘
```

---

## 4. API integration

→ Part [04](04-LLM-API-Integration.md)

- Keys **only on the server** (env vars / secrets manager). Never in `VITE_` or `NEXT_PUBLIC_` variables.
- Wrap providers behind **your own interface** (adapters) → easy fallback, tests, migration.
- Every call: **timeout**, **retry only retryable errors** with exponential backoff + jitter, check stop reason.
- **Structured output** guarantees shape, not correctness: still validate IDs, amounts, rules in code.
- **Stream** long answers (better UX, avoids HTTP timeouts).

```text
┌────────────────────────────────────┬────────────────────────────┐
│ Error                              │ Retry?                     │
╞════════════════════════════════════╪════════════════════════════╡
│ 429 rate limit (with retry-after)  │ Yes, after the wait        │
├────────────────────────────────────┼────────────────────────────┤
│ 429 spend cap (no retry-after)     │ No: alert a person         │
├────────────────────────────────────┼────────────────────────────┤
│ 408, 5xx, network, timeout         │ Yes, with backoff          │
├────────────────────────────────────┼────────────────────────────┤
│ 400 bad request, 401/403 auth, 404 │ No                         │
├────────────────────────────────────┼────────────────────────────┤
│ Refusal                            │ No (not an error to retry) │
└────────────────────────────────────┴────────────────────────────┘
```

---

## 5. Prompting

→ Part [05](05-Prompt-Engineering.md)

**Anatomy of a production prompt:** role and task → rules → examples (few-shot) → data in labelled blocks → output format.

- Prompts are **code**: version them (`support@2026-11-20.3`), test with evals, canary, kill switch.
- Untrusted data goes **after** instructions, inside delimiters it can't forge.
- **Stable content first, volatile last** (keeps prompt caching working).
- Prompts can't enforce security or business rules → code does.
- Shorten answers with an **output shape** in the prompt, not with `max_tokens`.

---

## 6. Embeddings and vector databases

→ Parts [07](07-Embeddings-and-Vector-Databases.md), [12](12-Database-and-AI-Data-Management.md)

- Similarity = **cosine** (direction) or dot product (same for normalized vectors).
- Embeddings capture topic, **not negation or intent** reliably ("cancel" vs "don't cancel" look similar).
- Vectors from different models **aren't comparable** → new model = re-embed (build new index, switch alias).
- **ANN indexes** (HNSW, IVF) trade a little recall for speed.
- **Filter inside the query** (tenant, permissions, status), then re-check hits in code.
- Start with **pgvector** / MongoDB Atlas Vector Search; dedicated vector DB when scale requires.
- Vectors of private text are **sensitive data**.
- Raw size: chunks × dimensions × 4 bytes (8M × 1,536 ≈ 49 GB).

---

## 7. RAG

→ Part [08](08-RAG.md)

```text
Offline: load → extract → clean/scan → chunk → embed
         → store (+ tenant, ACL, metadata)
Online:  question → (rewrite) → embed
         → hybrid search + permission filter → rerank → top few
         → prompt with labelled chunks
         → answer with citations, or "I don't know"
```

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Symptom                     │ Usual fix                            │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Can't find codes, names,    │ Hybrid search (keyword + vector)     │
│ IDs                         │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Right doc retrieved but     │ Reranking                            │
│ ranked low                  │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Vague questions miss        │ Query rewriting / multi-query        │
├─────────────────────────────┼──────────────────────────────────────┤
│ Chunks lose context         │ Better chunking, parent-child        │
│                             │ retrieval                            │
├─────────────────────────────┼──────────────────────────────────────┤
│ Answers from memory         │ Require citations; allow "not found" │
├─────────────────────────────┼──────────────────────────────────────┤
│ Wrong user's documents      │ Permission filter in query +         │
│                             │ re-check                             │
├─────────────────────────────┼──────────────────────────────────────┤
│ Stale answers               │ Event-driven re-indexing, deletions  │
│                             │ propagate                            │
└─────────────────────────────┴──────────────────────────────────────┘
```

**Rule:** measure **retrieval** (hit@k, recall@k, MRR) and **generation** (faithfulness, citations) separately.

---

## 8. Agents and tool calling

→ Part [09](09-AI-Agents-and-Tool-Calling.md)

- The model **requests**; your **executor** validates, authorizes, runs. The executor is the security boundary.
- Tools: **narrow**, clear names, strict schemas, small outputs, readable errors.
- Run independent tool calls **in parallel**; return **all** results in **one** message; failures as `is_error`.
- **Limits:** max iterations, tool calls, tokens, time, money.
- **Approvals** for destructive or external actions; show the exact action.
- Long runs = **durable jobs**: checkpoint, pause for approval, resume anywhere.
- Prefer a **workflow** when steps are known.

---

## 9. MCP

→ Part [10](10-MCP.md)

- **Host** (AI app) → **client** → **server** exposing **tools**, **resources**, **prompts**.
- Transports: **stdio** (local) and **HTTP** (remote, needs OAuth / auth).
- Use it to make your product usable from many AI assistants; for your own app's agent, direct tool calling is simpler.
- Risks: tool poisoning, changed descriptions, cross-server exfiltration → trusted, pinned, allowlisted servers.

---

## 10. Security

→ Part [14](14-GenAI-Security.md)

**Rule #1:** the LLM is **not a trust boundary**. Assume it can be convinced to do anything its tools and context allow.

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ Threat                       │ Main defence                        │
╞══════════════════════════════╪═════════════════════════════════════╡
│ Direct prompt injection /    │ Server-owned prompt; limit what a   │
│ jailbreak                    │ jailbroken model can do             │
├──────────────────────────────┼─────────────────────────────────────┤
│ Indirect injection (docs,    │ Clean hidden chars, wrap untrusted  │
│ emails, pages, tool results) │ data, taint tracking, approvals     │
├──────────────────────────────┼─────────────────────────────────────┤
│ Data exfiltration via        │ Block images, allowlist link hosts, │
│ images/links                 │ CSP                                 │
├──────────────────────────────┼─────────────────────────────────────┤
│ Excessive agency             │ User-scoped tools, effect classes,  │
│                              │ approvals, limits                   │
├──────────────────────────────┼─────────────────────────────────────┤
│ Cross-tenant leaks in RAG    │ Filter in query + re-check; scoped  │
│                              │ cache keys                          │
├──────────────────────────────┼─────────────────────────────────────┤
│ Key leaks                    │ Server only, secret scanning,       │
│                              │ rotation, spend limits              │
├──────────────────────────────┼─────────────────────────────────────┤
│ Denial of wallet             │ Rate, spend and concurrency limits  │
│                              │ per user                            │
├──────────────────────────────┼─────────────────────────────────────┤
│ Harmful content              │ Moderation with your own thresholds │
├──────────────────────────────┼─────────────────────────────────────┤
│ Sensitive logs               │ Metadata everywhere; content in     │
│                              │ restricted store                    │
└──────────────────────────────┴─────────────────────────────────────┘
```

**Lethal trifecta:** private data + untrusted content + way to send data out → never all three without human approval.

**OWASP Top 10 for LLM Apps (2026):** prompt injection · sensitive info disclosure · excessive agency · supply chain · data and model
poisoning · unbounded consumption · misinformation · hidden context exposure · vector and embedding weaknesses · improper output handling.

---

## 11. Evaluation and testing

→ Part [13](13-AI-Evaluation-and-Testing.md)

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Tests                      │ Evals                                 │
╞════════════════════════════╪═══════════════════════════════════════╡
│ Your code around the model │ The model's behaviour on your task    │
├────────────────────────────┼───────────────────────────────────────┤
│ Deterministic, mocked      │ Statistical, real model               │
│ model                      │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Every commit               │ Every prompt / model / retrieval      │
│                            │ change                                │
├────────────────────────────┼───────────────────────────────────────┤
│ Pass or fail               │ A rate vs a baseline                  │
└────────────────────────────┴───────────────────────────────────────┘
```

- **Golden dataset:** realistic, tagged, edge cases, past failures, versioned, privacy-reviewed.
- **Graders:** code checks first; LLM judge with binary rubric, **calibrated** against human labels.
- **Metrics:** accuracy, relevance, groundedness, faithfulness, hallucination rate, citation accuracy, tool-use correctness.
- **After release:** canary vs stable, production signals, sampled judging, feedback → new eval cases.

---

## 12. Production architecture

→ Parts [06](06-FullStack-GenAI-Development.md), [15](15-Production-Architecture-and-System-Design.md)

```text
React → edge/gateway → stateless API (auth, validation, limits)
      → AI service (prompts, retrieval, tools, output checks)
      → resilient LLM client (deadlines, breakers, fallback)
      → providers
      → workers via queues (long runs, ingestion, batch)
      → data stores
      + observability, security, config everywhere
```

- **Backend owns** anything correct, secure or billed; frontend makes waiting pleasant.
- **Long work = job**, not request. Resumable streaming: worker → Redis Stream → SSE with `Last-Event-ID`.
- **Prompts/models = versioned config** with canary % and kill switch.
- **Composition root:** one file wires concrete providers → easy swap and testing.

---

## 13. Reliability

→ Part [15](15-Production-Architecture-and-System-Design.md)

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Tool             │ What it does                                    │
╞══════════════════╪═════════════════════════════════════════════════╡
│ Deadline         │ Give up on an attempt after N seconds           │
├──────────────────┼─────────────────────────────────────────────────┤
│ Retry (one layer │ Backoff + jitter, retryable errors only         │
│ only)            │                                                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ Circuit breaker  │ Skip an unhealthy provider instantly; test      │
│                  │ again later                                     │
├──────────────────┼─────────────────────────────────────────────────┤
│ Bulkhead         │ Cap concurrent calls per dependency; reject     │
│                  │ fast when full                                  │
├──────────────────┼─────────────────────────────────────────────────┤
│ Fallback         │ Another platform, provider, smaller model,      │
│                  │ cached or non-AI answer                         │
├──────────────────┼─────────────────────────────────────────────────┤
│ Degraded mode    │ Honest message; rest of the app still works     │
└──────────────────┴─────────────────────────────────────────────────┘
```

- **Slow** provider is worse than **down**: deadlines + bulkheads turn slow into fast failure.
- Streams fall back **only before the first token**.
- **Readiness checks never include the LLM provider.**
- Refusal or truncation spikes are outages too.

---

## 14. Cost

→ Part [16](16-Cost-and-Performance-Optimization.md)

```text
cost = uncached input × input price
     + cache writes   × write price
     + cache reads    × read price
     + output tokens  × output price
```

- Output costs **~5×** input; **thinking tokens are output**.
- `usage.input_tokens` = uncached only; total prompt = uncached + writes + reads.

**Lever order:** prompt caching → trim input → output shape → batch API → lower effort → smaller model → routing/cascades.

- Free wins first; quality trade-offs **only with evals**.
- Judge **cost per completed task**, on the hard cases.
- Attribute cost per feature; alert on spikes, budget projection and **cache read share drops**.

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Prompt caching    │ Detail                                         │
│ rule              │                                                │
╞═══════════════════╪════════════════════════════════════════════════╡
│ Works by          │ Exact prefix match: tools → system → messages  │
├───────────────────┼────────────────────────────────────────────────┤
│ Put first         │ Stable instructions, examples, tools (sorted)  │
├───────────────────┼────────────────────────────────────────────────┤
│ Put last          │ Timestamps, user names, per-request data       │
├───────────────────┼────────────────────────────────────────────────┤
│ Breaks it         │ Changing effort, thinking, tools, output       │
│                   │ format, model                                  │
├───────────────────┼────────────────────────────────────────────────┤
│ Verify            │ `cache_read_input_tokens > 0` on repeated      │
│                   │ requests                                       │
└───────────────────┴────────────────────────────────────────────────┘
```

---

## 15. Latency

→ Part [16](16-Cost-and-Performance-Optimization.md)

```text
task time ≈ calls × time to first token
          + output tokens ÷ output speed
          + time outside the model (tools, retrieval, queues)
```

```text
┌────────────────┬───────────────────────────────────────────────────┐
│ Slow part      │ Lever                                             │
╞════════════════╪═══════════════════════════════════════════════════╡
│ Time to first  │ Prompt caching, shorter uncached prompt, less     │
│ token          │ work before the call                              │
├────────────────┼───────────────────────────────────────────────────┤
│ Thinking       │ Lower effort on routes that don't need it         │
├────────────────┼───────────────────────────────────────────────────┤
│ Generation     │ Shorter answers (output shape); faster model or   │
│                │ fast mode (costs more)                            │
├────────────────┼───────────────────────────────────────────────────┤
│ Tools /        │ Parallel calls, caching, timeouts                 │
│ retrieval      │                                                   │
├────────────────┼───────────────────────────────────────────────────┤
│ Feels slow     │ Stream, progress messages, answer first           │
└────────────────┴───────────────────────────────────────────────────┘
```

- Report **p50 / p95 / p99**, never averages.

---

## 16. Scale and rate limits

→ Parts [15](15-Production-Architecture-and-System-Design.md), [16](16-Cost-and-Performance-Optimization.md)

```text
Little's law: concurrent streams
              = requests per second × seconds per request
Example:      10 req/s × 9 s = 90 open streams
```

- Size the API tier by **open streams**, not CPU; autoscale on streams and **queue depth**.
- Real ceiling = provider **RPM / input tokens per min / output tokens per min**.
- Anthropic: **cache reads don't count** toward input tokens per minute → caching raises throughput.
- Queues add **patience**, not capacity. Separate interactive and bulk queues.
- Sudden traffic growth can hit **ramp limits**; ramp up gradually.

---

## 17. Observability

→ Part [17](17-Observability-and-Monitoring.md)

**For any bad answer, find in minutes:** prompt version · model + effort · retrieved chunk IDs · tool calls · latency breakdown · cost · trace ID.

```text
┌───────────────────────────────────┬────────────────────────────────┐
│ Record                            │ Where                          │
╞═══════════════════════════════════╪════════════════════════════════╡
│ One `llm_call` event per model    │ Structured logs (with          │
│ call                              │ trace_id)                      │
├───────────────────────────────────┼────────────────────────────────┤
│ Duration, TTFT, tokens, cost,     │ Metrics (low-cardinality       │
│ outcomes                          │ labels only)                   │
├───────────────────────────────────┼────────────────────────────────┤
│ API → retrieval → model → tools → │ One OpenTelemetry trace        │
│ worker                            │                                │
├───────────────────────────────────┼────────────────────────────────┤
│ Prompts and answers               │ Restricted store, short        │
│                                   │ retention                      │
└───────────────────────────────────┴────────────────────────────────┘
```

- OpenTelemetry GenAI attributes: `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.usage.input_tokens` (**includes cache**), `gen_ai.usage.output_tokens`.
- Leading quality signals: uncited answers, refusals, empty retrieval. Feedback confirms.
- Alert on **SLO burn rate**, cost anomalies, cache drops, security events.
- Incidents: **mitigate first** (kill switch, fallback), then investigate; every failure → eval case.

---

## 18. Key numbers

Checked November 2026. USD per million tokens unless noted.

```text
┌────────────────────────────────────────────────────────────────────┐
│ Model: Claude Opus 5.5                                             │
╞════════════╤═══════════════════════════════════════════════════════╡
│ Input      │ $4                                                    │
├────────────┼───────────────────────────────────────────────────────┤
│ Cache read │ $0.20                                                 │
├────────────┼───────────────────────────────────────────────────────┤
│ Output     │ $20                                                   │
├────────────┴───────────────────────────────────────────────────────┤
│ Model: Claude Sonnet 5.5                                           │
╞════════════╤═══════════════════════════════════════════════════════╡
│ Input      │ $2                                                    │
├────────────┼───────────────────────────────────────────────────────┤
│ Cache read │ $0.10                                                 │
├────────────┼───────────────────────────────────────────────────────┤
│ Output     │ $10                                                   │
├────────────┴───────────────────────────────────────────────────────┤
│ Model: Claude Haiku 5.5 (prompt up to 100K)                        │
╞════════════╤═══════════════════════════════════════════════════════╡
│ Input      │ $0.10                                                 │
├────────────┼───────────────────────────────────────────────────────┤
│ Cache read │ $0.01                                                 │
├────────────┼───────────────────────────────────────────────────────┤
│ Output     │ $0.50                                                 │
├────────────┴───────────────────────────────────────────────────────┤
│ Model: OpenAI text-embedding-3-small                               │
╞════════════╤═══════════════════════════════════════════════════════╡
│ Input      │ $0.02                                                 │
├────────────┼───────────────────────────────────────────────────────┤
│ Cache read │ n/a                                                   │
├────────────┼───────────────────────────────────────────────────────┤
│ Output     │ n/a                                                   │
└────────────┴───────────────────────────────────────────────────────┘
```

```text
┌─────────────────────────────────────┬──────────────────────────────┐
│ Rule                                │ Value                        │
╞═════════════════════════════════════╪══════════════════════════════╡
│ Cache write (5-min TTL / 1-hour     │ 1.25x / 2x input price       │
│ TTL)                                │                              │
├─────────────────────────────────────┼──────────────────────────────┤
│ Cache break-even                    │ 1 read (5-min) / 2 reads     │
│                                     │ (1-hour)                     │
├─────────────────────────────────────┼──────────────────────────────┤
│ Minimum cacheable prefix (current   │ 512 tokens                   │
│ Claude models)                      │                              │
├─────────────────────────────────────┼──────────────────────────────┤
│ Batch API discount                  │ 50% on all tokens, stacks    │
│                                     │ with caching                 │
├─────────────────────────────────────┼──────────────────────────────┤
│ Batch completion                    │ Most within 1 hour, max 24   │
│                                     │ hours                        │
├─────────────────────────────────────┼──────────────────────────────┤
│ US-only inference (`inference_geo`) │ 1.1x                         │
├─────────────────────────────────────┼──────────────────────────────┤
│ Haiku 5.5 prompt over 100K tokens   │ Higher rates for the whole   │
│                                     │ request                      │
├─────────────────────────────────────┼──────────────────────────────┤
│ Tokens per English word             │ About 1.3 (varies by         │
│                                     │ tokenizer)                   │
└─────────────────────────────────────┴──────────────────────────────┘
```

---

## 19. Top mistakes

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ Mistake                      │ Instead                             │
╞══════════════════════════════╪═════════════════════════════════════╡
│ Trusting the prompt for      │ Permissions, approvals, output      │
│ security                     │ checks in code                      │
├──────────────────────────────┼─────────────────────────────────────┤
│ Calling the provider from    │ Backend only                        │
│ the browser                  │                                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ Retrying everything          │ Retryable errors only, one retry    │
│                              │ layer, deadlines                    │
├──────────────────────────────┼─────────────────────────────────────┤
│ Not checking stop reason     │ Handle truncation and refusal       │
│                              │ explicitly                          │
├──────────────────────────────┼─────────────────────────────────────┤
│ Timestamps / user data at    │ Volatile data last; verify cache    │
│ prompt start                 │ reads                               │
├──────────────────────────────┼─────────────────────────────────────┤
│ Top-20 chunks "to be safe"   │ Rerank, keep few, measure           │
├──────────────────────────────┼─────────────────────────────────────┤
│ Vector search without tenant │ Filter in query + re-check          │
│ filter                       │                                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ Agent when steps are known   │ Workflow                            │
├──────────────────────────────┼─────────────────────────────────────┤
│ Agent without limits         │ Iterations, tokens, time, approvals │
├──────────────────────────────┼─────────────────────────────────────┤
│ Testing on a few examples    │ Golden dataset + baseline in CI     │
├──────────────────────────────┼─────────────────────────────────────┤
│ Cheaper model before free    │ Caching, trimming, batching first   │
│ wins                         │                                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ Averages for latency         │ p95 / p99                           │
├──────────────────────────────┼─────────────────────────────────────┤
│ Full prompts in general logs │ Restricted content store            │
├──────────────────────────────┼─────────────────────────────────────┤
│ LLM in readiness checks      │ Own dependencies only               │
├──────────────────────────────┼─────────────────────────────────────┤
│ Shipping prompt changes to   │ Canary + kill switch                │
│ 100%                         │                                     │
└──────────────────────────────┴─────────────────────────────────────┘
```

---

## 20. Interview one-liners

→ Part [18](18-Senior-FullStack-GenAI-Interview-Reference.md)

- **Answer shape:** mechanism → why it matters → trade-off → what I'd do in production.
- **LLM:** next-token predictor; sampling means variance; treat as powerful but unreliable.
- **RAG:** most failures are retrieval; measure retrieval and generation separately.
- **Agents:** loop of tool calls; use only when steps can't be written down; limits + approvals.
- **Security:** model isn't a trust boundary; contain damage with permissions.
- **Evals:** tests check code, evals measure behaviour; baseline + CI.
- **Cost:** caching first, model swap last; cost per completed task.
- **Scale:** Little's law + tokens per minute vs provider limits.
- **Reliability:** deadlines, breakers, bulkheads, evaluated fallbacks, honest degraded mode.
- **System design:** clarify → how much AI → estimate → design → deep dives → quality/safety → operations.

---

Back to: [00-README.md](00-README.md)
