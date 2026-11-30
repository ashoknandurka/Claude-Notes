# Part 18 — Senior Full Stack GenAI Interview Reference

> **Goal of this Part:** turn Parts 1–17 into interview-ready reasoning. For every major topic you get what
> senior engineers understand, the concepts interviewers expect, common misconceptions, the key trade-offs,
> likely follow-up questions with model answers, and a two-minute explanation you can practise out loud.
> Then come five complete GenAI system-design walkthroughs with real capacity and cost estimates, live-coding
> exercises with tested solutions, debugging scenarios, and judgment questions.
>
> **Prerequisites:** Parts 01–17. Each topic links to the Part that covers it in depth.
> **Next:** nothing; this is the final core Part. Optional: 19-Multimodal-AI.md *(planned)*.

**Labels:** `[Concept]` · `[Provider API]` · `[App engineering]`.

> **Verified November 2026.** The live-coding solutions (18.25) were executed with Vitest 5.1 on Node 22 and
> type-check with TypeScript 7.0 against `@anthropic-ai/sdk` 1.14 (tool-loop test through a fake HTTP layer).
> The system-design estimates (18.20–18.24) were computed by a script using the prices verified in Part 16
> (Anthropic and OpenAI pricing pages, 2026-11-28). Prices and limits change; in an interview, show the
> **method** and state your assumptions.

---

## Table of contents

