# GenAI Engineering Handbook for Full Stack Engineers

> A permanent, beginner-to-senior reference for building **production GenAI applications**
> with **React, TypeScript, Node.js, Express, MongoDB and PostgreSQL**.
>
> Written for an engineer with ~5 years of full stack experience and **zero** AI/ML background.
> It uses what you already know (REST APIs, databases, auth, caching, queues) to explain what you don't.

---

## Table of contents

1. [What this handbook is (and is not)](#1-what-this-handbook-is-and-is-not)
2. [How to read each file](#2-how-to-read-each-file)
3. [File status and description of every file](#3-file-status-and-description-of-every-file)
4. [Roadmap analysis: how roadmap.sh/ai-engineer maps to this handbook](#4-roadmap-analysis)
5. [Learning roadmap and recommended sequence](#5-learning-roadmap-and-recommended-sequence)
6. [Dependencies between topics](#6-dependencies-between-topics)
7. [Essential vs optional topics](#7-essential-vs-optional-topics)
8. [Detailed table of contents (all Parts)](#8-detailed-table-of-contents-all-parts)
9. [How to study and revise this handbook](#9-how-to-study-and-revise-this-handbook)
10. [Conventions, versions and sources](#10-conventions-versions-and-sources)

---

## 1. What this handbook is (and is not)

**It is** a guide to *GenAI application engineering*: taking existing, pretrained AI models (that
someone else trained) and building reliable, secure, cost-efficient software around them.

**It is not** a machine-learning or AI-research course. You will not train neural networks,
derive gradients, or write CUDA kernels. Those topics appear only where they help you make better
engineering decisions, and they are clearly marked 🔵 **Optional**.

```mermaid
flowchart LR
    R["AI Researcher<br/>invents new model architectures"] --> M["ML Engineer<br/>trains, fine-tunes, serves models"]
    M --> A["AI / GenAI Engineer<br/>builds products on top of models"]
    A --> F["You: Full Stack GenAI Engineer<br/>AI features inside real web apps"]
    style F fill:#d4f4dd,stroke:#2b8a3e
```

The arrow means "produces something the next role consumes". Researchers produce ideas, ML engineers
produce models, AI engineers produce AI-powered systems. Your job is the last box: you consume models
through APIs and own everything between the user's browser and that API.

---

## 2. How to read each file

Every Part follows the same structure so you always know where to look:

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Section in each concept        │ What it gives you                 │
╞════════════════════════════════╪═══════════════════════════════════╡
│ What it is / Why it exists /   │ The plain-English idea            │
│ What problem it solves         │                                   │
├────────────────────────────────┼───────────────────────────────────┤
│ How it works                   │ The mechanism, at the depth an    │
│                                │ application engineer needs        │
├────────────────────────────────┼───────────────────────────────────┤
│ Terminology                    │ Every new word defined            │
├────────────────────────────────┼───────────────────────────────────┤
│ Analogy                        │ A mental model, usually from web  │
│                                │ development                       │
├────────────────────────────────┼───────────────────────────────────┤
│ Beginner example → Full Stack  │ Small idea first, then the        │
│ example                        │ real-world version                │
├────────────────────────────────┼───────────────────────────────────┤
│ Common mistakes / Trade-offs / │ Engineering judgement             │
│ When (not) to use              │                                   │
├────────────────────────────────┼───────────────────────────────────┤
│ In production / Senior insight │ What changes at scale and in      │
│                                │ interviews                        │
└────────────────────────────────┴───────────────────────────────────┘
```

Every file ends with **Summary → Revision checklist → Related files**.

### Legend

| Marker | Meaning |
|---|---|
| 🟢 **Essential** | Must understand deeply. You will use it weekly. |
| 🟡 **Good to know** | Understand the idea; look up details when needed. |
| 🔵 **Optional / ML-engineer topic** | High-level awareness only. Safe to skip on first read. |
| 🧩 **Full Stack analogy** | Maps the concept to something you already know |
| ⚠️ | Common mistake |
| ✅ | Best practice |
| 🎯 | What a senior engineer should understand |
| `[Concept]` `[Provider API]` `[Library]` `[Framework]` `[App engineering]` | Labels that separate *ideas* from *vendor-specific details* |
| **▶ Runnable** / **✎ Pseudocode** | Whether a code block is meant to run as-is |

---

## 3. File status and description of every file

| # | File | What you learn | Status |
|---|---|---|---|
| 00 | [00-README.md](00-README.md) | This roadmap | ✅ Written |
| 01 | [01-GenAI-Fundamentals.md](01-GenAI-Fundamentals.md) | AI vs ML vs DL vs GenAI, LLMs, tokens, prompts, inference, model APIs, how AI-powered software differs from traditional software, roles | ✅ Written |
| 02 | [02-AI-and-ML-Foundations.md](02-AI-and-ML-Foundations.md) | Just enough probability, statistics, vectors, matrices, dot product, similarity, neural networks, NLP and embeddings | ✅ Written |
| 03 | [03-LLM-Fundamentals.md](03-LLM-Fundamentals.md) | Next-token prediction, tokenization, context windows, parameters/weights, transformers & attention (conceptual), pretraining, fine-tuning, sampling (temperature, top-p), hallucinations, open vs proprietary | ✅ Written |
| 04 | [04-LLM-API-Integration.md](04-LLM-API-Integration.md) | Providers (Anthropic, OpenAI, Gemini, open-source/Ollama), model selection, pricing, rate limits, keys, streaming, structured output, errors, retries, timeouts, fallbacks — in Node.js + TypeScript | ✅ Written |
| 05 | [05-Prompt-Engineering.md](05-Prompt-Engineering.md) | System/user prompts, roles, zero/few-shot, templates, variables, JSON-schema outputs, versioning, context engineering, prompt injection, poor vs improved prompts | ✅ Written |
| 06 | [06-FullStack-GenAI-Development.md](06-FullStack-GenAI-Development.md) | React chat UI, streaming via SSE, cancel/retry, markdown rendering; Express LLM service layer, validation, conversation management, rate limiting, auth | ✅ Written |
| 07 | [07-Embeddings-and-Vector-Databases.md](07-Embeddings-and-Vector-Databases.md) | Embedding models, cosine similarity, normalization, ANN indexes (HNSW), metadata filtering; Pinecone, Qdrant, Weaviate, Chroma, pgvector, MongoDB Atlas Vector Search | ✅ Written |
| 08 | [08-RAG.md](08-RAG.md) | Full RAG pipeline (ingestion → chunking → embedding → retrieval → generation → citations), hybrid search, reranking, query rewriting, parent-child, multi-query, RAG vs fine-tuning | ✅ Written |
| 09 | [09-AI-Agents-and-Tool-Calling.md](09-AI-Agents-and-Tool-Calling.md) | Tool/function calling, tool schemas, the agent loop, state, planning, limits, permissions, single vs multi-agent, when a plain workflow is better | ✅ Written |
| 10 | [10-MCP.md](10-MCP.md) | Model Context Protocol: hosts, clients, servers, tools/resources/prompts, transports, local vs remote, auth, security, MCP vs REST vs function calling | ✅ Written |
| 11 | [11-GenAI-Frameworks.md](11-GenAI-Frameworks.md) | LangChain, LangGraph, LlamaIndex, Vercel AI SDK, provider SDKs, Hugging Face — and when direct API integration is better | ✅ Written |
| 12 | [12-Database-and-AI-Data-Management.md](12-Database-and-AI-Data-Management.md) | Conversation storage, user-scoped AI data, document & metadata stores, retrieval access control, caching, lifecycle, deletion, privacy | ✅ Written |
| 13 | [13-AI-Evaluation-and-Testing.md](13-AI-Evaluation-and-Testing.md) | Mocking LLMs, testing prompts/structured output/RAG/tools, golden datasets, regression evals, groundedness, faithfulness, LLM-as-judge, human eval | ✅ Written |
| 14 | [14-GenAI-Security.md](14-GenAI-Security.md) | Direct & indirect prompt injection, PII, output validation, tool & agent permissions, RAG access control, moderation, abuse prevention, bias, red-teaming, OWASP 2026 lists, security checklist | ✅ Written |
| 15 | [15-Production-Architecture-and-System-Design.md](15-Production-Architecture-and-System-Design.md) | Reference architectures (chat, RAG assistant, AI search, agent, production backend), resumable streaming, queues, circuit breakers, bulkheads, fallback, prompt rollout, capacity planning, scaling, HA | ✅ Written |
| 16 | [16-Cost-and-Performance-Optimization.md](16-Cost-and-Performance-Optimization.md) | Token economics, cost per feature, effort and model selection, cascades, context budgets, prompt caching, semantic caching, latency (TTFT, tail), parallel calls, batch APIs, rate limits, cost alerts, quality/cost frontier | ✅ Written |
| 17 | [17-Observability-and-Monitoring.md](17-Observability-and-Monitoring.md) | Prompt/token/latency/cost metrics, tracing (OpenTelemetry), retrieval metrics, LLM observability tools, debugging, incidents | ✅ Written |
| 18 | [18-Senior-FullStack-GenAI-Interview-Reference.md](18-Senior-FullStack-GenAI-Interview-Reference.md) | Senior-level reasoning for 17 topics (misconceptions, trade-offs, follow-ups, 2-minute explanations), 5 system-design walkthroughs with cost and capacity estimates, live coding, debugging scenarios | ✅ Written |
| 19 | 19-Multimodal-AI.md | 🟡 Images, audio (speech-to-text, text-to-speech), documents/PDF input, image generation — from the roadmap's Multimodal section | ⏭️ **Next to generate** (optional) |

> Files marked 📝 do not exist yet on purpose — this handbook has **no placeholder files**. Each file is
> created only when it is fully written. The planned contents of every Part are in
> [section 8](#8-detailed-table-of-contents-all-parts).

The original prompt used to generate this handbook is saved in [master-prompt.md](master-prompt.md).
To continue, ask: *"Generate 19-Multimodal-AI.md following the master prompt and the style of files 01–18."* (optional), or *"Run the final quality review of the handbook."*

---

## 4. Roadmap analysis

The primary syllabus reference is the [roadmap.sh AI Engineer roadmap](https://roadmap.sh/ai-engineer)
(analysed November 2026). Its prerequisites are "one of Frontend, Backend or Full-Stack", so it is
already written for people like you. Below is how each roadmap area maps to this handbook and how
deeply it is covered.

```text
┌──────────────────────────────────────┬─────────────────┬───────────┐
│ Roadmap area (roadmap.sh node names) │ Where it lives  │ Depth     │
│                                      │ here            │           │
╞══════════════════════════════════════╪═════════════════╪═══════════╡
│ Introduction: What is an AI          │ 01              │ Essential │
│ Engineer, AI Engineer vs ML          │                 │           │
│ Engineer, AI vs AGI, Common          │                 │           │
│ terminology (LLM, Inference,         │                 │           │
│ Training)                            │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Pre-trained models: Tokens, Context, │ 01, 03          │ Essential │
│ Closed vs Open Source models         │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Model providers: OpenAI, Anthropic   │ 04              │ Essential │
│ Claude, Google Gemini, Meta Llama,   │                 │           │
│ Mistral, Cohere, DeepSeek,           │                 │           │
│ OpenRouter, OpenAI-compatible APIs   │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Local/self-hosted: Ollama, LM        │ 04, 11          │ Good to   │
│ Studio, Hugging Face Hub, Inference  │                 │ know      │
│ SDK, Transformers.js                 │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ How LLMs work, sampling              │ 03, 04          │ Essential │
│ (Temperature, Top-P, Top-K,          │                 │           │
│ repetition penalties), choosing the  │                 │           │
│ right model                          │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Prompt engineering: Zero-shot,       │ 05              │ Essential │
│ Few-shot, CoT, ReAct, system         │                 │           │
│ prompting, role & behaviour,         │                 │           │
│ constraints, structured output       │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Context engineering: context window, │ 05, 06, 08, 09  │ Essential │
│ context sources, long-context,       │                 │           │
│ state/history, compaction, context   │                 │           │
│ failure modes, memory                │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Prompt caching, streaming responses  │ 04, 06, 16      │ Essential │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Embeddings: semantic search, use     │ 02, 07          │ Essential │
│ cases (recommendation, anomaly       │                 │           │
│ detection, classification),          │                 │           │
│ embedding models (OpenAI, Cohere,    │                 │           │
│ Gemini, Jina, Sentence Transformers) │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Vector databases: Chroma, Pinecone,  │ 07, 12          │ Essential │
│ Weaviate, FAISS, LanceDB, Qdrant,    │                 │           │
│ Supabase, MongoDB Atlas; indexing,   │                 │           │
│ similarity search                    │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ RAG: chunking, embedding, retrieval, │ 08, 11          │ Essential │
│ generation, RAG vs fine-tuning,      │                 │           │
│ implementing with SDKs / LangChain / │                 │           │
│ LlamaIndex, Haystack, RAGFlow        │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Tools & function calling             │ 09              │ Essential │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ AI agents: use cases, ReAct, manual  │ 09, 11          │ / Good to │
│ implementation, OpenAI Agents SDK,   │                 │ know      │
│ Claude Agent SDK, Google ADK,        │                 │           │
│ multi-agent                          │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Model Context Protocol: host,        │ 10              │ Essential │
│ client, server, data layer,          │                 │           │
│ transport layer, local vs remote     │                 │           │
│ servers                              │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ AI safety & ethics: prompt           │ 14              │ Essential │
│ injection, security & privacy, bias  │                 │           │
│ & fairness, adversarial testing,     │                 │           │
│ moderation APIs, end-user IDs,       │                 │           │
│ constraining inputs/outputs          │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Evaluation: deterministic,           │ 13              │ Essential │
│ model-based and human evals,         │                 │           │
│ regression testing, DeepEval, RAGAS  │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Observability: tracing & logging,    │ 17              │ Essential │
│ cost/latency monitoring, LangSmith,  │                 │           │
│ Langfuse, Helicone, Arize            │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Multimodal AI: vision, image         │ 19              │ Good to   │
│ generation, audio, speech-to-text,   │                 │ know      │
│ text-to-speech                       │                 │           │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ Fine-tuning                          │ 03, 08          │ (concept  │
│                                      │                 │ + when to │
│                                      │                 │ choose    │
│                                      │                 │ it)       │
├──────────────────────────────────────┼─────────────────┼───────────┤
│ AI-assisted coding tools (Claude     │ Not covered —   │ —         │
│ Code, Cursor, Codex…)                │ tools for       │           │
│                                      │ writing code,   │           │
│                                      │ not for         │           │
│                                      │ building AI     │           │
│                                      │ features        │           │
└──────────────────────────────────────┴─────────────────┴───────────┘
```

**Added beyond the roadmap** because a full stack engineer needs them: streaming UX in React,
Express service-layer design, database architecture for AI data, retrieval access control,
production system design, cost engineering and senior interview preparation.

---

## 5. Learning roadmap and recommended sequence

```mermaid
flowchart TD
    subgraph S1["Stage 1 · Foundations (week 1-2)"]
        P1["01 GenAI Fundamentals"] --> P2["02 AI/ML Foundations"] --> P3["03 LLM Fundamentals"]
    end
    subgraph S2["Stage 2 · First AI feature (week 3-4)"]
        P4["04 LLM API Integration"] --> P5["05 Prompt Engineering"] --> P6["06 Full Stack GenAI Dev"]
    end
    subgraph S3["Stage 3 · Knowledge systems (week 5-6)"]
        P7["07 Embeddings & Vector DBs"] --> P8["08 RAG"] --> P12["12 Database & AI Data"]
    end
    subgraph S4["Stage 4 · Actions (week 7)"]
        P9["09 Agents & Tool Calling"] --> P10["10 MCP"] --> P11["11 Frameworks"]
    end
    subgraph S5["Stage 5 · Production (week 8-10)"]
        P13["13 Evaluation & Testing"] --> P14["14 Security"] --> P15["15 Architecture"] --> P16["16 Cost & Performance"] --> P17["17 Observability"]
    end
    subgraph S6["Stage 6 · Mastery"]
        P19["19 Multimodal (optional)"] --> P18["18 Interview Reference"]
    end
    S1 --> S2 --> S3 --> S4 --> S5 --> S6
```

**How to read the diagram:** each box is a file; arrows are the order to read them. Stages are
milestones. After Stage 2 you can ship a streaming AI chat feature. After Stage 3 you can build a
document Q&A assistant. After Stage 4 the AI can *do* things (call your APIs). Stage 5 makes it
production-grade. Week estimates assume ~1 hour per day with hands-on practice.

### Milestone projects (build these as you go)

```text
┌───────┬──────────────────────────────────────┬─────────────────────┐
│ After │ Build                                │ Proves you          │
│       │                                      │ understand          │
╞═══════╪══════════════════════════════════════╪═════════════════════╡
│ Part  │ A CLI script that calls two          │ API integration,    │
│ 4     │ providers and prints token usage     │ cost basics         │
├───────┼──────────────────────────────────────┼─────────────────────┤
│ Part  │ Streaming chat app (React + Express  │ Full stack AI       │
│ 6     │ + MongoDB history)                   │ request lifecycle   │
├───────┼──────────────────────────────────────┼─────────────────────┤
│ Part  │ "Chat with your docs" with citations │ Embeddings,         │
│ 8     │                                      │ retrieval,          │
│       │                                      │ grounding           │
├───────┼──────────────────────────────────────┼─────────────────────┤
│ Part  │ Support assistant that looks up      │ Agents, tool safety │
│ 10    │ orders through tools/MCP             │                     │
├───────┼──────────────────────────────────────┼─────────────────────┤
│ Part  │ A regression eval suite that runs in │ Evaluation          │
│ 13    │ CI                                   │ discipline          │
├───────┼──────────────────────────────────────┼─────────────────────┤
│ Part  │ Dashboard of cost, latency and error │ Production          │
│ 17    │ rate per feature                     │ ownership           │
└───────┴──────────────────────────────────────┴─────────────────────┘
```

---

## 6. Dependencies between topics

```text
┌───────────────┬────────────────────┬───────────────────────────────┐
│ To            │ You first need…    │ Why                           │
│ understand…   │                    │                               │
╞═══════════════╪════════════════════╪═══════════════════════════════╡
│ 03 LLM        │ 01, 02             │ LLMs pick tokens by           │
│ Fundamentals  │ (probability,      │ probability over vectors      │
│               │ vectors)           │                               │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 04 API        │ 01, 03 (tokens,    │ Pricing and limits are        │
│ Integration   │ context window)    │ measured in tokens            │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 05 Prompt     │ 03, 04             │ Prompts are API messages      │
│ Engineering   │                    │ processed by next-token       │
│               │                    │ prediction                    │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 06 Full Stack │ 04, 05             │ The backend wraps API calls   │
│ Dev           │                    │ and prompts                   │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 07 Embeddings │ 02 (vectors, dot   │ Vector search is similarity   │
│ & Vector DBs  │ product,           │ math                          │
│               │ similarity)        │                               │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 08 RAG        │ 05, 07             │ RAG = retrieval (07) + prompt │
│               │                    │ augmentation (05)             │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 09 Agents     │ 04, 05 (structured │ Tool calls are structured     │
│               │ output)            │ outputs the backend executes  │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 10 MCP        │ 09                 │ MCP standardizes how tools    │
│               │                    │ are discovered and called     │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 11 Frameworks │ 04, 08, 09         │ Frameworks abstract things    │
│               │                    │ you should understand first   │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 12 Database & │ 06, 07, 08         │ Stores conversations,         │
│ AI Data       │                    │ documents and vectors         │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 13 Evaluation │ 05, 08, 09         │ You evaluate prompts,         │
│               │                    │ retrieval and tool use        │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 14 Security   │ 05, 08, 09, 10     │ Attacks target prompts,       │
│               │                    │ retrieved data and tools      │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 15            │ 06–14              │ Assembles every component     │
│ Architecture  │                    │                               │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 16 Cost &     │ 04, 08, 15         │ Optimizes tokens, retrieval   │
│ Performance   │                    │ and infrastructure            │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 17            │ 15, 16             │ Monitors the architecture you │
│ Observability │                    │ designed                      │
├───────────────┼────────────────────┼───────────────────────────────┤
│ 18 Interview  │ Everything         │ Revision and articulation     │
│ Reference     │                    │                               │
└───────────────┴────────────────────┴───────────────────────────────┘
```

---

## 7. Essential vs optional topics

```text
┌───────────────────────┬───────────────────┬────────────────────────┐
│ Learn deeply          │ Understand the    │ Optional (ML-engineer  │
│                       │ idea              │ / researcher           │
│                       │                   │ territory)             │
╞═══════════════════════╪═══════════════════╪════════════════════════╡
│ Tokens, context       │ Probability &     │ Backpropagation &      │
│ window, pricing       │ statistics        │ gradient descent maths │
│                       │ intuition         │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Prompt design &       │ Transformer &     │ Building a transformer │
│ structured outputs    │ attention         │ from scratch           │
│                       │ (conceptual)      │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Streaming end-to-end  │ How pretraining   │ Training foundation    │
│                       │ works             │ models                 │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Embeddings &          │ Fine-tuning (when │ Fine-tuning techniques │
│ similarity search     │ to choose it)     │ (LoRA, RLHF details)   │
├───────────────────────┼───────────────────┼────────────────────────┤
│ RAG pipeline &        │ ANN index         │ Distributed training,  │
│ retrieval quality     │ internals (HNSW)  │ GPU kernels            │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Tool calling & agent  │ Multi-agent       │ Reinforcement learning │
│ loops                 │ systems           │ algorithms             │
├───────────────────────┼───────────────────┼────────────────────────┤
│ MCP                   │ Multimodal models │ Model quantization     │
│                       │                   │ internals              │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Evaluation &          │ Self-hosting open │ Research-level         │
│ regression testing    │ models            │ evaluation benchmarks  │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Security (prompt      │                   │                        │
│ injection, access     │                   │                        │
│ control)              │                   │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Cost, latency,        │                   │                        │
│ observability         │                   │                        │
└───────────────────────┴───────────────────┴────────────────────────┘
```

---

## 8. Detailed table of contents (all Parts)

### Part 1 — GenAI Fundamentals ✅
1.1 What is AI · 1.2 Machine Learning · 1.3 Deep Learning · 1.4 Generative AI · 1.5 AI vs ML vs DL vs GenAI diagram · 1.6 What is an LLM · 1.7 Pretrained models · 1.8 Training vs inference · 1.9 Tokens · 1.10 Prompts · 1.11 Model APIs · 1.12 Traditional vs AI-powered software · 1.13 AI vs AGI · 1.14 Roles: AI Engineer vs ML Engineer vs Full Stack GenAI Engineer · 1.15 Where GenAI fits in a modern web app

### Part 2 — Essential AI and ML Foundations ✅
2.1 Probability · 2.2 Statistics · 2.3 Vectors · 2.4 Matrices · 2.5 Dot product · 2.6 Vector similarity · 2.7 Neural networks · 2.8 Training vs inference (mechanics) · 2.9 Supervised, unsupervised, self-supervised learning · 2.10 Deep learning · 2.11 NLP · 2.12 Embeddings (introduction) · 2.13 Depth map: what to know deeply vs at a high level

### Part 3 — LLM Fundamentals ✅
3.1 What an LLM really is · 3.2 Next-token prediction · 3.3 Tokens & tokenization · 3.4 Context window · 3.5 Parameters & weights · 3.6 Transformer architecture (conceptual) · 3.7 Attention (conceptual) · 3.8 Pretraining · 3.9 Post-training & fine-tuning overview · 3.10 Inference · 3.11 Temperature · 3.12 Top-p & top-k · 3.13 Max output tokens & stop reasons · 3.14 Reasoning / "thinking" models · 3.15 Hallucinations · 3.16 Model limitations & knowledge cutoff · 3.17 Open-source vs proprietary models · 3.18 Complete request-to-response flow

### Part 4 — LLM Providers and API Integration ✅
4.1 What is an LLM provider · 4.2 Hosted APIs · 4.3 Anthropic · 4.4 OpenAI · 4.5 Google Gemini · 4.6 Open-source models & hosting (Ollama, vLLM, OpenAI-compatible APIs, OpenRouter) · 4.7 Model selection · 4.8 Capabilities, context, latency, pricing · 4.9 Token usage · 4.10 Privacy & data retention · 4.11 Rate limits · 4.12 API keys, env vars, auth · 4.13 Project setup · 4.14 Sending prompts & receiving responses · 4.15 Multi-turn conversations · 4.16 Streaming · 4.17 Structured outputs & JSON · 4.18 Error handling · 4.19 Retries & timeouts · 4.20 Fallback strategies · 4.21 A provider-agnostic LLM client · 4.22 Concept vs provider-specific cheat sheet

### Part 5 — Prompt Engineering ✅
5.1 What prompt engineering is · 5.2 Message roles (system, user, assistant, tool) · 5.3 Anatomy of a production prompt · 5.4 Zero-shot · 5.5 Few-shot · 5.6 Role prompting · 5.7 Contextual prompting · 5.8 Chain-of-thought & reasoning models · 5.9 ReAct (preview of agents) · 5.10 Prompt templates & variables (TypeScript) · 5.11 Output constraints · 5.12 Structured outputs with JSON Schema & Zod · 5.13 Prompt versioning & storage · 5.14 Prompt optimization workflow · 5.15 Context engineering (what goes in the window and why) · 5.16 Prompt injection (introduction) · 5.17 Poor vs improved prompts (10 worked examples) · 5.18 Common mistakes · 5.19 Why prompt engineering alone is not enough

### Part 6 — Building GenAI Features in a Full Stack Application ✅
**Frontend:** 6.1 Chat UI architecture · 6.2 Message state & conversation history · 6.3 Streaming with SSE (fetch + ReadableStream) · 6.4 WebSockets overview · 6.5 Loading, error and retry states · 6.6 Markdown & code block rendering (safely) · 6.7 Cancel generation (AbortController) · 6.8 Long responses & auto-scroll · 6.9 User feedback (👍/👎) · 6.10 AI UX patterns.
**Backend:** 6.11 Layered architecture (route → controller → AI service → provider adapter) · 6.12 Request validation (Zod) · 6.13 Prompt construction · 6.14 Streaming endpoint in Express · 6.15 Conversation management in MongoDB · 6.16 Token usage tracking · 6.17 Auth & authorization · 6.18 Rate limiting & quotas · 6.19 Request cancellation end-to-end · 6.20 Background jobs · 6.21 Logging · 6.22 Recommended reference architecture

### Part 7 — Embeddings and Vector Databases ✅
7.1 What embeddings are · 7.2 Why they are needed · 7.3 Embedding models & dimensions · 7.4 Generating embeddings in Node.js · 7.5 Cosine similarity, dot product, Euclidean distance · 7.6 Normalization · 7.7 Brute-force vs approximate nearest neighbour (HNSW, IVF) · 7.8 Vector databases · 7.9 Metadata filtering · 7.10 Pinecone · 7.11 Qdrant · 7.12 Weaviate · 7.13 Chroma · 7.14 PostgreSQL + pgvector · 7.15 MongoDB Atlas Vector Search · 7.16 How to choose · 7.17 Embedding use cases beyond search (classification, dedupe, recommendations)

### Part 8 — Retrieval-Augmented Generation ✅
8.1 Why RAG · 8.2 RAG architecture · 8.3 Ingestion: loading & text extraction · 8.4 Chunking strategies, size & overlap · 8.5 Embedding & storage · 8.6 Retrieval · 8.7 Context construction & prompt augmentation · 8.8 Generation with citations · 8.9 Retrieval quality · 8.10 Hybrid search (BM25 + vectors) · 8.11 Reranking · 8.12 Query rewriting & multi-query · 8.13 Metadata filtering & access control · 8.14 Parent-child retrieval · 8.15 Context optimization · 8.16 RAG vs long context vs fine-tuning · 8.17 Basic vs advanced RAG decision guide · 8.18 Complete Node.js/TypeScript RAG backend · 8.19 RAG limitations & failure modes

### Part 9 — AI Agents and Tool Calling ✅
9.1 What an agent is · 9.2 LLM app vs workflow vs agent · 9.3 How tool calling works · 9.4 Tool schemas & descriptions · 9.5 Backend tool execution & validation · 9.6 Tool results & errors · 9.7 The agent loop (plan → act → observe) · 9.8 Agent state & memory · 9.9 Limits: max iterations, budgets, timeouts · 9.10 Permissions & human approval · 9.11 Orchestration patterns · 9.12 Multi-agent overview · 9.13 Agent SDKs & managed agents · 9.14 Reliability & limitations · 9.15 When a normal API workflow is better · 9.16 Complete Express agent example

### Part 10 — Model Context Protocol (MCP) ✅
10.1 What MCP is & why it exists · 10.2 Architecture: host, client, server · 10.3 Data layer (JSON-RPC) & transport layer (stdio, Streamable HTTP; stateless 2026-07-28 revision) · 10.4 Tools, resources, prompts, elicitation · 10.5 Discovery & execution · 10.6 Building an MCP server (SDK v2) · 10.7 Building an MCP client · 10.8 Local vs remote servers · 10.9 Remote server with Express + bearer auth · 10.10 Authentication (OAuth 2.1) & permissions · 10.11 MCP security · 10.12 MCP vs REST vs function calling · 10.13 Integrating MCP into a full stack app (3 patterns) · 10.14 When to use MCP

### Part 11 — GenAI Frameworks and Libraries ✅
11.1 Why frameworks exist · 11.2 Provider SDKs · 11.3 Vercel AI SDK · 11.4 LangChain · 11.5 LangGraph · 11.6 LlamaIndex · 11.7 Hugging Face (Hub, Inference, Transformers.js) · 11.8 Agent SDKs · 11.9 Comparison matrix · 11.10 Direct API vs framework decision guide

### Part 12 — Database Integration and AI Data Management ✅
12.1 Data an AI app stores · 12.2 Conversation history schema (MongoDB & PostgreSQL) · 12.3 User-specific AI data & memory · 12.4 Document & chunk storage · 12.5 Metadata design · 12.6 Retrieval access control (multi-tenant) · 12.7 Keeping vectors in sync with source data · 12.8 Connection management · 12.9 Caching layers · 12.10 Data lifecycle, retention & deletion (GDPR) · 12.11 Privacy · 12.12 Reference database architecture

### Part 13 — AI Evaluation and Testing ✅
13.1 Why GenAI testing is different · 13.2 The testing pyramid for AI features · 13.3 Unit tests & mocking LLM APIs · 13.4 Integration tests · 13.5 Testing structured outputs · 13.6 Testing prompts · 13.7 Testing RAG (retrieval vs generation) · 13.8 Testing tool calling · 13.9 Golden datasets · 13.10 Metrics: accuracy, relevance, groundedness, faithfulness · 13.11 Hallucination evaluation · 13.12 LLM-as-a-judge · 13.13 Human evaluation · 13.14 User feedback loops · 13.15 Regression evals in CI · 13.16 Tools (promptfoo, DeepEval, RAGAS)

### Part 14 — GenAI Security
14.1 The GenAI threat model · 14.2 Direct prompt injection & jailbreaks · 14.3 Indirect prompt injection (ASCII smuggling, spotlighting, screening, lethal trifecta, containment patterns) · 14.4 Sensitive data exposure & PII · 14.5 Input validation · 14.6 Output validation & safe rendering · 14.7 Tool & agent permissions · 14.8 RAG data security & retrieval access control · 14.9 API key & secret security · 14.10 Rate limiting, cost limits & abuse prevention · 14.11 Content moderation · 14.12 Secure logging & privacy · 14.13 Bias & fairness · 14.14 Security testing & red-teaming · 14.15 A secure chat endpoint · 14.16 OWASP Top 10 for LLM (2026) & agentic applications · 14.17 Production security checklist

### Part 15 — Production Architecture and System Design
15.1 The layers of a GenAI system · 15.2 Frontend vs backend responsibilities · 15.3 API gateway & AI gateways · 15.4 AI service layer, provider adapters & the composition root · 15.5 Prompt management in production (versioned rollout, kill switch) · 15.6 The retrieval service · 15.7 Cache layers · 15.8 Queues, workers & background jobs · 15.9 Streaming architecture: resumable runs (Redis Streams, Last-Event-ID) · 15.10 Retries, timeouts, circuit breakers & fallback · 15.11 Rate limiting, bulkheads & load shedding · 15.12 Horizontal scaling, capacity planning & HA · 15.13 Architecture: AI chat · 15.14 Architecture: RAG document assistant · 15.15 Architecture: AI-powered search · 15.16 Architecture: agent with tools · 15.17 Architecture: production GenAI backend

### Part 16 — Cost and Performance Optimization
16.1 Token pricing: input, output, cache, batch, embeddings · 16.2 Estimating cost per feature · 16.3 Model & effort selection, routing & cascades · 16.4 Prompt & context optimization (token budgets) · 16.5 Prompt caching · 16.6 Response caching & semantic caching · 16.7 Streaming & perceived latency · 16.8 Latency breakdown: TTFT, output speed & the tail · 16.9 Parallel calls · 16.10 Batch APIs · 16.11 Rate limits & throughput · 16.12 Cost monitoring & budgets · 16.13 Quality vs cost trade-offs

### Part 17 — Observability and Production Monitoring
17.1 What GenAI observability adds · 17.2 Structured logs (trace IDs, `llm_call` events) · 17.3 Prompt & response logging, safely · 17.4 Token & cost tracking (GenAI metrics) · 17.5 Latency & error metrics · 17.6 Quality & retrieval metrics (canary vs stable) · 17.7 Distributed tracing & OpenTelemetry (Anthropic SDK spans, queue propagation) · 17.8 LLM observability tools · 17.9 Dashboards, SLOs & burn-rate alerts · 17.10 Production debugging playbook (replay cases) · 17.11 Incident management for AI features

### Part 18 — Senior Full Stack GenAI Interview Reference
18.1 How senior GenAI interviews work · 18.2–18.18 Topic cards (fundamentals, API integration, prompting, embeddings, vector DBs, RAG, agents, tool calling, MCP, security, evaluation, architecture, scalability, reliability, cost, performance, observability & data): what seniors understand · concepts · misconceptions · trade-offs · follow-ups with answers · 2-minute explanation · 18.19 System design framework · 18.20–18.24 Walkthroughs: support assistant, multi-tenant document Q&A, AI search, IT helpdesk agent, meeting summaries at scale · 18.25 Live-coding exercises · 18.26 Debugging scenarios · 18.27 Judgment questions

### Part 19 — Multimodal AI 🟡
19.1 What multimodal models are · 19.2 Image understanding (vision input) · 19.3 PDF & document input · 19.4 Image generation · 19.5 Speech-to-text · 19.6 Text-to-speech · 19.7 Real-time voice overview · 19.8 Multimodal in a full stack app (uploads, storage, cost)

---

## 9. How to study and revise this handbook

**First pass (learning):**
1. Read one Part at a time, in order. Do not skip Part 2 even if maths feels distant — it is short and makes Parts 7–8 click.
2. Run every **▶ Runnable** example. Change one parameter and predict the result before you run it.
3. Build the milestone project for that stage (section 5).
4. Answer the **revision checklist** at the end of the file out loud, without looking.

**Second pass (consolidation, ~2 weeks later):**
- Read only the *Summary*, *Common mistakes* and *🎯 Senior insight* sections.
- Redraw the main diagrams from memory (request flow, RAG pipeline, agent loop, MCP architecture).

**Interview preparation:**
- Use Part 18. For each topic, explain it to an imaginary interviewer in 2 minutes, then answer the follow-up questions.
- Practise the system-design walkthroughs on a whiteboard.

**Keeping it current:**
- Concepts (tokens, embeddings, RAG, agents) are stable. **Model names, prices, SDK method names and limits change often.** Treat the dated values in this handbook as examples and verify them in the official docs linked in each file before relying on them.

---

## 10. Conventions, versions and sources

- **Language:** TypeScript (ES modules, Node.js 20+), React 18+/19, Express 4/5.
- **Verified:** SDK usage was checked against official documentation in **November 2026**:
  `@anthropic-ai/sdk` (Messages API), `openai` (Responses API), `@google/genai`.
- **Model IDs** in code are read from environment variables (e.g. `LLM_MODEL`) because model names change every few months. Where a concrete ID is shown it is an example.
- **Secrets** always come from environment variables, never from source code or the browser.
- **Diagrams** use [Mermaid](https://mermaid.js.org/) — they render on GitHub, GitLab, VS Code (with the Markdown Mermaid extension) and Obsidian.

**Primary sources used across the handbook**

```text
┌──────────────┬─────────────────────────────────────────────────────┐
│ Topic        │ Source                                              │
╞══════════════╪═════════════════════════════════════════════════════╡
│ Syllabus     │ https://roadmap.sh/ai-engineer                      │
├──────────────┼─────────────────────────────────────────────────────┤
│ Anthropic    │ https://platform.claude.com/docs                    │
│ Claude API   │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ OpenAI API   │ https://developers.openai.com/api/docs              │
├──────────────┼─────────────────────────────────────────────────────┤
│ Google       │ https://ai.google.dev/gemini-api/docs               │
│ Gemini API   │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ Model        │ https://modelcontextprotocol.io                     │
│ Context      │                                                     │
│ Protocol     │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ Hugging Face │ https://huggingface.co/docs                         │
├──────────────┼─────────────────────────────────────────────────────┤
│ LangChain /  │ https://js.langchain.com ·                          │
│ LangGraph    │ https://langchain-ai.github.io/langgraphjs          │
│ (JS)         │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ LlamaIndex   │ https://ts.llamaindex.ai                            │
│ (TS)         │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ Vercel AI    │ https://ai-sdk.dev                                  │
│ SDK          │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ OWASP Top 10 │ https://genai.owasp.org                             │
│ for LLM Apps │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ Transformer  │ Vaswani et al., 2017, Attention Is All You Need —   │
│ paper        │ https://arxiv.org/abs/1706.03762                    │
├──────────────┼─────────────────────────────────────────────────────┤
│ RAG paper    │ Lewis et al., 2020, Retrieval-Augmented Generation  │
│              │ for Knowledge-Intensive NLP Tasks —                 │
│              │ https://arxiv.org/abs/2005.11401                    │
└──────────────┴─────────────────────────────────────────────────────┘
```

---

**Start here →** [01-GenAI-Fundamentals.md](01-GenAI-Fundamentals.md)
