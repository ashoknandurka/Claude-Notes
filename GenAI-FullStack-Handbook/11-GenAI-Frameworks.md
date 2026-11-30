# Part 11 — GenAI Frameworks and Libraries

> **Goal of this Part:** understand what the major GenAI frameworks are for: **Vercel AI SDK**,
> **LangChain**, **LangGraph**, **LlamaIndex**, **provider SDKs** and **Hugging Face**. That covers their
> core abstractions, what they do well, where they get in the way, and how to decide between a framework
> and the direct API integration you built in Parts 4–10.
>
> **Prerequisites:** [04](04-LLM-API-Integration.md) (provider adapter), [06](06-FullStack-GenAI-Development.md) (streaming chat),
> [08](08-RAG.md) (RAG pipeline), [09](09-AI-Agents-and-Tool-Calling.md) (agent loop, approvals), [10](10-MCP.md) (MCP).
> Knowing the hand-built versions makes every framework abstraction easy to understand.
> **Next:** [12-Database-and-AI-Data-Management.md](12-Database-and-AI-Data-Management.md)

**Labels:** `[Framework]` (framework abstractions) · `[Library]` · `[Provider API]` · `[Concept]` · `[App engineering]`.

> **Version note (verified November 2026):** `ai` **7.0** (Vercel AI SDK) with `@ai-sdk/anthropic` 4 and `@ai-sdk/react` 4;
> `langchain` **1.6** / `@langchain/core` 1.5; `@langchain/langgraph` **1.7**; `llamaindex` 0.12; `@huggingface/inference` 4.
> All examples were type-checked against these versions. The AI SDK, LangChain and LangGraph examples were **run** with mock
> models (no API key needed) and their outputs below are real. These libraries change quickly (method names often change between
> majors), so prefer the official docs over tutorials written for older versions.

---

## Table of contents