- [18.1 How to use this Part, and how senior GenAI interviews work](#181-how-to-use-this-part-and-how-senior-genai-interviews-work)
- Topic cards: [18.2 Fundamentals](#182-genai-and-llm-fundamentals) · [18.3 LLM API integration](#183-llm-api-integration) · [18.4 Prompting](#184-prompt-and-context-engineering) · [18.5 Embeddings](#185-embeddings) · [18.6 Vector databases](#186-vector-databases) · [18.7 RAG](#187-rag) · [18.8 Agents](#188-ai-agents) · [18.9 Tool calling](#189-tool-calling) · [18.10 MCP](#1810-mcp) · [18.11 Security](#1811-genai-security) · [18.12 Evaluation](#1812-evaluation-and-testing) · [18.13 Architecture](#1813-production-architecture) · [18.14 Scalability](#1814-scalability) · [18.15 Reliability](#1815-reliability) · [18.16 Cost](#1816-cost-optimization) · [18.17 Performance](#1817-performance-and-latency) · [18.18 Observability and data](#1818-observability-and-data-management)
- [18.19 A system design framework for GenAI](#1819-a-system-design-framework-for-genai)
- Walkthroughs: [18.20 Support assistant](#1820-walkthrough-1-customer-support-assistant) · [18.21 Enterprise document Q&A](#1821-walkthrough-2-multi-tenant-document-qa) · [18.22 AI-powered search](#1822-walkthrough-3-ai-powered-product-search) · [18.23 IT helpdesk agent](#1823-walkthrough-4-it-helpdesk-agent) · [18.24 Meeting summaries at scale](#1824-walkthrough-5-meeting-summaries-at-scale)
- [18.25 Live-coding exercises](#1825-live-coding-exercises)
- [18.26 Debugging and incident scenarios](#1826-debugging-and-incident-scenarios)
- [18.27 Judgment questions](#1827-judgment-questions)
- [Common interview mistakes](#common-interview-mistakes) · [Summary](#summary) · [Revision checklist](#revision-checklist) · [Related files](#related-files)

---

## 18.1 How to use this Part, and how senior GenAI interviews work

🟢 **Essential** · `[Concept]`

**What interviewers test for a senior full stack GenAI role** is rarely "do you know what RAG stands for". It's
whether you can **build, ship and run** AI features responsibly: make sound trade-offs, anticipate failure, and
explain your reasoning to engineers and non-engineers.

```text
┌───────────┬────────────────────┬───────────────────────────────────┐
│ Round     │ What it looks like │ What earns "senior"               │
╞═══════════╪════════════════════╪═══════════════════════════════════╡
│ Concepts  │ "How does RAG      │ Explaining mechanisms and limits, │
│           │ work? When would   │ not definitions; saying when not  │
│           │ you fine-tune?"    │ to use something                  │
├───────────┼────────────────────┼───────────────────────────────────┤
│ System    │ "Design a support  │ Clarifying requirements,          │
│ design    │ assistant for 2M   │ estimating load and cost,         │
│           │ customers"         │ handling failure, evaluation and  │
│           │                    │ security from the start           │
├───────────┼────────────────────┼───────────────────────────────────┤
│ Live      │ "Implement         │ Correct edge cases (overlap, zero │
│ coding    │ chunking", "write  │ vectors, retries, limits), tests, │
│           │ the tool loop"     │ clean interfaces                  │
├───────────┼────────────────────┼───────────────────────────────────┤
│ Debugging │ "The bill          │ A systematic path from symptom to │
│           │ doubled", "answers │ cause using traces, versions and  │
│           │ got worse after    │ evals                             │
│           │ reindexing"        │                                   │
├───────────┼────────────────────┼───────────────────────────────────┤
│ Judgment  │ "Should we use AI  │ Product sense, risk awareness,    │
│           │ here?", "How do    │ measurable success criteria       │
│           │ you ship safely?"  │                                   │
└───────────┴────────────────────┴───────────────────────────────────┘
```

**How to practise with this Part:**

1. For each topic card, read the **two-minute explanation**, close the page, and say it out loud. Record yourself
   once; you'll notice where you hesitate.
2. Answer each **follow-up question** before reading the model answer. Then compare reasoning, not wording.
3. For the system designs, set a 40-minute timer and do your own design first, including the numbers.
4. Write the live-coding exercises from scratch in an editor, with tests, in under 20 minutes each.

**A good answer has a shape:** *mechanism* (how it works) → *why it matters* → *trade-off or failure mode* →
*what I'd do in production*. Interviewers listen for the last two.

---

## 18.2 GenAI and LLM fundamentals

🟢 **Essential** · `[Concept]` · Deep dive: Parts [01](01-GenAI-Fundamentals.md), [02](02-AI-and-ML-Foundations.md), [03](03-LLM-Fundamentals.md)

**What seniors understand**

- An LLM is a **next-token predictor** trained on huge text corpora, then post-trained (instruction tuning,
  preference training) to follow instructions. Everything it "knows" is a statistical pattern in its weights, frozen
  at a **knowledge cutoff**.
- **Generation is sampling:** the same input can produce different outputs. That is why you test with evals, not
  single examples, and why deterministic code must surround the model.
- The **context window** is the model's entire working memory for a request. It's measured in tokens, costs money per
  token, and quality can degrade when the relevant part is buried in a long context.
- **Hallucinations** are fluent, confident text that isn't grounded in facts. They're a property of how the model
  generates, not a bug you can patch; you reduce them with grounding (RAG), constraints and verification.
- **Reasoning models** spend extra output tokens thinking before answering; that improves hard tasks and costs latency
  and money. Effort settings let you choose per route.

**Concepts interviewers expect:** token, tokenizer, context window, training vs inference, pretraining vs
fine-tuning, temperature and sampling, max output tokens and stop reasons, hallucination, knowledge cutoff,
embeddings, transformer and attention (conceptually), open-weight vs proprietary models.

**Common misconceptions**

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Misconception         │ Reality                                    │
╞═══════════════════════╪════════════════════════════════════════════╡
│ "The model looks      │ Without tools or RAG it only generates     │
│ things up"            │ from patterns in its weights               │
├───────────────────────┼────────────────────────────────────────────┤
│ "Temperature 0 makes  │ It reduces variation; providers don't      │
│ it deterministic"     │ guarantee identical outputs, and many      │
│                       │ current models no longer accept sampling   │
│                       │ parameters                                 │
├───────────────────────┼────────────────────────────────────────────┤
│ "A bigger context     │ Long contexts cost more and relevant       │
│ window means it       │ details can be missed; retrieval and       │
│ remembers everything  │ ordering still matter                      │
│ equally"              │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ "Fine-tuning teaches  │ Fine-tuning shapes behaviour and style;    │
│ it our documents"     │ facts that change belong in retrieval      │
├───────────────────────┼────────────────────────────────────────────┤
│ "Tokens are words"    │ Tokens are sub-word pieces; counts vary by │
│                       │ tokenizer and language                     │
└───────────────────────┴────────────────────────────────────────────┘
```

**Trade-offs**

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Choice                    │ Trade-off                              │
╞═══════════════════════════╪════════════════════════════════════════╡
│ Larger vs smaller model   │ Capability vs cost and latency;        │
│                           │ measure on your task                   │
├───────────────────────────┼────────────────────────────────────────┤
│ Higher vs lower reasoning │ Quality on hard tasks vs tokens and    │
│ effort                    │ time                                   │
├───────────────────────────┼────────────────────────────────────────┤
│ Long context vs retrieval │ Simplicity vs cost, latency and        │
│                           │ precision                              │
├───────────────────────────┼────────────────────────────────────────┤
│ Hosted API vs self-hosted │ Speed to market and quality vs         │
│ open-weight model         │ control, data locality and ops burden  │
└───────────────────────────┴────────────────────────────────────────┘
```

**Follow-up questions**

**Q: Why can't we just make the model stop hallucinating?** Because hallucination comes from the same mechanism that
makes the model useful: producing the most plausible continuation. The model has no built-in notion of "I don't have
evidence for this". You reduce it by giving it evidence (retrieval), asking it to cite sources and allowing "I don't
know", constraining output formats, verifying claims in code where possible, and measuring the hallucination rate with
evals (Part 13.12). You design the product so a wrong answer is caught or is low-impact.

**Q: When does fine-tuning make sense for an application team?** When you need consistent behaviour or format that
prompting can't reach, a specialized task with lots of labelled examples, or a smaller, cheaper model to match a bigger
one on a narrow task. Not for adding knowledge that changes; that's retrieval. And only after prompt engineering, RAG
and evals have shown where the remaining gap is, because fine-tuning adds a training pipeline, versioning and
re-evaluation for every base-model update.

**Q: How would you explain tokens to a product manager?** "The model reads and writes in small pieces called tokens,
roughly three-quarters of a word in English. We pay per token in and out, and every model has a maximum number it can
hold at once. Long documents and long answers cost more and take longer."

**How to explain it in 2 minutes**

> "An LLM predicts the next token given everything before it, one token at a time. It learned language and a lot of world
> knowledge in pretraining, then was tuned to follow instructions. Because it generates by sampling, the same question can
> give different answers, and it can produce fluent text that isn't true. It only sees what's in its context window for
> that request, which is limited and billed per token. So as an engineer I treat it as a powerful but unreliable component:
> I give it the right context, constrain its output, validate what comes back, and measure quality with evals instead of
> trusting a few good examples."

---

## 18.3 LLM API integration

🟢 **Essential** · `[Provider API]` + `[App engineering]` · Deep dive: Part [04](04-LLM-API-Integration.md)

**What seniors understand**

- The provider is a **remote, rate-limited, sometimes failing dependency**. Every call needs a timeout, a retry policy
  for retryable errors only, and a plan for when it fails.
- **Success isn't only HTTP 200:** a response can be truncated (`max_tokens`), refused, or return invalid structured
  output. Check the stop reason before using content.
- Keep provider SDKs **behind your own interface** (adapter pattern), so fallback, testing and migration touch one place.
- **Structured outputs** (JSON Schema, Zod) turn text into typed data, but a valid shape is not a correct value;
  business rules still need code.
- **Streaming** is a UX and timeout decision; it also changes how you handle errors and cancellation.

**Concepts interviewers expect:** messages and roles, system prompts, streaming (SSE), structured outputs, tool use,
usage fields, rate limits (RPM, input and output tokens per minute), retryable vs non-retryable errors, exponential
backoff with jitter, idempotency, provider fallback, API key management.

**Common misconceptions**

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Misconception         │ Reality                                    │
╞═══════════════════════╪════════════════════════════════════════════╡
│ "Retry everything a   │ Retrying 400s, auth errors or refusals     │
│ few times"            │ wastes money and time; retry               │
│                       │ 408/429/5xx/network only, with backoff and │
│                       │ jitter                                     │
├───────────────────────┼────────────────────────────────────────────┤
│ "Structured output    │ It guarantees shape; values like IDs and   │
│ means the data is     │ amounts must be checked against your data  │
│ right"                │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ "Fallback to another  │ Prompts, tool formats and quality differ;  │
│ provider is a config  │ the fallback route needs its own evals     │
│ switch"               │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ "The client can call  │ It exposes keys and gives up validation,   │
│ the provider directly │ limits and logging                         │
│ to save latency"      │                                            │
└───────────────────────┴────────────────────────────────────────────┘
```

**Trade-offs**

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Choice                 │ Trade-off                                 │
╞════════════════════════╪═══════════════════════════════════════════╡
│ Provider SDK vs a      │ Full access to provider features vs       │
│ framework abstraction  │ portability and less code (Part 11)       │
├────────────────────────┼───────────────────────────────────────────┤
│ Streaming vs single    │ Perceived speed vs simpler handling,      │
│ response               │ validation and caching                    │
├────────────────────────┼───────────────────────────────────────────┤
│ One provider vs        │ Simplicity and one cache vs resilience    │
│ multi-provider         │ and negotiating power                     │
├────────────────────────┼───────────────────────────────────────────┤
│ SDK retries vs your    │ Convenience vs control; choose one layer  │
│ own retry layer        │ so retries don't multiply                 │
└────────────────────────┴───────────────────────────────────────────┘
```

**Follow-up questions**

**Q: How do you handle a 429?** First, find out which kind it is. A normal rate limit comes with a `retry-after` header:
wait that long, back off, and reduce concurrency. A sudden-growth limit means ramp traffic up more gradually. A spend cap
won't clear on retry, so alert a person (Part 16.11). Architecturally, queue and smooth bursts, cache to reduce counted
tokens, and separate bulk work into batches so it doesn't compete with interactive traffic.

**Q: The provider takes 60 seconds to respond during an incident. What happens to your app?** Without deadlines, requests
pile up and hold connections, worker slots and memory until the whole service degrades. With per-attempt deadlines, a
circuit breaker per provider, a bulkhead limiting concurrent calls, and a fallback route, requests fail fast or move to the
fallback, and the rest of the app keeps working (Part 15.10, 15.11).

**Q: How do you keep API keys safe in a React app?** The browser never holds the provider key. The React app authenticates
to my backend; the backend calls the provider with a key from a secrets manager. I watch for build-time variables that end
up in the bundle (`VITE_`, `NEXT_PUBLIC_`), scan for secrets in CI, set spend limits, and have a rotation runbook
(Part 14.9).

**How to explain it in 2 minutes**

> "I integrate the model like any critical third-party API, with extra care because it's slow, expensive and its answers
> vary. Calls go through a small client interface with provider adapters behind it. Every call has a deadline, retries only
> on retryable errors with backoff and jitter, and checks the stop reason, so truncation and refusals are handled rather than
> shown as answers. I use structured outputs where code consumes the result and still validate business rules. Keys live on
> the server, and I track tokens and cost per call from the usage data so I know what each feature costs."

---

## 18.4 Prompt and context engineering

🟢 **Essential** · `[Concept]` + `[App engineering]` · Deep dive: Part [05](05-Prompt-Engineering.md)

**What seniors understand**

- A production prompt is **code**: versioned, reviewed, tested with evals, rolled out gradually and rolled back
  instantly (Part 15.5).
- **Context engineering** matters more than clever wording: what goes into the window, in what order, how it's labelled,
  and what stays out (cost, distraction, injection risk).
- Clear structure beats tricks: role and task, rules, examples, data in labelled blocks, the output format. Few-shot
  examples are powerful and also bias the model toward their patterns.
- Prompts can't enforce security or business rules; code must (Part 14).
- **Prompt changes interact with caching:** stable instructions first, volatile data last (Part 16.5).

**Concepts interviewers expect:** system vs user prompts, zero-shot and few-shot, role prompting, delimiters, output
constraints, structured outputs, chain-of-thought vs reasoning models, prompt templates and injection of variables,
prompt versioning, evaluation-driven iteration, prompt injection.

**Common misconceptions**

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Misconception        │ Reality                                     │
╞══════════════════════╪═════════════════════════════════════════════╡
│ "A better prompt     │ Prompts reduce risk; permissions and output │
│ will fix injection"  │ checks contain it                           │
├──────────────────────┼─────────────────────────────────────────────┤
│ "More instructions   │ Long, contradictory prompts confuse models; │
│ are safer"           │ delete rules that don't earn their place    │
├──────────────────────┼─────────────────────────────────────────────┤
│ "Prompt engineering  │ It's an eval-driven loop: dataset, change,  │
│ is trial and error"  │ measure, keep or revert                     │
├──────────────────────┼─────────────────────────────────────────────┤
│ "The same prompt     │ Models differ; re-run evals on every model  │
│ works across models" │ change                                      │
└──────────────────────┴─────────────────────────────────────────────┘
```

**Trade-offs**

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Choice               │ Trade-off                                   │
╞══════════════════════╪═════════════════════════════════════════════╡
│ More few-shot        │ Better format adherence vs more tokens and  │
│ examples             │ bias toward examples                        │
├──────────────────────┼─────────────────────────────────────────────┤
│ Long system prompt   │ Fewer edge-case failures vs cost (mitigated │
│                      │ by caching) and harder maintenance          │
├──────────────────────┼─────────────────────────────────────────────┤
│ Prompts in code vs   │ Reviewable and tested vs instant rollout    │
│ in a config store    │ without deploys (often: both)               │
└──────────────────────┴─────────────────────────────────────────────┘
```

**Follow-up questions**

**Q: How do you know a prompt change is an improvement?** I run it against a golden dataset that covers normal cases, edge
cases and past failures, with graders matched to each criterion, and compare to the current version's baseline. If it
passes, I canary it to a small share of users and compare production signals (refusals, uncited answers, feedback) before
rolling out (Parts 13, 15.5, 17.6).

**Q: How do you insert user-supplied data into a prompt safely?** As data, not instructions: inside clearly labelled
delimiters whose names the data can't forge (Part 14.3's nonce tags), after the instructions, with a rule that content
inside is never an instruction. Then I make sure nothing the model can be talked into causes harm: tools scoped to the user,
approvals, output validation.

**How to explain it in 2 minutes**

> "I treat prompts as versioned code. A good prompt states the task, the rules, examples and the exact output format, and
> puts untrusted data in labelled blocks after the instructions. But wording is only part of it; the bigger lever is context:
> giving the model exactly the information it needs and nothing else, in a cache-friendly order. Every change goes through an
> eval suite and a canary rollout, and anything that must be guaranteed, like permissions or limits, is enforced in code, not
> requested in the prompt."

---

## 18.5 Embeddings

🟢 **Essential** · `[Concept]` · Deep dive: Part [07](07-Embeddings-and-Vector-Databases.md)

**What seniors understand**

- An embedding maps text to a vector so that **similar meaning ends up close together**. Similarity is measured with
  cosine similarity or dot product (equal for normalized vectors).
- Embeddings capture topical similarity, **not truth, negation or intent** reliably: "cancel my order" and "don't cancel my
  order" can be very close (Part 16.6).
- Vectors from different models are **not comparable**; changing the model means re-embedding everything, so plan
  versioned indexes.
- Dimensions trade quality for storage and speed; some models support shortened vectors.
- Embeddings of private text are **sensitive data**: protect them like the source.

**Concepts interviewers expect:** embedding model, dimensions, cosine similarity, dot product, normalization, semantic vs
keyword search, chunking before embedding, embedding drift and re-indexing, multilingual embeddings.

**Common misconceptions**

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Misconception          │ Reality                                   │
╞════════════════════════╪═══════════════════════════════════════════╡
│ "Similarity score 0.9  │ Scores are relative to the model and      │
│ means correct"         │ corpus; thresholds must be tuned per      │
│                        │ index                                     │
├────────────────────────┼───────────────────────────────────────────┤
│ "Semantic search       │ Exact codes, names and IDs often need     │
│ replaces keyword       │ keyword matching: use hybrid              │
│ search"                │                                           │
├────────────────────────┼───────────────────────────────────────────┤
│ "Embeddings are        │ Text can be partly reconstructed from     │
│ anonymous"             │ embeddings                                │
└────────────────────────┴───────────────────────────────────────────┘
```

**Follow-up questions**

**Q: Your search can't find documents by product code "XJ-200". Why?** Embedding models represent meaning, and a code like
that carries little meaning, so its nearest neighbours are fuzzy. Add keyword search (BM25 or a full-text index) and combine
the results with reciprocal rank fusion (hybrid search, Part 8.11), and consider extracting codes into metadata fields for
exact filters.

**Q: How do you switch to a better embedding model on a live system?** Build a new index with the new model alongside the old
one, backfill in batches, evaluate retrieval on the golden set for both, then switch an alias or feature flag, keep the old
index for rollback, and delete it later. Queries must use the same model as the index they search.

**How to explain it in 2 minutes**

> "An embedding model turns text into a list of numbers where texts with similar meaning are close together, so I can search
> by meaning by comparing vectors with cosine similarity. It's great for paraphrases and fuzzy questions, weaker for exact
> codes and for subtle meaning flips like negation, so I usually combine it with keyword search. Each model's vectors only
> work with that model, so changing models means re-embedding, which I do with versioned indexes."

---

## 18.6 Vector databases

🟢 **Essential** · `[Concept]` + `[App engineering]` · Deep dive: Parts [07](07-Embeddings-and-Vector-Databases.md), [12](12-Database-and-AI-Data-Management.md)

**What seniors understand**

- A vector database stores vectors with metadata and answers **nearest-neighbour** queries quickly with approximate indexes
  (HNSW, IVF), trading a little recall for large speedups.
- **Metadata filtering** is where real systems succeed or fail: tenant, permissions, document status, dates. Filter during
  search (pre-filtering), not only afterwards.
- Choosing a store is mostly an **operational** decision: pgvector in an existing Postgres is often enough; dedicated stores
  help at very large scale or with special features.
- Vectors are derived data: keep the source of truth elsewhere, and make deletion and permission changes propagate.

**Concepts interviewers expect:** ANN, HNSW and its parameters (recall vs speed vs memory), IVF, exact vs approximate search,
pre-filter vs post-filter, hybrid search, namespaces and multi-tenancy, index rebuilds, quantization.

**Common misconceptions**

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Misconception     │ Reality                                        │
╞═══════════════════╪════════════════════════════════════════════════╡
│ "We need a        │ pgvector or MongoDB Atlas Vector Search often  │
│ dedicated vector  │ suffice and keep data, transactions and        │
│ database"         │ permissions together                           │
├───────────────────┼────────────────────────────────────────────────┤
│ "Post-filtering   │ You may filter out most of the top-k and       │
│ by permission is  │ return too few results; and a bug leaks data   │
│ fine"             │                                                │
├───────────────────┼────────────────────────────────────────────────┤
│ "ANN results are  │ They're approximate; measure recall on your    │
│ exact"            │ data                                           │
└───────────────────┴────────────────────────────────────────────────┘
```

**Trade-offs**

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Choice                   │ Trade-off                               │
╞══════════════════════════╪═════════════════════════════════════════╡
│ pgvector vs dedicated    │ One system, SQL, row-level security vs  │
│ vector DB                │ scale features and managed vector       │
│                          │ operations                              │
├──────────────────────────┼─────────────────────────────────────────┤
│ HNSW vs IVF              │ Better recall and latency vs lower      │
│                          │ memory and faster builds                │
├──────────────────────────┼─────────────────────────────────────────┤
│ One index per tenant vs  │ Strong isolation vs operational         │
│ shared index with        │ overhead for many small tenants         │
│ filters                  │                                         │
└──────────────────────────┴─────────────────────────────────────────┘
```

**Follow-up questions**

**Q: How do you enforce document permissions in vector search?** Store tenant and ACL principals on every chunk, build the
filter from the authenticated session (never the request body), apply it inside the vector query, and re-check each hit in
code so a broken filter can't leak data. In Postgres I can also enforce it with row-level security (Parts 12.8, 14.8).

**Q: Memory estimate for 8 million chunks?** At 1,536 dimensions in float32, that's 8M × 1,536 × 4 bytes ≈ 49 GB for the raw
vectors, before index overhead. With 512 dimensions it's about 16 GB. That informs whether shortened vectors, quantization or
partitioning are needed (18.21).

**How to explain it in 2 minutes**

> "A vector database stores embeddings and finds the nearest ones to a query vector fast, using approximate indexes like HNSW
> that trade a little accuracy for speed. In practice the hard part isn't similarity, it's filtering: every query must be
> restricted to the right tenant and permissions inside the search. I usually start with pgvector in our existing Postgres, so
> permissions, transactions and backups come for free, and move to a dedicated store only when scale or features require it."

---

## 18.7 RAG

🟢 **Essential** · `[Concept]` + `[App engineering]` · Deep dive: Part [08](08-RAG.md)

**What seniors understand**

- RAG = **retrieve relevant content, put it in the prompt, generate a grounded answer with citations**. It adds fresh and
  private knowledge without training.
- Most RAG failures are **retrieval** failures: wrong chunking, missing documents, no keyword search, no reranking, broken
  filters. Measure retrieval and generation separately.
- The system must handle **"not found"**: an answer from memory when retrieval found nothing is the classic hallucination.
- Ingestion is a pipeline with real engineering: extraction, cleaning, chunking, metadata, deduplication, updates and
  deletions, permission sync, injection scanning.
- Advanced techniques (hybrid search, reranking, query rewriting, parent-child chunks) each fix a specific failure; add them
  when evals show that failure.

**Concepts interviewers expect:** ingestion, chunking (size, overlap, structure-aware), embedding, retrieval, top-k, hybrid
search, reranking, query rewriting and multi-query, context construction, citations, groundedness and faithfulness,
retrieval metrics (hit@k, recall@k, MRR), RAG vs long context vs fine-tuning.

**Common misconceptions**

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Misconception         │ Reality                                    │
╞═══════════════════════╪════════════════════════════════════════════╡
│ "Bigger chunks give   │ Too big dilutes relevance and costs        │
│ more context, so      │ tokens; too small loses meaning. Tune with │
│ better answers"       │ evals                                      │
├───────────────────────┼────────────────────────────────────────────┤
│ "Retrieve top 20 to   │ More noise, more cost, more chances for    │
│ be safe"              │ the model to use the wrong passage; rerank │
│                       │ and keep few                               │
├───────────────────────┼────────────────────────────────────────────┤
│ "Long-context models  │ Long context helps, but cost, latency,     │
│ make RAG obsolete"    │ freshness, permissions and precision still │
│                       │ favour retrieval at scale                  │
├───────────────────────┼────────────────────────────────────────────┤
│ "Citations prove the  │ Check that cited passages support the      │
│ answer is right"      │ claims (faithfulness)                      │
└───────────────────────┴────────────────────────────────────────────┘
```

**Trade-offs**

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Choice          │ Trade-off                                        │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Small vs large  │ Precision vs context completeness (parent-child  │
│ chunks          │ retrieval combines both)                         │
├─────────────────┼──────────────────────────────────────────────────┤
│ Reranking       │ Better relevance vs added latency (100–300 ms)   │
│                 │ and cost                                         │
├─────────────────┼──────────────────────────────────────────────────┤
│ Query rewriting │ Better recall for vague questions vs an extra    │
│                 │ model call                                       │
├─────────────────┼──────────────────────────────────────────────────┤
│ RAG vs          │ Fresh, citable facts vs consistent style and     │
│ fine-tuning     │ behaviour                                        │
└─────────────────┴──────────────────────────────────────────────────┘
```

**Follow-up questions**

**Q: Answers are wrong. How do you find out whether retrieval or generation is at fault?** Look at the retrieved chunks for
failing cases (trace attributes with chunk IDs, Part 17.7). If the right passage isn't retrieved, it's retrieval: check
chunking, keyword coverage, filters, reranking. If it is retrieved but the answer is wrong, it's generation: check the prompt,
context order and length, and whether the model is told to answer only from sources. My eval suite scores both stages
separately (Part 13.11).

**Q: How do you keep the index up to date when documents change?** Event-driven ingestion: a change in the source system
enqueues a re-index of that document, keyed by document version so retries are idempotent, deleting old chunks and writing new
ones. Permission changes update chunk metadata quickly; deletions propagate to chunks, vectors and caches (Parts 12.9, 12.13).

**How to explain it in 2 minutes**

> "RAG lets the model answer from our own up-to-date documents. Offline, we extract and clean documents, split them into
> chunks, embed them and store them with metadata like tenant and permissions. At question time we search with the user's
> permissions, usually combining keyword and vector search and reranking, put the best few chunks in the prompt, and ask the
> model to answer only from them with citations, or say it doesn't know. When answers are wrong, it's usually retrieval, so I
> measure retrieval and generation separately and fix the stage that fails."

---
## 18.8 AI agents

🟢 **Essential** · `[Concept]` + `[App engineering]` · Deep dive: Part [09](09-AI-Agents-and-Tool-Calling.md)

**What seniors understand**

- An agent is a **loop**: the model decides the next action (often a tool call), your code executes it, the result goes back,
  and the loop continues until the task is done or a limit is hit.
- Agents trade **predictability for flexibility**. When the steps are known, a workflow in code is cheaper, faster, easier to
  test and safer.
- Every loop needs **limits** (iterations, tool calls, tokens, time, money) and a clean way to stop.
- The executor, not the prompt, is the **security boundary**: tools run with the user's permissions, risky actions need
  approval (Part 14.7).
- Long-running agents are **durable jobs**: checkpoint state, pause for approvals, resume on any worker (Part 15.16).

**Concepts interviewers expect:** agent loop, planning and acting, observations, ReAct, tool schemas, state and memory,
orchestration patterns (router, orchestrator-workers, evaluator-optimizer), multi-agent systems, human-in-the-loop, max
iterations, managed agent platforms, when not to use an agent.

**Common misconceptions**

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Misconception          │ Reality                                   │
╞════════════════════════╪═══════════════════════════════════════════╡
│ "Agents are the        │ Most features are a single call or a      │
│ default architecture   │ fixed workflow; agents are for open-ended │
│ for AI features"       │ tasks                                     │
├────────────────────────┼───────────────────────────────────────────┤
│ "More agents means     │ Multi-agent setups multiply cost and      │
│ better results"        │ failure modes; use them for genuinely     │
│                        │ parallel or separable work                │
├────────────────────────┼───────────────────────────────────────────┤
│ "The model will stop   │ It may loop or give up early; enforce     │
│ when it's done"        │ limits and detect lack of progress        │
├────────────────────────┼───────────────────────────────────────────┤
│ "Telling the agent to  │ Permissions and approvals in code do      │
│ be careful prevents    │                                           │
│ bad actions"           │                                           │
└────────────────────────┴───────────────────────────────────────────┘
```

**Trade-offs**

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Choice                    │ Trade-off                              │
╞═══════════════════════════╪════════════════════════════════════════╡
│ Agent vs fixed workflow   │ Handles variety vs cost, latency and   │
│                           │ predictability                         │
├───────────────────────────┼────────────────────────────────────────┤
│ Autonomy vs approvals     │ Speed vs safety and user trust         │
├───────────────────────────┼────────────────────────────────────────┤
│ One agent vs orchestrator │ Simplicity and shared context vs       │
│ with workers              │ parallelism and cheaper workers        │
├───────────────────────────┼────────────────────────────────────────┤
│ Self-hosted loop vs       │ Control and portability vs less        │
│ managed agent platform    │ infrastructure to run                  │
└───────────────────────────┴────────────────────────────────────────┘
```

**Follow-up questions**

**Q: How do you stop an agent from looping forever?** Hard limits on iterations, tool calls, tokens and wall-clock time; detection
of repeated identical calls; a budget that the model is told about where the provider supports it; and when a limit hits, a
graceful end that closes pending tool calls and tells the user what was done (Part 9.11).

**Q: When would you choose a workflow over an agent?** When I can write the steps down: "classify the ticket, look up the order,
draft a reply" is a workflow with one or two model calls. An agent earns its cost when the path depends on what it finds, such as
investigating an issue across several systems, and when mistakes are recoverable.

**How to explain it in 2 minutes**

> "An agent is a loop where the model picks the next tool to call, my code runs it, and the result goes back until the task is
> done. That flexibility costs money, latency and predictability, so I only use an agent when the steps can't be written down in
> advance; otherwise a workflow is better. Every agent has limits on iterations, tokens and time, runs tools with the user's own
> permissions, asks for approval before risky actions, and runs as a durable job so it survives restarts and can wait for a
> human."

---

## 18.9 Tool calling

🟢 **Essential** · `[Provider API]` + `[App engineering]` · Deep dive: Part [09](09-AI-Agents-and-Tool-Calling.md)

**What seniors understand**

- The model **doesn't run tools**: it returns a structured request (tool name and JSON arguments). Your code validates, authorizes,
  executes and returns the result.
- **Tool design is API design** for a model: clear names and descriptions, narrow purposes, strict schemas, small useful outputs,
  and errors the model can act on.
- **Arguments are untrusted input**: validate with a schema and business rules; never pass them to SQL, shells or URLs unchecked.
- Independent tool calls can run **in parallel**; return all results together, and mark failures as errors instead of dropping them.

**Concepts interviewers expect:** function calling, JSON Schema, strict mode, tool choice, parallel tool calls, tool results and error
results, idempotent tools, side effects and approvals, tool output size, MCP as a way to share tools.

**Common misconceptions**

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Misconception              │ Reality                               │
╞════════════════════════════╪═══════════════════════════════════════╡
│ "If the model calls a      │ The request may come from injected    │
│ tool, the user wanted it"  │ content; authorize every call         │
├────────────────────────────┼───────────────────────────────────────┤
│ "Return the whole API      │ Large outputs cost tokens and         │
│ response to the model"     │ distract; return the fields that      │
│                            │ matter                                │
├────────────────────────────┼───────────────────────────────────────┤
│ "Throw on tool failure"    │ Return an error result the model can  │
│                            │ read and recover from                 │
└────────────────────────────┴───────────────────────────────────────┘
```

**Follow-up questions**

**Q: How do you design a refund tool for an AI agent?** Narrow: `issue_refund(orderId, amount, reason)`, with the order looked up using
the signed-in user's permissions, amount checked against the order total and policy, idempotency key per request, always behind a
human approval card that shows the exact amount and order, and an audit log entry. The model can propose; code and a person decide
(Part 14.7).

**Q: A tool takes 20 seconds. What do you do?** Make it asynchronous if possible (return "started, ID x" and let the agent check
later), run independent tools in parallel, set a timeout with a clear error result, stream progress to the user, and cache results for
repeated reads.

**How to explain it in 2 minutes**

> "With tool calling, the model replies with a structured request to call one of the functions I described, with JSON arguments. My
> backend validates the arguments, checks the user's permissions, runs the function and sends the result back, and the model uses it to
> continue. Because the model's request can be influenced by untrusted text, I treat arguments as untrusted input, keep tools narrow,
> require approval for consequential actions, and return compact results and readable errors."

---

## 18.10 MCP

🟡 **Good to know** · `[Concept]` + `[Provider API]` · Deep dive: Part [10](10-MCP.md)

**What seniors understand**

- The **Model Context Protocol** standardizes how AI applications discover and call tools, read resources and use prompt templates
  from external **servers**, so one integration works with many AI hosts.
- It's JSON-RPC over stdio (local) or HTTP (remote). Remote servers need real **authentication and authorization** (OAuth).
- Connecting a third-party MCP server means trusting its **tool descriptions and results**: tool poisoning, changed descriptions and
  cross-server exfiltration are real risks.
- MCP doesn't replace your REST APIs; it's an adapter layer for AI clients.

**Concepts interviewers expect:** host, client, server; tools, resources, prompts; discovery; transports; OAuth for remote servers;
tool allowlists; MCP vs function calling vs REST.

**Common misconceptions**

```text
┌─────────────────────┬──────────────────────────────────────────────┐
│ Misconception       │ Reality                                      │
╞═════════════════════╪══════════════════════════════════════════════╡
│ "MCP makes tools    │ It standardizes the connection; security is  │
│ safe"               │ still your permissions, approvals and        │
│                     │ allowlists                                   │
├─────────────────────┼──────────────────────────────────────────────┤
│ "We should expose   │ Expose narrow, purpose-built tools; fewer    │
│ all our APIs over   │ and clearer is better for models             │
│ MCP"                │                                              │
├─────────────────────┼──────────────────────────────────────────────┤
│ "MCP replaces       │ MCP tools are delivered to the model through │
│ function calling"   │ function calling                             │
└─────────────────────┴──────────────────────────────────────────────┘
```

**Follow-up questions**

**Q: When would you build an MCP server for your product?** When customers or internal teams want to use our capabilities from their
own AI tools (desktop assistants, IDEs, agent platforms), so we ship one integration instead of one per host. For our own app's agent,
direct function calling is simpler.

**How to explain it in 2 minutes**

> "MCP is a standard protocol for connecting AI applications to tools and data. A server exposes tools, resources and prompts; any
> MCP-capable host can discover and use them, much like a USB standard for AI integrations. I'd use it to make our product available to
> AI assistants without building one plug-in per assistant. The security model is still ours: authenticate remote servers, scope tools
> to the user, review and pin third-party servers, and treat their results as untrusted."

---

## 18.11 GenAI security

🟢 **Essential** · `[Concept]` + `[App engineering]` · Deep dive: Part [14](14-GenAI-Security.md)

**What seniors understand**

- **The LLM is not a trust boundary.** Anything in its context can steer it, so design as if it can be convinced to do anything its
  tools and context allow, and make the worst case acceptable.
- **Indirect prompt injection** (instructions hidden in documents, emails, web pages, tool results) is the main risk for RAG and agents.
- Containment is architectural: user-scoped tools, approvals, taint tracking, breaking the "lethal trifecta" (private data +
  untrusted content + a way to send data out), output validation and safe rendering.
- Classic security still applies: keys on the server, rate and spend limits, input validation, secure logging, access control in
  retrieval.

**Concepts interviewers expect:** direct and indirect prompt injection, jailbreaks, data exfiltration via links and images, excessive
agency, permission-aware retrieval, PII handling, output handling (XSS, SSRF), denial of wallet, moderation, OWASP Top 10 for LLM
applications, red-teaming.

**Common misconceptions**

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Misconception               │ Reality                              │
╞═════════════════════════════╪══════════════════════════════════════╡
│ "Our system prompt forbids  │ Prompts reduce success rates;        │
│ following injected          │ permissions contain damage           │
│ instructions"               │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ "Injection only matters for │ Any feature that reads untrusted     │
│ chatbots"                   │ content and can act or render output │
│                             │ is exposed                           │
├─────────────────────────────┼──────────────────────────────────────┤
│ "Model output is safe       │ Treat it as untrusted input to       │
│ because it came from our    │ whatever consumes it next            │
│ AI"                         │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ "Moderation APIs handle     │ Moderation is about harmful content, │
│ security"                   │ not injection or data access         │
└─────────────────────────────┴──────────────────────────────────────┘
```

**Follow-up questions**

**Q: An agent can read emails and send emails. How do you secure it?** It has all three legs of the lethal trifecta. I'd restrict the
send tool to the user's own address or a confirmed recipient list, require approval with the full recipient and body once any untrusted
email has been read, block links and images to unknown hosts in output, separate the reading model from the sending step (dual LLM),
and red-team it with planted emails before launch (Part 14.3, 14.7, 14.14).

**Q: How could a RAG chatbot leak another customer's data?** Retrieval without tenant and permission filters; a cache key without the
user's scope; long-term memory shared across users; logs or eval datasets readable by too many people; or an injected document that
makes the model print data into an image URL. Each has a specific fix: scoped retrieval with re-checks, scoped cache keys, per-user
memory, restricted content stores, safe rendering.

**How to explain it in 2 minutes**

> "The core idea is that the model isn't a security boundary. Users can try to override its instructions directly, and attackers can
> hide instructions in documents, emails or web pages the model reads. I assume an attacker can sometimes win that game, so I limit what
> a successful attack can do: tools run with the user's own permissions, risky actions need approval, retrieval is filtered by
> permissions in the query, and output is validated and rendered safely so it can't carry data out. On top of that come the usual
> controls: server-side keys, rate and spend limits, secure logging, and red-team tests in CI."

---

## 18.12 Evaluation and testing

🟢 **Essential** · `[Concept]` + `[App engineering]` · Deep dive: Part [13](13-AI-Evaluation-and-Testing.md)

**What seniors understand**

- **Tests** check your code around the model (deterministic, mocked, every commit). **Evals** measure model behaviour on your task
  (statistical, real model, on every prompt or model change). You need both.
- An eval needs a **golden dataset** that represents real traffic and grows from production failures, graders matched to each
  criterion, and a **baseline** to compare against.
- Push checks **down**: anything checkable in code (schema, citations exist, forbidden words, tool called correctly) shouldn't be an LLM
  judge.
- LLM-as-a-judge works with crisp binary rubrics and **calibration against human labels**.
- Offline evals before release; production signals and sampled judging after (Part 17.6).

**Concepts interviewers expect:** unit tests with mocked LLMs, integration tests, golden datasets, regression evals in CI, accuracy,
relevance, groundedness, faithfulness, hallucination rate, retrieval metrics, LLM-as-a-judge and its biases, human evaluation, A/B and
canary testing, user feedback loops.

**Common misconceptions**

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Misconception             │ Reality                                │
╞═══════════════════════════╪════════════════════════════════════════╡
│ "We tested it on 10       │ Quality is a rate; small samples hide  │
│ examples and it looked    │ failures. Use representative datasets  │
│ good"                     │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ "An LLM judge is          │ Judges have position, length and       │
│ objective"                │ self-preference biases; calibrate them │
├───────────────────────────┼────────────────────────────────────────┤
│ "Evals are a one-time     │ Re-run on every prompt, model and      │
│ setup"                    │ retrieval change; models drift         │
└───────────────────────────┴────────────────────────────────────────┘
```

**Follow-up questions**

**Q: How do you test an LLM feature in CI without calling the model?** Unit and integration tests mock at the HTTP layer of the real
SDK or behind my own interface, covering every non-happy path: refusal, truncation, invalid JSON, provider errors, tool failures.
A separate job runs live evals when prompts, models or retrieval change, and fails the build on regression against the baseline (Part
13.3, 13.9).

**Q: How do you evaluate a summarization feature where there's no single right answer?** Define criteria (covers the key points,
nothing unsupported, length, tone), turn each into a grader: code checks for length and format, an LLM judge with a binary rubric for
faithfulness and coverage calibrated against a few dozen human labels, and human review on a sample for overall quality.

**How to explain it in 2 minutes**

> "I separate tests from evals. Tests check my code deterministically with a mocked model, including all the failure paths, on every
> commit. Evals measure the model's behaviour on a golden dataset drawn from real usage, with graders for each quality criterion, and run
> whenever a prompt, model or retrieval setting changes, compared against a baseline so regressions fail CI. Where I need an LLM as a
> judge, I give it a binary rubric and check it agrees with human labels. After release, production signals and user feedback feed new
> failures back into the dataset."

---

## 18.13 Production architecture

🟢 **Essential** · `[App engineering]` · Deep dive: Parts [06](06-FullStack-GenAI-Development.md), [15](15-Production-Architecture-and-System-Design.md)

**What seniors understand**

- Layers: client, edge, **stateless API**, **AI service layer** (prompts, retrieval, tools, output checks), **resilient LLM client**,
  **async workers**, data stores, providers, and cross-cutting observability and security.
- The **backend owns** anything that must be correct, secure or billed; the frontend owns making waiting pleasant.
- **Long work is a job, not a request:** generation runs, agents and ingestion go through queues; clients follow events.
- **Configuration that changes behaviour** (prompts, models, limits) is versioned data with gradual rollout and a kill switch.
- A **composition root** wires concrete providers, so swapping a provider or testing with fakes changes one file.

**Concepts interviewers expect:** BFF, API gateway and AI gateway, service layer and adapters, queues and workers, resumable streaming,
prompt registry, retrieval service, cache layers, horizontal scaling, graceful degradation.

**Common misconceptions**

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Misconception             │ Reality                                │
╞═══════════════════════════╪════════════════════════════════════════╡
│ "The AI part is the model │ The model call is one step; most of    │
│ call"                     │ the system is ordinary distributed     │
│                           │ engineering                            │
├───────────────────────────┼────────────────────────────────────────┤
│ "Microservices for each   │ Start with modules behind clean        │
│ AI capability from day    │ interfaces; split when scale or teams  │
│ one"                      │ require it                             │
├───────────────────────────┼────────────────────────────────────────┤
│ "Streaming means          │ Production streams survive reconnects  │
│ generating inside the     │ and deploys when generation runs in    │
│ HTTP request"             │ workers                                │
└───────────────────────────┴────────────────────────────────────────┘
```

**Follow-up questions**

**Q: Why would you move generation out of the HTTP request?** Because the request's lifetime (seconds, unreliable), the server process's
lifetime (replaced on every deploy) and the generation's lifetime (seconds to minutes, expensive) are different. A worker writes events
to a log such as a Redis Stream; any API instance relays them over SSE from the client's `Last-Event-ID`. Reconnects, deploys and extra
tabs stop losing answers (Part 15.9).

**How to explain it in 2 minutes**

> "I build GenAI features as ordinary, well-layered services. A thin stateless API authenticates, validates and enforces limits. An AI
> service layer owns prompts, retrieval, tools and output checks, and calls the model through a resilient client with timeouts, circuit
> breakers and fallback. Anything long-running is a queued job whose progress the client follows through events, so it survives
> reconnects and deploys. Prompts and models are versioned configuration with canary rollout and a kill switch, and everything emits
> traces, metrics and cost data."

---

## 18.14 Scalability

🟢 **Essential** · `[App engineering]` + `[Provider API]` · Deep dive: Parts [15](15-Production-Architecture-and-System-Design.md), [16](16-Cost-and-Performance-Optimization.md)

**What seniors understand**

- LLM requests are **slow**, so **concurrency** (open streams), not CPU, sizes the API tier. Use Little's law: concurrent requests =
  arrival rate × time per request.
- **Provider rate limits** (requests and tokens per minute) are the real ceiling; more instances beyond them only produce more 429s.
- **Caching raises throughput** as well as cutting cost: on Anthropic, cache reads don't count toward the input-tokens-per-minute limit.
- Queues smooth bursts; separate interactive from bulk work; batch APIs have their own limits.
- Multi-tenant fairness: one tenant's import must not starve everyone's chat.

**Common misconceptions**

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Misconception    │ Reality                                         │
╞══════════════════╪═════════════════════════════════════════════════╡
│ "Autoscale on    │ Streaming servers idle on CPU while full on     │
│ CPU"             │ connections; scale on open streams and queue    │
│                  │ depth                                           │
├──────────────────┼─────────────────────────────────────────────────┤
│ "Horizontal      │ Provider quotas cap throughput; plan tiers,     │
│ scaling solves   │ caching, batching and platforms                 │
│ load"            │                                                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ "A queue adds    │ A queue adds patience; if arrivals exceed       │
│ capacity"        │ capacity for long, it just grows                │
└──────────────────┴─────────────────────────────────────────────────┘
```

**Follow-up questions**

**Q: 600 requests per minute, 9 seconds each. How many concurrent streams?** 10 per second × 9 seconds = 90 concurrent streams. If one
instance handles 200 comfortably, one would do, but I'd run at least three across availability zones for resilience. Then I'd check
tokens per minute against provider limits, counting only uncached input where the provider does (Part 15.12, 16.11).

**How to explain it in 2 minutes**

> "Scaling LLM features is mostly about concurrency and provider quota. Each request takes seconds, so I size with Little's law: arrival
> rate times duration gives open streams, and that drives the number of API instances and worker slots. The hard ceiling is the provider's
> requests and tokens per minute, so I raise effective throughput with caching, shorter prompts and answers, batch APIs for offline work,
> queues to smooth bursts, and per-tenant fairness. I autoscale on open streams and queue depth, not CPU."

---

## 18.15 Reliability

🟢 **Essential** · `[App engineering]` · Deep dive: Parts [04](04-LLM-API-Integration.md), [15](15-Production-Architecture-and-System-Design.md), [17](17-Observability-and-Monitoring.md)

**What seniors understand**

- Failure modes: provider down, **provider slow** (the dangerous one), rate limited, refusals and truncation, invalid output, tool
  failures, bad retrieval, bad deploys of prompts or models.
- Tools: deadlines on every call, **one** retry layer, circuit breakers per provider, bulkheads and load shedding, fallback routes
  (another platform, provider, smaller model, cached answer, non-AI path), and honest degraded UX.
- **Streams fall back only before the first token**; mixing two models' halves of one answer is worse than an error.
- Readiness checks never include the LLM provider, or a provider outage takes down your whole app.
- SLOs define "good enough"; burn-rate alerts page on symptoms users feel.

**Common misconceptions**

```text
┌─────────────────────┬──────────────────────────────────────────────┐
│ Misconception       │ Reality                                      │
╞═════════════════════╪══════════════════════════════════════════════╡
│ "Retries make it    │ Unbounded retries make outages worse;        │
│ reliable"           │ deadlines and breakers make it reliable      │
├─────────────────────┼──────────────────────────────────────────────┤
│ "Fallback model =   │ It needs its own evals; record which route   │
│ same quality"       │ served each answer                           │
├─────────────────────┼──────────────────────────────────────────────┤
│ "HTTP 200 means the │ Refusal and truncation spikes are outages    │
│ feature works"      │ too                                          │
└─────────────────────┴──────────────────────────────────────────────┘
```

**Follow-up questions**

**Q: Explain circuit breakers for LLM calls.** After a threshold of health failures (timeouts, 5xx, 429s) in a window, the breaker opens and
calls skip that provider instantly instead of waiting for timeouts. After a cool-down it lets a few trial calls through (half-open); success
closes it, failure reopens it. Bad requests and refusals don't count, because they say nothing about provider health (Part 15.10).

**How to explain it in 2 minutes**

> "I plan for the provider being down, slow or rate limited, and for answers that are technically successful but useless. Every call has a
> deadline; one layer retries retryable errors with backoff; a circuit breaker per provider skips unhealthy ones; bulkheads cap how much
> capacity one dependency can tie up and shed load with clear 503s; and fallback routes are evaluated in advance. Streams fall back only
> before the first token. I define SLOs that include refusals and truncation, alert on their burn rate, and keep the non-AI parts of the app
> working when AI is degraded."

---

## 18.16 Cost optimization

🟢 **Essential** · `[Provider API]` + `[App engineering]` · Deep dive: Part [16](16-Cost-and-Performance-Optimization.md)

**What seniors understand**

- Cost = input tokens × input price + output tokens × output price, with cache writes, cache reads, batch discounts and
  per-model rules. **Output is several times the price of input**, and reasoning tokens are output.
- **Lever order:** prompt caching → trim input → output shape → batch offline work → lower effort → smaller model → routing and cascades.
  Free wins first; trade-offs only with evals.
- Judge **cost per completed task**, especially on the hard tail, not cost per request.
- Attribute cost to features from day one; alert on spikes, budget projections and **cache read share drops**.

**Common misconceptions**

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Misconception      │ Reality                                       │
╞════════════════════╪═══════════════════════════════════════════════╡
│ "Switch to a       │ Caching and trimming are free; a cheaper      │
│ cheaper model      │ model is a quality trade needing evals        │
│ first"             │                                               │
├────────────────────┼───────────────────────────────────────────────┤
│ "Caching is        │ It needs a stable prefix; timestamps or user  │
│ automatic"         │ data early in the prompt silently break it    │
├────────────────────┼───────────────────────────────────────────────┤
│ "Semantic caching  │ Low hit rates and wrong-answer risk; prompt   │
│ is a big win"      │ caching usually saves more                    │
└────────────────────┴───────────────────────────────────────────────┘
```

**Follow-up questions**

**Q: Your AI bill doubled overnight. Where do you look?** Cost per feature and prompt version to find what changed; cache read share (a new
prompt version with a timestamp in the system prompt is the classic cause); tokens per request (longer answers, more retrieved context);
calls per task (an agent looping); traffic by tenant (abuse or a launch). Roll back the culprit with the kill switch, then fix (Part 16.12,
17.10).

**How to explain it in 2 minutes**

> "LLM cost is tokens in and out times per-token prices, with output several times pricier and thinking counted as output. I attack it in
> order: first prompt caching, because a stable prefix gets billed at a small fraction; then trimming context and shortening answers by
> design; then moving offline work to batch APIs at half price. Only after that do I trade quality, by lowering reasoning effort and then
> trying smaller models, always measured on an eval and judged by cost per completed task. Every call's cost is attributed to a feature,
> with alerts on spikes and on cache-hit drops."

---

## 18.17 Performance and latency

🟢 **Essential** · `[App engineering]` + `[Provider API]` · Deep dive: Part [16](16-Cost-and-Performance-Optimization.md)

**What seniors understand**

- Break latency down: retrieval and pre-processing, **time to first token** (prompt processing, queueing), **thinking**, **generation**
  (output tokens ÷ output speed), tools, and everything between calls in an agent.
- **Output length** usually dominates total time; prompt caching and shorter uncached prompts reduce time to first token.
- **Perceived latency** matters: streaming, progress messages, answer-first output shapes.
- Report **percentiles**; the slow tail is what users notice.
- Faster serving modes or models cost more or change quality; parallel calls cut wall-clock time but use rate-limit headroom.

**Follow-up questions**

**Q: Users say the assistant is slow. What's your process?** Measure first with a trace per request: where does time go between retrieval,
time to first token, thinking and generation, at p50 and p95? Then apply the lever for the biggest part: caching and shorter context for
TTFT, lower effort for thinking, an output shape for long answers, parallelism for independent tools, and streaming with progress messages
for perceived speed (Part 16.8).

**How to explain it in 2 minutes**

> "Latency in an LLM feature has distinct parts: retrieval before the call, time to first token, thinking, and generating the answer
> token by token. I measure each per request and look at p95, not averages. Generation time grows with answer length, so shorter answers by
> design are the biggest lever; caching cuts time to first token; lower effort cuts thinking. I stream with progress messages so the wait
> feels shorter, and run independent calls in parallel within rate limits."

---

## 18.18 Observability and data management

🟢 **Essential** · `[App engineering]` · Deep dive: Parts [12](12-Database-and-AI-Data-Management.md), [17](17-Observability-and-Monitoring.md)

**What seniors understand**

- For any bad answer you should be able to find, in minutes, the prompt version, model and settings, retrieved chunk IDs, tool calls, latency
  breakdown and cost, linked by one **trace ID**.
- **OpenTelemetry** with the GenAI conventions (`gen_ai.*`) gives vendor-neutral traces and metrics; provider SDKs increasingly emit spans
  themselves.
- **Content is sensitive:** metadata everywhere, prompts and answers only in a restricted, short-retention store.
- Data lifecycle covers conversations, memory, documents, chunks, vectors, caches, logs and eval sets, including **deletion** across all of them.
- Production failures become **eval cases**.

**Follow-up questions**

**Q: A user asks you to delete all their data. What does that involve in an AI app?** Conversations and messages, long-term memory, uploaded
documents and their chunks and vectors, response and semantic caches keyed to them, provider-side stored files or sessions, restricted
content logs, and any eval cases derived from them, with an audit record that it happened (Part 12.13).

**How to explain it in 2 minutes**

> "Observability for AI adds quality, tokens, cost and versions to the usual logs, metrics and traces. Every request gets a trace that
> covers retrieval, the model call and tools, and every log line carries its trace ID, so I can reconstruct what happened without reading
> user content. I track outcomes like refusals and uncited answers as first-class errors, alert on SLO burn and cost anomalies, and turn
> reported failures into eval cases. On the data side, I know every place user data lands, including vectors and caches, so retention and
> deletion actually work."

---
## 18.19 A system design framework for GenAI

🟢 **Essential** · `[App engineering]`

A GenAI design interview is a normal system design interview with extra dimensions: quality, cost per request,
safety, and a slow, rate-limited dependency. Use the same steps every time and say them out loud:

```text
┌───────────────┬───────────────────────────────────────────┬────────┐
│ Step          │ Ask or do                                 │ Time   │
│               │                                           │ (of 45 │
│               │                                           │ min)   │
╞═══════════════╪═══════════════════════════════════════════╪════════╡
│ 1. Clarify    │ Users, use cases, what "good" means, data │ 5      │
│               │ sources, actions, privacy constraints,    │        │
│               │ scale, latency expectations               │        │
├───────────────┼───────────────────────────────────────────┼────────┤
│ 2. Decide if  │ Single call, workflow or agent? RAG? What │ 3      │
│ AI is needed, │ happens when the AI is wrong?             │        │
│ and how much  │                                           │        │
├───────────────┼───────────────────────────────────────────┼────────┤
│ 3. Estimate   │ Requests per minute at peak, tokens per   │ 5      │
│               │ request, concurrent streams (Little's     │        │
│               │ law), tokens per minute vs limits,        │        │
│               │ monthly cost                              │        │
├───────────────┼───────────────────────────────────────────┼────────┤
│ 4. High-level │ Diagram: client, API, AI service,         │ 10     │
│ design        │ retrieval, LLM client, workers, stores,   │        │
│               │ providers                                 │        │
├───────────────┼───────────────────────────────────────────┼────────┤
│ 5. Deep dives │ The 2–3 hardest parts for this problem:   │ 12     │
│               │ retrieval quality, permissions, agent     │        │
│               │ safety, latency, cost                     │        │
├───────────────┼───────────────────────────────────────────┼────────┤
│ 6. Quality    │ Evals before release, canary, production  │ 5      │
│ and safety    │ signals, guardrails, red-teaming          │        │
├───────────────┼───────────────────────────────────────────┼────────┤
│ 7. Operations │ Failure modes, fallback, observability,   │ 5      │
│               │ SLOs, cost alerts, how it grows           │        │
└───────────────┴───────────────────────────────────────────┴────────┘
```

**Estimation template** (state assumptions; round freely):

- **Load:** requests per day → average per minute → peak (often 2–4× average) → per second.
- **Duration:** time to first token + output tokens ÷ output speed (for example 1.5 s + 450 ÷ 60 ≈ 9 s).
- **Concurrency:** peak requests per second × duration.
- **Tokens per request:** stable prefix (cacheable) + variable input + output.
- **Rate limits:** uncached input tokens per minute and output tokens per minute at peak, compared with your tier.
- **Cost:** per request with caching, × requests per month; compare with the value per request.

The walkthroughs below use **Claude Opus 5.5** prices verified in Part 16 ($4 input, $20 output, $0.20 cache reads,
$5 five-minute cache writes per million tokens; Haiku 5.5 $0.10/$0.50; Sonnet 5.5 $2/$10; batches 50% off) and
OpenAI's `text-embedding-3-small` at $0.02 per million tokens.

---

## 18.20 Walkthrough 1: Customer support assistant

🟢 **Essential** · `[App engineering]`

**Prompt:** *"Design an AI assistant for an online store with 2 million active customers. It should answer questions
about orders, shipping and returns, and hand off to a human when needed."*

**1. Clarify (and say your assumptions):** web and mobile chat; answers from the help center plus the customer's own
orders; can it take actions? (start: read-only order lookup; refunds only via human); languages; 400,000 conversations a
month, about 4 turns each; first visible text within 2 s; must never show another customer's data.

**2. How much AI:** a **workflow with tool calls**, not an open-ended agent: retrieve policy, look up orders through
narrow tools, answer, or hand off. Mistakes are recoverable (a human can correct), but refunds are not, so they stay
behind approval.

**3. Estimates** (computed; assumptions: 6,000-token cached prefix with 90% hit rate, 3,000 variable input tokens,
400 output tokens, peak 3× average, 9 s per answer):

```text
┌──────────────────────────────────────────┬─────────────────────────┐
│ Quantity                                 │ Value                   │
╞══════════════════════════════════════════╪═════════════════════════╡
│ Model turns per month                    │ 1,600,000               │
├──────────────────────────────────────────┼─────────────────────────┤
│ Average / peak turns per minute          │ 37 / 111 (1.85 per      │
│                                          │ second)                 │
├──────────────────────────────────────────┼─────────────────────────┤
│ Concurrent streams at peak               │ about 17                │
├──────────────────────────────────────────┼─────────────────────────┤
│ Cost per turn / per conversation         │ $0.024 / $0.096         │
├──────────────────────────────────────────┼─────────────────────────┤
│ Cost per month                           │ about $38,500           │
├──────────────────────────────────────────┼─────────────────────────┤
│ Peak uncached input / output tokens per  │ about 400,000 / 44,000  │
│ minute                                   │                         │
└──────────────────────────────────────────┴─────────────────────────┘
```

**Read the numbers:** concurrency is tiny (one instance, run three for availability); rate limits are comfortable for a
standard tier; the cost of $0.096 per conversation is the number to compare with a human-handled ticket. If 30% of
400,000 conversations avoid a $4 ticket, that's about $480,000 a month of value for $38,500 of model cost.

**4. Design**

```mermaid
flowchart LR
    U["React chat widget"] --> API["Chat API<br/>auth · limits · moderation"]
    API --> SVC["Support service<br/>prompt registry · context builder"]
    SVC --> RET["Scoped retriever<br/>help center, hybrid + rerank"]
    SVC --> RUN[("Run queue")]
    RUN --> W["Generation worker<br/>resilient LLM client"]
    W --> T["Tools: get_order, track_shipment<br/>(user-scoped), create_handoff"]
    W --> EV[("Run events → SSE")]
    EV --> U
    T --> OMS["Order system"]
    T --> HD["Helpdesk (human agents)"]
    W --> DB[("Conversations, usage, feedback")]
```

**5. Deep dives to offer:**

- **Permissions:** order tools take no customer ID from the model; they use the session's user ID. Retrieval only reads
  the public help center.
- **Handoff:** a `create_handoff` tool plus rules (angry customer, payment disputes, two failed attempts), and handoff
  context so the human doesn't re-ask.
- **Grounding:** answer only from retrieved policy and tool results; say "I'm not sure" and offer a human otherwise.
- **Latency:** cached prefix, low effort for this route, streaming, short answer shape.

**6. Quality and safety:** golden set from historical tickets (intent mix, edge cases, multilingual), graders for policy
correctness and handoff decisions, canary rollouts; output checks (no external links), injection tests via customer
messages and order notes.

**7. Operations:** SLO on successful answers and handoff latency; fallback route; if the AI is down, the widget offers
"contact support" directly. Metrics: deflection rate, escalation rate, thumbs-down, cost per resolved conversation.

**What interviewers probe:** "How do you prevent it promising refunds?" (policy from retrieval, refund tool behind
approval, eval cases); "How do you measure success?" (resolution without handoff and satisfaction, not message count).

---

## 18.21 Walkthrough 2: Multi-tenant document Q&A

🟢 **Essential** · `[App engineering]`

**Prompt:** *"Design a B2B product where each company uploads its documents and employees ask questions about them."*

**1. Clarify:** 500 customer companies; 1 million documents in total, about 4,000 tokens each; sources are uploads plus
connectors (Drive, Confluence); per-document sharing permissions must be respected; 50,000 questions a day; answers need
citations; data residency and deletion requirements.

**3. Estimates** (computed):

```text
┌────────────────────────────────────────────┬───────────────────────┐
│ Quantity                                   │ Value                 │
╞════════════════════════════════════════════╪═══════════════════════╡
│ Chunks at 500 tokens                       │ 8,000,000             │
├────────────────────────────────────────────┼───────────────────────┤
│ Embedding everything once (small model)    │ about $80             │
├────────────────────────────────────────────┼───────────────────────┤
│ Raw vector storage at 1,536 / 512          │ about 49 GB / 16 GB,  │
│ dimensions (float32)                       │ plus index overhead   │
├────────────────────────────────────────────┼───────────────────────┤
│ Cost per answer (1,500 cached, 8 chunks +  │ about $0.027          │
│ question ≈ 4,150 uncached, 500 output)     │                       │
├────────────────────────────────────────────┼───────────────────────┤
│ Cost per month at 1.5M answers: Opus 5.5 / │ about $40,900 /       │
│ Sonnet 5.5                                 │ $20,400               │
└────────────────────────────────────────────┴───────────────────────┘
```

**Read the numbers:** embedding is cheap; storage and **index memory** are the real infrastructure question (consider
shortened vectors or quantization, and partitioning). Answer cost is dominated by the retrieved chunks, so rerank and send
fewer, better chunks. Whether Sonnet's halving is worth it is an eval question.

**4. Design**

```mermaid
flowchart TB
    subgraph Ingest["Ingestion (workers)"]
        C["Connectors + uploads"] --> Q1[("Ingestion queue")]
        Q1 --> X["Extract · clean · scan · chunk"]
        X --> E["Embed (batched)"]
        E --> PG[("Postgres + pgvector<br/>tenant_id, ACL principals, RLS")]
        ACL["Permission sync from<br/>source systems"] --> PG
    end
    subgraph Ask["Answering"]
        UI["React app"] --> API["Q&A API<br/>auth: tenant + user + groups"]
        API --> R["Scoped retriever<br/>hybrid + rerank, filter in query + re-check"]
        R --> PG
        API --> G["Generation with citations"]
        G --> LLM["Resilient LLM client"]
    end
```

**5. Deep dives:**

- **Tenant isolation and permissions:** tenant ID and ACL principals on every chunk; row-level security in Postgres; the
  scope comes from the session; re-check every hit; permission changes from source systems sync within minutes; cache keys
  include the permission scope (Parts 12.8, 14.8).
- **Ingestion at scale:** idempotent jobs keyed by document version; deletions remove chunks, vectors and cached answers;
  injection scanning and quarantine; large tenants' backfills on a separate queue so they don't delay others.
- **Answer quality:** hybrid search for names and codes, reranking, citations to chunk IDs, "not found" allowed;
  retrieval and generation evaluated separately per tenant type.
- **Index choice:** pgvector until one shared index becomes too large; then partition by tenant or move large tenants
  to a dedicated store.

**What interviewers probe:** "How do you prove tenant A can never see tenant B's data?" (defence in depth: RLS, query
filter, re-check, tests that try cross-tenant retrieval, alerts on filter violations); "How do you handle a 2,000-page
contract?" (structure-aware chunking, parent-child retrieval, possibly a long-context call for whole-document questions).

---

## 18.22 Walkthrough 3: AI-powered product search

🟡 **Good to know** · `[App engineering]`

**Prompt:** *"Add semantic search to a store with 5 million products and 20 million searches a day."*

**1. Clarify:** results within 300 ms; filters (price, size, stock); typo tolerance; "show me waterproof hiking shoes under
$100" style queries; optional AI summary above results.

**3. Estimates** (computed):

```text
┌──────────────────────────────────────────┬─────────────────────────┐
│ Quantity                                 │ Value                   │
╞══════════════════════════════════════════╪═════════════════════════╡
│ Average / peak searches per second       │ about 230 / 700         │
├──────────────────────────────────────────┼─────────────────────────┤
│ Query embeddings per day (40% not        │ about $2                │
│ cached, 12 tokens each)                  │                         │
├──────────────────────────────────────────┼─────────────────────────┤
│ Enriching the catalog once with Haiku    │ about $340              │
│ 5.5 via batch (600 in, 150 out per       │                         │
│ product)                                 │                         │
├──────────────────────────────────────────┼─────────────────────────┤
│ AI summaries for 5% of searches, 70%     │ 300,000 a day, about    │
│ served from cache                        │ $58 a day with Haiku    │
│                                          │ 5.5                     │
└──────────────────────────────────────────┴─────────────────────────┘
```

**Read the numbers:** at 700 requests per second, an LLM can't sit on the results path; the embedding and search steps must be
fast and mostly cached. The LLM's best use is **offline** (enriching product data in batches) and **optional, cached** summaries.

**4. Design:** query → cache → embed (cached for popular queries) → hybrid search with business filters and ranking signals →
results under 300 ms. In parallel, an optional streamed summary for the top results, cached per normalized query. Offline:
batch jobs generate tags, normalized attributes and better descriptions for products, re-indexed incrementally (Part 15.15).

**5. Deep dives:** query understanding (rules plus a small fast model to extract filters like "under $100", cached);
evaluation with click-through, zero-result rate and NDCG on judged queries; fallback to keyword search if embeddings fail;
avoiding summaries that invent product claims (summaries only from the retrieved product data).

**What interviewers probe:** "Why not just ask the LLM to rank results?" (latency, cost at 700 rps, and ranking signals like
stock and margin belong in the ranker); "How do you know it's better than keyword search?" (A/B test on conversion and
zero-result rate, offline NDCG).

---

## 18.23 Walkthrough 4: IT helpdesk agent

🟢 **Essential** · `[App engineering]`

**Prompt:** *"Design an agent that resolves internal IT tickets: password resets, software access, and diagnosing laptop
issues."*

**1. Clarify:** 20,000 tickets a month; tools: identity provider (reset, unlock), software catalog and licensing, device
management (read diagnostics, run approved scripts), ticketing; some actions need manager approval; full audit required.

**2. How much AI:** password resets and access requests are **workflows** (known steps), possibly triggered by a classifier.
The agent is for the open-ended part: diagnosing issues across systems. Route by ticket type.

**3. Estimates** (computed; 6 model calls per ticket, context growing from 7,000 to about 14,000 tokens, 350 output tokens
per call):

```text
┌─────────────────────────────────────┬──────────────┐
│ Quantity                            │ Value        │
╞═════════════════════════════════════╪══════════════╡
│ Cost per ticket with prompt caching │ about $0.08  │
├─────────────────────────────────────┼──────────────┤
│ Cost per ticket without caching     │ about $0.29  │
├─────────────────────────────────────┼──────────────┤
│ Cost per month                      │ about $1,500 │
└─────────────────────────────────────┴──────────────┘
```

**Read the numbers:** cost is small compared with an IT engineer's time; **caching cuts it by about 4x** because every turn
resends the growing conversation. The design risk is safety and reliability, not cost.

**4. Design**

```mermaid
flowchart TB
    T["Ticket created"] --> CL{"Classifier:<br/>known workflow?"}
    CL -->|"password reset,<br/>access request"| WF["Deterministic workflow<br/>(with approvals)"]
    CL -->|"diagnose"| AQ[("Agent run queue")]
    AQ --> AW["Agent worker<br/>limits · checkpoints"]
    AW --> EXE["Tool executor<br/>scopes · effect classes · approvals"]
    EXE --> IDP["Identity provider"]
    EXE --> MDM["Device management<br/>(read; approved scripts only)"]
    EXE --> TK["Ticketing"]
    EXE -->|"needs approval"| AP["Approval card to<br/>user or manager"]
    AP -->|approve| AQ
    AW --> AUD[("Audit log + traces")]
```

**5. Deep dives:**

- **Permissions:** the agent acts with the requesting employee's identity plus a narrow service role for read-only diagnostics;
  scripts come from an approved catalog, never free-form code; destructive actions always need approval (Part 14.7).
- **Prompt injection:** ticket text and device logs are untrusted; after reading them, write tools need approval (taint tracking).
- **Durability:** checkpoint after each step; approvals pause and resume as new jobs; limits on steps, tokens and time.
- **Evaluation:** replay historical tickets with mocked tools; measure resolution, correct escalations, unsafe-action attempts
  (should be zero after the executor).

**What interviewers probe:** "What if the agent runs the wrong script on the CEO's laptop?" (approved catalog, dry-run where
possible, approval showing the exact script and device, per-device rate limits, audit); "When would you not use an agent?"
(the 60% of tickets with known steps).

---

## 18.24 Walkthrough 5: Meeting summaries at scale

🟢 **Essential** · `[App engineering]`

**Prompt:** *"Our video-meeting product has 1 million users. Add automatic meeting summaries with action items."*

**1. Clarify:** 200,000 meetings a day, concentrated in 10 working hours; average 30 minutes ≈ 8,000 transcript tokens; summary
plus action items ≈ 600 tokens; users expect it within a few minutes of the meeting ending; some customers want summaries
off; transcripts are sensitive.

**3. Estimates** (computed; 1,000-token cached instructions):

```text
┌───────────────────────────────────────────────┬────────────────────┐
│ Quantity                                      │ Value              │
╞═══════════════════════════════════════════════╪════════════════════╡
│ Cost per summary (Opus 5.5)                   │ about $0.044       │
├───────────────────────────────────────────────┼────────────────────┤
│ Cost per day: Opus 5.5 / Sonnet 5.5           │ about $8,900 /     │
│                                               │ $4,400             │
├───────────────────────────────────────────────┼────────────────────┤
│ Opus 5.5 with 30% of meetings (non-urgent)    │ about $7,500 a day │
│ via batch                                     │                    │
├───────────────────────────────────────────────┼────────────────────┤
│ Peak meetings per minute                      │ about 333          │
├───────────────────────────────────────────────┼────────────────────┤
│ Peak uncached input / output tokens per       │ about 2.7M /       │
│ minute                                        │ 200,000            │
└───────────────────────────────────────────────┴────────────────────┘
```

**Read the numbers:** this is the walkthrough where **rate limits** decide the design. 2.7M uncached input tokens per minute is above
the 2M per-minute limit of Anthropic's entry tier for Opus 5.5 (checked November 2026; higher tiers allow more). Transcripts are unique,
so caching can't help much. Options: a higher tier, a queue whose worker concurrency matches the quota, batch processing for meetings
whose owners don't need the summary immediately, and smoothing (meetings end in bursts on the hour). Also, $8,900 a day is about
$3.2M a year, so the model choice deserves a careful eval: if Sonnet 5.5 passes the quality bar, it halves the cost.

**4. Design:** meeting ends → transcript stored → job enqueued (priority by plan and customer setting) → worker summarizes (map-reduce
for very long meetings: summarize sections, then combine) → structured output (summary, decisions, action items with owners) validated
with Zod → stored and notified. Non-urgent jobs go into provider batches. The UI shows "Summary in progress" with an estimate.

**5. Deep dives:** long transcripts (chunked map-reduce vs one long-context call, measured on quality and cost); speaker attribution
errors; action-item owners must be actual participants (business-rule validation); privacy (per-customer opt-out, retention, no training,
restricted content logs); evaluation with human-rated summaries and a calibrated judge for faithfulness.

**What interviewers probe:** "What happens on Monday at 10:00 when 20,000 meetings end at once?" (queue absorbs it; workers drain at
quota; ETA shown; priority for paid plans); "How do you keep it from inventing action items?" (faithfulness judge on a sample, owners
validated against participants, "no action items" allowed).

---

## 18.25 Live-coding exercises

🟢 **Essential** · `[App engineering]`

Four exercises that come up often, with solutions that handle the edge cases interviewers look for. Write each yourself first.

```ts
// src/interview/exercises.ts — live-coding answers (Part 18.25)
import type Anthropic from "@anthropic-ai/sdk";

// ── Exercise 1: top-k by cosine similarity ────────────────────────────────────
export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error(`dimension mismatch: ${a.length} vs ${b.length}`);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  if (na === 0 || nb === 0) return 0; // a zero vector has no direction: define similarity as 0, don't return NaN
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function topK<T extends { id: string; vector: number[] }>(query: number[], items: T[], k: number) {
  return items
    .map((it) => ({ id: it.id, score: cosine(query, it.vector) }))
    .sort((x, y) => y.score - x.score || x.id.localeCompare(y.id)) // tie-break for deterministic output
    .slice(0, k);
}

// ── Exercise 2: chunking with overlap ─────────────────────────────────────────
/** Split text into chunks of at most `size` words, each sharing `overlap` words with the previous one. */
export function chunkWords(text: string, size: number, overlap: number): string[] {
  if (size <= 0) throw new Error("size must be positive");
  if (overlap < 0 || overlap >= size) throw new Error("overlap must be >= 0 and < size"); // else no progress: infinite loop
  const words = text.split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  for (let start = 0; start < words.length; start += size - overlap) {
    chunks.push(words.slice(start, start + size).join(" "));
    if (start + size >= words.length) break; // the last chunk reached the end: don't emit a tail that is pure overlap
  }
  return chunks;
}

// ── Exercise 3: retry with exponential backoff, full jitter and Retry-After ───
export class HttpError extends Error {
  constructor(readonly status: number, readonly retryAfterSeconds?: number) {
    super(`HTTP ${status}`);
  }
}

const retryable = (e: unknown) => e instanceof HttpError && (e.status === 429 || e.status === 408 || e.status >= 500);

export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { attempts: number; baseMs: number; maxMs: number; sleep?: (ms: number) => Promise<void>; random?: () => number },
): Promise<T> {
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const random = opts.random ?? Math.random;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (!retryable(e) || attempt >= opts.attempts) throw e;
      const serverWait = (e as HttpError).retryAfterSeconds;
      // Full jitter: a random wait between 0 and the exponential cap spreads clients out (no thundering herd).
      const backoff = random() * Math.min(opts.maxMs, opts.baseMs * 2 ** (attempt - 1));
      await sleep(serverWait !== undefined ? serverWait * 1000 : backoff); // the server's Retry-After wins
    }
  }
}

// ── Exercise 4: a minimal, safe tool-calling loop ─────────────────────────────
export type ToolFn = (input: Record<string, unknown>) => Promise<string>;

export async function runToolLoop(
  client: Anthropic,
  params: { system: string; tools: Anthropic.Tool[]; userMessage: string; maxIterations: number },
  handlers: Record<string, ToolFn>,
): Promise<{ text: string; iterations: number; stoppedBy: "end_turn" | "max_iterations" | "refusal" | "max_tokens" }> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: params.userMessage }];
  for (let i = 1; i <= params.maxIterations; i++) {
    const res = await client.messages.create({
      model: "claude-opus-5-5", max_tokens: 4_000, system: params.system, tools: params.tools, messages,
    });
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return { text, iterations: i, stoppedBy: res.stop_reason };
    if (res.stop_reason !== "tool_use") return { text, iterations: i, stoppedBy: "end_turn" };

    messages.push({ role: "assistant", content: res.content }); // keep the model's tool_use blocks unchanged
    const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    // Run independent calls in parallel; return ALL results in ONE user message.
    const results: Anthropic.ToolResultBlockParam[] = await Promise.all(calls.map(async (c) => {
      const handler = handlers[c.name];
      if (!handler) return { type: "tool_result", tool_use_id: c.id, content: `Unknown tool ${c.name}`, is_error: true };
      try {
        return { type: "tool_result", tool_use_id: c.id, content: await handler(c.input as Record<string, unknown>) };
      } catch (err) {
        return { type: "tool_result", tool_use_id: c.id, content: `Tool failed: ${(err as Error).message}`, is_error: true };
      }
    }));
    messages.push({ role: "user", content: results });
  }
  return { text: "", iterations: params.maxIterations, stoppedBy: "max_iterations" };
}
```

**Actual output** (from `exercises.test.ts`):

```text
[{"id":"refunds","score":0.9939},{"id":"refunds-copy","score":0.9939},{"id":"shipping","score":0.1098}]
zero vector: 0
["w1 w2 w3 w4","w4 w5 w6 w7","w7 w8 w9 w10"]
["w1 w2 w3 w4 w5","w6 w7 w8 w9 w10"]
result=ok after 4 calls; waits(ms)=[250,7000,1000]
400 Bad Request: 1 call, not retried
{"text":"Order 4412 was delivered on Nov 21, so you can return it until Dec 21.","iterations":2,"stoppedBy":"end_turn"}
second request's last message: [{"id":"tu_1","is_error":false},{"id":"tu_2","is_error":true}]
a model that keeps calling tools: {"text":"","iterations":3,"stoppedBy":"max_iterations"}
```

**What interviewers look for in each:**

1. **Cosine:** dimension check, the zero-vector case (division by zero gives `NaN`, which sorts unpredictably), and knowing that a
   vector twice as long scores the same ("refunds-copy"), because cosine measures direction, not length. A deterministic tie-break.
   Follow-up: "how would this scale to 8 million vectors?" (an ANN index, not a linear scan; Part 7).
2. **Chunking:** validating `overlap < size` (otherwise the loop never advances), each chunk sharing exactly `overlap` words, and no
   final chunk made only of overlap. Follow-up: "what's wrong with word chunking?" (it ignores headings, sentences and tables;
   structure-aware chunking, Part 8.5).
3. **Retry:** only retryable statuses, a maximum number of attempts, exponential backoff with **full jitter** (the first wait is 250 ms
   = 0.5 × 500 ms; the third is 0.5 × 2,000 ms), and the server's `Retry-After` (7 s) taking priority. Injectable `sleep` and `random`
   make it testable. Follow-up: "what about the SDK's own retries?" (choose one layer).
4. **Tool loop:** stop reasons checked before using content; the assistant's `tool_use` blocks appended unchanged; independent tools
   run in parallel with **all** results returned in **one** message; unknown tools and failures returned as `is_error` results rather than
   thrown; a hard iteration limit. Follow-up: "what's missing for production?" (argument validation and permission checks before each
   call, Part 14.7; token and time budgets; tracing, Part 17.7; durable state for long runs, Part 15.16).

---

## 18.26 Debugging and incident scenarios

🟢 **Essential** · `[App engineering]`

Answer each with the same shape: **mitigate**, **find the cause with data**, **fix**, **prevent recurrence**.

**1. "The AI bill doubled overnight; traffic is flat."** Mitigate: if a deploy or prompt rollout happened, roll it back. Find: cost per
feature and prompt version; cache read share (a new timestamp or user field early in the prompt breaks caching); tokens per request
(more retrieved chunks, longer answers); calls per task (an agent loop). Fix the prompt assembly, add a prefix-fingerprint test and a
cache-drop alert (Part 16.5, 16.12).

**2. "Answers got worse after we re-indexed."** Mitigate: switch the index alias back. Find: retrieval eval on the golden set for both
indexes; did the embedding model, chunk size or metadata change? Are query and index using the same embedding model? Did permission
metadata get lost, filtering out most chunks? Fix and re-run retrieval evals before switching again (Part 8, 13.11).

**3. "p99 latency went from 6 s to 25 s."** Find with traces: is it time to first token (provider queueing, cache misses on long prompts),
generation (longer answers after a prompt change), tools (a slow dependency), or queue wait (workers saturated, rate limits)? Mitigate
according to the cause: route to fallback, shorten answers, raise worker concurrency within quota, add timeouts to the slow tool
(Part 16.8, 17.10).

**4. "A user reports the assistant sent them a link to a strange site."** Treat as a security incident. Mitigate: disable link rendering
for model output if it isn't already allowlisted. Find: the trace (which documents or tool results were in context, which output checks ran).
Likely an indirect injection in retrieved content. Fix: URL allowlist on the server and in the renderer, quarantine the document, add an
ingestion scan rule and a red-team case (Part 14.3, 14.6).

**5. "Refusals jumped from 0.5% to 6% this morning."** Find: did the prompt version, model or provider change? Which intents are refused?
Compare traffic: an abuse campaign looks different from normal questions being refused. Mitigate with the kill switch to the previous version
if it's a regression; tune the prompt and add the refused-but-legitimate cases to the eval set (Part 17.6).

**6. "We get 429s right after a product launch."** Classify: rate limit, ramp limit or spend cap (Part 16.11). Mitigate: shed or defer bulk
work, queue and smooth, raise cache hit rates; for a spend cap, raise the limit or pause lower-priority features. Prevent: capacity plan in
tokens per minute before launches, gradual ramp, alerts at 80% of limits.

---

## 18.27 Judgment questions

🟢 **Essential** · `[Concept]`

**"When should we not use an LLM?"** When the task is deterministic and well specified (calculations, validations, routing on known fields),
when errors are costly and can't be checked, when latency must be milliseconds, or when a simpler model (a classifier, search, rules) meets the
need at a fraction of the cost. A good answer names an alternative and the evidence you'd want.

**"How do you decide between building on a framework and using the provider SDK directly?"** Frameworks speed up prototypes and give
integrations; direct SDKs give full access to provider features and fewer layers to debug. I keep my own thin interface either way, so the choice
is reversible, and I avoid frameworks that hide the prompts or the HTTP calls I need to observe (Part 11).

**"How do you ship an AI feature safely to millions of users?"** Clear success metrics and guardrails defined up front; evals with a golden
dataset; red-team tests; internal dogfooding; canary to a small share with production signals compared to control; kill switch; monitoring of
quality, cost and safety; a rollback plan rehearsed before launch.

**"A stakeholder wants the AI to make refund decisions automatically. What do you say?"** Separate extraction from decision: the model extracts
facts and drafts, the policy engine (code) decides within clear limits, humans approve above a threshold, and we measure error rates and fairness
across customer groups before widening automation (Part 14.13). Show the cost of a wrong decision alongside the savings.

**"How do you keep up with fast-changing AI tooling?"** Stable abstractions in my code (provider interface, eval suite, telemetry), so adopting a
new model or feature is a measured experiment: run the evals, compare cost and latency, canary, adopt or not. Read provider changelogs and migration
guides; pin versions; re-verify assumptions such as prices and limits before relying on them.

---

## Common interview mistakes

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Mistake                    │ Better                                │
╞════════════════════════════╪═══════════════════════════════════════╡
│ Defining terms without     │ Mechanism → why it matters →          │
│ mechanisms or trade-offs   │ trade-off → what I'd do in production │
├────────────────────────────┼───────────────────────────────────────┤
│ Jumping straight to an     │ Ask whether a single call or a        │
│ agent                      │ workflow is enough                    │
├────────────────────────────┼───────────────────────────────────────┤
│ No numbers in a system     │ Estimate load, concurrency, tokens    │
│ design                     │ per minute and cost, with stated      │
│                            │ assumptions                           │
├────────────────────────────┼───────────────────────────────────────┤
│ Ignoring quality and       │ Say how you'd measure "good" before   │
│ evaluation                 │ and after launch                      │
├────────────────────────────┼───────────────────────────────────────┤
│ Treating security as a     │ Permissions, approvals, output        │
│ prompt rule                │ validation, scoped retrieval          │
├────────────────────────────┼───────────────────────────────────────┤
│ Forgetting failure modes   │ Provider slow or down, refusals,      │
│                            │ truncation, rate limits, bad          │
│                            │ retrieval                             │
├────────────────────────────┼───────────────────────────────────────┤
│ Naming tools instead of    │ Explain the capability you need;      │
│ reasoning ("we'd use       │ tools are interchangeable             │
│ LangChain")                │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Claiming certainty about   │ "I'd measure it on our data" is the   │
│ model behaviour            │ senior answer                         │
├────────────────────────────┼───────────────────────────────────────┤
│ Over-engineering on day    │ Start simple; name the signal that    │
│ one                        │ would trigger each next step          │
└────────────────────────────┴───────────────────────────────────────┘
```

