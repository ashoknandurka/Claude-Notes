# Part 4 — LLM Providers and API Integration

> **Goal of this Part:** integrate LLM APIs into a Node.js + TypeScript backend the way a senior engineer
> would: choosing providers and models, handling keys, tokens, pricing and rate limits, sending and
> streaming responses, getting reliable JSON, and surviving errors with retries, timeouts and fallbacks.
>
> **Prerequisites:** [01](01-GenAI-Fundamentals.md), [03](03-LLM-Fundamentals.md) (tokens, context window, stop reasons).
> **Next:** [05-Prompt-Engineering.md](05-Prompt-Engineering.md)

**Labels used in this Part** — because this is where vendor details and general ideas mix most:

```text
┌───────────────┬─────────────────┬──────────────────────────────────┐
│ Label         │ Means           │ Example                          │
╞═══════════════╪═════════════════╪══════════════════════════════════╡
│ `[Concept]`   │ True for every  │ "Output tokens cost more than    │
│               │ provider        │ input tokens"                    │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ `[Provider    │ Specific to one │ `client.messages.create`         │
│ API]`         │ vendor's        │ (Anthropic),                     │
│               │ API/SDK         │ `client.responses.create`        │
│               │                 │ (OpenAI)                         │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ `[App         │ Your code and   │ Provider abstraction, retry      │
│ engineering]` │ architecture    │ wrapper                          │
└───────────────┴─────────────────┴──────────────────────────────────┘
```

> **Version note (verified November 2026):** examples use `@anthropic-ai/sdk` (Messages API), `openai`
> (Responses API) and `@google/genai`. Model IDs change often; this Part reads them from environment
> variables. Check each provider's model list before deploying.

---

## Table of contents

