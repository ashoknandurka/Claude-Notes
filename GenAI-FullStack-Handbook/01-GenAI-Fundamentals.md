# Part 1 — GenAI Fundamentals

> **Goal of this Part:** build a correct mental model of what AI, ML, deep learning, generative AI and
> LLMs are, how they relate, and where they fit in the web applications you already build.
> No maths, no code complexity yet — just the vocabulary and the big picture that every later Part depends on.
>
> **Prerequisites:** none. **Next:** [02-AI-and-ML-Foundations.md](02-AI-and-ML-Foundations.md)

---

## Table of contents

- [1.1 What is Artificial Intelligence?](#11-what-is-artificial-intelligence)
- [1.2 What is Machine Learning?](#12-what-is-machine-learning)
- [1.3 What is Deep Learning?](#13-what-is-deep-learning)
- [1.4 What is Generative AI?](#14-what-is-generative-ai)
- [1.5 How AI, ML, DL and GenAI relate](#15-how-ai-ml-dl-and-genai-relate)
- [1.6 What is an LLM?](#16-what-is-an-llm)
- [1.7 What is a pretrained model?](#17-what-is-a-pretrained-model)
- [1.8 Training vs inference](#18-training-vs-inference)
- [1.9 What is a token?](#19-what-is-a-token)
- [1.10 What is a prompt?](#110-what-is-a-prompt)
- [1.11 What is a model API?](#111-what-is-a-model-api)
- [1.12 Traditional software vs AI-powered software](#112-traditional-software-vs-ai-powered-software)
- [1.13 AI vs AGI](#113-ai-vs-agi)
- [1.14 AI Engineer vs ML Engineer vs Full Stack GenAI Engineer](#114-ai-engineer-vs-ml-engineer-vs-full-stack-genai-engineer)
- [1.15 Where GenAI fits in a modern web application](#115-where-genai-fits-in-a-modern-web-application)
- [Common mistakes](#common-mistakes)
- [Summary](#summary)
- [Revision checklist](#revision-checklist)
- [Related files](#related-files)

---

## 1.1 What is Artificial Intelligence?

🟢 **Essential** · `[Concept]`

**In simple English:** Artificial Intelligence (AI) is the broad goal of making computers do tasks
that normally need human intelligence: understanding language, recognising images, making decisions,
translating, planning, writing.

**Why it exists:** many valuable problems cannot be solved with explicit `if/else` rules because the
rules are too many, too fuzzy, or unknown. Nobody can write the complete rule set for "is this email
spam?" or "what does this customer actually want?".

**How it works (at the broadest level):** AI is an *umbrella term*, not a single technique. Over the
decades it has included:

```text
┌─────────────┬────────────────────────────┬─────────────────────────┐
│ Era         │ Approach                   │ Example                 │
╞═════════════╪════════════════════════════╪═════════════════════════╡
│ 1950s–1980s │ Rule-based / symbolic AI — │ Chess programs, "expert │
│             │ humans write logic rules   │ systems" for medical    │
│             │                            │ diagnosis               │
├─────────────┼────────────────────────────┼─────────────────────────┤
│ 1990s–2010s │ Machine learning — the     │ Spam filters,           │
│             │ computer learns rules from │ recommendation engines  │
│             │ data                       │                         │
├─────────────┼────────────────────────────┼─────────────────────────┤
│ 2012–today  │ Deep learning — large      │ Face recognition,       │
│             │ neural networks learn from │ speech recognition      │
│             │ huge data                  │                         │
├─────────────┼────────────────────────────┼─────────────────────────┤
│ 2020s       │ Generative AI — deep       │ ChatGPT, Claude,        │
│             │ learning models that       │ Gemini, image           │
│             │ create new content         │ generators              │
└─────────────┴────────────────────────────┴─────────────────────────┘
```

**Terminology**

- **Artificial Intelligence (AI):** the field and goal — machines performing "intelligent" tasks.
- **Rule-based system:** behaviour fully written by programmers as explicit rules.
- **Model:** a program whose behaviour was *learned from data* rather than hand-written. (More in 1.2.)

**🧩 Full Stack analogy:** "AI" is like the word "web development". It covers many very different
technologies (static HTML, PHP, React SPAs, serverless). Saying "we use AI" tells you as little as
saying "we do web development".

**Beginner example:** a thermostat with the rule `if temperature < 20 then heat()` is technically a
(very simple) rule-based AI. A thermostat that *learns* your schedule from a month of behaviour is ML.

**Full Stack example:** an e-commerce site's fraud check.

- *Rule-based:* `if (order.amount > 1000 && user.accountAgeDays < 2) flag()`. Easy to read, but
  fraudsters learn the rules and avoid them.
- *ML-based:* a model trained on 1 million past orders (labelled "fraud" or "not fraud") outputs a fraud
  probability for each new order. It discovers patterns no human wrote down.

**🎯 Senior insight:** in product conversations, always ask "which kind of AI?" A rule engine, a
classifier, and an LLM have completely different costs, failure modes, latency and testing strategies.

---

## 1.2 What is Machine Learning?

🟢 **Essential** · `[Concept]`

**In simple English:** Machine Learning (ML) is a way of building software where, instead of writing
the rules yourself, you give the computer **examples** and it **learns the rules** (a "model") from them.

**Why it exists / what problem it solves:** it replaces hand-written logic in problems where examples
are easy to collect but rules are hard to write.

**How it works:**

```mermaid
flowchart LR
    D["Data<br/>(examples)"] --> T["Training<br/>(learning algorithm)"]
    T --> M["Model<br/>(learned rules)"]
    I["New input"] --> M
    M --> O["Prediction"]
```

1. **Data:** collect many examples, e.g. 100,000 emails each labelled `spam` or `not spam`.
2. **Training:** an algorithm adjusts the internal numbers of a model until its guesses on those
   examples are mostly right.
3. **Model:** the result — a file of learned numbers plus the code that uses them.
4. **Prediction (inference):** give the model a new email; it outputs `spam` with 97% confidence.

**Terminology**

- **Training data:** the examples the model learns from.
- **Label:** the correct answer attached to a training example (`spam`).
- **Feature:** an input signal the model uses (number of links, sender domain…).
- **Model:** learned parameters + the function that uses them to make predictions.
- **Prediction / inference:** using a trained model on new input.

**🧩 Full Stack analogy:**

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Traditional code              │ Machine learning                   │
╞═══════════════════════════════╪════════════════════════════════════╡
│ You write `function           │ You provide 100k labelled emails;  │
│ isSpam(email) { ...rules...   │ training produces `isSpam`         │
│ }`                            │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Logic lives in source code    │ Logic lives in learned numbers     │
│                               │ (weights)                          │
├───────────────────────────────┼────────────────────────────────────┤
│ Wrong output → fix the code   │ Wrong output → fix/add data,       │
│                               │ retrain                            │
├───────────────────────────────┼────────────────────────────────────┤
│ Deterministic                 │ Probabilistic (returns confidence) │
└───────────────────────────────┴────────────────────────────────────┘
```

**Beginner example:** predicting house prices. Give the model 10,000 past sales (size, location,
bedrooms → price). It learns how each factor affects price and can estimate a new house.

**Full Stack example:** "Customers who bought this also bought…" on a product page. A recommendation
model learns from purchase history; your Express API calls it and React renders the results.

**Limitations and trade-offs**

- Needs lots of good-quality data. Garbage in → garbage out.
- Learns *correlations*, not understanding — it can be confidently wrong on unusual inputs.
- Hard to explain *why* it made a decision.

**When NOT to use ML:** when the rules are known, few, and must be exact (tax calculations, access
control, payment logic). Use normal code.

---

## 1.3 What is Deep Learning?

🟡 **Good to know** · `[Concept]`

**In simple English:** Deep Learning (DL) is a type of machine learning that uses **neural networks**
with many layers ("deep" = many layers). It is what made modern image recognition, speech recognition
and LLMs possible.

**Why it exists:** classic ML needed humans to hand-design *features* ("count the links in the email").
That works for simple data, but nobody can hand-design features for raw pixels or raw language.
Deep learning **learns the features itself**, layer by layer.

**How it works (intuition only — details in Part 2):**

```mermaid
flowchart LR
    P["Raw input<br/>(pixels / words)"] --> L1["Layer 1<br/>simple patterns<br/>(edges, letter groups)"]
    L1 --> L2["Layer 2<br/>combinations<br/>(shapes, words)"]
    L2 --> L3["Layer N<br/>abstract concepts<br/>(faces, meaning)"]
    L3 --> O["Output"]
```

Each layer transforms its input into a slightly more abstract representation. Early layers detect simple
patterns; later layers combine them into concepts.

**Terminology**

- **Neural network:** a function made of many layers of simple numeric operations whose parameters are learned.
- **Layer:** one stage of transformation inside the network.
- **Deep:** many layers (modern LLMs have dozens to over a hundred).
- **GPU:** graphics hardware that is very fast at the matrix maths neural networks need.

**🧩 Full Stack analogy:** a middleware pipeline in Express. Each middleware transforms the request a
little (parse body → authenticate → validate → enrich). A neural network is a pipeline of hundreds of
"middleware" layers — except nobody writes them; training discovers what each one should do.

**Why it matters to you:** you will never build a neural network in this handbook, but knowing LLMs
are deep neural networks explains why they need GPUs, why they are expensive to run, why they are
probabilistic, and why they are hard to debug internally.

---

## 1.4 What is Generative AI?

🟢 **Essential** · `[Concept]`

**In simple English:** Generative AI (GenAI) is AI that **creates new content** — text, code, images,
audio, video — instead of only classifying or predicting a number.

**Why it exists / what problem it solves:** older ML answered narrow questions ("spam or not?",
"price?"). Generative models can handle open-ended tasks: "write a reply to this customer", "summarize
this contract", "generate SQL for this question", "explain this stack trace".

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Discriminative / predictive   │ Generative AI                      │
│ AI                            │                                    │
╞═══════════════════════════════╪════════════════════════════════════╡
│ Chooses from fixed answers or │ Produces new content               │
│ predicts a value              │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ "Is this review positive or   │ "Write a polite reply to this      │
│ negative?" → `positive`       │ review" → a paragraph              │
├───────────────────────────────┼────────────────────────────────────┤
│ One model per task, usually   │ One general model handles          │
│ trained by you                │ thousands of tasks via             │
│                               │ instructions                       │
├───────────────────────────────┼────────────────────────────────────┤
│ Output easy to test (`===     │ Output varies; testing needs new   │
│ 'positive'`)                  │ techniques (Part 13)               │
└───────────────────────────────┴────────────────────────────────────┘
```

**How it works (preview):** generative text models produce output **one small piece at a time**, each
time predicting the most plausible next piece given everything so far. Part 3 explains this in depth.

**Beginner example:** you type "Write a haiku about TypeScript" and get a new haiku that never existed before.

**Full Stack example:** a support ticket system where, when an agent opens a ticket, the backend sends
the ticket text to an LLM and shows a *suggested reply draft* in the React UI. The human edits and sends.

**🎯 Senior insight:** the key shift is from **one model per task** to **one general model, many tasks
via instructions**. This is why GenAI moved from data science teams into product engineering teams:
you no longer need to train a model — you need to *integrate* one well.

---

## 1.5 How AI, ML, DL and GenAI relate

🟢 **Essential** · `[Concept]`

```mermaid
flowchart TB
    subgraph AI["Artificial Intelligence — any technique for 'intelligent' behaviour"]
        RB["Rule-based systems"]
        subgraph ML["Machine Learning — learns from data"]
            CML["Classic ML<br/>(decision trees, regression)"]
            subgraph DL["Deep Learning — many-layer neural networks"]
                CV["Image classifiers,<br/>speech recognition"]
                subgraph GenAI["Generative AI — creates new content"]
                    LLM["LLMs (text, code)"]
                    IMG["Image / audio / video generators"]
                end
            end
        end
    end
```

**How to read it:** each box is a subset of the box around it.

- All **ML** is AI, but not all AI is ML (rule-based systems are AI but don't learn).
- All **deep learning** is ML, but classic ML (e.g. a decision tree) is not deep learning.
- Most modern **GenAI** is deep learning, and **LLMs** are the text/code-generating part of GenAI.

**One-sentence summary to remember:** *LLMs are a kind of generative AI, built with deep learning,
which is a kind of machine learning, which is one approach to artificial intelligence.*

---

## 1.6 What is an LLM?

🟢 **Essential** · `[Concept]`

**In simple English:** a **Large Language Model (LLM)** is a very large neural network trained on a
huge amount of text so that, given some text, it can **predict what text should come next**. That
single skill, at massive scale, turns out to enable writing, summarizing, translating, coding,
reasoning and answering questions.

**Breaking down the name**

```text
┌──────────┬─────────────────────────────────────────────────────────┐
│ Word     │ Meaning                                                 │
╞══════════╪═════════════════════════════════════════════════════════╡
│ Large    │ Billions to trillions of learned numbers (parameters),  │
│          │ trained on trillions of words                           │
├──────────┼─────────────────────────────────────────────────────────┤
│ Language │ Works with text (and, in modern models, also images,    │
│          │ audio, PDFs)                                            │
├──────────┼─────────────────────────────────────────────────────────┤
│ Model    │ A learned function: text in → text out                  │
└──────────┴─────────────────────────────────────────────────────────┘
```

**Why it exists:** a model trained to continue text well must implicitly learn grammar, facts, styles,
code syntax, and patterns of reasoning, because all of these help predict the next word. One model then
becomes useful for nearly any language task.

**How it works (one-paragraph preview of Part 3):** text is split into **tokens** (≈ word pieces). The
model reads all tokens so far and outputs a probability for every possible next token. One token is
chosen, appended, and the process repeats until the answer is complete. That's why responses appear
word-by-word when streamed.

```mermaid
sequenceDiagram
    participant U as Your input
    participant M as LLM
    U->>M: "The capital of France is"
    M-->>U: " Paris" (most probable next token)
    U->>M: "The capital of France is Paris"
    M-->>U: "." 
    Note over M: Repeats until a stop condition
```

**Examples of LLM families (November 2026):** Anthropic **Claude**, OpenAI **GPT**, Google **Gemini**,
Meta **Llama**, Mistral, Qwen, DeepSeek, Google **Gemma**. Specific versions change every few months — see Part 4.

**🧩 Full Stack analogy:** an LLM is like an extremely well-read autocomplete — your IDE's IntelliSense,
except trained on a large slice of the public internet and books, and able to "autocomplete" an entire
answer, function, or document.

**Beginner example:** input `"Translate to French: Good morning"` → output `"Bonjour"`.

**Full Stack example:** an Express endpoint `POST /api/tickets/:id/summary` loads a long ticket thread
from MongoDB, sends it to an LLM with the instruction "summarize in 3 bullet points", and returns the
summary to the React dashboard.

**Limitations (details in Part 3):**

- **Hallucination:** can produce fluent but false statements.
- **Knowledge cutoff:** doesn't know events after its training data was collected.
- **No access to your data** unless you put it in the request (→ RAG, Part 8).
- **Stateless:** remembers nothing between API calls unless you resend the history (→ Part 4, 6).

**🎯 Senior insight:** an LLM is a *probabilistic text function*, not a database and not a reasoning
engine with guarantees. Every production design decision — validation, retrieval, evaluation,
guardrails — follows from taking that seriously.

---

## 1.7 What is a pretrained model?

🟢 **Essential** · `[Concept]`

**In simple English:** a **pretrained model** is a model that someone else has already trained (at
enormous cost) and released for others to use — either through an API or as downloadable files.

**Why it exists:** training a frontier LLM costs tens to hundreds of millions of dollars in compute,
data and expertise. Almost no company should do that. Instead, you *reuse* a pretrained model.

**How it works in practice**

```text
┌───────────────────┬──────────────────────────────┬────────────────┐
│ How you access it │ Example                      │ You manage     │
╞═══════════════════╪══════════════════════════════╪════════════════╡
│ Hosted API        │ Claude, GPT or Gemini over   │ Only API calls │
│ (closed model)    │ HTTPS                        │                │
├───────────────────┼──────────────────────────────┼────────────────┤
│ Hosted API (open  │ Llama or Qwen via a cloud    │ Only API calls │
│ model)            │ provider or OpenRouter       │                │
├───────────────────┼──────────────────────────────┼────────────────┤
│ Self-hosted       │ Llama, Gemma or Qwen from    │ GPUs, scaling, │
│ (open-weight)     │ Hugging Face, run with       │ updates        │
│                   │ Ollama or vLLM               │                │
└───────────────────┴──────────────────────────────┴────────────────┘
```

**Terminology**

- **Pretraining:** the initial, expensive training on huge general data (Part 3).
- **Foundation model:** a large pretrained model meant to be adapted to many tasks.
- **Open-weight model:** the trained parameters are downloadable (you can run it yourself).
- **Closed / proprietary model:** only accessible through the vendor's API.
- **Fine-tuning:** extra training of a pretrained model on your data for a narrow purpose (🔵 Part 3, 8).

**🧩 Full Stack analogy:** using a pretrained model is like using **Stripe** instead of building a
payments network, or **Auth0/Cognito** instead of writing your own identity provider. You integrate a
very hard-to-build capability through an API and focus on your product.

**🎯 Senior insight:** the first architectural question is almost never "how do we train a model?" It is
"which pretrained model, accessed how, with what data passed in at request time?"

---

## 1.8 Training vs inference

🟢 **Essential** · `[Concept]`

**In simple English**

- **Training** = the model *learning* (adjusting its internal numbers from data). Done once (or
  occasionally), very expensive, by the model provider.
- **Inference** = the model *being used* to produce an output for a new input. Happens on every API
  call you make. This is what you pay for per request.

```text
┌───────────────┬───────────────────────────┬───────────────────────────┐
│ Aspect        │ Training (learning)       │ Inference (using)         │
╞═══════════════╪═══════════════════════════╪═══════════════════════════╡
│ What happens  │ Model learns from data    │ Model answers a new input │
├───────────────┼───────────────────────────┼───────────────────────────┤
│ Who does it   │ Model provider or ML team │ Your application, via API │
├───────────────┼───────────────────────────┼───────────────────────────┤
│ How often     │ Every few months          │ Millions of times a day   │
├───────────────┼───────────────────────────┼───────────────────────────┤
│ Time per run  │ Weeks to months           │ Milliseconds to minutes   │
├───────────────┼───────────────────────────┼───────────────────────────┤
│ Cost          │ Huge, paid upfront        │ Small per call, adds up   │
├───────────────┼───────────────────────────┼───────────────────────────┤
│ Model weights │ Updated (model changes)   │ Read-only (never changes) │
├───────────────┼───────────────────────────┼───────────────────────────┤
│ Your concern? │ Rarely                    │ Always: latency, cost,    │
│               │                           │ reliability               │
└───────────────┴───────────────────────────┴───────────────────────────┘
```

**🧩 Full Stack analogy:** training is like **compiling and building** a huge application; inference is
like **running** it to serve requests. You deploy the build once and run it constantly. Running it does
not change the source code.

**Important consequence:** when your user tells the chatbot "remember my name is Ashok", the model's
weights do **not** change. Nothing is learned. If the next request doesn't include that sentence, the
model doesn't know it. "Memory" in AI apps is always something *your application* stores and re-sends
(Parts 6 and 12).

---

## 1.9 What is a token?

🟢 **Essential** · `[Concept]`

**In simple English:** a **token** is the unit of text an LLM reads and writes. It is usually a word or
a piece of a word. Models don't see characters or words directly — they see a sequence of tokens.

**Why it exists:** models need a fixed vocabulary of building blocks. Whole words would need millions
of entries and couldn't handle new words; single characters make sequences very long. Sub-word tokens
are the compromise (details of how this is done in Part 3).

**Example (illustrative — exact splits differ per model):**

```
"Unbelievable TypeScript errors!"
→ ["Un", "believ", "able", " Type", "Script", " errors", "!"]   ≈ 7 tokens
```

**Rules of thumb for English text** (they vary by model and language, so measure before relying on them):

- 1 token ≈ 4 characters ≈ ¾ of a word.
- 1,000 tokens ≈ 750 words ≈ 1.5 pages.
- Code, JSON, non-English text and unusual words usually use **more** tokens per character.

**Why you care (a lot):**

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Thing measured   │ Why it matters                                  │
│ in tokens        │                                                 │
╞══════════════════╪═════════════════════════════════════════════════╡
│ Pricing          │ Providers charge per million input tokens and   │
│                  │ per million output tokens                       │
├──────────────────┼─────────────────────────────────────────────────┤
│ Context window   │ The maximum tokens (input + output) one request │
│                  │ can hold                                        │
├──────────────────┼─────────────────────────────────────────────────┤
│ Max output       │ Limits how long a single response can be        │
├──────────────────┼─────────────────────────────────────────────────┤
│ Latency          │ Output is generated token by token; more output │
│                  │ = slower response                               │
├──────────────────┼─────────────────────────────────────────────────┤
│ Rate limits      │ Often expressed as tokens per minute            │
└──────────────────┴─────────────────────────────────────────────────┘
```

**🧩 Full Stack analogy:** tokens are like **bytes for bandwidth billing** on a CDN. Every token in and
out costs money and time, and there's a maximum "payload size" per request.

**Full Stack example:** a user pastes a 40-page PDF (~25,000 tokens) and asks a question. Every follow-up
question that resends the PDF pays for those 25,000 input tokens again. That single fact drives design
decisions like retrieval (Part 8) and prompt caching (Part 16).

---

## 1.10 What is a prompt?

🟢 **Essential** · `[Concept]`

**In simple English:** a **prompt** is the input you send to an LLM: instructions, context, examples and
the user's question. The model's output is its continuation of that prompt.

**Why it matters:** since the model's weights are fixed, the prompt is your **main control surface**.
Changing the prompt changes behaviour without any retraining.

**Structure of a modern prompt (chat format):**

```mermaid
flowchart TB
    S["System prompt<br/>(rules, role, format — written by YOU, the developer)"]
    H["Conversation history<br/>(previous user + assistant messages)"]
    C["Context<br/>(retrieved documents, user data)"]
    Q["Latest user message"]
    S --> P["Full prompt sent to the model"]
    H --> P
    C --> P
    Q --> P
    P --> R["Model response"]
```

**Terminology**

- **System prompt:** developer-written instructions that set behaviour for the whole conversation.
- **User message:** what the end user typed.
- **Assistant message:** the model's previous replies.
- **Prompt engineering:** designing prompts that produce reliable results (Part 5).
- **Context:** all information included in the request.

**Beginner example — weak vs better**

```text
Weak:   "Summarize this."
Better: "Summarize the support ticket below in exactly 3 bullet points for a support manager.
         Mention the customer's main problem, what has been tried, and what they want next.
         Ticket: <ticket>...</ticket>"
```

The better prompt states the **audience, format, length, content and the input boundaries**.

**🧩 Full Stack analogy:** a prompt is like the **request body + headers** of an API call to a very
flexible service whose "API contract" is written in English. A vague contract gives unpredictable responses.

**🎯 Senior insight:** in production, prompts are **code**. They are versioned, reviewed, tested against
datasets, and deployed. The user's text is only a small, untrusted part of the final prompt (Part 14).

---

## 1.11 What is a model API?

🟢 **Essential** · `[Provider API]` + `[App engineering]`

**In simple English:** a **model API** is an HTTPS endpoint run by a model provider. You send a JSON
request containing your prompt and settings; it runs inference and returns the generated output plus
usage information.

**How it works:**

```mermaid
sequenceDiagram
    participant FE as React frontend
    participant BE as Express backend
    participant API as Model API (e.g. Anthropic / OpenAI / Gemini)
    FE->>BE: POST /api/chat { message }
    BE->>BE: auth, validate, build prompt
    BE->>API: HTTPS + API key: { model, system, messages, max_tokens }
    API->>API: inference on GPUs
    API-->>BE: { content, usage: {input_tokens, output_tokens}, stop_reason }
    BE-->>FE: { reply }
```

**Key point:** the browser never calls the model API directly. The **API key is a secret** that lives on
your backend, exactly like a database password or a Stripe secret key.

**A minimal example** (▶ Runnable with Node.js 20+, `npm i @anthropic-ai/sdk`, and `ANTHROPIC_API_KEY`
and `LLM_MODEL` set in your environment; full setup in Part 4):

```ts
// hello-llm.ts
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment

const response = await client.messages.create({
  model: process.env.LLM_MODEL ?? "claude-opus-5-5", // model names change; keep them in config
  max_tokens: 1024, // upper bound on output (on reasoning models this includes hidden "thinking" tokens)
  messages: [{ role: "user", content: "Explain what a token is in one sentence." }],
});

for (const block of response.content) {
  if (block.type === "text") console.log(block.text);
}
console.log(response.usage); // { input_tokens: ..., output_tokens: ..., ... }
```

**Line by line**

1. Import the official Anthropic SDK (a typed wrapper around HTTPS calls).
2. `new Anthropic()` reads the key from `process.env.ANTHROPIC_API_KEY` — never hardcode it.
3. `messages.create` sends one inference request: which model, the maximum output length, and the conversation.
4. The response `content` is an array of blocks (text, tool calls, etc.); we print only text blocks.
5. `usage` tells you how many tokens you were billed for.

**Expected output (will vary every run):**

```text
A token is a small chunk of text, often a word or part of a word, that a language model reads and generates.
{ input_tokens: 16, output_tokens: 24, ... }
```

**🧩 Full Stack analogy:** it's like calling any third-party REST service (Twilio, Stripe, SendGrid) —
except the response is non-deterministic, can be slow (seconds), is billed per token, and can be
"wrong" while returning HTTP 200.

---

## 1.12 Traditional software vs AI-powered software

🟢 **Essential** · `[Concept]` + `[App engineering]`

This is the most important section of Part 1. Most GenAI production problems come from treating an
LLM call like a normal function call.

```text
┌─────────────┬──────────────────┬───────────────────────────────────┐
│ Dimension   │ Traditional      │ AI-powered software               │
│             │ software         │                                   │
╞═════════════╪══════════════════╪═══════════════════════════════════╡
│ Logic       │ Explicit code    │ Learned behaviour steered by      │
│             │ you wrote        │ prompts                           │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Determinism │ Same input →     │ Same input → possibly different   │
│             │ same output      │ output                            │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Correctness │ Right or wrong   │ A spectrum: helpful, partially    │
│             │ (bug)            │ right, plausible but wrong        │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Failure     │ Exceptions,      │ Silent: confident wrong answers   │
│ mode        │ crashes, 500s    │ with HTTP 200                     │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Testing     │ Unit tests with  │ Evaluations over datasets,        │
│             │ exact assertions │ scoring, thresholds (Part 13)     │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Latency     │ Milliseconds     │ Hundreds of ms to minutes         │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Cost per    │ ~Zero marginal   │ Real money per request (tokens)   │
│ call        │ cost             │                                   │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Inputs      │ Structured,      │ Free-form natural language,       │
│             │ validated        │ possibly malicious                │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Security    │ SQL injection,   │ Plus prompt injection, data       │
│             │ XSS              │ exfiltration via the model (Part  │
│             │                  │ 14)                               │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Debugging   │ Stack traces     │ Prompt/response logs, traces,     │
│             │                  │ evaluation diffs (Part 17)        │
├─────────────┼──────────────────┼───────────────────────────────────┤
│ Change      │ Deploy code      │ Model updates by the provider can │
│ management  │                  │ change behaviour without a deploy │
└─────────────┴──────────────────┴───────────────────────────────────┘
```

```mermaid
flowchart LR
    subgraph Traditional
        A1[Input] --> B1["Deterministic code"] --> C1["Exact output"]
    end
    subgraph AIPowered["AI-powered"]
        A2[Input] --> V["Validate & build prompt"] --> L["LLM (probabilistic)"] --> O["Validate output"] --> C2["Accepted output<br/>or fallback"]
    end
```

**How to read it:** in AI-powered software, the LLM is surrounded by deterministic code that prepares
its input and checks its output. That surrounding code is *your* job, and it is where most engineering effort goes.

**🎯 Senior insight:** treat the LLM like an **unreliable but very capable external service**: wrap it
with validation, timeouts, retries, fallbacks, logging and evaluation — the same discipline you'd apply
to a flaky third-party API, plus new disciplines for non-determinism and prompt injection.

---

## 1.13 AI vs AGI

🟡 **Good to know** · `[Concept]`

- **Narrow AI** (all AI that exists today in practice): very capable at certain tasks, unreliable at
  others, no goals of its own, no persistent memory, no guaranteed reasoning.
- **AGI (Artificial General Intelligence):** a *hypothetical* system that can perform essentially any
  intellectual task a human can, at human level or beyond, across domains. There is no agreed definition
  or test for it, and whether/when it will arrive is debated.

**Why it matters to you:** design for what models do reliably today, not for marketing claims. Your
system should still be safe and correct when the model makes a mistake.

---

## 1.14 AI Engineer vs ML Engineer vs Full Stack GenAI Engineer

🟢 **Essential** · `[Concept]`

```text
┌────────────────────────────────────────────────────────────────────┐
│ Main output                                                        │
╞══════════════════════════╤═════════════════════════════════════════╡
│ AI Researcher            │ New methods, papers                     │
├──────────────────────────┼─────────────────────────────────────────┤
│ ML Engineer              │ Trained & served models                 │
├──────────────────────────┼─────────────────────────────────────────┤
│ AI Engineer              │ AI-powered systems                      │
├──────────────────────────┼─────────────────────────────────────────┤
│ Full Stack GenAI         │ AI features inside complete web         │
│ Engineer (you)           │ products                                │
├──────────────────────────┴─────────────────────────────────────────┤
│ Trains models?                                                     │
╞══════════════════════════╤═════════════════════════════════════════╡
│ AI Researcher            │ Yes (new architectures)                 │
├──────────────────────────┼─────────────────────────────────────────┤
│ ML Engineer              │ Yes (train, fine-tune)                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ AI Engineer              │ Rarely                                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ Full Stack GenAI         │ Almost never                            │
│ Engineer (you)           │                                         │
├──────────────────────────┴─────────────────────────────────────────┤
│ Typical tools                                                      │
╞══════════════════════════╤═════════════════════════════════════════╡
│ AI Researcher            │ PyTorch, JAX, clusters                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ ML Engineer              │ PyTorch, MLflow, Kubernetes, GPUs       │
├──────────────────────────┼─────────────────────────────────────────┤
│ AI Engineer              │ Model APIs, vector DBs, agent           │
│                          │ frameworks, evals                       │
├──────────────────────────┼─────────────────────────────────────────┤
│ Full Stack GenAI         │ React, Node, Express, DBs + model APIs, │
│ Engineer (you)           │ vector DBs                              │
├──────────────────────────┴─────────────────────────────────────────┤
│ Core skills                                                        │
╞══════════════════════════╤═════════════════════════════════════════╡
│ AI Researcher            │ Maths, research                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ ML Engineer              │ Data pipelines, training, MLOps         │
├──────────────────────────┼─────────────────────────────────────────┤
│ AI Engineer              │ Prompting, RAG, agents, evaluation      │
├──────────────────────────┼─────────────────────────────────────────┤
│ Full Stack GenAI         │ All of AI engineering + UX, APIs, auth, │
│ Engineer (you)           │ scaling                                 │
├──────────────────────────┴─────────────────────────────────────────┤
│ Language                                                           │
╞══════════════════════════╤═════════════════════════════════════════╡
│ AI Researcher            │ Python                                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ ML Engineer              │ Python                                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ AI Engineer              │ Python or TypeScript                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Full Stack GenAI         │ TypeScript (often both)                 │
│ Engineer (you)           │                                         │
└──────────────────────────┴─────────────────────────────────────────┘
```

**What a Full Stack GenAI Engineer owns end to end:**

1. **UX:** streaming chat, loading/cancel states, citations, feedback buttons.
2. **API layer:** auth, validation, rate limits, streaming endpoints.
3. **AI service layer:** prompts, provider integration, retries, fallbacks, structured outputs.
4. **Data:** conversations, documents, embeddings, access control, deletion.
5. **Quality:** evaluations, regression tests, monitoring.
6. **Operations:** cost, latency, observability, incidents.

**🎯 Senior insight:** a senior engineer's value is not "knows how to call the API" (that takes an
afternoon). It is designing the system so the feature is **correct enough, safe, affordable, observable
and maintainable** — and knowing when *not* to use an LLM at all.

---

## 1.15 Where GenAI fits in a modern web application

🟢 **Essential** · `[App engineering]`

```mermaid
flowchart LR
    U["User (browser)"] --> FE["React app"]
    FE -->|HTTPS / SSE| GW["API gateway / Express"]
    GW --> APP["Business logic<br/>(orders, users, billing)"]
    GW --> AIS["AI service layer<br/>(prompts, LLM calls, validation)"]
    AIS --> LLM["LLM provider API"]
    AIS --> VDB["Vector DB / retrieval"]
    AIS --> TOOLS["Tools: your APIs<br/>(order lookup, search)"]
    APP --> DB[("MongoDB / PostgreSQL")]
    AIS --> DB
```

**How to read it:** GenAI is **one more service inside your backend**, not a replacement for it. The AI
service layer talks to the LLM provider, retrieves relevant data (RAG), and can call your existing
business APIs as tools (agents). Everything still goes through your normal auth, database and API design.

**Common GenAI features and the Parts that teach them**

```text
┌─────────────────────────┬─────────────────────────────────┬────────┐
│ Feature                 │ What happens                    │ Parts  │
╞═════════════════════════╪═════════════════════════════════╪════════╡
│ AI chat                 │ Conversation with streaming     │ 4, 5,  │
│                         │ responses                       │ 6      │
├─────────────────────────┼─────────────────────────────────┼────────┤
│ Summarize / extract /   │ One LLM call, structured output │ 4, 5   │
│ classify                │                                 │        │
├─────────────────────────┼─────────────────────────────────┼────────┤
│ AI-powered search       │ Embeddings + vector search,     │ 7, 8   │
│                         │ optional LLM answer             │        │
├─────────────────────────┼─────────────────────────────────┼────────┤
│ Document Q&A /          │ RAG with citations              │ 7, 8,  │
│ knowledge assistant     │                                 │ 12     │
├─────────────────────────┼─────────────────────────────────┼────────┤
│ Customer support        │ RAG + tools (order lookup) +    │ 8, 9,  │
│ assistant               │ guardrails                      │ 14     │
├─────────────────────────┼─────────────────────────────────┼────────┤
│ Workflow automation     │ Agent or fixed workflow calling │ 9, 10  │
│                         │ APIs                            │        │
└─────────────────────────┴─────────────────────────────────┴────────┘
```

---

## Common mistakes

```text
┌──────────────────────┬────────────────────┬────────────────────────┐
│ (!) Mistake          │ Why it's wrong     │ Instead                │
╞══════════════════════╪════════════════════╪════════════════════════╡
│ "The model learns    │ Inference doesn't  │ Store and resend       │
│ from our users'      │ change weights     │ context yourself       │
│ chats"               │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Calling the LLM API  │ Exposes the API    │ Always proxy through   │
│ from the browser     │ key                │ your backend           │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Treating LLM output  │ It can be wrong or │ Validate output like   │
│ as trusted           │ manipulated        │ user input             │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Using an LLM for     │ Non-deterministic, │ Normal code for exact  │
│ exact logic          │ can't guarantee    │ rules; LLM for fuzzy   │
│ (pricing,            │ correctness        │ language tasks         │
│ permissions)         │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Ignoring tokens      │ Every token costs  │ Track usage from day   │
│ until the bill       │ money and latency  │ one                    │
│ arrives              │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ "We need to train    │ Almost never true  │ Start with a           │
│ our own model"       │ for app teams      │ pretrained model +     │
│                      │                    │ prompt + RAG           │
└──────────────────────┴────────────────────┴────────────────────────┘
```

---

## Summary

- **AI ⊃ ML ⊃ Deep Learning ⊃ Generative AI ⊃ LLMs.**
- An **LLM** is a huge neural network that predicts the next token; repeated, that generates text.
- You use **pretrained** models via **APIs**; providers do the **training**, you pay for **inference**.
- **Tokens** are the unit of cost, limits and latency.
- The **prompt** is your control surface; in production it is versioned code.
- AI-powered software is **probabilistic**; your job is the deterministic engineering around it.
- A Full Stack GenAI Engineer owns the whole path from React UI to model API and back, including quality, security and cost.

---

## Revision checklist

- [ ] I can draw the AI / ML / DL / GenAI / LLM nesting diagram from memory.
- [ ] I can explain the difference between training and inference, and why chatting with a model doesn't "teach" it.
- [ ] I can explain what a token is and list four things measured in tokens.
- [ ] I can explain what a system prompt is and who writes it.
- [ ] I know why the API key must stay on the backend.
- [ ] I can list five ways AI-powered software differs from traditional software.
- [ ] I can describe what a Full Stack GenAI Engineer owns compared to an ML Engineer.
- [ ] I can name three situations where an LLM is the *wrong* tool.

---

## Related files

- Next: [02-AI-and-ML-Foundations.md](02-AI-and-ML-Foundations.md) — vectors, similarity, neural networks, embeddings
- Deeper on LLMs: [03-LLM-Fundamentals.md](03-LLM-Fundamentals.md)
- First real integration: [04-LLM-API-Integration.md](04-LLM-API-Integration.md)
- Back to: [00-README.md](00-README.md)

**Sources:** roadmap.sh AI Engineer — Introduction section (https://roadmap.sh/ai-engineer) ·
Anthropic Messages API (https://platform.claude.com/docs) · Goodfellow, Bengio, Courville, *Deep Learning* (2016), ch. 1 — https://www.deeplearningbook.org
