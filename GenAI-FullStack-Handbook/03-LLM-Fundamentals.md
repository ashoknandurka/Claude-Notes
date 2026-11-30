# Part 3 — LLM Fundamentals

> **Goal of this Part:** understand what actually happens inside and around an LLM call — tokens,
> context windows, next-token prediction, transformers and attention (conceptually), how models are
> trained, sampling settings, reasoning models, hallucinations and model limitations — so you can make
> correct engineering decisions instead of guessing.
>
> **Prerequisites:** [01](01-GenAI-Fundamentals.md), [02](02-AI-and-ML-Foundations.md).
> **Next:** [04-LLM-API-Integration.md](04-LLM-API-Integration.md)

---

## Table of contents

- [3.1 What an LLM really is](#31-what-an-llm-really-is)
- [3.2 Next-token prediction: how LLMs generate text](#32-next-token-prediction-how-llms-generate-text)
- [3.3 Tokens and tokenization](#33-tokens-and-tokenization)
- [3.4 Context window](#34-context-window)
- [3.5 Parameters and weights](#35-parameters-and-weights)
- [3.6 Transformer architecture (conceptual)](#36-transformer-architecture-conceptual)
- [3.7 Attention (conceptual)](#37-attention-conceptual)
- [3.8 Pretraining](#38-pretraining)
- [3.9 Post-training and fine-tuning overview](#39-post-training-and-fine-tuning-overview)
- [3.10 Inference](#310-inference)
- [3.11 Temperature](#311-temperature)
- [3.12 Top-p and top-k](#312-top-p-and-top-k)
- [3.13 Maximum output tokens and stop reasons](#313-maximum-output-tokens-and-stop-reasons)
- [3.14 Reasoning ("thinking") models](#314-reasoning-thinking-models)
- [3.15 Hallucinations](#315-hallucinations)
- [3.16 Model limitations and knowledge limitations](#316-model-limitations-and-knowledge-limitations)
- [3.17 Open-source vs proprietary models](#317-open-source-vs-proprietary-models)
- [3.18 The complete request-to-response flow](#318-the-complete-request-to-response-flow)
- [Common mistakes](#common-mistakes)
- [Summary](#summary)
- [Revision checklist](#revision-checklist)
- [Related files](#related-files)

---

## 3.1 What an LLM really is

🟢 **Essential** · `[Concept]`

An LLM is, mechanically, **a function**:

```ts
// ✎ Pseudocode — the mental model
type LLM = (tokens: number[]) => Map<TokenId, Probability>; // probabilities for the NEXT token only
```

Everything else — chat, reasoning, code generation, tool calling — is built by **calling that function
repeatedly** and adding structure around it:

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Capability you  │ What's really happening                          │
│ see             │                                                  │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Chat            │ Messages are formatted into one token sequence   │
│                 │ with special role markers; the model continues   │
│                 │ it                                               │
├─────────────────┼──────────────────────────────────────────────────┤
│ "Memory" of     │ Your app resends earlier messages in every       │
│ earlier         │ request                                          │
│ messages        │                                                  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Following       │ Post-training taught the model to continue       │
│ instructions    │ "instruction" text with helpful answers          │
├─────────────────┼──────────────────────────────────────────────────┤
│ Tool calling    │ Model generates structured text that says "call  │
│                 │ tool X with args Y"; your code runs it (Part 9)  │
├─────────────────┼──────────────────────────────────────────────────┤
│ JSON output     │ Model generates text that is JSON; providers can │
│                 │ constrain generation to a schema (Part 4)        │
└─────────────────┴──────────────────────────────────────────────────┘
```

**🎯 Senior insight:** the model has **no hidden state between requests**, no database, no clock, no
internet, no access to your systems — unless you give it those things through the request (context) or
through tools. Every capability is something either the model learned during training or *your
application supplies at request time*.

---

## 3.2 Next-token prediction: how LLMs generate text

🟢 **Essential** · `[Concept]`

**What it is:** generation happens in a loop. At each step the model looks at the entire sequence so
far and predicts a probability for each possible next token. One token is chosen, appended, and the
loop repeats. This is called **autoregressive generation**.

```mermaid
flowchart TD
    A["Input tokens:<br/>'What is the capital of France?'"] --> B["Model computes probabilities<br/>for every token in the vocabulary"]
    B --> C["Choose one token<br/>(greedy or sampling)"]
    C --> D["Append token to the sequence"]
    D --> E{"Stop?<br/>end-of-turn token,<br/>stop sequence, or max_tokens"}
    E -- No --> B
    E -- Yes --> F["Return generated tokens<br/>→ decoded to text"]
```

**How to read it:** the loop runs once **per output token**. A 500-token answer = 500 passes through
the model. This explains three practical facts:

1. **Output tokens are slower and more expensive than input tokens.** Input tokens are processed in
   parallel in one pass; output tokens are generated one at a time.
2. **Streaming is natural.** Each token is available the moment it's chosen, so you can send it to the
   browser immediately (Part 6).
3. **The model can't "go back".** Once a token is emitted it becomes part of the input for the next
   step. An early mistake can steer the rest of the answer (one reason reasoning models "think" first — 3.14).

**Step-by-step example**

```text
┌──────┬─────────────────┬─────────────────────────┬─────────────────┐
│ Step │ Sequence so far │ Top candidates          │ Chosen          │
│      │                 │ (probability)           │                 │
╞══════╪═════════════════╪═════════════════════════╪═════════════════╡
│ 1    │ `The capital of │ ` Paris` 0.93, ` a`     │ ` Paris`        │
│      │ France is`      │ 0.03, ` located` 0.01   │                 │
├──────┼─────────────────┼─────────────────────────┼─────────────────┤
│ 2    │ `… is Paris`    │ `.` 0.81, `,` 0.12, `   │ `.`             │
│      │                 │ and` 0.04               │                 │
├──────┼─────────────────┼─────────────────────────┼─────────────────┤
│ 3    │ `… is Paris.`   │ `<end_of_turn>` 0.88, ` │ `<end_of_turn>` │
│      │                 │ It` 0.09                │ → stop          │
└──────┴─────────────────┴─────────────────────────┴─────────────────┘
```

**🧩 Full Stack analogy:** it's like a `while` loop reading from an async iterator: each iteration
yields one token until a sentinel value (the end-of-turn token) or a limit is reached.

**Why "just predicting the next token" can look intelligent:** to predict the next token of a proof, a
code review or a legal analysis *well*, a model must have internalized a lot about how those things
work. Next-token prediction is the training objective, not a limit on what patterns can be learned.
But it also means the model is optimized for **plausible** continuations — which is not the same as
**true** ones (3.15).

---

## 3.3 Tokens and tokenization

🟢 **Essential** · `[Concept]`

**What it is:** **tokenization** converts text into a list of integer IDs from the model's fixed
**vocabulary** (typically ~30k–250k entries). **Detokenization** converts IDs back to text.

```mermaid
flowchart LR
    T["'Hello, world!'"] --> TK["Tokenizer"] --> IDs["[9906, 11, 1917, 0]"] --> M["Model"]
    M --> OIDs["[13347, 0]"] --> DT["Detokenizer"] --> OT["'Hi!'"]
```

(The IDs above are illustrative; every model family has its own tokenizer and vocabulary.)

**How it works (intuition):** most modern tokenizers use **Byte-Pair Encoding (BPE)** or similar
algorithms. Starting from bytes/characters, they repeatedly merge the most frequent adjacent pairs found
in training text. Common words become one token; rare words split into several pieces.

```text
"the"          → ["the"]                       1 token  (very common)
"tokenization" → ["token", "ization"]          2 tokens
"Ashok"        → ["Ash", "ok"]                 2 tokens (names often split)
"ERR_4031"     → ["ERR", "_", "403", "1"]      4 tokens (codes split a lot)
"   " (spaces) → may be 1+ tokens              whitespace counts too
```

**Terminology**

```text
┌────────────┬───────────────────────────────────────────────────────┐
│ Term       │ Meaning                                               │
╞════════════╪═══════════════════════════════════════════════════════╡
│ Token      │ One unit from the vocabulary (word, sub-word,         │
│            │ punctuation, byte)                                    │
├────────────┼───────────────────────────────────────────────────────┤
│ Token ID   │ Integer index of that token in the vocabulary         │
├────────────┼───────────────────────────────────────────────────────┤
│ Vocabulary │ All tokens a model knows                              │
├────────────┼───────────────────────────────────────────────────────┤
│ Tokenizer  │ Code + data that converts text ↔ token IDs;           │
│            │ model-specific                                        │
├────────────┼───────────────────────────────────────────────────────┤
│ Special    │ Markers like start-of-message, role markers,          │
│ tokens     │ end-of-turn — not normal text                         │
└────────────┴───────────────────────────────────────────────────────┘
```

**Practical consequences**

```text
┌──────────────────────────┬───────────────┬─────────────────────────┐
│ Consequence              │ Why           │ What to do              │
╞══════════════════════════╪═══════════════╪═════════════════════════╡
│ Token counts differ      │ Different     │ Measure with each       │
│ between providers        │ tokenizers    │ provider's              │
│                          │               │ token-counting API or   │
│                          │               │ the `usage` field       │
├──────────────────────────┼───────────────┼─────────────────────────┤
│ Non-English text costs   │ Fewer merges  │ Budget extra for        │
│ more                     │ learned for   │ multilingual apps       │
│                          │ those         │                         │
│                          │ languages     │                         │
├──────────────────────────┼───────────────┼─────────────────────────┤
│ JSON and code are        │ Brackets,     │ Minify data you send;   │
│ token-heavy              │ quotes,       │ avoid huge              │
│                          │ indentation   │ pretty-printed JSON     │
├──────────────────────────┼───────────────┼─────────────────────────┤
│ Models struggle with     │ Model sees    │ Do exact string work in │
│ letter-level tasks       │ tokens, not   │ code, not in the LLM    │
│ ("count the r's in       │ letters       │                         │
│ strawberry")             │               │                         │
├──────────────────────────┼───────────────┼─────────────────────────┤
│ Arithmetic on long       │ Numbers split │ Compute in code or give │
│ numbers can be           │ into          │ the model a calculator  │
│ unreliable               │ arbitrary     │ tool                    │
│                          │ chunks        │                         │
└──────────────────────────┴───────────────┴─────────────────────────┘
```

**How to count tokens in practice** (`[Provider API]`)

- **Anthropic:** `client.messages.countTokens({ model, messages, system })` and `response.usage`.
- **OpenAI:** `response.usage` on every call; open-source `tiktoken` approximates for OpenAI models only.
- **Gemini:** `ai.models.countTokens({ model, contents })` and `response.usageMetadata`.

⚠️ Don't count tokens for one provider with another provider's tokenizer — counts can differ significantly.

---

## 3.4 Context window

🟢 **Essential** · `[Concept]`

**What it is:** the **context window** is the maximum number of tokens a model can consider in one
request — **input and output together**. It is the model's entire "working memory" for that call.

```mermaid
flowchart LR
    subgraph CW["Context window (e.g. 200K or 1M tokens)"]
        S["System prompt<br/>2K"] --> T["Tool definitions<br/>3K"] --> H["Conversation history<br/>20K"] --> R["Retrieved docs<br/>15K"] --> U["User message<br/>0.5K"] --> O["Space left for output<br/>(max_tokens)"]
    end
```

**How to read it:** everything you send plus everything the model generates must fit. If the history
grows every turn, eventually you hit the limit — and well before that you pay for it on every request.

**Typical sizes (November 2026, examples — always check current model docs):** major hosted models
offer from ~128K up to ~1M+ tokens of context; smaller open models often 8K–128K. Maximum *output*
per request is a separate, smaller limit (often 8K–128K tokens).

**Why it matters**

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Concern       │ Detail                                             │
╞═══════════════╪════════════════════════════════════════════════════╡
│ Hard limit    │ Exceeding it → API error (HTTP 400)                │
├───────────────┼────────────────────────────────────────────────────┤
│ Cost          │ You pay for all input tokens on every request,     │
│               │ including resent history                           │
├───────────────┼────────────────────────────────────────────────────┤
│ Latency       │ More input = longer time to first token            │
├───────────────┼────────────────────────────────────────────────────┤
│ Quality       │ Models can miss details buried in very long        │
│               │ contexts ("lost in the middle"); more context is   │
│               │ not automatically better                           │
├───────────────┼────────────────────────────────────────────────────┤
│ Statelessness │ Anything not in the window does not exist for the  │
│               │ model                                              │
└───────────────┴────────────────────────────────────────────────────┘
```

**Strategies when conversations or documents get long** (details in Parts 6, 8, 16)

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Strategy      │ Idea                                               │
╞═══════════════╪════════════════════════════════════════════════════╡
│ Sliding       │ Keep only the last N turns                         │
│ window        │                                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Summarization │ Replace old turns with a summary                   │
├───────────────┼────────────────────────────────────────────────────┤
│ Retrieval     │ Store everything externally; include only the      │
│ (RAG)         │ relevant pieces                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Server-side   │ Some providers can summarize old context for you   │
│ compaction    │ (e.g. Anthropic's compaction beta)                 │
├───────────────┼────────────────────────────────────────────────────┤
│ Prompt        │ Reuse an unchanged prefix cheaply (Part 16)        │
│ caching       │                                                    │
└───────────────┴────────────────────────────────────────────────────┘
```

**🧩 Full Stack analogy:** the context window is like the **maximum request body size** of an API
combined with **RAM** for that request. You decide what to load into it; anything left out is invisible.

**🎯 Senior insight:** "context engineering" — deciding *what* goes into the window, in what order, and
what stays out — is one of the highest-leverage skills in GenAI engineering. Bigger windows reduce
how often you hit the limit but don't remove the cost, latency and quality trade-offs.

---

## 3.5 Parameters and weights

🟡 **Good to know** · `[Concept]`

- **Parameters / weights:** the learned numbers inside the model (Part 2.7). "A 70B model" has ~70
  billion of them.
- **More parameters** generally means more capacity to store knowledge and patterns, but also more
  memory, more compute per token, higher cost and latency.
- Model **files** for open-weight models are mostly these numbers. A 7B-parameter model in 16-bit
  precision is ~14 GB; **quantization** (storing weights in 8 or 4 bits) shrinks this to ~7 GB or ~4 GB
  at some quality cost. 🔵

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ You'll hear        │ Meaning for you                               │
╞════════════════════╪═══════════════════════════════════════════════╡
│ "7B / 8B model"    │ Small; can run on a good laptop or a single   │
│                    │ GPU; cheap and fast; weaker reasoning         │
├────────────────────┼───────────────────────────────────────────────┤
│ "70B model"        │ Medium-large; needs serious GPUs to self-host │
├────────────────────┼───────────────────────────────────────────────┤
│ Frontier           │ Size often undisclosed; strongest             │
│ proprietary models │ capabilities; API only                        │
├────────────────────┼───────────────────────────────────────────────┤
│ "Mixture of        │ Only part of the parameters is used per       │
│ Experts (MoE)"     │ token, so it's faster than its total size     │
│ Optional           │ suggests                                      │
└────────────────────┴───────────────────────────────────────────────┘
```

**🎯 Senior insight:** parameter count is a rough proxy, not a quality metric. Choose models with
**your own evaluation set** on **your own task** (Part 13), not by size or leaderboard scores alone.

---

## 3.6 Transformer architecture (conceptual)

🟡 **Good to know (conceptual)** · `[Concept]`

**What it is:** the **transformer** is the neural network architecture used by virtually all modern
LLMs. It was introduced in the 2017 paper *Attention Is All You Need* (Vaswani et al.).

**What problem it solved:** older sequence models (RNNs) read text one word at a time, which was slow
to train and bad at remembering things far back in the text. Transformers process all tokens **in
parallel** and let every token directly "look at" every other token through **attention**.

**The pipeline (decoder-only transformer, as used by GPT/Claude/Gemini/Llama-style models):**

```mermaid
flowchart TD
    A["Input text"] --> B["Tokenizer → token IDs"]
    B --> C["Embedding layer:<br/>each token ID → vector"]
    C --> D["+ Position information<br/>(so order matters)"]
    D --> E["Transformer block 1:<br/>Self-attention → Feed-forward network"]
    E --> F["Transformer block 2"]
    F --> G["… dozens of blocks …"]
    G --> H["Final layer:<br/>scores for every vocabulary token"]
    H --> I["Softmax → probabilities<br/>for the next token"]
```

**How to read it:**

1. Each token becomes a vector (an internal embedding — related to, but different from, the embeddings
   you'll get from an embedding API).
2. Position information is added so "dog bites man" differs from "man bites dog".
3. Each **transformer block** has two parts:
   - **Self-attention:** each token gathers information from other relevant tokens (3.7).
   - **Feed-forward network:** each token's vector is transformed independently; this is where much of the learned knowledge is believed to be stored.
4. After many blocks, the last token's vector is converted into a score for every vocabulary token.
5. **Softmax** turns scores into probabilities that sum to 1 (this is where temperature applies — 3.11).

**🧩 Full Stack analogy:** think of each transformer block as a round of a **group chat** where every
token reads the messages of the other tokens it cares about (attention), then thinks privately (feed-forward)
before the next round. After dozens of rounds, each token's vector "knows" a lot about its context.

🔵 *Multi-head attention, layer normalization, residual connections, KV-cache internals and positional
encoding variants (RoPE) are ML-engineer details. You only need the KV-cache idea in 3.10.*

---

## 3.7 Attention (conceptual)

🟡 **Good to know (conceptual)** · `[Concept]`

**What it is:** attention lets each token decide **which other tokens matter for understanding it**,
and pull in information from them.

**Example:** in *"The trophy didn't fit in the suitcase because **it** was too big"*, to understand
"it", attention gives high weight to "trophy". Change "big" to "small" and attention shifts to "suitcase".

**How it works (intuition only):**

1. Every token produces three vectors: a **query** ("what am I looking for?"), a **key** ("what do I
   contain?") and a **value** ("what information do I pass on?").
2. A token's query is compared with every other token's key using a **dot product** (Part 2.5) → relevance scores.
3. Scores become weights (softmax), and the token takes a weighted mix of the others' values.

```mermaid
flowchart LR
    IT["'it' (query)"] -->|"dot product with keys"| TR["'trophy' — weight 0.71"]
    IT --> SU["'suitcase' — weight 0.18"]
    IT --> OT["other tokens — 0.11"]
    TR --> MIX["New vector for 'it' =<br/>weighted mix of values"]
    SU --> MIX
    OT --> MIX
```

**🧩 Full Stack analogy:** attention is like a **database query with soft matching**: the query vector
is the search, keys are indexed columns, values are the rows' data — but instead of returning exact
matches, you get a weighted blend of all rows by relevance.

**Why it matters for you**

- Attention cost grows with the **square of the sequence length** in the basic algorithm, which is one
  reason long contexts are expensive and slower (providers use many optimizations).
- Models attend better to some positions than others; key instructions are often more reliable at the
  start (system prompt) or end (just before the question) of the context. Test this on your own task.

---

## 3.8 Pretraining

🟡 **Good to know** · `[Concept]`

**What it is:** the first and most expensive training stage. The model learns next-token prediction on
a massive dataset (trillions of tokens of web pages, books, code, papers, and other licensed or curated data).

```text
┌───────────┬────────────────────────────────────────────────────────┐
│ Aspect    │ Detail                                                 │
╞═══════════╪════════════════════════════════════════════════════════╡
│ Objective │ Predict the next token (self-supervised — Part 2.9)    │
├───────────┼────────────────────────────────────────────────────────┤
│ Data      │ Trillions of tokens                                    │
├───────────┼────────────────────────────────────────────────────────┤
│ Compute   │ Thousands of GPUs/TPUs for weeks to months             │
├───────────┼────────────────────────────────────────────────────────┤
│ Result    │ A base model: excellent at continuing text, not yet    │
│           │ good at following instructions or chatting safely      │
├───────────┼────────────────────────────────────────────────────────┤
│ Knowledge │ Data collected up to a date; the model knows little or │
│ cutoff    │ nothing after it                                       │
└───────────┴────────────────────────────────────────────────────────┘
```

**Base model behaviour:** ask a base model "What is the capital of France?" and it might continue with
"What is the capital of Germany? What is the capital of Spain?" — because that's a plausible
continuation of a quiz page. Turning it into a helpful assistant is the job of post-training.

🔵 *Data mixing, scaling laws and distributed training are ML-engineer/research topics.*

---

## 3.9 Post-training and fine-tuning overview

🟡 **Good to know** (fine-tuning techniques 🔵 **Optional**) · `[Concept]`

**Post-training** (done by the provider) turns a base model into an assistant:

```mermaid
flowchart LR
    A["Base model<br/>(pretrained)"] --> B["Supervised fine-tuning (SFT):<br/>train on example conversations"]
    B --> C["Preference training<br/>(RLHF / RLAIF / similar):<br/>reward helpful, honest, harmless answers"]
    C --> D["Reasoning / tool-use training"]
    D --> E["Released chat model<br/>(what you call through the API)"]
```

**Fine-tuning** (done by *you*, optionally): additional training of a pretrained model on your own
examples to specialize it.

```text
┌───────────────────────────────────┬────────────────────────────────┐
│ Use fine-tuning for               │ Don't use fine-tuning for      │
╞═══════════════════════════════════╪════════════════════════════════╡
│ A consistent style, tone or       │ Teaching the model facts about │
│ output format at high volume      │ your company (use RAG — Part   │
│                                   │ 8)                             │
├───────────────────────────────────┼────────────────────────────────┤
│ Making a small, cheap model as    │ Frequently changing            │
│ good as a large one on one narrow │ information                    │
│ task                              │                                │
├───────────────────────────────────┼────────────────────────────────┤
│ Specialized                       │ When good prompting + examples │
│ classification/extraction with    │ already work                   │
│ many labelled examples            │                                │
├───────────────────────────────────┼────────────────────────────────┤
│ Reducing prompt length            │ When you have < a few hundred  │
│ (instructions learned instead of  │ quality examples               │
│ sent)                             │                                │
└───────────────────────────────────┴────────────────────────────────┘
```

**Terminology**

- **SFT (supervised fine-tuning):** training on input → ideal output pairs.
- **RLHF:** Reinforcement Learning from Human Feedback — humans rank answers; the model is trained toward preferred ones. 🔵
- **LoRA / PEFT:** cheap fine-tuning methods that train a small number of extra parameters. 🔵
- **Distillation:** training a small model to imitate a large one. 🔵

**🎯 Senior insight:** the decision order for an app team is almost always
**prompting → better context (RAG) → structured outputs/tools → evaluation-driven iteration → only
then consider fine-tuning.** Fine-tuning adds a training pipeline, dataset maintenance, eval
infrastructure and model-version management to your system. (Full comparison: Part 8.16.)

---

## 3.10 Inference

🟢 **Essential** · `[Concept]`

**What it is:** running the trained model to produce output — what happens on every API call.

**Two phases of every request** (this explains latency metrics you'll monitor in Part 17):

```text
┌─────────┬────────────────────────────────┬────────────┬────────────┐
│ Phase   │ What happens                   │ Speed      │ Metric     │
│         │                                │ driver     │            │
╞═════════╪════════════════════════════════╪════════════╪════════════╡
│ Prefill │ All input tokens processed in  │ Input      │ Time to    │
│         │ parallel; internal state (the  │ length     │ first      │
│         │ KV cache) is built             │            │ token      │
│         │                                │            │ (TTFT)     │
├─────────┼────────────────────────────────┼────────────┼────────────┤
│ Decode  │ Output tokens generated one at │ Output     │ Output     │
│         │ a time, reusing the KV cache   │ length,    │ tokens per │
│         │                                │ model size │ second     │
└─────────┴────────────────────────────────┴────────────┴────────────┘
```

```mermaid
gantt
    title One LLM request (illustrative timing)
    dateFormat X
    axisFormat %s
    section Network
    Request upload            :0, 1
    section Prefill
    Process 20K input tokens  :1, 3
    section Decode
    Generate 400 output tokens:3, 11
    section Network
    Stream / response         :3, 11
```

**How to read it:** the user waits through upload + prefill before seeing anything (TTFT), then text
streams during decode. Long prompts hurt TTFT; long answers hurt total time.

**Total latency ≈ network + TTFT + (output tokens ÷ tokens per second).**
Example: 0.6s TTFT + 400 tokens ÷ 80 tok/s = ~5.6s total. Streaming makes the wait *feel* like 0.6s.

**Prompt caching (preview of Part 16):** if many requests share the same long prefix (system prompt,
tool definitions, a document), providers can reuse the computed prefill state, making those tokens much
cheaper and faster. Order prompts as *stable content first, variable content last* to benefit.

---

## 3.11 Temperature

🟢 **Essential (concept)** · `[Concept]` with provider-specific availability

**What it is:** a setting that controls **how random** token selection is. It reshapes the probability
distribution before sampling.

```text
┌─────────────┬──────────────────────────┬───────────────────────────┐
│ Temperature │ Effect on distribution   │ Behaviour                 │
╞═════════════╪══════════════════════════╪═══════════════════════════╡
│ 0 (or near  │ Almost all probability   │ Most predictable; still   │
│ 0)          │ on the top token         │ not guaranteed identical  │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ ~0.7–1.0    │ Close to the model's     │ Balanced, varied wording  │
│             │ natural distribution     │                           │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ > 1         │ Flattened; unlikely      │ More "creative", more     │
│             │ tokens become more       │ errors and nonsense       │
│             │ likely                   │                           │
└─────────────┴──────────────────────────┴───────────────────────────┘
```

**How it works:** scores are divided by the temperature before softmax. Small temperature exaggerates
differences (peaky distribution); large temperature shrinks them (flat distribution).

```ts
// ▶ Runnable illustration: how temperature reshapes probabilities
function softmax(scores: number[], temperature: number): number[] {
  const scaled = scores.map((s) => s / temperature);
  const max = Math.max(...scaled); // subtract max for numerical stability
  const exps = scaled.map((s) => Math.exp(s - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => +(e / sum).toFixed(3));
}

const scores = [4.0, 3.5, 2.0, 1.0]; // raw model scores for " coffee", " tea", " water", " hot"
for (const t of [0.2, 1.0, 2.0]) console.log(`T=${t}`, softmax(scores, t));
```

**Expected output**

```text
T=0.2 [ 0.924, 0.076, 0, 0 ]
T=1 [ 0.558, 0.339, 0.076, 0.028 ]
T=2 [ 0.422, 0.329, 0.155, 0.094 ]
```

**When to use what (if your model supports it)**

```text
┌────────────────────────────────────────────────────────┬───────────┐
│ Task                                                   │ Suggested │
╞════════════════════════════════════════════════════════╪═══════════╡
│ Extraction, classification, SQL generation, structured │ Low       │
│ JSON                                                   │           │
├────────────────────────────────────────────────────────┼───────────┤
│ Q&A over documents (RAG)                               │ Low       │
├────────────────────────────────────────────────────────┼───────────┤
│ General chat                                           │ Default   │
├────────────────────────────────────────────────────────┼───────────┤
│ Brainstorming, marketing copy variants                 │ Higher    │
└────────────────────────────────────────────────────────┴───────────┘
```

⚠️ **Version-specific behaviour (verify for your model):** sampling parameters are increasingly
**provider- and model-dependent**:

- Many **reasoning models** do not accept `temperature`/`top_p`, or ignore them. For example, current
  Anthropic Claude models (Opus 4.7 and later, as of November 2026) reject non-default `temperature`,
  `top_p` and `top_k` with an HTTP 400 and expose an `effort` setting instead.
- OpenAI's reasoning models similarly restrict sampling parameters; non-reasoning models accept them.
- Gemini models accept `temperature`, `topP` and `topK` in `generationConfig`.
- Self-hosted open models (Ollama, vLLM) generally expose all sampling parameters.

**🎯 Senior insight:** temperature 0 is **not** a correctness or determinism guarantee. Hardware
batching and provider infrastructure can still cause variation, and a wrong answer at temperature 0 is
consistently wrong. Use structured outputs, validation and evals for reliability — not temperature alone.

---

## 3.12 Top-p and top-k

🟡 **Good to know** · `[Concept]` with provider-specific availability

Both **cut off unlikely tokens** before sampling, so the model never picks something absurd.

```text
┌────────────────┬───────────────────────────┬───────────────────────┐
│ Setting        │ Rule                      │ Example               │
│                │                           │ (probabilities 0.50,  │
│                │                           │ 0.30, 0.15, 0.05)     │
╞════════════════╪═══════════════════════════╪═══════════════════════╡
│ Top-k = 2      │ Keep only the k most      │ Keep 0.50 and 0.30    │
│                │ likely tokens             │                       │
├────────────────┼───────────────────────────┼───────────────────────┤
│ Top-p = 0.9    │ Keep the smallest set     │ 0.50 + 0.30 + 0.15 =  │
│ ("nucleus      │ whose probabilities add   │ 0.95 ≥ 0.9 → keep     │
│ sampling")     │ up to ≥ p                 │ three                 │
└────────────────┴───────────────────────────┴───────────────────────┘
```

**Other sampling-related parameters you may meet:** `stop` / `stop_sequences` (end generation when a
string appears), `frequency_penalty` / `presence_penalty` / repetition penalty (discourage repeats), `seed`
(best-effort reproducibility on some providers).

✅ **Rule:** adjust **either** temperature **or** top-p, not both, and only when you have an eval showing it helps.

---

## 3.13 Maximum output tokens and stop reasons

🟢 **Essential** · `[Concept]` + `[Provider API]`

**`max_tokens`** (Anthropic), **`max_output_tokens`** (OpenAI Responses API), **`maxOutputTokens`**
(Gemini) set an **upper bound** on how many tokens the model may generate in one response.

- It's a **cap, not a target.** The model doesn't try to fill it.
- Hitting it **truncates** the answer mid-sentence (or mid-JSON!). Always check the stop reason.
- On reasoning models, internal "thinking" tokens usually **count toward** this cap and are billed as output.

**Stop reasons** — why generation ended (field names differ by provider):

```text
┌────────────────────────────────────────────────────────────────────┐
│ Meaning: Finished naturally                                        │
╞══════════════════════════╤═════════════════════════════════════════╡
│ Anthropic `stop_reason`  │ `end_turn`                              │
├──────────────────────────┼─────────────────────────────────────────┤
│ OpenAI Responses         │ `status: "completed"`                   │
├──────────────────────────┼─────────────────────────────────────────┤
│ What your code should do │ Use the output                          │
├──────────────────────────┴─────────────────────────────────────────┤
│ Meaning: Hit token cap                                             │
╞══════════════════════════╤═════════════════════════════════════════╡
│ Anthropic `stop_reason`  │ `max_tokens`                            │
├──────────────────────────┼─────────────────────────────────────────┤
│ OpenAI Responses         │ `status: "incomplete"`,                 │
│                          │ `incomplete_details.reason:             │
│                          │ "max_output_tokens"`                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ What your code should do │ Treat as truncated: retry with higher   │
│                          │ cap, continue, or show "response cut    │
│                          │ off"                                    │
├──────────────────────────┴─────────────────────────────────────────┤
│ Meaning: Hit a stop sequence                                       │
╞══════════════════════════╤═════════════════════════════════════════╡
│ Anthropic `stop_reason`  │ `stop_sequence`                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ OpenAI Responses         │ —                                       │
├──────────────────────────┼─────────────────────────────────────────┤
│ What your code should do │ Expected if you set one                 │
├──────────────────────────┴─────────────────────────────────────────┤
│ Meaning: Wants to call a tool                                      │
╞══════════════════════════╤═════════════════════════════════════════╡
│ Anthropic `stop_reason`  │ `tool_use`                              │
├──────────────────────────┼─────────────────────────────────────────┤
│ OpenAI Responses         │ output contains `function_call` items   │
├──────────────────────────┼─────────────────────────────────────────┤
│ What your code should do │ Run the tool loop (Part 9)              │
├──────────────────────────┴─────────────────────────────────────────┤
│ Meaning: Refused for safety reasons                                │
╞══════════════════════════╤═════════════════════════════════════════╡
│ Anthropic `stop_reason`  │ `refusal`                               │
├──────────────────────────┼─────────────────────────────────────────┤
│ OpenAI Responses         │ output contains a `refusal` content     │
│                          │ item                                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ What your code should do │ Show a safe message; don't retry        │
│                          │ blindly                                 │
└──────────────────────────┴─────────────────────────────────────────┘
```

⚠️ **Classic production bug:** parsing JSON from a response that was cut off by `max_tokens` → `JSON.parse` throws
in production for long inputs only. Check the stop reason first.

---

## 3.14 Reasoning ("thinking") models

🟢 **Essential** · `[Concept]` + `[Provider API]`

**What it is:** many current models can generate **internal reasoning** before the final answer —
working through the problem step by step. Providers call this "extended/adaptive thinking"
(Anthropic), "reasoning" (OpenAI), or "thinking" (Gemini).

**Why it exists:** because generation can't go back (3.2), giving the model room to work out
intermediate steps *before* committing to an answer improves accuracy on maths, coding, planning and
multi-step analysis.

```mermaid
flowchart LR
    P["Prompt"] --> T["Thinking tokens<br/>(often hidden or summarized)"] --> A["Final answer tokens"]
```

```text
┌────────────┬───────────────────────────────────────────────────────┐
│ Aspect     │ Detail                                                │
╞════════════╪═══════════════════════════════════════════════════════╡
│ Cost       │ Thinking tokens are billed (usually as output tokens) │
│            │ even if you don't see them                            │
├────────────┼───────────────────────────────────────────────────────┤
│ Latency    │ Higher — the model thinks before answering            │
├────────────┼───────────────────────────────────────────────────────┤
│ Control    │ Provider knobs like `effort` (`low` → `max`) or a     │
│            │ reasoning level; older APIs used a token budget       │
├────────────┼───────────────────────────────────────────────────────┤
│ Visibility │ Raw reasoning is usually hidden; some providers       │
│            │ return a summary                                      │
├────────────┼───────────────────────────────────────────────────────┤
│ Prompting  │ "Think step by step" matters less; the model already  │
│            │ does it. Clear goals and constraints matter more      │
└────────────┴───────────────────────────────────────────────────────┘
```

**When to use more reasoning:** complex analysis, coding, multi-step tool use, high-stakes decisions.
**When to use less:** classification, extraction, simple chat, latency-sensitive UI — use low effort or a smaller model.

**🎯 Senior insight:** reasoning depth is now a **per-route cost/latency/quality dial**. A senior design
uses low effort for the autocomplete endpoint and high effort for the "analyze this contract" job, and
measures both with evals.

---

## 3.15 Hallucinations

🟢 **Essential** · `[Concept]`

**What it is:** a **hallucination** is output that is fluent and confident but **false or unsupported**
— invented facts, fake citations, non-existent API methods, made-up policy details.

**Why it happens**

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Cause           │ Explanation                                      │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Plausibility    │ The model generates likely text; a plausible     │
│ objective       │ wrong answer can be likely                       │
├─────────────────┼──────────────────────────────────────────────────┤
│ Missing         │ The fact isn't in training data or the context;  │
│ knowledge       │ the model fills the gap                          │
├─────────────────┼──────────────────────────────────────────────────┤
│ Knowledge       │ The world changed after training                 │
│ cutoff          │                                                  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Pressure to     │ Training rewarded being helpful; "I don't know"  │
│ answer          │ is less common in data                           │
├─────────────────┼──────────────────────────────────────────────────┤
│ Ambiguous       │ The model guesses what you meant                 │
│ prompt          │                                                  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Long/noisy      │ Relevant facts are present but missed or mixed   │
│ context         │ up                                               │
└─────────────────┴──────────────────────────────────────────────────┘
```

**Examples you'll actually see in apps**

- Support bot invents a refund policy ("You can return items within 60 days") that doesn't exist.
- Code assistant suggests `fs.readJsonSync()` from Node's core `fs` module (it doesn't exist; it's from the third-party `fs-extra` package).
- RAG answer cites "Section 4.2" of a document that has no Section 4.2.

**Mitigation layers** (no single fix works — combine them)

```mermaid
flowchart TD
    A["Ground answers in supplied context (RAG, Part 8)"] --> B["Instruct: answer only from context; say 'I don't know' otherwise (Part 5)"]
    B --> C["Require citations and verify they exist (Part 8)"]
    C --> D["Structured outputs + validation (Part 4)"]
    D --> E["Tools for facts & calculations (Part 9)"]
    E --> F["Evaluate groundedness/faithfulness (Part 13)"]
    F --> G["UX: show sources, allow feedback, human review for high stakes"]
```

**🎯 Senior insight:** you can **reduce** hallucinations, not eliminate them. Design so that a
hallucination is *detectable* (citations, validation), *low-impact* (human approval for risky actions),
and *measurable* (evals and feedback).

---

## 3.16 Model limitations and knowledge limitations

🟢 **Essential** · `[Concept]`

```text
┌───────────────────┬─────────────────────┬──────────────────────────┐
│ Limitation        │ What it means in    │ Engineering response     │
│                   │ practice            │                          │
╞═══════════════════╪═════════════════════╪══════════════════════════╡
│ Knowledge cutoff  │ Doesn't know recent │ Provide current data via │
│                   │ events, new library │ RAG/tools; inject        │
│                   │ versions, today's   │ today's date in the      │
│                   │ prices              │ prompt if relevant       │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ No private data   │ Knows nothing about │ RAG, tools, database     │
│                   │ your users, orders, │ lookups                  │
│                   │ internal docs       │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Stateless         │ Forgets everything  │ Store and resend         │
│                   │ between calls       │ history; memory layer    │
│                   │                     │ (Part 12)                │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Context limit     │ Can't read          │ Chunking, retrieval,     │
│                   │ unlimited text      │ summarization            │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Non-deterministic │ Output varies       │ Validation, evals,       │
│                   │                     │ property-based           │
│                   │                     │ assertions               │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Weak at exact     │ Arithmetic,         │ Do it in code or via a   │
│ computation       │ counting, date      │ tool                     │
│                   │ maths can fail      │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Prompt-injectable │ Instructions inside │ Security design (Part    │
│                   │ data can hijack     │ 14)                      │
│                   │ behaviour           │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Sensitive to      │ Small prompt        │ Version prompts,         │
│ phrasing          │ changes can change  │ regression-test them     │
│                   │ results             │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Bias              │ Reflects biases in  │ Evaluate for fairness on │
│                   │ training data       │ your use case; human     │
│                   │                     │ oversight                │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Provider changes  │ Models get updated  │ Pin model versions where │
│                   │ or deprecated       │ possible; re-run evals   │
│                   │                     │ before switching         │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Latency and cost  │ Seconds and money   │ Streaming, caching,      │
│                   │ per call            │ model routing (Part 16)  │
└───────────────────┴─────────────────────┴──────────────────────────┘
```

**Knowledge cutoff vs "training data date":** providers publish a training-data cutoff for each model.
Models are often uncertain about their own cutoff, so never ask the model what date it is or what
version of a library is current — supply that information.

---

## 3.17 Open-source vs proprietary models

🟢 **Essential** · `[Concept]`

**Terminology note:** most "open-source" LLMs are more precisely **open-weight**: the trained weights
are downloadable, but training data and code may not be, and licences can restrict use (check each
model's licence). Examples: Meta Llama, Google Gemma, Mistral's open models, Qwen, DeepSeek.

```text
┌───────────────┬─────────────────────────┬──────────────────────────┐
│ Dimension     │ Proprietary (Claude,    │ Open-weight (Llama,      │
│               │ GPT, Gemini)            │ Gemma, Qwen, Mistral,    │
│               │                         │ DeepSeek)                │
╞═══════════════╪═════════════════════════╪══════════════════════════╡
│ Access        │ API only                │ Download & self-host, or │
│               │                         │ use a hosted API         │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Capability    │ Usually strongest at    │ Very capable, typically  │
│               │ the frontier            │ somewhat behind the      │
│               │                         │ frontier; excellent for  │
│               │                         │ many tasks               │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Setup         │ Minutes                 │ Hosted API: minutes.     │
│               │                         │ Self-hosted: GPUs,       │
│               │                         │ serving stack, scaling,  │
│               │                         │ ops                      │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Cost model    │ Pay per token           │ Pay for infrastructure   │
│               │                         │ (or per token if hosted  │
│               │                         │ by a third party)        │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Data privacy  │ Data goes to provider   │ Data can stay entirely   │
│               │ (governed by contract,  │ in your infrastructure   │
│               │ retention settings,     │                          │
│               │ regions)                │                          │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Customization │ Prompting, some         │ Full control: fine-tune, │
│               │ fine-tuning             │ quantize, modify         │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Vendor        │ Higher                  │ Lower                    │
│ lock-in       │                         │                          │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Ops burden    │ None                    │ High for self-hosting    │
├───────────────┼─────────────────────────┼──────────────────────────┤
│ Updates       │ Provider                │ You choose when to       │
│               │ updates/deprecates      │ change                   │
│               │ models                  │                          │
└───────────────┴─────────────────────────┴──────────────────────────┘
```

**Decision guide**

```mermaid
flowchart TD
    A["New GenAI feature"] --> B{"Data must never leave<br/>your infrastructure?"}
    B -- Yes --> C["Self-hosted open-weight model<br/>(or provider via private cloud deployment)"]
    B -- No --> D{"Need the strongest reasoning,<br/>coding or tool use?"}
    D -- Yes --> E["Proprietary frontier model"]
    D -- No --> F{"Very high volume of a<br/>simple, narrow task?"}
    F -- Yes --> G["Small proprietary model or<br/>open model (hosted or self-hosted)"]
    F -- No --> E
```

**How to read it:** privacy and data-residency requirements come first; then capability needs; then
volume and cost. Note that proprietary models are also available through cloud platforms (e.g. Claude
via Amazon Bedrock and Google Vertex AI, OpenAI models via Azure), which often satisfies enterprise data
requirements without self-hosting.

**🎯 Senior insight:** design the backend with a **provider abstraction** (Part 4.21) so the model is a
configuration choice, then let **evals and cost data** decide per feature. Many production systems mix
models: a frontier model for hard tasks and a small, cheap model for routing, classification or summaries.

---

## 3.18 The complete request-to-response flow

🟢 **Essential** · `[App engineering]` + `[Concept]`

What really happens when a user sends "Why was my order delayed?" in your React app:

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant FE as React app
    participant BE as Express API
    participant DB as MongoDB
    participant R as Retrieval (vector DB)
    participant P as LLM provider API
    participant M as Model (GPUs)

    U->>FE: Types message, presses Send
    FE->>FE: Append user message to UI state, show typing indicator
    FE->>BE: POST /api/chat (JWT, conversationId, message)
    BE->>BE: Authenticate, rate-limit, validate input
    BE->>DB: Load recent conversation history
    BE->>R: Retrieve relevant docs (shipping policy) — RAG
    BE->>BE: Build prompt: system + history + context + new message
    BE->>P: HTTPS POST (API key, model, messages, max_tokens, stream: true)
    P->>P: Auth, rate limits, safety checks
    P->>M: Tokenize input
    M->>M: Prefill: process all input tokens (builds KV cache)
    loop For each output token (decode)
        M->>M: Predict next-token probabilities, sample one
        M-->>P: token
        P-->>BE: Stream event (text delta)
        BE-->>FE: SSE event (text delta)
        FE-->>U: Render text incrementally
    end
    M-->>P: Stop (end_turn / max_tokens)
    P-->>BE: Final event: stop reason + usage (input/output tokens)
    BE->>BE: Validate output, compute cost
    BE->>DB: Save user + assistant messages, token usage
    BE-->>FE: SSE "done" event
    FE->>FE: Hide typing indicator, enable feedback buttons
```

**Step-by-step explanation**

1–3. **Frontend:** optimistic UI update, then an authenticated request to *your* backend (never directly to the provider).
4. **Backend guards:** authentication, authorization, rate limiting and input validation — exactly as for any API.
5. **History:** the model is stateless, so the backend loads previous turns (trimmed to fit the context window).
6. **Retrieval:** fetch relevant company knowledge so the answer is grounded (Part 8).
7. **Prompt construction:** system prompt (your rules) + history + retrieved context + new user message.
8. **Provider call:** HTTPS with the secret API key from environment variables; streaming enabled.
9. **Provider side:** authenticates, applies rate limits and safety systems.
10–11. **Tokenize and prefill:** the whole prompt is processed in parallel → determines time to first token.
12–17. **Decode loop:** one token at a time; each token streams back through provider → backend → browser.
18–19. **Completion:** a stop reason and token usage arrive at the end.
20–21. **Post-processing:** validate (e.g. check citations, JSON), compute cost, persist messages and usage.
22–23. **Finish:** tell the frontend the stream is complete; enable feedback (👍/👎) for evaluation data.

**Where things go wrong (and which Part fixes it)**

```text
┌────────────────────────────────────────────────────────────────────┐
│ Step: 4                                                            │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ Abuse, cost explosion from unlimited requests            │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 6, 14                                                    │
├─────────┴──────────────────────────────────────────────────────────┤
│ Step: 5                                                            │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ Context overflow from long history                       │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 6, 12                                                    │
├─────────┴──────────────────────────────────────────────────────────┤
│ Step: 6                                                            │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ Irrelevant retrieval → wrong answer                      │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 8, 13                                                    │
├─────────┴──────────────────────────────────────────────────────────┤
│ Step: 7                                                            │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ Prompt injection via user message or documents           │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 5, 14                                                    │
├─────────┴──────────────────────────────────────────────────────────┤
│ Step: 8                                                            │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ 429 rate limit, 5xx, timeout                             │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 4, 15                                                    │
├─────────┴──────────────────────────────────────────────────────────┤
│ Step: 12–17                                                        │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ Client disconnects mid-stream; wasted tokens             │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 6                                                        │
├─────────┴──────────────────────────────────────────────────────────┤
│ Step: 18                                                           │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ Truncated output (`max_tokens`)                          │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 3.13, 4                                                  │
├─────────┴──────────────────────────────────────────────────────────┤
│ Step: 20                                                           │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ Hallucination not detected                               │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 8, 13                                                    │
├─────────┴──────────────────────────────────────────────────────────┤
│ Step: All                                                          │
╞═════════╤══════════════════════════════════════════════════════════╡
│ Failure │ No visibility into cost/latency/quality                  │
├─────────┼──────────────────────────────────────────────────────────┤
│ Part    │ 16, 17                                                   │
└─────────┴──────────────────────────────────────────────────────────┘
```

---

## Common mistakes

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ (!) Mistake                 │ Instead                              │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Assuming the model          │ Resend history; manage it            │
│ remembers previous requests │ deliberately                         │
├─────────────────────────────┼──────────────────────────────────────┤
│ Stuffing the full context   │ Include only relevant context;       │
│ window "because it fits"    │ measure quality, cost and latency    │
├─────────────────────────────┼──────────────────────────────────────┤
│ Counting tokens as          │ Use provider token counting /        │
│ `text.length / 4` for       │ `usage` fields                       │
│ billing                     │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Using temperature 0 as a    │ Structured outputs + validation +    │
│ reliability strategy        │ evals                                │
├─────────────────────────────┼──────────────────────────────────────┤
│ Ignoring the stop reason    │ Handle `max_tokens`, `refusal`,      │
│                             │ `tool_use` explicitly                │
├─────────────────────────────┼──────────────────────────────────────┤
│ Asking the LLM for exact    │ Compute in code or provide a tool    │
│ arithmetic or dates         │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Fine-tuning to teach facts  │ Use RAG for knowledge; fine-tune     │
│                             │ only for behaviour/format at scale   │
├─────────────────────────────┼──────────────────────────────────────┤
│ Choosing a model by         │ Evaluate on your own task, cost and  │
│ leaderboard rank            │ latency                              │
├─────────────────────────────┼──────────────────────────────────────┤
│ Sending `temperature` to    │ Check per-model support; some reject │
│ every model                 │ it                                   │
└─────────────────────────────┴──────────────────────────────────────┘
```

---

## Summary

- An LLM is a function from tokens to **next-token probabilities**; text is generated in an **autoregressive loop**.
- **Tokenization** is model-specific; tokens drive cost, limits and latency.
- The **context window** holds input + output; everything the model knows for a request must be in it.
- **Transformers** use **attention** (built on dot products) so each token can use information from all others.
- Models are **pretrained** (next-token prediction) then **post-trained** (instructions, preferences, reasoning, tools).
- **Inference** = prefill (TTFT) + decode (tokens/sec).
- **Temperature/top-p** shape randomness but are model-dependent and are not reliability tools.
- **Reasoning models** think before answering; tune effort per route.
- **Hallucinations** can be reduced and detected, not eliminated.
- Choose **open vs proprietary** by privacy, capability, volume, cost and ops capacity — and keep providers swappable.

---

## Revision checklist

- [ ] I can explain why output tokens cost more and are slower than input tokens.
- [ ] I can draw the autoregressive generation loop.
- [ ] I can explain why "count the letters in a word" is hard for an LLM.
- [ ] I can list what consumes the context window in a chat request.
- [ ] I can explain attention with the trophy/suitcase example.
- [ ] I can describe pretraining vs post-training vs fine-tuning, and when fine-tuning is justified.
- [ ] I can explain TTFT vs tokens/sec and estimate total latency.
- [ ] I can explain temperature and why temperature 0 doesn't guarantee correctness.
- [ ] I know what to do for each stop reason.
- [ ] I can list five causes of hallucination and five mitigations.
- [ ] I can walk through the full request-to-response sequence diagram from memory.

---

## Related files

- Previous: [02-AI-and-ML-Foundations.md](02-AI-and-ML-Foundations.md)
- Next: [04-LLM-API-Integration.md](04-LLM-API-Integration.md)
- Prompting deeply: [05-Prompt-Engineering.md](05-Prompt-Engineering.md)
- RAG to fight hallucinations: [08-RAG.md](08-RAG.md)

**Sources**

- Vaswani et al., *Attention Is All You Need* (2017) — https://arxiv.org/abs/1706.03762
- Ouyang et al., *Training language models to follow instructions with human feedback* (InstructGPT, 2022) — https://arxiv.org/abs/2203.02155
- Liu et al., *Lost in the Middle: How Language Models Use Long Contexts* (2023) — https://arxiv.org/abs/2307.03172
- Holtzman et al., *The Curious Case of Neural Text Degeneration* (nucleus/top-p sampling, 2019) — https://arxiv.org/abs/1904.09751
- Anthropic docs: extended/adaptive thinking, stop reasons, token counting — https://platform.claude.com/docs
- OpenAI docs: reasoning models, Responses API — https://platform.openai.com/docs
- Google Gemini docs: generation config, token counting — https://ai.google.dev/gemini-api/docs