- [4.1 What is an LLM provider?](#41-what-is-an-llm-provider)
- [4.2 Hosted LLM APIs](#42-hosted-llm-apis)
- [4.3 Anthropic (Claude)](#43-anthropic-claude)
- [4.4 OpenAI](#44-openai)
- [4.5 Google Gemini](#45-google-gemini)
- [4.6 Open-source models and model hosting](#46-open-source-models-and-model-hosting)
- [4.7 Model selection](#47-model-selection)
- [4.8 Capabilities, context window, latency and pricing](#48-capabilities-context-window-latency-and-pricing)
- [4.9 Token usage](#49-token-usage)
- [4.10 Privacy and data handling](#410-privacy-and-data-handling)
- [4.11 Rate limits](#411-rate-limits)
- [4.12 API keys, environment variables and authentication](#412-api-keys-environment-variables-and-authentication)
- [4.13 Project setup](#413-project-setup)
- [4.14 Sending prompts and receiving responses](#414-sending-prompts-and-receiving-responses)
- [4.15 Multi-turn conversations](#415-multi-turn-conversations)
- [4.16 Streaming responses](#416-streaming-responses)
- [4.17 Structured outputs and JSON responses](#417-structured-outputs-and-json-responses)
- [4.18 Error handling](#418-error-handling)
- [4.19 Retries and timeouts](#419-retries-and-timeouts)
- [4.20 Model fallback strategies](#420-model-fallback-strategies)
- [4.21 A provider-agnostic LLM client](#421-a-provider-agnostic-llm-client)
- [4.22 Concept vs provider-specific cheat sheet](#422-concept-vs-provider-specific-cheat-sheet)
- [Common mistakes](#common-mistakes)
- [Summary](#summary)
- [Revision checklist](#revision-checklist)
- [Related files](#related-files)

---

## 4.1 What is an LLM provider?

🟢 **Essential** · `[Concept]`

**What it is:** a company or platform that **runs LLMs on its infrastructure and sells access** through an API.

**Why it exists:** running large models needs expensive GPU clusters, specialized serving software,
safety systems and 24/7 operations. Providers absorb that and charge per token.

**Kinds of providers**

```text
┌───────────────┬─────────────────────┬──────────────────────────────┐
│ Kind          │ Examples            │ What you get                 │
╞═══════════════╪═════════════════════╪══════════════════════════════╡
│ Model labs    │ Anthropic, OpenAI,  │ Their own models, newest     │
│ (first-party) │ Google              │ features first               │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Cloud         │ Amazon Bedrock,     │ Several labs' models inside  │
│ platforms     │ Google Vertex AI,   │ your cloud account, with     │
│               │ Microsoft Azure /   │ that cloud's IAM,            │
│               │ Foundry             │ networking, billing and      │
│               │                     │ compliance                   │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Open-model    │ Together AI,        │ Hosted open-weight models,   │
│ hosts         │ Fireworks, Groq,    │ often cheap and fast         │
│               │ Hugging Face        │                              │
│               │ Inference, Mistral, │                              │
│               │ DeepSeek            │                              │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Routers /     │ OpenRouter, LiteLLM │ One API in front of many     │
│ gateways      │ (self-hosted),      │ providers                    │
│               │ Vercel AI Gateway   │                              │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Self-hosted   │ Ollama, vLLM, LM    │ Full control, you run it     │
│               │ Studio on your own  │                              │
│               │ machines            │                              │
└───────────────┴─────────────────────┴──────────────────────────────┘
```

**🧩 Full Stack analogy:** like choosing between **Stripe directly**, **Stripe through a marketplace
integration**, or **running your own payment processing**. Same capability, different trade-offs in
control, compliance, cost and effort.

---

## 4.2 Hosted LLM APIs

🟢 **Essential** · `[Concept]`

Every hosted LLM API, regardless of vendor, has the same shape:

```mermaid
flowchart LR
    subgraph Request
        K["Auth: API key header"]
        M["model: which model"]
        S["system / instructions"]
        MSG["messages / input: the conversation"]
        L["max output tokens"]
        O["options: stream, tools, output schema, effort/temperature"]
    end
    Request --> API["POST https://api.provider.com/..."]
    API --> Response
    subgraph Response
        C["content: text / tool calls"]
        SR["stop reason"]
        U["usage: input & output tokens"]
        ID["id, model"]
    end
```

**How to read it:** learn this shape once and every provider becomes "the same thing with different
field names". The differences are in naming, advanced features and response structure — which is
exactly what a provider abstraction layer (4.21) hides.

---

## 4.3 Anthropic (Claude)

`[Provider API]`

```text
┌───────────┬────────────────────────────────────────────────────────┐
│ Item      │ Value (November 2026)                                  │
╞═══════════╪════════════════════════════════════════════════════════╡
│ Models    │ Claude family: Opus (most capable mainstream), Sonnet  │
│           │ (balanced), Haiku (fast, cheap); plus top-tier Fable   │
│           │ models                                                 │
├───────────┼────────────────────────────────────────────────────────┤
│ API       │ Messages API — `POST /v1/messages`                     │
├───────────┼────────────────────────────────────────────────────────┤
│ Node SDK  │ `@anthropic-ai/sdk`                                    │
├───────────┼────────────────────────────────────────────────────────┤
│ Key env   │ `ANTHROPIC_API_KEY`                                    │
│ var       │                                                        │
├───────────┼────────────────────────────────────────────────────────┤
│ Notable   │ Long context (up to 1M tokens on current models),      │
│ features  │ adaptive thinking with `effort`, tool use, structured  │
│           │ outputs, prompt caching, citations, PDF input, Batches │
│           │ API (50% cheaper), MCP connector                       │
├───────────┼────────────────────────────────────────────────────────┤
│ Docs      │ https://platform.claude.com/docs                       │
├───────────┼────────────────────────────────────────────────────────┤
│ Also      │ Amazon Bedrock, Google Vertex AI, Microsoft Foundry    │
│ available │                                                        │
│ via       │                                                        │
└───────────┴────────────────────────────────────────────────────────┘
```

**Request shape specifics:** `system` is a **top-level field** (not a message); `messages` alternate
`user` / `assistant`; `max_tokens` is **required**; `content` in the response is an **array of typed
blocks** (`text`, `tool_use`, `thinking`…).

⚠️ **Current-model specifics:** current Claude models always use adaptive thinking, controlled by
`output_config: { effort: "low" | "medium" | "high" | "xhigh" | "max" }`, and reject `temperature` /
`top_p` / `top_k`. Older tutorials showing `temperature` or `thinking: { budget_tokens }` are out of date
for these models.

---

## 4.4 OpenAI

`[Provider API]`

```text
┌───────────┬────────────────────────────────────────────────────────┐
│ Item      │ Value (November 2026)                                  │
╞═══════════╪════════════════════════════════════════════════════════╡
│ Models    │ GPT family (flagship, mini/nano tiers),                │
│           │ reasoning-capable models                               │
├───────────┼────────────────────────────────────────────────────────┤
│ API       │ Responses API — `POST /v1/responses` (recommended for  │
│           │ new projects). The older Chat Completions API          │
│           │ (`/v1/chat/completions`) is still supported and is the │
│           │ de-facto "OpenAI-compatible" format other providers    │
│           │ copy                                                   │
├───────────┼────────────────────────────────────────────────────────┤
│ Node SDK  │ `openai`                                               │
├───────────┼────────────────────────────────────────────────────────┤
│ Key env   │ `OPENAI_API_KEY`                                       │
│ var       │                                                        │
├───────────┼────────────────────────────────────────────────────────┤
│ Notable   │ `instructions` + `input`, `output_text` convenience    │
│ features  │ field, built-in tools (web search, file search),       │
│           │ structured outputs (`text.format`), Batch API,         │
│           │ embeddings, image & audio APIs                         │
├───────────┼────────────────────────────────────────────────────────┤
│ Docs      │ https://developers.openai.com/api/docs (moved from     │
│           │ platform.openai.com/docs)                              │
├───────────┼────────────────────────────────────────────────────────┤
│ Also      │ Microsoft Azure                                        │
│ available │                                                        │
│ via       │                                                        │
└───────────┴────────────────────────────────────────────────────────┘
```

---

## 4.5 Google Gemini

`[Provider API]`

```text
┌───────────┬────────────────────────────────────────────────────────┐
│ Item      │ Value (November 2026)                                  │
╞═══════════╪════════════════════════════════════════════════════════╡
│ Models    │ Gemini family (Pro, Flash, Flash-Lite tiers);          │
│           │ open-weight Gemma models                               │
├───────────┼────────────────────────────────────────────────────────┤
│ Node SDK  │ `@google/genai` (the older `@google/generative-ai`     │
│           │ package is deprecated)                                 │
├───────────┼────────────────────────────────────────────────────────┤
│ Key env   │ `GEMINI_API_KEY` or `GOOGLE_API_KEY`                   │
│ var       │                                                        │
├───────────┼────────────────────────────────────────────────────────┤
│ Main call │ `ai.models.generateContent({ model, contents, config   │
│           │ })`, `response.text`                                   │
├───────────┼────────────────────────────────────────────────────────┤
│ Notable   │ Very long context, strong multimodal input (video,     │
│ features  │ audio), Google Search grounding, structured output,    │
│           │ context caching. Google has also introduced a newer    │
│           │ Interactions API; check the docs for which to use for  │
│           │ new features                                           │
├───────────┼────────────────────────────────────────────────────────┤
│ Docs      │ https://ai.google.dev/gemini-api/docs (some pages now  │
│           │ live under https://aistudio.google.com/docs)           │
├───────────┼────────────────────────────────────────────────────────┤
│ Also      │ Google Vertex AI (enterprise)                          │
│ available │                                                        │
│ via       │                                                        │
└───────────┴────────────────────────────────────────────────────────┘
```

---

## 4.6 Open-source models and model hosting

🟡 **Good to know** · `[Concept]` + `[Provider API]`

**Options for running open-weight models** (Llama, Gemma, Qwen, Mistral, DeepSeek…):

```text
┌─────────────────┬───────────────────────┬──────────────────────────┐
│ Option          │ What it is            │ Good for                 │
╞═════════════════╪═══════════════════════╪══════════════════════════╡
│ Ollama          │ One-command local     │ Local development,       │
│                 │ model runner with a   │ prototypes, offline      │
│                 │ REST API              │ demos                    │
├─────────────────┼───────────────────────┼──────────────────────────┤
│ LM Studio       │ Desktop app to        │ Trying models on a       │
│                 │ download and run      │ laptop                   │
│                 │ models, with a local  │                          │
│                 │ server                │                          │
├─────────────────┼───────────────────────┼──────────────────────────┤
│ vLLM / TGI /    │ High-throughput       │ Self-hosting at scale on │
│ SGLang          │ production inference  │ GPUs                     │
│                 │ servers               │                          │
├─────────────────┼───────────────────────┼──────────────────────────┤
│ Hosted          │ Together, Fireworks,  │ Open models without      │
│ open-model APIs │ Groq, Hugging Face    │ running GPUs             │
│                 │ Inference             │                          │
├─────────────────┼───────────────────────┼──────────────────────────┤
│ Transformers.js │ Run small models in   │ Small                    │
│                 │ Node or the browser   │ embedding/classification │
│                 │                       │ models, no server        │
└─────────────────┴───────────────────────┴──────────────────────────┘
```

**"OpenAI-compatible API":** many hosts (Ollama, vLLM, Together, OpenRouter, DeepSeek…) expose an
endpoint that mimics OpenAI's **Chat Completions** format. You can then use the `openai` SDK with a
different `baseURL`:

```ts
// ▶ Runnable if Ollama is running locally (`ollama pull <model>` first)
import OpenAI from "openai";

const local = new OpenAI({
  baseURL: "http://localhost:11434/v1", // Ollama's OpenAI-compatible endpoint
  apiKey: "ollama",                     // required by the SDK, ignored by Ollama
});

const completion = await local.chat.completions.create({
  model: process.env.LOCAL_MODEL ?? "llama3.2", // whichever model you pulled
  messages: [
    { role: "system", content: "Answer in one sentence." },
    { role: "user", content: "What is a vector database?" },
  ],
});

console.log(completion.choices[0]?.message?.content);
```

⚠️ "Compatible" usually means *the basic chat format*. Advanced features (structured outputs, tool
calling details, streaming events, usage fields) often differ. Test each feature you depend on.

**🎯 Senior insight:** local models are great for development and for privacy-sensitive features, but
self-hosting in production means owning GPU capacity planning, autoscaling, model upgrades, monitoring
and security patches. Compare total cost of ownership, not just per-token price.

---

## 4.7 Model selection

🟢 **Essential** · `[Concept]` + `[App engineering]`

Choosing a model is a **multi-objective decision**. There's no single best model.

```text
┌────────────────┬───────────────────────────────────────────────────┐
│ Criterion      │ Questions to ask                                  │
╞════════════════╪═══════════════════════════════════════════════════╡
│ Quality on     │ Does it pass your eval set? (Part 13)             │
│ your task      │                                                   │
├────────────────┼───────────────────────────────────────────────────┤
│ Latency        │ TTFT and tokens/sec acceptable for the UX?        │
├────────────────┼───────────────────────────────────────────────────┤
│ Cost           │ Price per request at your expected volume?        │
├────────────────┼───────────────────────────────────────────────────┤
│ Context window │ Does the input fit with room to spare?            │
├────────────────┼───────────────────────────────────────────────────┤
│ Features       │ Tool calling, structured outputs, vision, PDF,    │
│                │ streaming, caching, batch?                        │
├────────────────┼───────────────────────────────────────────────────┤
│ Rate limits    │ Can your account tier handle peak traffic?        │
├────────────────┼───────────────────────────────────────────────────┤
│ Data &         │ Retention, region, zero-data-retention options,   │
│ compliance     │ certifications                                    │
├────────────────┼───────────────────────────────────────────────────┤
│ Availability   │ SLA, regional availability, cloud platform        │
│                │ options                                           │
├────────────────┼───────────────────────────────────────────────────┤
│ Lifecycle      │ How long until deprecation? How are upgrades      │
│                │ announced?                                        │
└────────────────┴───────────────────────────────────────────────────┘
```

**Model tiers — a practical pattern (examples; names change)**

```text
┌──────────┬─────────────────────────────┬───────────────────────────┐
│ Tier     │ Example families            │ Use for                   │
╞══════════╪═════════════════════════════╪═══════════════════════════╡
│ Frontier │ Claude Opus/Fable, GPT      │ Complex reasoning,        │
│ / large  │ flagship, Gemini Pro        │ agents, coding, hard      │
│          │                             │ analysis                  │
├──────────┼─────────────────────────────┼───────────────────────────┤
│ Balanced │ Claude Sonnet, GPT          │ Most chat and RAG         │
│          │ standard, Gemini Flash      │ features                  │
├──────────┼─────────────────────────────┼───────────────────────────┤
│ Small /  │ Claude Haiku, GPT           │ Classification, routing,  │
│ fast     │ mini/nano, Gemini           │ extraction, autocomplete, │
│          │ Flash-Lite, small open      │ high volume               │
│          │ models                      │                           │
└──────────┴─────────────────────────────┴───────────────────────────┘
```

**Selection process**

```mermaid
flowchart LR
    A["Define task + success criteria"] --> B["Build a small eval set<br/>(30–100 real examples)"]
    B --> C["Run 2–4 candidate models"]
    C --> D["Compare quality, p95 latency,<br/>cost per request"]
    D --> E["Pick the cheapest/fastest model<br/>that meets the quality bar"]
    E --> F["Re-evaluate when models change"]
```

**🎯 Senior insight:** start prototyping with a strong model to learn what "good" looks like, then
**step down** to cheaper models or lower effort only where evals show quality holds. Optimizing cost
before you know the quality bar wastes time.

---

## 4.8 Capabilities, context window, latency and pricing

🟢 **Essential** · `[Concept]`

**Pricing model** (all major providers): **price per million tokens (MTok)**, with separate prices for:

```text
┌──────────────────────────────────────┬─────────────────────────────┐
│ Token type                           │ Typical relative price      │
╞══════════════════════════════════════╪═════════════════════════════╡
│ Input tokens                         │ 1×                          │
├──────────────────────────────────────┼─────────────────────────────┤
│ Output tokens                        │ ~4–5× input price (often)   │
├──────────────────────────────────────┼─────────────────────────────┤
│ Cached input reads (prompt caching)  │ ~0.1× input price           │
├──────────────────────────────────────┼─────────────────────────────┤
│ Batch API (async, results within     │ ~0.5× normal price          │
│ hours)                               │                             │
├──────────────────────────────────────┼─────────────────────────────┤
│ Embedding tokens                     │ Much cheaper than chat      │
│                                      │ models                      │
└──────────────────────────────────────┴─────────────────────────────┘
```

**Example (Anthropic list prices, November 2026 — always verify current pricing):**

```text
┌────────────────────────────────────────────────────────────────────┐
│ Model: Claude Opus 5.5                                             │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Input $/MTok  │ $4.00                                              │
├───────────────┼────────────────────────────────────────────────────┤
│ Output $/MTok │ $20.00                                             │
├───────────────┴────────────────────────────────────────────────────┤
│ Model: Claude Sonnet 5.5                                           │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Input $/MTok  │ $2.00                                              │
├───────────────┼────────────────────────────────────────────────────┤
│ Output $/MTok │ $10.00                                             │
├───────────────┴────────────────────────────────────────────────────┤
│ Model: Claude Haiku 5.5                                            │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Input $/MTok  │ $0.10                                              │
├───────────────┼────────────────────────────────────────────────────┤
│ Output $/MTok │ $0.50                                              │
└───────────────┴────────────────────────────────────────────────────┘
```

**Cost formula**

```text
cost = (input_tokens  / 1,000,000) × input_price
     + (output_tokens / 1,000,000) × output_price
```

**Worked example:** a support chat turn sends 6,000 input tokens (system prompt + history + retrieved
docs) and gets 400 output tokens back, on a model priced $2 / $10:

```text
input  = 6,000 / 1M × $2  = $0.012
output =   400 / 1M × $10 = $0.004
total  ≈ $0.016 per turn
× 50,000 turns/day ≈ $800/day ≈ $24,000/month
```

Notice that **input dominates** here — because history and retrieved context are resent every turn.
That's why context optimization and prompt caching (Part 16) matter so much.

**Latency** depends on model size, input length (TTFT), output length (decode) and provider load
(Part 3.10). Smaller models are typically much faster. Reasoning effort adds latency.

---

## 4.9 Token usage

🟢 **Essential** · `[Concept]` + `[Provider API]`

Every response tells you how many tokens you were billed for. **Record it on every call.**

```text
┌────────────────────────────────────────────────────────────────────┐
│ Provider: Anthropic                                                │
╞════════╤═══════════════════════════════════════════════════════════╡
│ Where  │ `response.usage`                                          │
├────────┼───────────────────────────────────────────────────────────┤
│ Fields │ `input_tokens`, `output_tokens`,                          │
│        │ `cache_creation_input_tokens`, `cache_read_input_tokens`  │
├────────┴───────────────────────────────────────────────────────────┤
│ Provider: OpenAI (Responses)                                       │
╞════════╤═══════════════════════════════════════════════════════════╡
│ Where  │ `response.usage`                                          │
├────────┼───────────────────────────────────────────────────────────┤
│ Fields │ `input_tokens`, `output_tokens`, `total_tokens` (+        │
│        │ cached/reasoning token details)                           │
├────────┴───────────────────────────────────────────────────────────┤
│ Provider: Gemini                                                   │
╞════════╤═══════════════════════════════════════════════════════════╡
│ Where  │ `response.usageMetadata`                                  │
├────────┼───────────────────────────────────────────────────────────┤
│ Fields │ `promptTokenCount`, `candidatesTokenCount`,               │
│        │ `totalTokenCount`                                         │
└────────┴───────────────────────────────────────────────────────────┘
```

**Counting before sending** (to check context limits or estimate cost):

```ts
// [Provider API] Anthropic token counting
import Anthropic from "@anthropic-ai/sdk";
const client = new Anthropic();

const { input_tokens } = await client.messages.countTokens({
  model: process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5",
  system: "You are a helpful assistant.",
  messages: [{ role: "user", content: "Summarize our refund policy." }],
});
console.log(input_tokens); // e.g. 21
```

**🎯 Senior insight:** store `{ userId, feature, model, inputTokens, outputTokens, cachedTokens, costUsd,
latencyMs }` per request from day one. It powers per-user quotas, per-feature cost dashboards,
anomaly alerts and pricing decisions (Parts 6, 16, 17).

---

## 4.10 Privacy and data handling

🟢 **Essential** · `[Concept]`

Before sending user data to a provider, answer these questions — usually with your security/legal team:

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Question          │ Where to look                                  │
╞═══════════════════╪════════════════════════════════════════════════╡
│ Does the provider │ Provider's commercial terms (major providers   │
│ train on API      │ state they don't train on API data by default; │
│ data?             │ verify)                                        │
├───────────────────┼────────────────────────────────────────────────┤
│ How long are      │ Data retention policy; zero-data-retention     │
│ prompts/outputs   │ (ZDR) options for eligible accounts            │
│ retained?         │                                                │
├───────────────────┼────────────────────────────────────────────────┤
│ Where is data     │ Regional processing / data residency options   │
│ processed?        │ (e.g. Anthropic's `inference_geo`,             │
│                   │ cloud-platform regions)                        │
├───────────────────┼────────────────────────────────────────────────┤
│ Which features    │ Some features (stored conversations, files,    │
│ retain data       │ batches, caching) have their own retention     │
│ longer?           │                                                │
├───────────────────┼────────────────────────────────────────────────┤
│ Compliance?       │ SOC 2, ISO 27001, HIPAA BAA, GDPR DPA          │
│                   │ availability                                   │
├───────────────────┼────────────────────────────────────────────────┤
│ PII minimization? │ Can you redact or pseudonymize before sending? │
│                   │ (Part 14)                                      │
└───────────────────┴────────────────────────────────────────────────┘
```

✅ **Practices:** send only the data the task needs; pass a stable, non-identifying end-user ID where the
provider supports it (helps abuse detection without sharing PII); document which features send what data
to which vendor.

---

## 4.11 Rate limits

🟢 **Essential** · `[Concept]`

Providers limit usage per organization/project, typically by:

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Limit              │ Meaning                                       │
╞════════════════════╪═══════════════════════════════════════════════╡
│ RPM                │ Requests per minute                           │
├────────────────────┼───────────────────────────────────────────────┤
│ ITPM / OTPM or TPM │ Input / output tokens per minute              │
├────────────────────┼───────────────────────────────────────────────┤
│ Concurrent         │ Simultaneous in-flight requests (some         │
│ requests           │ providers)                                    │
├────────────────────┼───────────────────────────────────────────────┤
│ Spend limits       │ Monthly budget caps                           │
└────────────────────┴───────────────────────────────────────────────┘
```

Limits usually increase with your account's **usage tier**. Exceeding them returns **HTTP 429**, often
with a `retry-after` header.

**🧩 Full Stack analogy:** the same as any third-party API rate limit — but because a single chat turn
can be tens of thousands of tokens, **token-based** limits are hit much sooner than request-based ones.

**Design responses**

- Retry 429s with exponential backoff, honoring `retry-after` (SDKs do this by default — 4.19).
- Apply **your own per-user rate limits and quotas** so one user can't exhaust your provider limits (Part 6, 14).
- Queue non-interactive work and use Batch APIs (Part 15, 16).
- Use prompt caching to reduce effective input tokens (on some providers cached tokens don't count fully toward limits).
- Spread load across models/providers with fallback routing (4.20).

---

## 4.12 API keys, environment variables and authentication

🟢 **Essential** · `[App engineering]`

**Rules (non-negotiable):**

1. API keys live **only on the server**, loaded from **environment variables** or a **secrets manager**.
2. **Never** in frontend code, mobile apps, Git, logs, error messages or URLs.
3. Separate keys per **environment** (dev/staging/prod) and ideally per **service**.
4. Set **spend limits** and alerts in the provider console.
5. **Rotate** keys periodically and immediately on suspected leaks.

```mermaid
flowchart LR
    B["Browser"] -->|"user's session cookie / JWT"| BE["Your backend"]
    BE -->|"x-api-key / Authorization: Bearer (provider key)"| P["LLM provider"]
    SM[("Secrets manager / env vars")] --> BE
    B -. "❌ never holds provider key" .-> P
```

**How to read it:** two different auth systems. Users authenticate to **your** backend (cookies/JWT).
Your backend authenticates to the **provider** with the secret key. The browser never sees the provider key.

**`.env` for local development** (and add `.env` to `.gitignore`):

```bash
# .env — never commit this file
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
GEMINI_API_KEY=...
ANTHROPIC_MODEL=claude-opus-5-5
OPENAI_MODEL=gpt-5.5
GEMINI_MODEL=gemini-3.8-flash
```

**Validated configuration** — fail fast at startup instead of at the first user request:

```ts
// src/config.ts
import "dotenv/config"; // loads .env in development; in production use real env vars / secrets manager
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  ANTHROPIC_API_KEY: z.string().min(1, "ANTHROPIC_API_KEY is required"),
  OPENAI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),
  OPENAI_MODEL: z.string().default("gpt-5.5"),
  GEMINI_MODEL: z.string().default("gemini-3.8-flash"),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  // Print which variables are wrong, never their values
  console.error("Invalid environment:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
```

**Line by line:** `dotenv/config` loads `.env` into `process.env`; Zod validates types and presence;
`z.coerce.number()` converts the string env var to a number; on failure we log *field names only*
(never secret values) and exit.

> **Note on model IDs above:** they are examples current in November 2026. Treat them as configuration,
> not code.

---

## 4.13 Project setup

`[App engineering]`

```bash
mkdir llm-playground && cd llm-playground
npm init -y
npm install @anthropic-ai/sdk openai @google/genai zod dotenv
npm install -D typescript tsx @types/node
npx tsc --init
```

Add `"type": "module"` to `package.json` (ES modules allow top-level `await`) and set in `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist"
  },
  "include": ["src"]
}
```

Run files with `npx tsx src/file.ts`. Requires **Node.js 20+**.

---

## 4.14 Sending prompts and receiving responses

🟢 **Essential** · `[Provider API]`

The same task — "summarize a support ticket" — with each provider, so you can see what's general and
what's vendor-specific.

### Anthropic

```ts
// src/anthropic-basic.ts  ▶ Runnable
import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";

const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY });

const ticket = "Customer says order #4412 arrived damaged, wants a replacement, already sent photos.";

const response = await client.messages.create({
  model: config.ANTHROPIC_MODEL,
  max_tokens: 1024,
  system: "You summarize support tickets for support managers in at most 2 sentences.",
  messages: [{ role: "user", content: `<ticket>${ticket}</ticket>` }],
  output_config: { effort: "low" }, // simple task → low reasoning effort (current Claude models)
});

if (response.stop_reason === "refusal") throw new Error("Model declined the request");

const text = response.content
  .filter((b): b is Anthropic.TextBlock => b.type === "text")
  .map((b) => b.text)
  .join("");

console.log(text);
console.log(response.stop_reason, response.usage.input_tokens, response.usage.output_tokens);
```

**Line by line**

- `system` — top-level developer instructions.
- `messages` — the conversation; here a single user turn with the ticket wrapped in tags so the model
  can tell data from instructions (Part 5).
- `max_tokens` — required cap on output (includes any thinking tokens).
- `output_config.effort` — controls how much the model reasons; `low` suits short, simple tasks.
- `content` is an array of blocks; the type guard narrows to text blocks so TypeScript knows `.text` exists.
- Always inspect `stop_reason` before trusting the output.

**Expected output (varies):**

```text
Order #4412 arrived damaged and the customer has sent photos; they are requesting a replacement.
end_turn 58 27
```

### OpenAI (Responses API)

```ts
// src/openai-basic.ts  ▶ Runnable (requires OPENAI_API_KEY)
import OpenAI from "openai";
import { config } from "./config.js";

const client = new OpenAI({ apiKey: config.OPENAI_API_KEY });

const response = await client.responses.create({
  model: config.OPENAI_MODEL,
  instructions: "You summarize support tickets for support managers in at most 2 sentences.",
  input: "<ticket>Customer says order #4412 arrived damaged, wants a replacement, already sent photos.</ticket>",
  max_output_tokens: 1024,
});

if (response.status === "incomplete") {
  console.warn("Truncated:", response.incomplete_details?.reason);
}
console.log(response.output_text);               // SDK convenience: all output text joined
console.log(response.usage?.input_tokens, response.usage?.output_tokens);
```

**Differences to notice:** `instructions` instead of `system`; `input` can be a plain string or a list
of messages; `output_text` aggregates text for you; truncation shows as `status: "incomplete"`.

### Google Gemini

```ts
// src/gemini-basic.ts  ▶ Runnable (requires GEMINI_API_KEY)
import { GoogleGenAI } from "@google/genai";
import { config } from "./config.js";

const ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });

const response = await ai.models.generateContent({
  model: config.GEMINI_MODEL,
  contents: "<ticket>Customer says order #4412 arrived damaged, wants a replacement, already sent photos.</ticket>",
  config: {
    systemInstruction: "You summarize support tickets for support managers in at most 2 sentences.",
    maxOutputTokens: 1024,
  },
});

console.log(response.text);
console.log(response.usageMetadata?.promptTokenCount, response.usageMetadata?.candidatesTokenCount);
```

**Differences to notice:** options go inside `config`; the system prompt is `systemInstruction`;
`response.text` is the convenience accessor; usage is in `usageMetadata`.

---

## 4.15 Multi-turn conversations

🟢 **Essential** · `[Concept]` + `[Provider API]`

**Key fact:** APIs are **stateless** by default. To continue a conversation, you send the whole
history every time.

```mermaid
sequenceDiagram
    participant BE as Your backend
    participant API as LLM API
    BE->>API: [user: "My name is Ashok"]
    API-->>BE: assistant: "Hi Ashok!"
    BE->>API: [user: "My name is Ashok", assistant: "Hi Ashok!", user: "What's my name?"]
    API-->>BE: assistant: "Your name is Ashok."
```

```ts
// src/chat-history.ts  ▶ Runnable — a tiny terminal chat with Anthropic
import Anthropic from "@anthropic-ai/sdk";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { config } from "./config.js";

const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY });
const history: Anthropic.MessageParam[] = []; // SDK type for one message
const rl = readline.createInterface({ input, output });

while (true) {
  const userText = (await rl.question("you> ")).trim();
  if (!userText || userText === "exit") break;

  history.push({ role: "user", content: userText });

  const response = await client.messages.create({
    model: config.ANTHROPIC_MODEL,
    max_tokens: 2048,
    system: "You are a concise assistant.",
    messages: history,
    output_config: { effort: "low" },
  });

  // Append the full content array (not just text) so any non-text blocks are preserved
  history.push({ role: "assistant", content: response.content });

  const reply = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  console.log(`ai> ${reply}  [in=${response.usage.input_tokens} out=${response.usage.output_tokens}]`);
}
rl.close();
```

**What to observe when you run it:** `in=` grows every turn, because the whole history is resent.
That's the cost curve you'll manage in Parts 6, 12 and 16 (trimming, summarizing, caching).

**Provider-managed state (alternative):** some APIs can store conversation state server-side — e.g.
OpenAI Responses with `previous_response_id` / conversations, or Anthropic's message threads beta. This
saves bandwidth but ties your data to the provider and has its own retention rules. Most production
apps still keep the **source of truth in their own database** (Part 12) for portability, auditability and deletion.

---

## 4.16 Streaming responses

🟢 **Essential** · `[Concept]` + `[Provider API]`

**What it is:** instead of waiting for the whole answer, receive tokens as they're generated, over a
long-lived HTTP response using **Server-Sent Events (SSE)**.

**Why:** a 600-token answer may take 8 seconds. Without streaming the user stares at a spinner for 8s;
with streaming they start reading after ~0.5–1s. Same total time, far better UX. Streaming also avoids
HTTP timeouts on long outputs.

```mermaid
sequenceDiagram
    participant BE as Backend
    participant API as Provider
    BE->>API: POST (stream: true)
    API-->>BE: event: message_start
    API-->>BE: event: content_block_delta "Order"
    API-->>BE: event: content_block_delta " #4412"
    API-->>BE: event: content_block_delta " arrived..."
    API-->>BE: event: message_delta (stop_reason, usage)
    API-->>BE: event: message_stop
```

### Anthropic streaming

```ts
// src/anthropic-stream.ts  ▶ Runnable
import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";

const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY });

const stream = client.messages.stream({
  model: config.ANTHROPIC_MODEL,
  max_tokens: 4096,
  messages: [{ role: "user", content: "Explain SSE to a React developer in 5 bullet points." }],
});

for await (const event of stream) {
  if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
    process.stdout.write(event.delta.text); // print each text fragment as it arrives
  }
}

const final = await stream.finalMessage(); // full assembled message incl. stop_reason and usage
console.log("\n---", final.stop_reason, final.usage.output_tokens);
```

### OpenAI streaming

```ts
// src/openai-stream.ts  ▶ Runnable (requires OPENAI_API_KEY)
import OpenAI from "openai";
import { config } from "./config.js";

const client = new OpenAI({ apiKey: config.OPENAI_API_KEY });

const stream = await client.responses.create({
  model: config.OPENAI_MODEL,
  input: "Explain SSE to a React developer in 5 bullet points.",
  stream: true,
});

for await (const event of stream) {
  if (event.type === "response.output_text.delta") process.stdout.write(event.delta);
  if (event.type === "response.completed") console.log("\n---", event.response.usage?.output_tokens);
}
```

### Gemini streaming

```ts
// src/gemini-stream.ts  ▶ Runnable (requires GEMINI_API_KEY)
import { GoogleGenAI } from "@google/genai";
import { config } from "./config.js";

const ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });

const stream = await ai.models.generateContentStream({
  model: config.GEMINI_MODEL,
  contents: "Explain SSE to a React developer in 5 bullet points.",
});

for await (const chunk of stream) process.stdout.write(chunk.text ?? "");
```

**How this reaches the browser:** your Express route re-emits these deltas as its own SSE stream to
React. That end-to-end pipeline — including cancellation when the user clicks "Stop" — is built in
Part 6.

⚠️ **Streaming gotchas**

- Errors can happen **mid-stream** (after you've sent HTTP 200 to the browser). You need an in-stream error event.
- Usage/stop reason arrive **at the end** — record them after the stream completes.
- If the client disconnects, **abort the upstream request** or you keep paying for tokens nobody reads.
- Proxies/load balancers may buffer SSE; disable buffering (e.g. `X-Accel-Buffering: no` for nginx).

---

## 4.17 Structured outputs and JSON responses

🟢 **Essential** · `[Concept]` + `[Provider API]`

**The problem:** your code needs data, not prose. "Classify this ticket" should return
`{ "category": "billing", "urgency": "high" }`, not "I think this is probably a billing issue…".

**Three levels of reliability**

```text
┌────────────────────┬───────────────────────┬───────────────────────┐
│ Approach           │ How                   │ Reliability           │
╞════════════════════╪═══════════════════════╪═══════════════════════╡
│ 1. Ask nicely      │ "Respond in JSON with │ (!) Usually works;    │
│                    │ fields…"              │ sometimes adds prose, │
│                    │                       │ code fences or        │
│                    │                       │ invalid JSON          │
├────────────────────┼───────────────────────┼───────────────────────┤
│ 2. JSON mode       │ Provider guarantees   │ Better; but shape may │
│                    │ valid JSON            │ still be wrong        │
├────────────────────┼───────────────────────┼───────────────────────┤
│ 3.                 │ Provide a JSON        │ Valid JSON that       │
│ Schema-constrained │ Schema; the provider  │ matches the schema    │
│ structured outputs │ constrains generation │ (still validate       │
│                    │ to match it           │ semantics)            │
└────────────────────┴───────────────────────┴───────────────────────┘
```

```mermaid
flowchart LR
    Z["Zod schema<br/>(single source of truth)"] --> JS["JSON Schema sent to provider"]
    JS --> LLM["LLM generates constrained JSON"]
    LLM --> V["Parse + validate with Zod"]
    V -->|valid| APP["Typed object in your code"]
    V -->|invalid / refusal / truncated| F["Retry or fallback"]
```

**How to read it:** define the shape once in Zod. The SDK converts it to JSON Schema for the provider,
and parses the result back into a typed object. You still handle refusals and truncation.

### Anthropic structured output with Zod

```ts
// src/anthropic-structured.ts  ▶ Runnable
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { config } from "./config.js";

const TicketTriage = z.object({
  category: z.enum(["billing", "shipping", "technical", "account", "other"]),
  urgency: z.enum(["low", "medium", "high"]),
  summary: z.string().describe("One-sentence summary for an agent"),
  orderId: z.string().nullable().describe("Order ID if mentioned, else null"),
});
type TicketTriage = z.infer<typeof TicketTriage>;

const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY });

const response = await client.messages.parse({
  model: config.ANTHROPIC_MODEL,
  max_tokens: 1024,
  system: "You triage customer support tickets.",
  messages: [{ role: "user", content: "<ticket>My order #4412 arrived smashed. I need a replacement before Friday!</ticket>" }],
  output_config: { format: zodOutputFormat(TicketTriage), effort: "low" },
});

// parsed_output is null only when there is no text at all (e.g. a refusal). Invalid, truncated or
// schema-violating JSON makes messages.parse() THROW an AnthropicError instead (see the note below).
const triage: TicketTriage | null = response.parsed_output;
if (!triage) throw new Error(`No structured output (stop_reason=${response.stop_reason})`);
console.log(triage);
```

> ⚠️ **Verified SDK behaviour (Part 13 tests this):** `messages.parse()` **throws** `AnthropicError`
> (not an `APIError`) when the model's text isn't valid JSON for the schema, which includes output truncated
> by `max_tokens`. It returns `parsed_output: null` only when there's no text block. If you need to handle
> truncation or invalid output gracefully, either wrap `parse()` in `try/catch`, or call `messages.create()`
> with the same `output_config.format`, check `stop_reason` first, and validate with `Schema.safeParse()`
> yourself (the pattern used in Part 13.3).

**Expected output (varies slightly):**

```json
{ "category": "shipping", "urgency": "high", "summary": "Order #4412 arrived damaged and the customer needs a replacement before Friday.", "orderId": "4412" }
```

### OpenAI structured output with Zod

```ts
// src/openai-structured.ts  ▶ Runnable (requires OPENAI_API_KEY)
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { config } from "./config.js";

const TicketTriage = z.object({
  category: z.enum(["billing", "shipping", "technical", "account", "other"]),
  urgency: z.enum(["low", "medium", "high"]),
  summary: z.string(),
  orderId: z.string().nullable(),
});

const client = new OpenAI({ apiKey: config.OPENAI_API_KEY });

const response = await client.responses.parse({
  model: config.OPENAI_MODEL,
  input: [
    { role: "system", content: "You triage customer support tickets." },
    { role: "user", content: "<ticket>My order #4412 arrived smashed. I need a replacement before Friday!</ticket>" },
  ],
  text: { format: zodTextFormat(TicketTriage, "ticket_triage") },
});

console.log(response.output_parsed); // typed object, or null
```

**Gemini:** supports JSON output constrained by a schema through its generation config (and its newer
Interactions API). See https://ai.google.dev/gemini-api/docs for the current field names before using it.

**Schema design tips** (`[Concept]`)

- Prefer **enums** over free text for categories — easy to validate and to evaluate.
- Use `nullable` for "may be absent" instead of letting the model invent values.
- Add `.describe()` text; descriptions act as instructions for each field.
- Keep schemas small and flat; very large or deeply nested schemas are slower and less reliable, and
  providers document which JSON Schema features they support.
- Structured output guarantees **shape**, not **truth** — `orderId` can still be wrong. Validate business rules in code.

---

## 4.18 Error handling

🟢 **Essential** · `[Concept]` + `[Provider API]`

**Error categories and what to do**

```text
┌─────────────┬───────────────────────┬────────┬─────────────────────┐
│ HTTP        │ Meaning               │ Retry? │ Action              │
╞═════════════╪═══════════════════════╪════════╪═════════════════════╡
│ 400         │ Bad request (invalid  │ No     │ Fix the request;    │
│             │ params, context too   │        │ log details; for    │
│             │ long, unsupported     │        │ context overflow,   │
│             │ parameter for model)  │        │ trim and retry once │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 401         │ Invalid API key       │ No     │ Alert on-call;      │
│             │                       │        │ config/secret       │
│             │                       │        │ problem             │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 403         │ Permission denied     │ No     │ Config problem      │
│             │ (model/feature not    │        │                     │
│             │ enabled)              │        │                     │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 404         │ Unknown model or      │ No     │ Model ID wrong or   │
│             │ endpoint              │        │ deprecated          │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 408 /       │ Took too long         │ Yes    │ Retry with backoff; │
│ timeout     │                       │        │ consider streaming  │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 409         │ Conflict              │ Yes    │ Retry               │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 413         │ Request too large     │ No     │ Shrink input        │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 429         │ Rate limited          │ Yes    │ Backoff honoring    │
│             │                       │        │ `retry-after`;      │
│             │                       │        │ fallback model;     │
│             │                       │        │ queue               │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 500 / 502 / │ Provider error        │ Yes    │ Backoff; fallback   │
│ 503         │                       │        │                     │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ 529         │ Overloaded            │ Yes    │ Backoff; fallback   │
│ (Anthropic) │                       │        │                     │
├─────────────┼───────────────────────┼────────┼─────────────────────┤
│ Network     │ DNS, connection reset │ Yes    │ Retry               │
│ error       │                       │        │                     │
└─────────────┴───────────────────────┴────────┴─────────────────────┘
```

**Plus "successful" failures (HTTP 200)** — these are unique to LLMs and must be handled too:

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Situation              │ Detection                                 │
╞════════════════════════╪═══════════════════════════════════════════╡
│ Truncated output       │ stop reason `max_tokens` / status         │
│                        │ `incomplete`                              │
├────────────────────────┼───────────────────────────────────────────┤
│ Refusal                │ stop reason `refusal` / refusal content   │
├────────────────────────┼───────────────────────────────────────────┤
│ Invalid structured     │ parse returns `null` / Zod error          │
│ output                 │                                           │
├────────────────────────┼───────────────────────────────────────────┤
│ Empty or off-topic     │ your validation rules                     │
│ output                 │                                           │
└────────────────────────┴───────────────────────────────────────────┘
```

**Typed SDK errors** — catch from most specific to most general; never string-match messages:

```ts
// src/errors.ts
import Anthropic from "@anthropic-ai/sdk";

export class LLMError extends Error {
  constructor(
    message: string,
    readonly kind: "rate_limit" | "timeout" | "provider" | "bad_request" | "auth" | "refusal" | "truncated" | "invalid_output" | "aborted",
    readonly retryable: boolean,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "LLMError";
  }
}

/** Convert Anthropic SDK errors into our own provider-neutral error type. */
export function fromAnthropicError(err: unknown): LLMError {
  if (err instanceof Anthropic.APIUserAbortError) return new LLMError("Request aborted", "aborted", false, err);
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new LLMError("LLM timeout", "timeout", true, err);
  if (err instanceof Anthropic.APIConnectionError) return new LLMError("LLM connection error", "provider", true, err);
  if (err instanceof Anthropic.RateLimitError) return new LLMError("LLM rate limited", "rate_limit", true, err);
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError)
    return new LLMError("LLM auth/config error", "auth", false, err);
  if (err instanceof Anthropic.BadRequestError || err instanceof Anthropic.NotFoundError)
    return new LLMError("LLM bad request", "bad_request", false, err);
  if (err instanceof Anthropic.APIError) {
    const retryable = err.status === undefined || err.status >= 500 || err.status === 408 || err.status === 409;
    return new LLMError(`LLM API error ${err.status}`, "provider", retryable, err);
  }
  return new LLMError("Unknown LLM error", "provider", false, err);
}
```

**Why convert errors:** your controllers and UI shouldn't know about each vendor's exception classes.
They should know "rate limited — show 'busy, try again'" or "truncated — offer 'continue'". The OpenAI
SDK has equivalent classes (`OpenAI.RateLimitError`, `OpenAI.APIConnectionTimeoutError`, etc.), so a
`fromOpenAIError` mapper looks almost identical.

⚠️ **Never** return raw provider error messages to the browser — they can leak request details. Map to
safe, user-friendly messages and log details server-side (without secrets or unnecessary PII).

---

## 4.19 Retries and timeouts

🟢 **Essential** · `[App engineering]` + `[Provider API]`

**SDK defaults you should know**

```text
┌────────────────────────────────────────────────────────────────────┐
│ SDK: `@anthropic-ai/sdk`                                           │
╞═════════════════╤══════════════════════════════════════════════════╡
│ Default retries │ 2                                                │
├─────────────────┼──────────────────────────────────────────────────┤
│ What's retried  │ Connection errors, 408, 409, 429, ≥500 (with     │
│                 │ backoff)                                         │
├─────────────────┼──────────────────────────────────────────────────┤
│ Default timeout │ 10 minutes (scaled up for large non-streaming    │
│                 │ requests)                                        │
├─────────────────┼──────────────────────────────────────────────────┤
│ Units           │ milliseconds                                     │
├─────────────────┴──────────────────────────────────────────────────┤
│ SDK: `openai`                                                      │
╞═════════════════╤══════════════════════════════════════════════════╡
│ Default retries │ 2                                                │
├─────────────────┼──────────────────────────────────────────────────┤
│ What's retried  │ Same categories                                  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Default timeout │ 10 minutes                                       │
├─────────────────┼──────────────────────────────────────────────────┤
│ Units           │ milliseconds                                     │
└─────────────────┴──────────────────────────────────────────────────┘
```

**10 minutes is far too long for an interactive request.** Configure per use case:

```ts
import Anthropic from "@anthropic-ai/sdk";

// Client-wide defaults
const client = new Anthropic({ maxRetries: 3, timeout: 60_000 }); // 60s

// Per-request override + cancellation
const controller = new AbortController();
const response = await client.messages.create(
  {
    model: process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5",
    max_tokens: 512,
    messages: [{ role: "user", content: "Classify: 'refund please'" }],
    output_config: { effort: "low" },
  },
  { timeout: 15_000, maxRetries: 1, signal: controller.signal }, // request options (2nd argument)
);
```

**Timeout guidance**

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Use case                  │ Strategy                               │
╞═══════════════════════════╪════════════════════════════════════════╡
│ Interactive chat          │ Stream; timeout on time to first token │
│                           │ (e.g. 10–20s) rather than total time   │
├───────────────────────────┼────────────────────────────────────────┤
│ Short                     │ Non-streaming, 10–30s timeout, 1–2     │
│ classification/extraction │ retries                                │
├───────────────────────────┼────────────────────────────────────────┤
│ Long generation / agents  │ Stream, or run as a background job     │
│                           │ with a generous timeout                │
├───────────────────────────┼────────────────────────────────────────┤
│ Batch jobs                │ Batch API; poll for completion         │
└───────────────────────────┴────────────────────────────────────────┘
```

**Retry rules (`[Concept]`)**

1. Retry only **retryable** errors (429, 5xx, timeouts, network) — never 400/401/404.
2. Use **exponential backoff with jitter** (e.g. 0.5s, 1s, 2s ± random) and honor `retry-after`.
3. **Cap** total attempts and total time. Timeouts × retries can multiply wall-clock time.
4. Don't stack retries: if the SDK retries 2× and your wrapper retries 3×, you get up to 9 attempts.
   Pick one layer (usually: SDK for transient errors, your wrapper for fallback).
5. Retrying after **partial streaming** output needs care — the user already saw text. Usually show an
   error with a "Retry" button instead of silently restarting.
6. LLM calls are generally safe to retry (no side effects) — **but tool executions are not** (Part 9).

**A small, explicit retry helper** for cases where you want your own control (e.g. retrying on invalid
structured output, which the SDK does not do):

```ts
// src/retry.ts
import { setTimeout as sleep } from "node:timers/promises";
import { LLMError } from "./errors.js";

export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  { attempts = 3, baseDelayMs = 500, maxDelayMs = 8_000 } = {},
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const retryable = err instanceof LLMError ? err.retryable : false;
      if (!retryable || attempt === attempts) break;
      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitter = Math.random() * backoff * 0.3;
      await sleep(backoff + jitter);
    }
  }
  throw lastError;
}
```

---

## 4.20 Model fallback strategies

🟢 **Essential** · `[App engineering]`

**What it is:** when the primary model fails (outage, rate limit, refusal, timeout), automatically use
another model or provider so the feature keeps working.

```mermaid
flowchart TD
    R["Request"] --> P["Primary: provider A, large model"]
    P -->|success| OK["Return"]
    P -->|"429 / 5xx / timeout"| S["Secondary: same provider, other model<br/>(or provider B)"]
    S -->|success| OK
    S -->|fails| D["Degraded mode:<br/>cached answer, simpler feature,<br/>or friendly error"]
```

**Strategies**

```text
┌───────────────────────────┬────────────────┬───────────────────────┐
│ Strategy                  │ When           │ Trade-off             │
╞═══════════════════════════╪════════════════╪═══════════════════════╡
│ Same provider, different  │ Model-specific │ Same API, easy; same  │
│ model                     │ overload or    │ provider outage still │
│                           │ rate limit     │ hits you              │
├───────────────────────────┼────────────────┼───────────────────────┤
│ Different provider        │ Provider       │ Needs an abstraction  │
│                           │ outage         │ layer; prompts may    │
│                           │                │ behave differently →  │
│                           │                │ evaluate both         │
├───────────────────────────┼────────────────┼───────────────────────┤
│ Same model via different  │ Platform       │ Same behaviour; more  │
│ platform (e.g. Claude via │ outage,        │ accounts/config       │
│ Anthropic API and via     │ regional       │                       │
│ Bedrock/Vertex)           │ capacity       │                       │
├───────────────────────────┼────────────────┼───────────────────────┤
│ Smaller/faster model      │ Latency SLO    │ Lower quality —       │
│                           │ breached       │ acceptable for some   │
│                           │                │ features              │
├───────────────────────────┼────────────────┼───────────────────────┤
│ Degraded mode             │ Everything     │ Cached/static         │
│                           │ fails          │ response, disable the │
│                           │                │ AI feature gracefully │
└───────────────────────────┴────────────────┴───────────────────────┘
```

**Provider-side fallbacks (`[Provider API]`):** some providers can fall back for you inside one request.
For example, Anthropic offers a server-side `fallbacks` parameter (beta, November 2026) that re-runs a
request on another model when the primary model declines a request with `stop_reason: "refusal"`:

```ts
// [Provider API] Anthropic server-side refusal fallback (beta)
// ✎ Fragment: assumes `client` is an Anthropic client created as in earlier examples
const response = await client.beta.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 2048,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default", // let the API choose a suitable fallback model by refusal category
  messages: [{ role: "user", content: "..." }],
});
```

This handles refusals only; you still need your own fallback for outages and rate limits.

**🎯 Senior insight:** fallback models must be **evaluated** with the same prompts — a fallback that
returns differently shaped or lower-quality answers can be worse than a clear error. Also add a
**circuit breaker** (Part 15): after repeated failures, skip the primary for a cooldown period instead
of making every user wait for a timeout first.

---

## 4.21 A provider-agnostic LLM client

🟢 **Essential** · `[App engineering]`

**Goal:** the rest of your backend calls `llm.generate()` / `llm.stream()` and never imports a provider
SDK. This is the **Adapter pattern** — like having a `PaymentGateway` interface with `StripeGateway` and
`PayPalGateway` implementations.

```mermaid
classDiagram
    class LLMProvider {
        <<interface>>
        +name: string
        +generate(req) Promise~LLMResult~
        +stream(req) AsyncIterable~LLMStreamEvent~
    }
    class AnthropicProvider
    class OpenAIProvider
    class LLMClient {
        +generate(req) Promise~LLMResult~
        -providers: LLMProvider[]
    }
    LLMProvider <|.. AnthropicProvider
    LLMProvider <|.. OpenAIProvider
    LLMClient --> LLMProvider : tries in order (fallback)
```

### Shared types

```ts
// src/llm/types.ts
export type Role = "user" | "assistant";

export interface ChatMessage {
  role: Role;
  content: string;
}

export interface LLMRequest {
  system?: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  /** A provider-neutral reasoning knob, mapped per provider. */
  effort?: "low" | "medium" | "high";
  signal?: AbortSignal;
  timeoutMs?: number;
  /** For logging/cost attribution — never PII. */
  metadata?: { feature: string; userId?: string; requestId?: string };
}

export interface LLMUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
}

export interface LLMResult {
  text: string;
  finishReason: "stop" | "length" | "refusal" | "other";
  usage: LLMUsage;
  provider: string;
  model: string;
  latencyMs: number;
}

export type LLMStreamEvent =
  | { type: "text"; text: string }
  | { type: "done"; result: LLMResult };

export interface LLMProvider {
  readonly name: string;
  generate(req: LLMRequest): Promise<LLMResult>;
  stream(req: LLMRequest): AsyncIterable<LLMStreamEvent>;
}
```

### Anthropic adapter

```ts
// src/llm/anthropic-provider.ts
import Anthropic from "@anthropic-ai/sdk";
import type { LLMProvider, LLMRequest, LLMResult, LLMStreamEvent } from "./types.js";
import { fromAnthropicError } from "../errors.js";

const mapStop = (r: Anthropic.Message["stop_reason"]): LLMResult["finishReason"] =>
  r === "end_turn" || r === "stop_sequence" ? "stop" : r === "max_tokens" ? "length" : r === "refusal" ? "refusal" : "other";

export class AnthropicProvider implements LLMProvider {
  readonly name = "anthropic";
  private client: Anthropic;

  constructor(apiKey: string, private model: string) {
    // Retries are handled by the SDK for transient errors; keep it small to avoid stacking.
    this.client = new Anthropic({ apiKey, maxRetries: 2 });
  }

  private params(req: LLMRequest): Anthropic.MessageCreateParamsNonStreaming {
    return {
      model: this.model,
      max_tokens: req.maxOutputTokens,
      ...(req.system ? { system: req.system } : {}),
      messages: req.messages,
      ...(req.effort ? { output_config: { effort: req.effort } } : {}),
    };
  }

  private toResult(msg: Anthropic.Message, started: number): LLMResult {
    return {
      text: msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""),
      finishReason: mapStop(msg.stop_reason),
      usage: {
        inputTokens: msg.usage.input_tokens,
        outputTokens: msg.usage.output_tokens,
        cachedInputTokens: msg.usage.cache_read_input_tokens ?? 0,
      },
      provider: this.name,
      model: msg.model,
      latencyMs: Date.now() - started,
    };
  }

  async generate(req: LLMRequest): Promise<LLMResult> {
    const started = Date.now();
    try {
      const msg = await this.client.messages.create(this.params(req), {
        signal: req.signal,
        timeout: req.timeoutMs,
      });
      return this.toResult(msg, started);
    } catch (err) {
      throw fromAnthropicError(err);
    }
  }

  async *stream(req: LLMRequest): AsyncIterable<LLMStreamEvent> {
    const started = Date.now();
    try {
      const stream = this.client.messages.stream(this.params(req), {
        signal: req.signal,
        timeout: req.timeoutMs,
      });
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          yield { type: "text", text: event.delta.text };
        }
      }
      yield { type: "done", result: this.toResult(await stream.finalMessage(), started) };
    } catch (err) {
      throw fromAnthropicError(err);
    }
  }
}
```

### OpenAI adapter

```ts
// src/llm/openai-provider.ts
import OpenAI from "openai";
import type { LLMProvider, LLMRequest, LLMResult, LLMStreamEvent } from "./types.js";
import { LLMError } from "../errors.js";

function fromOpenAIError(err: unknown): LLMError {
  if (err instanceof OpenAI.APIUserAbortError) return new LLMError("Request aborted", "aborted", false, err);
  if (err instanceof OpenAI.APIConnectionTimeoutError) return new LLMError("LLM timeout", "timeout", true, err);
  if (err instanceof OpenAI.APIConnectionError) return new LLMError("LLM connection error", "provider", true, err);
  if (err instanceof OpenAI.RateLimitError) return new LLMError("LLM rate limited", "rate_limit", true, err);
  if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError)
    return new LLMError("LLM auth/config error", "auth", false, err);
  if (err instanceof OpenAI.BadRequestError || err instanceof OpenAI.NotFoundError)
    return new LLMError("LLM bad request", "bad_request", false, err);
  if (err instanceof OpenAI.APIError) {
    const retryable = err.status === undefined || err.status >= 500;
    return new LLMError(`LLM API error ${err.status}`, "provider", retryable, err);
  }
  return new LLMError("Unknown LLM error", "provider", false, err);
}

export class OpenAIProvider implements LLMProvider {
  readonly name = "openai";
  private client: OpenAI;

  constructor(apiKey: string, private model: string) {
    this.client = new OpenAI({ apiKey, maxRetries: 2 });
  }

  private toResult(r: OpenAI.Responses.Response, started: number): LLMResult {
    return {
      text: r.output_text,
      finishReason: r.status === "completed" ? "stop" : r.incomplete_details?.reason === "max_output_tokens" ? "length" : "other",
      usage: { inputTokens: r.usage?.input_tokens ?? 0, outputTokens: r.usage?.output_tokens ?? 0 },
      provider: this.name,
      model: r.model,
      latencyMs: Date.now() - started,
    };
  }

  async generate(req: LLMRequest): Promise<LLMResult> {
    const started = Date.now();
    try {
      const r = await this.client.responses.create(
        { model: this.model, instructions: req.system, input: req.messages, max_output_tokens: req.maxOutputTokens },
        { signal: req.signal, timeout: req.timeoutMs },
      );
      return this.toResult(r, started);
    } catch (err) {
      throw fromOpenAIError(err);
    }
  }

  async *stream(req: LLMRequest): AsyncIterable<LLMStreamEvent> {
    const started = Date.now();
    try {
      const stream = await this.client.responses.create(
        { model: this.model, instructions: req.system, input: req.messages, max_output_tokens: req.maxOutputTokens, stream: true },
        { signal: req.signal, timeout: req.timeoutMs },
      );
      for await (const event of stream) {
        if (event.type === "response.output_text.delta") yield { type: "text", text: event.delta };
        if (event.type === "response.completed") yield { type: "done", result: this.toResult(event.response, started) };
      }
    } catch (err) {
      throw fromOpenAIError(err);
    }
  }
}
```

### Client with fallback

```ts
// src/llm/client.ts
import type { LLMProvider, LLMRequest, LLMResult } from "./types.js";
import { LLMError } from "../errors.js";

export class LLMClient {
  constructor(private providers: LLMProvider[]) {
    if (providers.length === 0) throw new Error("At least one provider is required");
  }

  /** Try providers in order; fall back only on retryable errors (outage, rate limit, timeout). */
  async generate(req: LLMRequest): Promise<LLMResult> {
    let lastError: unknown;
    for (const provider of this.providers) {
      try {
        const result = await provider.generate(req);
        if (result.finishReason === "refusal") {
          throw new LLMError("Model refused", "refusal", false);
        }
        return result;
      } catch (err) {
        lastError = err;
        const canFallBack = err instanceof LLMError && err.retryable;
        console.warn(JSON.stringify({ msg: "llm_provider_failed", provider: provider.name, kind: (err as LLMError).kind, feature: req.metadata?.feature }));
        if (!canFallBack) break; // bad request, auth, abort → don't try other providers
      }
    }
    throw lastError;
  }
}
```

### Wiring it up

```ts
// src/llm/index.ts
import { config } from "../config.js";
import { AnthropicProvider } from "./anthropic-provider.js";
import { OpenAIProvider } from "./openai-provider.js";
import { LLMClient } from "./client.js";
import type { LLMProvider } from "./types.js";

const providers: LLMProvider[] = [new AnthropicProvider(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL)];
if (config.OPENAI_API_KEY) providers.push(new OpenAIProvider(config.OPENAI_API_KEY, config.OPENAI_MODEL));

export const llm = new LLMClient(providers);
```

```ts
// src/demo.ts  ▶ Runnable
import { llm } from "./llm/index.js";

const result = await llm.generate({
  system: "Reply in one short sentence.",
  messages: [{ role: "user", content: "What is a context window?" }],
  maxOutputTokens: 1024,
  effort: "low",
  timeoutMs: 30_000,
  metadata: { feature: "demo" },
});
console.log(result);
```

**Expected output (shape):**

```text
{
  text: 'A context window is the maximum amount of text, measured in tokens, that a model can consider in a single request.',
  finishReason: 'stop',
  usage: { inputTokens: 22, outputTokens: 26, cachedInputTokens: 0 },
  provider: 'anthropic',
  model: 'claude-opus-5-5',
  latencyMs: 1840
}
```

**Design notes**

- The `effort` knob is passed to Anthropic as `output_config.effort`. The OpenAI adapter ignores it here
  for simplicity; map it to OpenAI's reasoning settings if you use a reasoning model.
- Fallback is **not** applied to streaming here — once tokens have reached the user, switching
  providers mid-answer is confusing. A common approach: fall back only if the stream fails *before* the first token.
- In Part 6 this `llm` object becomes the **only** thing your Express services use; Part 17 adds tracing around it.

**When to use a library instead:** the Vercel AI SDK and LangChain provide similar abstractions (Part 11).
Writing your own thin layer is ~200 lines and gives full control; a library gives more providers and
features for free but adds an abstraction that may lag behind provider features. Both are valid choices.

---

## 4.22 Concept vs provider-specific cheat sheet

```text
┌────────────────────────────────────────────────────────────────────┐
│ Concept: Endpoint                                                  │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `POST /v1/messages`                       │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `POST /v1/responses`                      │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `models.generateContent`                  │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Create call                                               │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `client.messages.create()`                │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `client.responses.create()`               │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `ai.models.generateContent()`             │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: System prompt                                             │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `system` (top-level)                      │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `instructions` or a `system`/`developer`  │
│                        │ message                                   │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `config.systemInstruction`                │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Conversation                                              │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `messages: [{role, content}]`             │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `input: string | [{role, content}]`       │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `contents`                                │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Output cap                                                │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `max_tokens` (required)                   │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `max_output_tokens`                       │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `config.maxOutputTokens`                  │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Text output                                               │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `content[]` blocks of `type: "text"`      │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `output_text`                             │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `response.text`                           │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Stop reason                                               │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `stop_reason`                             │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `status` + `incomplete_details`           │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `candidates[0].finishReason`              │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Usage                                                     │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `usage.input_tokens/output_tokens`        │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `usage.input_tokens/output_tokens`        │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `usageMetadata.promptTokenCount/          │
│                        │ candidatesTokenCount`                     │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Streaming                                                 │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `client.messages.stream()`                │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `stream: true` → events                   │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `generateContentStream()`                 │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Structured output                                         │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `messages.parse()` +                      │
│                        │ `output_config.format`                    │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `responses.parse()` + `text.format`       │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ JSON schema in config                     │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Reasoning control                                         │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `output_config.effort`                    │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ reasoning settings on reasoning models    │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ thinking config                           │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Token counting                                            │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `messages.countTokens()`                  │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `usage` (tiktoken approximates)           │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `models.countTokens()`                    │
├────────────────────────┴───────────────────────────────────────────┤
│ Concept: Key env var                                               │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Anthropic Messages API │ `ANTHROPIC_API_KEY`                       │
├────────────────────────┼───────────────────────────────────────────┤
│ OpenAI Responses API   │ `OPENAI_API_KEY`                          │
├────────────────────────┼───────────────────────────────────────────┤
│ Gemini `@google/genai` │ `GEMINI_API_KEY` / `GOOGLE_API_KEY`       │
└────────────────────────┴───────────────────────────────────────────┘
```

---

## Common mistakes

```text
┌───────────────────────┬───────────────────────┬────────────────────┐
│ (!) Mistake           │ Consequence           │ Instead            │
╞═══════════════════════╪═══════════════════════╪════════════════════╡
│ Calling the provider  │ Leaked key, unlimited │ Backend proxy with │
│ from the browser      │ spend                 │ auth and quotas    │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Hardcoding model IDs  │ Painful               │ Config + one       │
│ across the codebase   │ upgrades/deprecations │ adapter layer      │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Using the default     │ Hung requests,        │ Stream + explicit  │
│ 10-minute timeout for │ exhausted connections │ timeouts           │
│ chat                  │                       │                    │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Retry on every error  │ Retrying 400s         │ Retry only         │
│                       │ forever, cost spikes  │ retryable          │
│                       │                       │ categories, with   │
│                       │                       │ caps               │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Stacked retries (SDK  │ 3×3×3 = 27 attempts   │ Choose one retry   │
│ + wrapper + queue)    │                       │ layer per concern  │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Parsing JSON from     │ Random production     │ Schema-constrained │
│ free text with regex  │ failures              │ structured outputs │
│                       │                       │ + Zod              │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Ignoring              │ Truncated answers     │ Handle             │
│ `stop_reason` /       │ presented as complete │ length/refusal     │
│ `status`              │                       │ explicitly         │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Not recording `usage` │ No cost visibility,   │ Log usage per      │
│                       │ no quotas             │ request with       │
│                       │                       │ feature/user IDs   │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Copying old tutorials │ 400 errors or         │ Check current      │
│ (`temperature` on     │ outdated behaviour    │ official docs and  │
│ every model,          │                       │ SDK versions       │
│ deprecated SDKs)      │                       │                    │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Untested fallback     │ Different output      │ Run evals on every │
│ model                 │ shape/quality in an   │ model in the chain │
│                       │ outage                │                    │
├───────────────────────┼───────────────────────┼────────────────────┤
│ Not aborting upstream │ Paying for unread     │ Pass `AbortSignal` │
│ on client disconnect  │ tokens                │ through (Part 6)   │
└───────────────────────┴───────────────────────┴────────────────────┘
```

---

## Summary

- All LLM APIs share one shape: **model + system + messages + output cap + options → content + stop reason + usage**.
- Providers differ in naming, features and response structure; hide that behind an **adapter interface**.
- **Cost = input tokens × input price + output tokens × output price**; resent context often dominates.
- Keys live on the server, validated at startup; users authenticate to *your* API, not the provider's.
- **Stream** interactive responses; record usage at the end; abort upstream when clients leave.
- Use **schema-constrained structured outputs** for machine-readable results, then validate business rules.
- Handle HTTP errors *and* HTTP-200 failures (truncation, refusal, invalid output).
- **Retry** only retryable errors with backoff and caps; set explicit **timeouts**; design **fallbacks** and evaluate them.

---

## Revision checklist

- [ ] I can list the common fields of every LLM request and response.
- [ ] I can call Anthropic, OpenAI and Gemini from TypeScript and name the differences.
- [ ] I can calculate the cost of a request given tokens and prices.
- [ ] I know where token usage is reported for each provider and what to store.
- [ ] I can explain why the browser must never hold a provider API key.
- [ ] I can implement streaming and explain what changes for error handling.
- [ ] I can produce validated, typed JSON with structured outputs and Zod.
- [ ] I can classify errors into retryable and non-retryable.
- [ ] I can explain why default SDK timeouts are wrong for chat and what to use instead.
- [ ] I can describe three fallback strategies and their trade-offs.
- [ ] I can sketch a provider-agnostic `LLMProvider` interface from memory.

---

## Related files

- Previous: [03-LLM-Fundamentals.md](03-LLM-Fundamentals.md)
- Next: [05-Prompt-Engineering.md](05-Prompt-Engineering.md)
- Streaming into React and Express: [06-FullStack-GenAI-Development.md](06-FullStack-GenAI-Development.md)
- Circuit breakers and resilience: 15-Production-Architecture-and-System-Design.md *(planned)*
- Caching, batching, cost: [16-Cost-and-Performance-Optimization.md](16-Cost-and-Performance-Optimization.md)
- Back to: [00-README.md](00-README.md)

**Sources (official documentation, checked November 2026)**

- Anthropic Messages API, streaming, structured outputs, errors, token counting, pricing — https://platform.claude.com/docs
- Anthropic TypeScript SDK — https://github.com/anthropics/anthropic-sdk-typescript
- OpenAI Responses API & structured outputs — https://developers.openai.com/api/docs
- OpenAI Node SDK (errors, retries, timeouts) — https://github.com/openai/openai-node
- Google Gen AI JS SDK — https://github.com/googleapis/js-genai · Gemini API docs — https://ai.google.dev/gemini-api/docs
- Ollama OpenAI compatibility — https://docs.ollama.com/api/openai-compatibility