---

## Summary

- Senior GenAI interviews test **reasoning about trade-offs, failure and measurement**, not vocabulary.
- For every topic, know the **mechanism**, the **misconceptions**, the **trade-offs** and how you'd run it **in production**; practise the
  two-minute explanations out loud.
- **System design:** clarify, decide how much AI, **estimate** (load, Little's law, tokens per minute vs limits, cost per request and per month),
  design, deep-dive the hardest parts, then quality, safety and operations.
- The five walkthroughs show different dominant constraints: **value vs cost** (support), **permissions and index size** (document Q&A),
  **latency at high QPS** (search), **safety of actions** (agent), and **rate limits** (meeting summaries).
- **Live coding:** edge cases are the point: zero vectors, overlap validation, jitter and `Retry-After`, parallel tool results, iteration limits.
- **Debugging answers:** mitigate, find the cause with data, fix, prevent recurrence.
- **Judgment:** know when not to use an LLM, how to ship safely, and how to keep decisions reversible.

---

## Revision checklist

- [ ] I can give a two-minute explanation of each of the 17 topic cards without notes.
- [ ] I can answer every follow-up question in this Part with mechanism, trade-off and production practice.
- [ ] I can run the seven-step system design framework in 45 minutes.
- [ ] I can estimate concurrency with Little's law and cost per request from token counts and prices.
- [ ] I can compare peak uncached tokens per minute with a rate limit and change the design when it doesn't fit.
- [ ] I can design a support assistant, a multi-tenant document Q&A, a semantic search, an agent and a large-scale async feature.
- [ ] I can implement cosine top-k, chunking with overlap, retry with jitter and a safe tool loop, with tests, in under 20 minutes each.
- [ ] I can work through the six debugging scenarios with the mitigate-find-fix-prevent shape.
- [ ] I can argue when not to use an LLM, and how to ship one safely.

---

## Related files

- Previous: [17-Observability-and-Monitoring.md](17-Observability-and-Monitoring.md)
- Every topic card links to its Part; the full map is in [00-README.md](00-README.md)
- Optional next: 19-Multimodal-AI.md *(planned)*: images, documents, speech and image generation
- Back to: [00-README.md](00-README.md)

**Sources**

- All facts, prices and limits used here are verified and sourced in Parts 01–17 (prices and rate limits: Part 16, checked 2026-11-28).
- Google SRE Workbook (SLOs, alerting) — https://sre.google/workbook/table-of-contents/
- Anthropic, *Building effective agents* (workflows vs agents) — https://www.anthropic.com/engineering/building-effective-agents
- OWASP Top 10 for LLM Applications and for Agentic Applications (2026) — https://genai.owasp.org
- roadmap.sh AI Engineer — https://roadmap.sh/ai-engineer