- [11.1 Why GenAI frameworks exist](#111-why-genai-frameworks-exist)
- [11.2 The layers: where each tool fits](#112-the-layers-where-each-tool-fits)
- [11.3 Provider SDKs](#113-provider-sdks)
- [11.4 Vercel AI SDK](#114-vercel-ai-sdk)
- [11.5 LangChain](#115-langchain)
- [11.6 LangGraph](#116-langgraph)
- [11.7 LlamaIndex](#117-llamaindex)
- [11.8 Hugging Face](#118-hugging-face)
- [11.9 Agent SDKs and other frameworks](#119-agent-sdks-and-other-frameworks)
- [11.10 Comparison matrix](#1110-comparison-matrix)
- [11.11 Direct API integration vs a framework](#1111-direct-api-integration-vs-a-framework)
- [11.12 Mapping this handbook's code to framework abstractions](#1112-mapping-this-handbooks-code-to-framework-abstractions)
- [Common mistakes](#common-mistakes) · [Summary](#summary) · [Revision checklist](#revision-checklist) · [Related files](#related-files)

---

## 11.1 Why GenAI frameworks exist

🟢 **Essential** · `[Concept]`

**What they are:** libraries that package the recurring parts of LLM applications (provider
differences, streaming, tool loops, prompt templates, document loading, chunking, retrieval, agent state,
tracing) behind reusable abstractions.

**What problem they solve:** in Parts 4–10 you wrote, by hand:

```text
┌────────────────────────────────────────────────────────────────────┐
│ You built: Provider adapters + fallback (Part 4.21)                │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Lines (approx.)        │ ~250                                      │
├────────────────────────┼───────────────────────────────────────────┤
│ Frameworks offer it as │ Unified model interfaces                  │
│                        │ (`anthropic("…")`, `initChatModel`)       │
├────────────────────────┴───────────────────────────────────────────┤
│ You built: SSE streaming protocol + `useChat` hook (Part 6)        │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Lines (approx.)        │ ~400                                      │
├────────────────────────┼───────────────────────────────────────────┤
│ Frameworks offer it as │ `streamText().                            │
│                        │ pipeUIMessageStreamToResponse()` +        │
│                        │ `useChat()`                               │
├────────────────────────┴───────────────────────────────────────────┤
│ You built: Loaders, chunker, retrieval, RRF, context builder (Part │
│ 8)                                                                 │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Lines (approx.)        │ ~600                                      │
├────────────────────────┼───────────────────────────────────────────┤
│ Frameworks offer it as │ Document loaders, text splitters,         │
│                        │ retrievers, query engines                 │
├────────────────────────┴───────────────────────────────────────────┤
│ You built: Agent loop with limits (Part 9)                         │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Lines (approx.)        │ ~200                                      │
├────────────────────────┼───────────────────────────────────────────┤
│ Frameworks offer it as │ `stopWhen: stepCountIs(n)`,               │
│                        │ `createAgent()`, `ToolLoopAgent`          │
├────────────────────────┴───────────────────────────────────────────┤
│ You built: Approval pause/resume with persisted state (Part 9.12)  │
╞════════════════════════╤═══════════════════════════════════════════╡
│ Lines (approx.)        │ ~150                                      │
├────────────────────────┼───────────────────────────────────────────┤
│ Frameworks offer it as │ LangGraph `interrupt()` + checkpointers,  │
│                        │ human-in-the-loop middleware              │
└────────────────────────┴───────────────────────────────────────────┘
```

That's real time saved, and a framework's version is usually more battle-tested at the edges (streaming
parsers, provider quirks).

**What they cost: the "abstraction tax"**

```text
┌─────────────┬──────────────────────────────────────────────────────┐
│ Cost        │ What it looks like                                   │
╞═════════════╪══════════════════════════════════════════════════════╡
│ Indirection │ When something goes wrong, the actual prompt and     │
│             │ request are hidden behind layers                     │
├─────────────┼──────────────────────────────────────────────────────┤
│ Lag         │ New provider features (a new tool type, caching      │
│             │ option, reasoning setting) arrive in the framework   │
│             │ later, or are exposed differently                    │
├─────────────┼──────────────────────────────────────────────────────┤
│ Churn       │ Frequent breaking changes between major versions     │
│             │ (LangChain 0.x → 1.0, AI SDK 4 → 5 → 6 → 7)          │
├─────────────┼──────────────────────────────────────────────────────┤
│ Lowest      │ Unified APIs can hide provider-specific capabilities │
│ common      │                                                      │
│ denominator │                                                      │
├─────────────┼──────────────────────────────────────────────────────┤
│ Lock-in     │ Your code shape follows the framework's concepts     │
├─────────────┼──────────────────────────────────────────────────────┤
│ Dependency  │ Large transitive dependency trees in your backend    │
│ weight      │ (and bundle, for frontend packages)                  │
└─────────────┴──────────────────────────────────────────────────────┘
```

**🧩 Full Stack analogy:** it's the **ORM vs SQL** decision. An ORM (Prisma, Mongoose) speeds up common
work and standardizes patterns; raw SQL gives control and transparency. Good teams use the ORM for the
80% and drop to SQL where it matters, and they understand SQL either way. The same goes for GenAI
frameworks and raw provider APIs.

---

## 11.2 The layers: where each tool fits

🟢 **Essential** · `[Concept]`

```mermaid
flowchart TB
    subgraph L5["Agent platforms / managed agents"]
        MA["Anthropic Managed Agents · OpenAI Agents · Claude Agent SDK · Google ADK"]
    end
    subgraph L4["Orchestration & state (graphs, durable agents)"]
        LG["LangGraph"]
    end
    subgraph L3["Application frameworks (chains, RAG, agents)"]
        LC["LangChain"]
        LI["LlamaIndex"]
    end
    subgraph L2["Unified model toolkit (+ UI streaming)"]
        AISDK["Vercel AI SDK"]
    end
    subgraph L1["Provider SDKs"]
        PS["@anthropic-ai/sdk · openai · @google/genai · @huggingface/inference"]
    end
    subgraph L0["Model APIs / hosting"]
        API["Anthropic · OpenAI · Google · open models (HF, Ollama, vLLM)"]
    end
    L5 --> L1
    L4 --> L3
    L3 --> L1
    L2 --> L1
    L1 --> L0
```

**How to read it:** each layer builds on the ones below. Provider SDKs wrap HTTP APIs. The AI SDK unifies
providers and adds streaming UI helpers. LangChain and LlamaIndex add higher-level building blocks
(chains, RAG). LangGraph adds explicit, durable control flow. Agent platforms package a full agent
runtime. **Going up a layer buys convenience and costs control.** Layers can be mixed: e.g. LangGraph
nodes calling the AI SDK or provider SDKs directly.

```text
┌────────────┬────────────────────────────────────┬──────────────────┐
│ Tool       │ One-line identity                  │ Language focus   │
╞════════════╪════════════════════════════════════╪══════════════════╡
│ Provider   │ Typed, official clients for one    │ All              │
│ SDKs       │ provider's API                     │                  │
├────────────┼────────────────────────────────────┼──────────────────┤
│ Vercel AI  │ TypeScript toolkit: one API for    │ TypeScript-first │
│ SDK        │ many providers + streaming chat UI │                  │
│            │ for React/Next.js/Express          │                  │
├────────────┼────────────────────────────────────┼──────────────────┤
│ LangChain  │ Broad framework of LLM building    │ Python-first,    │
│            │ blocks and integrations, with      │ strong JS/TS     │
│            │ `createAgent`                      │ port             │
├────────────┼────────────────────────────────────┼──────────────────┤
│ LangGraph  │ Low-level framework for stateful,  │ Python and JS/TS │
│            │ graph-based agents and workflows   │                  │
│            │ with persistence and               │                  │
│            │ human-in-the-loop                  │                  │
├────────────┼────────────────────────────────────┼──────────────────┤
│ LlamaIndex │ Data framework for RAG: loading,   │ Python-first, TS │
│            │ indexing, retrieval, query engines │ port             │
├────────────┼────────────────────────────────────┼──────────────────┤
│ Hugging    │ Hub of open models/datasets +      │ Python and JS    │
│ Face       │ inference APIs + Transformers.js   │                  │
└────────────┴────────────────────────────────────┴──────────────────┘
```

---

## 11.3 Provider SDKs

🟢 **Essential** · `[Provider API]`

**What they are:** official libraries from each provider (`@anthropic-ai/sdk`, `openai`, `@google/genai`)
that wrap the HTTP API with types, retries, streaming helpers and error classes. They are what Parts 4–10 used.

```text
┌─────────────────────────────────────┬──────────────────────────────┐
│ Advantages                          │ Limitations                  │
╞═════════════════════════════════════╪══════════════════════════════╡
│ Day-one access to every provider    │ One provider per SDK;        │
│ feature (new tools, caching,        │ switching providers means    │
│ reasoning controls, citations,      │ new code (hence Part 4's     │
│ batches)                            │ adapter)                     │
├─────────────────────────────────────┼──────────────────────────────┤
│ Exact control over requests: you    │ You build streaming-to-UI,   │
│ see what's sent                     │ tool loops, RAG plumbing     │
│                                     │ yourself                     │
├─────────────────────────────────────┼──────────────────────────────┤
│ Small dependency surface; stable,   │ Some helpers (tool runners,  │
│ well-documented                     │ parsers) are                 │
│                                     │ provider-specific            │
├─────────────────────────────────────┼──────────────────────────────┤
│ Typed errors, retries, timeouts     │                              │
│ built in                            │                              │
└─────────────────────────────────────┴──────────────────────────────┘
```

**Use them when:** you rely on provider-specific features, want maximum transparency, or are building
your own thin abstraction (as this handbook does). Even when you use a framework, you'll drop down to the
provider SDK for features the framework doesn't expose yet.

---

## 11.4 Vercel AI SDK

🟢 **Essential for TypeScript full stack** · `[Framework]`

**What it is:** an open-source TypeScript toolkit (package `ai`) with two halves:

- **AI SDK Core:** a unified API (`generateText`, `streamText`, structured output, tools, embeddings) across providers.
- **AI SDK UI:** framework hooks (`useChat` for React, plus Vue/Svelte/Angular variants) and a
  **UI message stream protocol** that connects them to your backend.

**Why it exists:** most TypeScript teams building chat UIs re-implement the same things: provider
switching, SSE streaming, message state with tool calls, cancellation. The AI SDK standardizes exactly that
full stack slice. It's not tied to Vercel hosting or Next.js; it works in Express, as shown below.

**Core abstractions**

```text
┌───────────────────────────┬───────────────────────┬────────────────┐
│ Abstraction               │ What it is            │ Hand-built     │
│                           │                       │ equivalent     │
╞═══════════════════════════╪═══════════════════════╪════════════════╡
│ Provider + model          │ A provider package    │ Part 4         │
│ (`anthropic("model-id")`) │ exposes a function    │ adapters       │
│                           │ that creates a model  │                │
│                           │ object                │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ `generateText` /          │ One call or a stream; │ `llm.generate` │
│ `streamText`              │ unified options       │ / `llm.stream` │
│                           │ (`system`,            │                │
│                           │ `messages`/`prompt`,  │                │
│                           │ `maxOutputTokens`,    │                │
│                           │ `abortSignal`)        │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ `Output.object({ schema   │ Structured output     │ Part 4.17      │
│ })`                       │ validated with Zod    │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ `tool({ description,      │ Tool definition with  │ Part 9         │
│ inputSchema, execute })`  │ a Zod schema and an   │ `defineTool`   │
│                           │ executor              │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ `stopWhen:                │ Runs the tool loop    │ Part 9 agent   │
│ stepCountIs(n)`           │ for up to n steps     │ loop           │
├───────────────────────────┼───────────────────────┼────────────────┤
│ UI messages (`UIMessage`  │ The client-side       │ Part 6         │
│ with typed `parts`: text, │ message model         │ `UIMessage`    │
│ tool calls, reasoning,    │                       │                │
│ sources)                  │                       │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ `useChat` +               │ React hook: state,    │ Part 6         │
│ `DefaultChatTransport`    │ streaming, `stop()`,  │ `useChat`      │
│                           │ `regenerate()`,       │                │
│                           │ status                │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ `convertToModelMessages`  │ Turn UI messages into │ History        │
│                           │ model messages for    │ mapping        │
│                           │ the provider          │                │
└───────────────────────────┴───────────────────────┴────────────────┘
```

### Basic calls, structured output and tools

```ts
// src/ai-sdk-basic.ts
import { generateText, streamText, tool, stepCountIs, Output } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";

const model = anthropic(process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5"); // reads ANTHROPIC_API_KEY

export async function basic() {
  const { text, usage, finishReason } = await generateText({
    model,
    system: "You summarize support tickets in one sentence.",
    prompt: "<ticket>Order #4412 arrived damaged; customer wants a replacement.</ticket>",
    maxOutputTokens: 1024,
  });
  return { text, usage, finishReason };
}

export async function structured() {
  const { output } = await generateText({
    model,
    output: Output.object({ schema: z.object({ category: z.enum(["billing", "shipping", "technical"]), urgency: z.enum(["low", "high"]) }) }),
    prompt: "Classify: 'My parcel never arrived and I need it tomorrow!'",
  });
  return output; // typed { category, urgency }
}

export const getOrder = tool({
  description: "Get the status of one of the signed-in customer's orders.",
  inputSchema: z.object({ orderId: z.string().regex(/^\d{3,12}$/) }),
  execute: async ({ orderId }) => ({ orderId, status: "shipped", eta: "2026-11-30" }),
});

export async function agentic() {
  const result = await generateText({
    model,
    tools: { get_order: getOrder },
    stopWhen: stepCountIs(5), // tool loop: call model → run tools → call model … at most 5 steps
    prompt: "Where is order 4412?",
  });
  return { text: result.text, steps: result.steps.length };
}

export function streaming() {
  return streamText({ model, prompt: "Explain SSE in 3 bullets." });
}
```

**What to notice:** switching to OpenAI or Gemini means changing one line (`openai("…")`,
`google("…")`) after installing that provider package. Everything else stays the same. That's the AI SDK's
core value proposition, and the same idea as Part 4's adapter layer.

### Full stack: Express endpoint + React `useChat`

```ts
// src/ai-sdk-express.ts
import express from "express";
import { streamText, convertToModelMessages, stepCountIs, type UIMessage } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { getOrder } from "./ai-sdk-basic.js";

const app = express();
app.use(express.json({ limit: "256kb" }));

app.post("/api/chat", async (req, res) => {
  // (Add auth, validation, rate limits and quotas exactly as in Part 6. The framework doesn't do that for you.)
  const { messages } = req.body as { messages: UIMessage[] };
  const abort = new AbortController();
  res.on("close", () => { if (!res.writableFinished) abort.abort(); }); // Stop button → cancel upstream

  const result = streamText({
    model: anthropic(process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5"),
    system: "You are Acme's support assistant. Use tools for order questions.",
    messages: await convertToModelMessages(messages),
    tools: { get_order: getOrder },
    stopWhen: stepCountIs(5),
    abortSignal: abort.signal,
    onFinish: ({ usage, finishReason }) => console.log(JSON.stringify({ msg: "chat_finished", finishReason, usage })),
  });
  result.pipeUIMessageStreamToResponse(res); // SSE with text, tool and step events in the AI SDK UI protocol
});

app.listen(3000);
```

```tsx
// src/ChatWithAiSdk.tsx
import { useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";

export function ChatWithAiSdk() {
  const { messages, sendMessage, status, stop, error, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [input, setInput] = useState("");

  return (
    <div>
      {messages.map((m) => (
        <div key={m.id} className={m.role}>
          {m.parts.map((part, i) => {
            if (part.type === "text") return <p key={i}>{part.text}</p>;
            // Tool calls arrive as typed parts named after the tool, with a lifecycle state
            if (part.type === "tool-get_order") return <p key={i} className="tool">Looking up your order… ({part.state})</p>;
            return null;
          })}
        </div>
      ))}
      {error && <button onClick={() => regenerate()}>Retry</button>}
      <form onSubmit={(e) => { e.preventDefault(); if (input.trim()) { void sendMessage({ text: input }); setInput(""); } }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} disabled={status !== "ready"} />
        {status === "streaming" || status === "submitted"
          ? <button type="button" onClick={() => stop()}>Stop</button>
          : <button type="submit">Send</button>}
      </form>
    </div>
  );
}
```

**Compare with Part 6:** the AI SDK replaces the SSE parser, the `useChat` reducer, delta handling,
status tracking and the server-side SSE framing. It does **not** replace auth, validation, rate limiting,
conversation persistence, quotas or safe markdown rendering. Those remain your job. Note also that this
example sends the **full message history from the client** (the AI SDK's default). Part 6 argued for a
server-side source of truth; the AI SDK supports that too (send only the last message and load history on
the server).

### Testing with mock models (no API key)

```ts
// src/ai-sdk-mock-test.ts  ▶ Runnable without an API key
import { generateText, tool, stepCountIs } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

let call = 0;
const model = new MockLanguageModelV4({
  doGenerate: async () => {
    call++;
    if (call === 1) {
      // First model turn: ask for a tool call
      return {
        content: [{ type: "tool-call", toolCallId: "c1", toolName: "get_order", input: JSON.stringify({ orderId: "4412" }) }],
        finishReason: { unified: "tool-calls", raw: undefined },
        usage: { inputTokens: { total: 50, noCache: 50, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 10, text: 10, reasoning: 0 } },
        warnings: [],
      };
    }
    // Second turn: final answer after seeing the tool result
    return {
      content: [{ type: "text", text: "Your order 4412 has shipped and arrives Nov 30." }],
      finishReason: { unified: "stop", raw: undefined },
      usage: { inputTokens: { total: 80, noCache: 80, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 12, text: 12, reasoning: 0 } },
      warnings: [],
    };
  },
});

const executed: string[] = [];
const result = await generateText({
  model,
  tools: {
    get_order: tool({
      description: "Get order status",
      inputSchema: z.object({ orderId: z.string() }),
      execute: async ({ orderId }) => { executed.push(orderId); return { orderId, status: "shipped" }; },
    }),
  },
  stopWhen: stepCountIs(5),
  prompt: "Where is order 4412?",
});
console.log("steps:", result.steps.length, "| tool executed with:", executed, "| text:", result.text);
console.log("total usage:", result.totalUsage.inputTokens, "in /", result.totalUsage.outputTokens, "out");
```

**Actual output**

```text
steps: 2 | tool executed with: [ '4412' ] | text: Your order 4412 has shipped and arrives Nov 30.
total usage: 130 in / 22 out
```

The tool loop ran two model steps, executed the tool with validated arguments, and summed usage across
steps. Mock models let you unit-test the orchestration logic deterministically (Part 13).

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Advantages                    │ Limitations                        │
╞═══════════════════════════════╪════════════════════════════════════╡
│ Excellent TypeScript types    │ Provider-specific features         │
│ and DX; small, focused API    │ sometimes need `providerOptions`   │
│                               │ or lag behind the provider SDK     │
├───────────────────────────────┼────────────────────────────────────┤
│ Best-in-class streaming UI    │ Opinionated UI message protocol;   │
│ integration (`useChat`, typed │ your server must speak it          │
│ message parts, tool UIs)      │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Many providers behind one     │ Not a RAG framework (embeddings +  │
│ interface; easy model         │ `cosineSimilarity` only; bring     │
│ switching                     │ your own vector DB)                │
├───────────────────────────────┼────────────────────────────────────┤
│ Tool loops, structured        │ Frequent major versions (v4 → v7   │
│ output, embeddings,           │ within about two years); migration │
│ middleware, test mocks        │ work                               │
├───────────────────────────────┼────────────────────────────────────┤
│ Works with Express, Next.js,  │ Long-running, durable,             │
│ Node, edge runtimes           │ human-in-the-loop workflows need   │
│                               │ more (LangGraph or your own        │
│                               │ persistence)                       │
└───────────────────────────────┴────────────────────────────────────┘
```

**Use it when:** you're building TypeScript chat/streaming features and want provider flexibility with
minimal plumbing. **Prefer direct SDKs when** you depend heavily on one provider's newest features or want
full control over the wire protocol.

---

## 11.5 LangChain

🟡 **Good to know** · `[Framework]`

**What it is:** one of the earliest and broadest LLM frameworks: standard interfaces for models,
messages, prompts, tools, retrievers, document loaders, text splitters and vector stores, a large
ecosystem of integrations, and (since v1, late 2025) a high-level **`createAgent`** API built on LangGraph.

**Why it exists:** in 2022–2023 every LLM app needed the same glue: prompt templates, output parsing,
chaining calls, connecting to vector stores. LangChain standardized that glue and its integrations.

**Core abstractions**

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Abstraction       │ What it is                                     │
╞═══════════════════╪════════════════════════════════════════════════╡
│ Chat models       │ Unified interface over providers               │
│                   │ (`ChatAnthropic`, `ChatOpenAI`, or             │
│                   │ `initChatModel("anthropic:…")`)                │
├───────────────────┼────────────────────────────────────────────────┤
│ Messages          │ `SystemMessage`, `HumanMessage`, `AIMessage`,  │
│                   │ `ToolMessage`                                  │
├───────────────────┼────────────────────────────────────────────────┤
│ Prompt templates  │ Parameterized message lists                    │
│                   │ (`ChatPromptTemplate`)                         │
├───────────────────┼────────────────────────────────────────────────┤
│ Runnables / LCEL  │ Composable units with `.invoke()`,             │
│                   │ `.stream()`, `.batch()`, chained with          │
│                   │ `.pipe()`                                      │
├───────────────────┼────────────────────────────────────────────────┤
│ Output parsers    │ Turn model output into strings or structured   │
│                   │ data                                           │
├───────────────────┼────────────────────────────────────────────────┤
│ Tools             │ `tool(fn, { name, description, schema })`      │
├───────────────────┼────────────────────────────────────────────────┤
│ Document loaders, │ Ingestion building blocks                      │
│ text splitters    │ (`RecursiveCharacterTextSplitter`)             │
├───────────────────┼────────────────────────────────────────────────┤
│ Embeddings,       │ Uniform interfaces over embedding models and   │
│ vector stores,    │ many vector DBs                                │
│ retrievers        │                                                │
├───────────────────┼────────────────────────────────────────────────┤
│ `createAgent` +   │ Agent loop with pluggable middleware           │
│ middleware        │ (human-in-the-loop, summarization, guardrails) │
└───────────────────┴────────────────────────────────────────────────┘
```

### Chains with LCEL and text splitting

```ts
// src/langchain-chain.ts  ▶ Runnable without an API key (uses a fake model)
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";

// LCEL: prompt → model → parser, composed with .pipe()
const prompt = ChatPromptTemplate.fromMessages([
  ["system", "You summarize support tickets for {audience} in one sentence."],
  ["human", "<ticket>{ticket}</ticket>"],
]);
const model = new FakeListChatModel({ responses: ["Order 4412 arrived damaged; the customer wants a replacement."] });
// In production: new ChatAnthropic({ model: "claude-opus-5-5" }) from "@langchain/anthropic"
const chain = prompt.pipe(model).pipe(new StringOutputParser());

console.log("rendered prompt:", (await prompt.formatMessages({ audience: "support managers", ticket: "My order 4412 came smashed!" })).map((m) => `${m.getType()}: ${m.content}`));
console.log("chain output:", await chain.invoke({ audience: "support managers", ticket: "My order 4412 came smashed!" }));

const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 80, chunkOverlap: 15 });
const chunks = await splitter.splitText("Items can be returned within 30 days of delivery. Items must be unused.\n\nIf an item arrives damaged, contact support within 7 days with photos. We ship a free replacement.");
console.log("chunks:", chunks);
```

**Actual output**

```text
rendered prompt: [
  'system: You summarize support tickets for support managers in one sentence.',
  'human: <ticket>My order 4412 came smashed!</ticket>'
]
chain output: Order 4412 arrived damaged; the customer wants a replacement.
chunks: [
  'Items can be returned within 30 days of delivery. Items must be unused.',
  'If an item arrives damaged, contact support within 7 days with photos. We ship',
  'We ship a free replacement.'
]
```

**What to notice in the chunks:** `RecursiveCharacterTextSplitter` respects paragraph breaks first, but
when a paragraph is too long it falls back to **word** boundaries, so chunk 2 ends mid-sentence ("We
ship") and the overlap repeats "We ship". Part 8's chunker splits on sentences first and adds a contextual
header. Framework defaults are reasonable starting points; your retrieval evals decide whether they're
good enough.

### An agent with human-in-the-loop middleware

```ts
// src/langchain-agent.ts
import { createAgent, tool, humanInTheLoopMiddleware } from "langchain";
import { MemorySaver } from "@langchain/langgraph";
import { z } from "zod";

const getOrder = tool(
  async ({ orderId }) => JSON.stringify({ orderId, status: "delivered" }),
  {
    name: "get_order",
    description: "Get status of one of the signed-in customer's orders.",
    schema: z.object({ orderId: z.string().regex(/^\d{3,12}$/) }),
  },
);

const createReturn = tool(
  async ({ orderId, reason }) => JSON.stringify({ created: true, orderId, reason, returnId: "R-1" }),
  {
    name: "create_return_request",
    description: "Create a return for a delivered order.",
    schema: z.object({ orderId: z.string(), reason: z.enum(["damaged", "wrong_item"]) }),
  },
);

export const agent = createAgent({
  model: `anthropic:${process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5"}`, // "provider:model" string (needs @langchain/anthropic)
  tools: [getOrder, createReturn],
  systemPrompt: "You are Acme's support assistant. Check orders before discussing them.",
  middleware: [humanInTheLoopMiddleware({ interruptOn: { create_return_request: true } })], // pause before this tool
  checkpointer: new MemorySaver(), // state persistence so a paused run can resume (use a DB-backed saver in production)
});

export async function ask(question: string, threadId: string) {
  const result = await agent.invoke(
    { messages: [{ role: "user", content: question }] },
    { configurable: { thread_id: threadId } },
  );
  return result.messages.at(-1)?.content;
}
```

**Compare with Part 9:** `createAgent` gives you the loop, tool execution and approval pauses in about
30 lines. What it doesn't give you: identity from the session inside tools (you must pass user context in
yourself, e.g. via the runtime/config), business-rule enforcement, per-tool permissions or your cost limits.

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Advantages            │ Limitations                                │
╞═══════════════════════╪════════════════════════════════════════════╡
│ Huge integration      │ Many layers of abstraction; harder to see  │
│ ecosystem (loaders,   │ the actual prompt and request              │
│ vector stores, tools, │                                            │
│ models)               │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ Standard interfaces   │ History of breaking changes and multiple   │
│ make swapping         │ "ways" to do things (legacy chains vs LCEL │
│ components easy       │ vs v1 agents), so tutorials are often      │
│                       │ outdated                                   │
├───────────────────────┼────────────────────────────────────────────┤
│ `createAgent` +       │ JS/TS ecosystem is smaller than Python's;  │
│ middleware is concise │ some integrations are Python-only          │
│ for common agent      │                                            │
│ shapes                │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ Pairs with LangSmith  │ Can be heavyweight for simple features     │
│ for tracing and       │                                            │
│ evaluation            │                                            │
└───────────────────────┴────────────────────────────────────────────┘
```

**Use it when:** you need many integrations quickly (loaders for 20 file types, several vector stores), or
want a standard agent with middleware. **Avoid it when** your feature is one or two LLM calls; the
abstraction costs more than it saves.

---

## 11.6 LangGraph

🟡 **Good to know (important for complex agents)** · `[Framework]`

**What it is:** a low-level orchestration framework (by the LangChain team, usable without LangChain)
for building agents and workflows as **graphs of nodes with shared state**, with built-in
**persistence (checkpointing)**, **human-in-the-loop interrupts**, streaming and durable execution.

**Why it exists:** real agents need more than a `while` loop. They need explicit control flow ("always
check eligibility before asking for approval"), pause/resume across HTTP requests and server restarts,
retries of individual steps, and branching. Part 9.12 built a pause/resume mechanism with MongoDB by
hand. LangGraph makes that a first-class feature.

**Core abstractions**

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Abstraction     │ What it is                                       │
╞═════════════════╪══════════════════════════════════════════════════╡
│ State           │ A typed object flowing through the graph; each   │
│                 │ key can have a reducer that says how updates     │
│                 │ merge (e.g. append to a list)                    │
├─────────────────┼──────────────────────────────────────────────────┤
│ Nodes           │ Functions `(state) => partialStateUpdate`; can   │
│                 │ call LLMs, tools, APIs or plain code             │
├─────────────────┼──────────────────────────────────────────────────┤
│ Edges           │ Fixed (`A → B`) or conditional (a function       │
│                 │ chooses the next node)                           │
├─────────────────┼──────────────────────────────────────────────────┤
│ `START` / `END` │ Entry and exit points                            │
├─────────────────┼──────────────────────────────────────────────────┤
│ Checkpointer    │ Saves state after every step per `thread_id`     │
│                 │ (in-memory, Postgres, MongoDB, Redis savers)     │
├─────────────────┼──────────────────────────────────────────────────┤
│ `interrupt()` / │ Pause the graph waiting for human input; resume  │
│ `Command({      │ the same thread later                            │
│ resume })`      │                                                  │
└─────────────────┴──────────────────────────────────────────────────┘
```

### A returns workflow with human approval (no LLM needed to run it)

```ts
// src/langgraph-returns.ts  ▶ Runnable without an API key
import { Annotation, Command, END, MemorySaver, START, StateGraph, interrupt } from "@langchain/langgraph";

// 1. State: the data that flows through the graph (with how updates merge)
const ReturnState = Annotation.Root({
  orderId: Annotation<string>,
  reason: Annotation<string>,
  eligible: Annotation<boolean>,
  decision: Annotation<"approve" | "decline" | undefined>,
  log: Annotation<string[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
});
type S = typeof ReturnState.State;

const orders: Record<string, { status: string; daysSinceDelivery: number }> = {
  "4412": { status: "delivered", daysSinceDelivery: 5 },
  "4413": { status: "shipped", daysSinceDelivery: 0 },
};

// 2. Nodes: plain functions (LLM calls would go here too) that return state updates
const checkEligibility = async (s: S) => {
  const o = orders[s.orderId];
  const eligible = !!o && o.status === "delivered" && o.daysSinceDelivery <= 30;
  return { eligible, log: [`checked ${s.orderId}: eligible=${eligible}`] };
};
const askHuman = async (s: S) => {
  // Pauses the graph; the value is shown to the user; resumes with Command({ resume })
  const decision = interrupt({ question: `Create a return for order ${s.orderId} (${s.reason})?` }) as "approve" | "decline";
  return { decision, log: [`human said ${decision}`] };
};
const createReturn = async (s: S) => ({ log: [`return created for ${s.orderId}`] });
const explainIneligible = async (s: S) => ({ log: [`not eligible: ${s.orderId}`] });

// 3. Edges: fixed and conditional control flow
const graph = new StateGraph(ReturnState)
  .addNode("checkEligibility", checkEligibility)
  .addNode("askHuman", askHuman)
  .addNode("createReturn", createReturn)
  .addNode("explainIneligible", explainIneligible)
  .addEdge(START, "checkEligibility")
  .addConditionalEdges("checkEligibility", (s: S) => (s.eligible ? "askHuman" : "explainIneligible"))
  .addConditionalEdges("askHuman", (s: S) => (s.decision === "approve" ? "createReturn" : END))
  .addEdge("createReturn", END)
  .addEdge("explainIneligible", END)
  .compile({ checkpointer: new MemorySaver() }); // checkpointer = durable state → pause/resume

// Run 1: eligible order → pauses at the human step
const config = { configurable: { thread_id: "return-4412" } };
await graph.invoke({ orderId: "4412", reason: "damaged" }, config);
const snapshot = await graph.getState(config); // checkpointed state of this thread
console.log("paused at:", snapshot.next, "| asking:", snapshot.tasks[0]?.interrupts[0]?.value, "| log:", snapshot.values.log);

// Resume the SAME thread with the human's decision
const done = await graph.invoke(new Command({ resume: "approve" }), config);
console.log("after approval:", done.log);

// Run 2: ineligible order never reaches the human step
const other = await graph.invoke({ orderId: "4413", reason: "damaged" }, { configurable: { thread_id: "return-4413" } });
console.log("ineligible:", other.log);
```

**Actual output**

```text
paused at: [ 'askHuman' ] | asking: { question: 'Create a return for order 4412 (damaged)?' } | log: [ 'checked 4412: eligible=true' ]
after approval: [
  'checked 4412: eligible=true',
  'human said approve',
  'return created for 4412'
]
ineligible: [ 'checked 4413: eligible=false', 'not eligible: 4413' ]
```

```mermaid
flowchart LR
    S((START)) --> C["checkEligibility"]
    C -->|eligible| H["askHuman<br/>⏸ interrupt()"]
    C -->|not eligible| X["explainIneligible"]
    H -->|approve| R["createReturn"]
    H -->|decline| E((END))
    R --> E
    X --> E
```

**How to read it:** the diagram *is* the program. The business rule ("check eligibility before asking")
is enforced by the graph structure, not by a prompt. The `interrupt()` pause is saved by the checkpointer
under `thread_id`, so the resume can happen minutes later, in a different HTTP request, on a different
server (with a database-backed checkpointer).

**Workflows and agents in one graph:** nodes can be deterministic code (as above) or LLM calls; a node can
contain a whole tool-calling agent. This lets you build exactly the "workflow with targeted agent steps"
that Part 9.19 recommended.

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Advantages                 │ Limitations                           │
╞════════════════════════════╪═══════════════════════════════════════╡
│ Explicit, inspectable      │ More concepts and code than a simple  │
│ control flow (great for    │ loop                                  │
│ reliability and review)    │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Durable state,             │ Graph APIs and state typing take time │
│ pause/resume,              │ to learn                              │
│ human-in-the-loop built in │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Retries, branching,        │ You still design tools, prompts, auth │
│ parallel branches,         │ and limits                            │
│ sub-graphs                 │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Can mix deterministic      │ Production deployment features are    │
│ steps and LLM steps        │ partly tied to the vendor's platform  │
│ cleanly                    │ (self-hosting is possible)            │
└────────────────────────────┴───────────────────────────────────────┘
```

**Use it when:** agents need **long-running or resumable** execution, human approval, explicit multi-step
control flow or multi-agent coordination. **Skip it when** a single tool loop (AI SDK `stopWhen`, your Part 9
loop) is enough.

---

## 11.7 LlamaIndex

🟡 **Good to know** · `[Framework]`

**What it is:** a **data framework for LLM applications**, focused on connecting LLMs to your data: loading
(many connectors and parsers), chunking into **nodes**, building **indexes**, and querying through
**retrievers**, **query engines** and **chat engines**. It also offers agents and event-driven **workflows**.

**Why it exists:** RAG has many moving parts (Part 8). LlamaIndex packages them with sensible defaults and
many advanced retrieval strategies, so you can get a working RAG pipeline in a few lines and then tune it.

**Core abstractions**

```text
┌──────────────────────┬─────────────────────┬───────────────────────┐
│ Abstraction          │ What it is          │ Part 8 equivalent     │
╞══════════════════════╪═════════════════════╪═══════════════════════╡
│ Document             │ Source text +       │ `SourceDocument`      │
│                      │ metadata            │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Node                 │ A chunk of a        │ `Chunk` (+            │
│                      │ document with       │ parent-child)         │
│                      │ relationships       │                       │
│                      │ (prev/next/parent)  │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Node parser          │ Chunking strategy   │ `chunkBlocks`         │
│ (`SentenceSplitter`) │                     │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Index                │ Embedded nodes in a │ pgvector table + HNSW │
│ (`VectorStoreIndex`) │ vector store        │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Retriever            │ Finds relevant      │ `RagService.retrieve` │
│                      │ nodes for a query   │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Query engine         │ Retrieve → build    │ `streamAnswer`        │
│                      │ context → generate  │                       │
│                      │ an answer with      │                       │
│                      │ sources             │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Chat engine          │ Query engine +      │ rewriter + history    │
│                      │ conversation memory │                       │
│                      │ + query rewriting   │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Settings             │ Global defaults for │ Wiring module         │
│                      │ LLM, embedding      │                       │
│                      │ model, chunking     │                       │
└──────────────────────┴─────────────────────┴───────────────────────┘
```

```ts
// src/llamaindex-rag.ts  (needs ANTHROPIC_API_KEY and OPENAI_API_KEY)
import { Document, Settings, VectorStoreIndex, SentenceSplitter } from "llamaindex";
import { Anthropic } from "@llamaindex/anthropic";
import { OpenAIEmbedding } from "@llamaindex/openai";

// Global defaults: which LLM answers, which model embeds, how documents are chunked
Settings.llm = new Anthropic({ model: process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5" });
Settings.embedModel = new OpenAIEmbedding({ model: "text-embedding-3-small" });
Settings.nodeParser = new SentenceSplitter({ chunkSize: 400, chunkOverlap: 60 });

const docs = [
  new Document({ text: "Items can be returned within 30 days of delivery. Items must be unused.", metadata: { title: "Returns", tenantId: "acme" } }),
  new Document({ text: "If an item arrives damaged, contact support within 7 days with photos. We ship a free replacement.", metadata: { title: "Damaged items", tenantId: "acme" } }),
];

// Ingestion: chunk → embed → store (in-memory by default; plug in pgvector/Qdrant/etc. via a vector store)
const index = await VectorStoreIndex.fromDocuments(docs);

// Query: retrieve top-k → build prompt → generate
const queryEngine = index.asQueryEngine({ similarityTopK: 3 });
const response = await queryEngine.query({ query: "My headphones arrived cracked. What should I do?" });

console.log(response.toString());
for (const s of response.sourceNodes ?? []) console.log("source:", s.node.metadata.title, s.score?.toFixed(3));
```

**What ~15 lines replaced:** chunking, embedding, storage, retrieval, context construction, the grounded
prompt and source tracking from Part 8. What you still own: **tenant/ACL filtering** (configure metadata
filters on the retriever for every query), ingestion as a background job, deletion/sync, evaluation, and
citation validation.

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Advantages                     │ Limitations                       │
╞════════════════════════════════╪═══════════════════════════════════╡
│ Fastest path to a working,     │ TypeScript port has fewer         │
│ tunable RAG pipeline           │ features/integrations than the    │
│                                │ Python version                    │
├────────────────────────────────┼───────────────────────────────────┤
│ Many loaders/parsers (incl.    │ Defaults hide prompts and         │
│ LlamaParse for complex PDFs)   │ retrieval details; you must       │
│ and advanced retrieval         │ inspect them to tune quality      │
│ strategies                     │                                   │
├────────────────────────────────┼───────────────────────────────────┤
│ Good abstractions for          │ Another abstraction layer over    │
│ parent-child, sub-question and │ your vector DB; multi-tenant      │
│ router query engines           │ access control is your            │
│                                │ responsibility                    │
├────────────────────────────────┼───────────────────────────────────┤
│ Workflows/agents for           │ API changes across versions       │
│ document-heavy tasks           │                                   │
└────────────────────────────────┴───────────────────────────────────┘
```

**Use it when:** your product is document- or knowledge-heavy and you want proven RAG strategies quickly
(especially in Python services). **Prefer hand-built RAG when** you need precise control over retrieval,
access control and cost in a TypeScript backend, and your pipeline is already well understood (Part 8).

---

## 11.8 Hugging Face

🟡 **Good to know (high level)** · `[Library]` + `[Concept]`

**What it is:** the central platform of the open-model ecosystem:

```text
┌────────────────────────────┬───────────────────┬───────────────────┐
│ Part                       │ What it is        │ Use for           │
╞════════════════════════════╪═══════════════════╪═══════════════════╡
│ Hub                        │ Hosting for 1M+   │ Finding and       │
│                            │ models, datasets  │ evaluating open   │
│                            │ and demo apps     │ models (Llama,    │
│                            │ ("Spaces"), with  │ Qwen, Gemma,      │
│                            │ model cards and   │ Mistral,          │
│                            │ licences          │ embedding models, │
│                            │                   │ rerankers)        │
├────────────────────────────┼───────────────────┼───────────────────┤
│ Inference Providers        │ One client/API    │ Calling open      │
│ (`@huggingface/inference`) │ that routes to    │ models without    │
│                            │ many serverless   │ hosting them      │
│                            │ inference         │                   │
│                            │ providers for     │                   │
│                            │ open models       │                   │
├────────────────────────────┼───────────────────┼───────────────────┤
│ Inference Endpoints        │ Dedicated,        │ Production        │
│                            │ managed           │ open-model        │
│                            │ deployments of a  │ hosting with your │
│                            │ model             │ own capacity      │
├────────────────────────────┼───────────────────┼───────────────────┤
│ Transformers (Python) /    │ Libraries to run  │ Local embeddings, │
│ Transformers.js            │ models locally;   │ classification,   │
│                            │ Transformers.js   │ small models      │
│                            │ runs in Node and  │ (Part 7.6)        │
│                            │ the browser       │                   │
├────────────────────────────┼───────────────────┼───────────────────┤
│ TGI / TEI                  │ Text Generation   │ Self-hosting LLMs │
│                            │ Inference / Text  │ and embedding     │
│                            │ Embeddings        │ models            │
│                            │ Inference servers │                   │
└────────────────────────────┴───────────────────┴───────────────────┘
```

```ts
// src/hf-inference.ts  (needs HF_TOKEN)
import { InferenceClient } from "@huggingface/inference";

const hf = new InferenceClient(process.env.HF_TOKEN);

// Chat with an open-weight model served by Hugging Face Inference Providers
export async function chatOpenModel() {
  const out = await hf.chatCompletion({
    model: process.env.HF_CHAT_MODEL ?? "meta-llama/Llama-3.1-8B-Instruct",
    messages: [{ role: "user", content: "In one sentence, what is RAG?" }],
    max_tokens: 200,
  });
  return out.choices[0]?.message?.content;
}

// Embeddings from an open model (sentence-transformers family)
export async function embedOpenModel(texts: string[]) {
  return hf.featureExtraction({ model: "sentence-transformers/all-MiniLM-L6-v2", inputs: texts });
}
```

**Why a full stack engineer should know it:** it's where you go to **choose open models** (read the model
card: licence, context length, languages, intended use, evaluation), to run **embeddings or rerankers**
cheaply or privately, and to prototype with open models before deciding whether to self-host (Part 4.6).

🔵 *Training and fine-tuning with Hugging Face libraries (Trainer, PEFT/LoRA, datasets) are ML-engineer
topics; know that they exist and that the Hub is where fine-tuned models are shared.*

---

## 11.9 Agent SDKs and other frameworks

🟡 **Good to know** · `[Framework]` + `[Provider API]`

```text
┌────────────────────────────────────────────────────────────────────┐
│ Tool: OpenAI Agents SDK (`@openai/agents`)                         │
╞════════════╤═══════════════════════════════════════════════════════╡
│ What it is │ Lightweight agent framework: agents, tools, handoffs, │
│            │ guardrails, tracing                                   │
├────────────┼───────────────────────────────────────────────────────┤
│ Note       │ Works best with OpenAI models; supports others via    │
│            │ adapters                                              │
├────────────┴───────────────────────────────────────────────────────┤
│ Tool: Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`)          │
╞════════════╤═══════════════════════════════════════════════════════╡
│ What it is │ The Claude Code agent harness as a library: built-in  │
│            │ file/shell/web tools, sub-agents, permissions, MCP    │
├────────────┼───────────────────────────────────────────────────────┤
│ Note       │ For agents that operate on files/code/systems; you    │
│            │ host it                                               │
├────────────┴───────────────────────────────────────────────────────┤
│ Tool: Anthropic Managed Agents                                     │
╞════════════╤═══════════════════════════════════════════════════════╡
│ What it is │ Anthropic runs the agent loop and a sandboxed         │
│            │ container; persisted agent configs and sessions       │
├────────────┼───────────────────────────────────────────────────────┤
│ Note       │ Hosted runtime; you configure tools/MCP/credentials   │
├────────────┴───────────────────────────────────────────────────────┤
│ Tool: Google ADK (`@google/adk`)                                   │
╞════════════╤═══════════════════════════════════════════════════════╡
│ What it is │ Google's Agent Development Kit for multi-agent        │
│            │ systems                                               │
├────────────┼───────────────────────────────────────────────────────┤
│ Note       │ Integrates with Vertex AI Agent Engine                │
├────────────┴───────────────────────────────────────────────────────┤
│ Tool: Mastra                                                       │
╞════════════╤═══════════════════════════════════════════════════════╡
│ What it is │ TypeScript framework for agents, workflows, RAG and   │
│            │ evals (built on the AI SDK)                           │
├────────────┼───────────────────────────────────────────────────────┤
│ Note       │ TS-native alternative to LangChain/LangGraph          │
├────────────┴───────────────────────────────────────────────────────┤
│ Tool: Haystack, RAGFlow                                            │
╞════════════╤═══════════════════════════════════════════════════════╡
│ What it is │ RAG/search-focused frameworks (Python)                │
├────────────┼───────────────────────────────────────────────────────┤
│ Note       │ Mentioned on the roadmap; Python ecosystem            │
├────────────┴───────────────────────────────────────────────────────┤
│ Tool: DSPy                                                         │
╞════════════╤═══════════════════════════════════════════════════════╡
│ What it is │ Programmatic prompt optimization (Python)             │
├────────────┼───────────────────────────────────────────────────────┤
│ Note       │ Optimizes prompts against an eval set (Part 5.14)     │
└────────────┴───────────────────────────────────────────────────────┘
```

**Pattern across all of them:** they package the same concepts you built in Part 9 (tools, loop,
limits, approvals, handoffs, tracing). Evaluate them by: model portability, how they handle **state and
approvals**, observability, how much you can customize the loop, hosting model, and maturity.

---

## 11.10 Comparison matrix

🟢 **Essential** · `[Concept]`

```text
┌────────────────────────────────────────────────────────────────────┐
│ Primary purpose                                                    │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ Access one provider's API                          │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ Unified models + streaming UI (TS)                 │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ LLM building blocks + integrations + agents        │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ Stateful, durable agent/workflow graphs            │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ RAG / data framework                               │
├───────────────┴────────────────────────────────────────────────────┤
│ Level                                                              │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ Low                                                │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ Low–medium                                         │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ Medium–high                                        │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ Low (orchestration)                                │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ Medium–high                                        │
├───────────────┴────────────────────────────────────────────────────┤
│ TypeScript experience                                              │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ Official                                           │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ TS-first                                           │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ (Python-first)                                     │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ (Python-first)                                     │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ (Python-first; smaller TS port)                    │
├───────────────┴────────────────────────────────────────────────────┤
│ Multi-provider                                                     │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ No                                                 │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ Yes                                                │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ Yes                                                │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ (via models you call)                              │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ Yes                                                │
├───────────────┴────────────────────────────────────────────────────┤
│ Streaming to React                                                 │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ DIY (Part 6)                                       │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ `useChat`                                          │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ Partial (via LangGraph SDK/adapters)               │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ Streaming events; UI DIY or vendor SDK             │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ DIY                                                │
├───────────────┴────────────────────────────────────────────────────┤
│ Tool loop / agents                                                 │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ Manual or tool runner                              │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ `stopWhen`, `ToolLoopAgent`                        │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ `createAgent` + middleware                         │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ Any shape, explicit                                │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ Agents/workflows                                   │
├───────────────┴────────────────────────────────────────────────────┤
│ Durable pause/resume, HITL                                         │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ DIY (Part 9.12)                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ DIY                                                │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ (via LangGraph)                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ checkpointers + `interrupt`                        │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ Workflows (partial)                                │
├───────────────┴────────────────────────────────────────────────────┤
│ RAG building blocks                                                │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ No                                                 │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ Embeddings only                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ Many                                               │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ Via LangChain                                      │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ Yes (best)                                         │
├───────────────┴────────────────────────────────────────────────────┤
│ Newest provider features                                           │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ Day one                                            │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ Usually quick                                      │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ Lag                                                │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ Depends on model layer                             │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ Lag                                                │
├───────────────┴────────────────────────────────────────────────────┤
│ Abstraction/debuggability cost                                     │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ Lowest                                             │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ Low                                                │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ Higher                                             │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ Medium                                             │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ Higher                                             │
├───────────────┴────────────────────────────────────────────────────┤
│ Best fit for a TS full stack team                                  │
╞═══════════════╤════════════════════════════════════════════════════╡
│ Provider SDKs │ Core of any app; provider-specific features        │
├───────────────┼────────────────────────────────────────────────────┤
│ Vercel AI SDK │ Chat/streaming features across providers           │
├───────────────┼────────────────────────────────────────────────────┤
│ LangChain     │ Integration-heavy prototypes, standard agents      │
├───────────────┼────────────────────────────────────────────────────┤
│ LangGraph     │ Complex, long-running, approval-heavy agents       │
├───────────────┼────────────────────────────────────────────────────┤
│ LlamaIndex    │ Document-heavy RAG products                        │
└───────────────┴────────────────────────────────────────────────────┘
```

---

## 11.11 Direct API integration vs a framework

🟢 **Essential** · `[App engineering]`

```mermaid
flowchart TD
    A["New GenAI feature"] --> B{"One or two LLM calls,<br/>no tools, no RAG?"}
    B -- Yes --> P["Provider SDK<br/>(or AI SDK if multi-provider)"]
    B -- No --> C{"Streaming chat UI in<br/>React/TS across providers?"}
    C -- Yes --> V["Vercel AI SDK<br/>(+ your auth, persistence, limits)"]
    C -- No --> D{"Durable multi-step agent:<br/>pause/resume, approvals,<br/>branching, retries?"}
    D -- Yes --> G["LangGraph<br/>(or your own state machine)"]
    D -- No --> E{"Document-heavy RAG,<br/>many sources/loaders?"}
    E -- Yes --> L["LlamaIndex or LangChain<br/>retrieval components"]
    E -- No --> F["Direct APIs + your own thin layers<br/>(Parts 4–10)"]
```

**How to read it:** frameworks earn their place when they remove a **specific, large chunk of plumbing**
you'd otherwise maintain. Use the smallest tool that does that. Combinations are normal: AI SDK for the
chat UI + LangGraph for one complex workflow + provider SDK for a batch job.

**Direct API integration is better when…**

- You depend on **provider-specific features** (prompt caching control, citations, server tools, effort
  settings, batch APIs, MCP connector) and want them on day one.
- The feature is **simple** (summarize, classify, extract); a framework adds weight without value.
- You need **full transparency** for security review, compliance, debugging or cost control.
- **Performance** matters: fewer layers, fewer allocations, exact control of what's sent.
- You want **stable code**: provider HTTP APIs change more slowly than framework APIs.

**A framework is better when…**

- It removes significant, well-understood plumbing (streaming UI, durable state, many integrations).
- The team benefits from **shared conventions** and documented patterns.
- You need **many integrations** fast (loaders, vector stores, model providers).
- **Prototyping speed** matters more than control (and you'll revisit it later).

**Practices that keep framework use healthy**

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Practice                           │ Why                           │
╞════════════════════════════════════╪═══════════════════════════════╡
│ Understand the underlying concepts │ You can debug the framework   │
│ first (this handbook)              │ instead of being stuck behind │
│                                    │ it                            │
├────────────────────────────────────┼───────────────────────────────┤
│ Wrap the framework behind your own │ Swapping or upgrading         │
│ interfaces at important seams      │ frameworks touches one module │
│ (e.g. a `ChatService` your         │                               │
│ controllers call)                  │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ Log the actual requests (framework │ You must see the real prompt  │
│ callbacks/telemetry, or            │ and tool payloads (Part 17)   │
│ provider-level tracing)            │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ Pin versions and read changelogs   │ Frequent breaking changes     │
├────────────────────────────────────┼───────────────────────────────┤
│ Keep security in your code         │ Auth, authorization, tenant   │
│                                    │ filters, approvals and limits │
│                                    │ are never "provided by the    │
│                                    │ framework"                    │
├────────────────────────────────────┼───────────────────────────────┤
│ Test with framework mocks          │ Deterministic unit tests for  │
│ (`ai/test`, fake chat models)      │ orchestration logic (Part 13) │
├────────────────────────────────────┼───────────────────────────────┤
│ Evaluate quality the same way      │ Golden datasets and metrics   │
│ regardless of framework            │ don't depend on the library   │
└────────────────────────────────────┴───────────────────────────────┘
```

**🎯 Senior insight:** in interviews, "which framework?" is a trade-off question, not a trivia question.
A strong answer names the **specific plumbing** each option removes, the **control it costs**, and how
you'd keep the decision **reversible** (thin interfaces, provider-level logging, evals).

---

## 11.12 Mapping this handbook's code to framework abstractions

🟡 **Good to know** · `[Concept]`

```text
┌────────────────────────────────────────────────────────────────────┐
│ Handbook code: `LLMProvider` adapters, fallback (Part 4.21)        │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ Provider packages,                         │
│                       │ `createProviderRegistry`,                  │
│                       │ `wrapLanguageModel` middleware             │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ `initChatModel`, `.withFallbacks()`        │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ `Settings.llm`                             │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: Structured output with Zod (Part 4.17, 5.12)        │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ `Output.object({ schema })`                │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ `model.withStructuredOutput(schema)`       │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ Structured output programs                 │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: Prompt templates with versions (Part 5.10)          │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ Template literals (no template engine)     │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ `ChatPromptTemplate`, LangSmith prompt hub │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ Prompt templates                           │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: SSE protocol + `useChat` (Part 6)                   │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ `pipeUIMessageStreamToResponse` +          │
│                       │ `useChat`                                  │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ LangGraph streaming + SDK                  │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ —                                          │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: Embeddings, vector store interface (Part 7)         │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ `embed`, `embedMany`, `cosineSimilarity`   │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ `Embeddings`, `VectorStore`, retrievers    │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ `embedModel`, vector stores                │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: Chunker, ingestion (Part 8)                         │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ —                                          │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ Text splitters, document loaders           │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ Node parsers, readers                      │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: Hybrid search, rerank, query rewrite (Part 8)       │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ —                                          │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ Ensemble/multi-query retrievers, rerank    │
│                       │ integrations                               │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ Fusion retrievers, postprocessors, query   │
│                       │ transforms                                 │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: Agent loop with limits (Part 9.8)                   │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ `stopWhen: stepCountIs(n)`,                │
│                       │ `ToolLoopAgent`                            │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ `createAgent` (recursion limit)            │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ Agents                                     │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: Approval pause/resume (Part 9.12)                   │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ Tool approval patterns in UI               │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ `interrupt()`, checkpointers, HITL         │
│                       │ middleware                                 │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ Workflows with human input events          │
├───────────────────────┴────────────────────────────────────────────┤
│ Handbook code: MCP bridge (Part 10.13)                             │
╞═══════════════════════╤════════════════════════════════════════════╡
│ Vercel AI SDK         │ MCP client support                         │
├───────────────────────┼────────────────────────────────────────────┤
│ LangChain / LangGraph │ MCP adapters                               │
├───────────────────────┼────────────────────────────────────────────┤
│ LlamaIndex            │ MCP tool support                           │
└───────────────────────┴────────────────────────────────────────────┘
```

The concepts are identical. Once you understand Parts 4–10, any framework is "the same ideas with
different names".

---

## Common mistakes

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ (!) Mistake                │ Instead                               │
╞════════════════════════════╪═══════════════════════════════════════╡
│ Choosing a framework       │ Build the simplest version (or read   │
│ before understanding the   │ Parts 4–10), then adopt a framework   │
│ problem                    │ where it removes real plumbing        │
├────────────────────────────┼───────────────────────────────────────┤
│ Using LangChain/LlamaIndex │ Provider SDK or AI SDK `generateText` │
│ for a single summarization │                                       │
│ call                       │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Assuming the framework     │ Implement them in your code (Parts 6, │
│ handles auth, tenant       │ 9, 12, 14)                            │
│ isolation or approvals     │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Copying tutorials written  │ Check the installed version's docs;   │
│ for older major versions   │ frameworks change often               │
├────────────────────────────┼───────────────────────────────────────┤
│ Never looking at the       │ Enable tracing/callbacks; log         │
│ actual prompts the         │ requests (Part 17)                    │
│ framework sends            │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Spreading framework types  │ Wrap behind your own service          │
│ through your whole         │ interfaces                            │
│ codebase                   │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Using in-memory            │ Database-backed savers and real       │
│ checkpointers/vector       │ vector stores                         │
│ stores in production       │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Trusting framework         │ Tune with retrieval and answer evals  │
│ defaults (chunk size,      │                                       │
│ top-k, prompts) blindly    │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Waiting for the framework  │ Drop to the provider SDK for that     │
│ to support a new provider  │ call                                  │
│ feature you need now       │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Testing only end to end    │ Unit-test orchestration with mock     │
│ with real models           │ models                                │
└────────────────────────────┴───────────────────────────────────────┘
```

---

## Summary

- Frameworks package recurring LLM plumbing; they save time and cost **transparency, control and stability** (the abstraction tax).
- **Provider SDKs:** lowest level, day-one features, one provider each; the foundation of everything else.
- **Vercel AI SDK:** TypeScript-first unified model API plus the best streaming-chat UI integration (`streamText` + `useChat`); tool loops via `stopWhen`.
- **LangChain:** broad building blocks and integrations (prompts, LCEL, loaders, splitters, retrievers, vector stores) and `createAgent` with middleware.
- **LangGraph:** explicit state graphs with **checkpointing, interrupts and durable resume**; the right tool for long-running, approval-heavy agents.
- **LlamaIndex:** the data framework for RAG: documents → nodes → indexes → retrievers → query/chat engines.
- **Hugging Face:** the open-model hub plus inference APIs and Transformers.js for local models.
- Choose **direct APIs** for simple features, provider-specific capabilities and maximum control; choose a **framework** when it removes a large, specific chunk of plumbing. Keep security, evaluation and observability in your own code either way.

---

## Revision checklist

- [ ] I can explain what frameworks abstract and list five costs of the abstraction tax.
- [ ] I can place provider SDKs, AI SDK, LangChain, LangGraph, LlamaIndex and agent platforms on the layer diagram.
- [ ] I can build a streaming chat with AI SDK `streamText` + `useChat` and say what I still must implement.
- [ ] I can write a tool loop with the AI SDK and unit-test it with a mock model.
- [ ] I can explain LangChain's core abstractions (chat models, prompts, runnables/LCEL, tools, retrievers, splitters).
- [ ] I can explain LangGraph's state, nodes, edges, checkpointers and interrupts, and when they're worth it.
- [ ] I can describe LlamaIndex's Document → Node → Index → Retriever → Query engine flow.
- [ ] I know what the Hugging Face Hub, Inference Providers and Transformers.js are for.
- [ ] I can apply the decision flowchart to pick direct APIs or a framework for a feature.
- [ ] I can name practices that keep framework adoption reversible and debuggable.
- [ ] I can map each hand-built component in Parts 4–10 to its framework equivalent.

---

## Related files

- Previous: [10-MCP.md](10-MCP.md)
- Next: [12-Database-and-AI-Data-Management.md](12-Database-and-AI-Data-Management.md)
- What frameworks abstract: [04](04-LLM-API-Integration.md) · [06](06-FullStack-GenAI-Development.md) · [08](08-RAG.md) · [09](09-AI-Agents-and-Tool-Calling.md)
- Testing with mocks: [13-AI-Evaluation-and-Testing.md](13-AI-Evaluation-and-Testing.md)
- Tracing framework calls (LangSmith, Langfuse, OpenTelemetry): [17-Observability-and-Monitoring.md](17-Observability-and-Monitoring.md)
- Back to: [00-README.md](00-README.md)

**Sources (checked November 2026)**

- Vercel AI SDK docs (Core, UI, `useChat`, tools, testing) — https://ai-sdk.dev
- LangChain JS docs (v1, `createAgent`, middleware) — https://docs.langchain.com/oss/javascript/langchain/overview
- LangGraph JS docs (state, nodes, edges, persistence, interrupts) — https://docs.langchain.com/oss/javascript/langgraph/overview
- LlamaIndex TS docs — https://ts.llamaindex.ai
- Hugging Face docs (Hub, Inference Providers, Transformers.js) — https://huggingface.co/docs
- OpenAI Agents SDK (JS) — https://openai.github.io/openai-agents-js
- Claude Agent SDK — https://code.claude.com/docs/en/agent-sdk
- Google Agent Development Kit — https://google.github.io/adk-docs
- Mastra — https://mastra.ai/docs
- roadmap.sh AI Engineer: Langchain, Llama Index, Hugging Face, agent SDK nodes — https://roadmap.sh/ai-engineer
