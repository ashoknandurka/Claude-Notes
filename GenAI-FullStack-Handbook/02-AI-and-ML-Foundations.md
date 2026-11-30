# Part 2 — Essential AI and ML Foundations

> **Goal of this Part:** learn *only* the maths and ML ideas you need to understand LLMs, embeddings,
> vector search and RAG — intuitively, with TypeScript instead of equations wherever possible.
>
> **Prerequisites:** [01-GenAI-Fundamentals.md](01-GenAI-Fundamentals.md).
> **Next:** [03-LLM-Fundamentals.md](03-LLM-Fundamentals.md)

**Depth map for this Part**

```text
┌───────────────────┬───────────┬────────────────────────────────────┐
│ Topic             │ Depth     │ Why you need it                    │
╞═══════════════════╪═══════════╪════════════════════════════════════╡
│ Probability       │ Deep      │ LLMs choose tokens by probability; │
│                   │ intuition │ explains temperature,              │
│                   │           │ hallucination, non-determinism     │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Statistics        │ Basics    │ Reading eval results, latency      │
│                   │           │ percentiles, averages vs           │
│                   │           │ distributions                      │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Vectors           │ Deep      │ Embeddings are vectors; vector DBs │
│                   │ intuition │ store them                         │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Matrices          │ Idea only │ Explains what "parameters" and     │
│                   │           │ GPUs are doing                     │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Dot product       │ Deep      │ The core operation of similarity   │
│                   │           │ search                             │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Vector similarity │ Deep      │ How semantic search and RAG        │
│                   │           │ retrieval work                     │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Neural networks   │ Idea only │ What an LLM is made of             │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Training vs       │ Idea only │ Why training is expensive and      │
│ inference         │           │ inference is not learning          │
│ mechanics         │           │                                    │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Supervised /      │ Idea only │ How LLMs were trained without      │
│ unsupervised /    │           │ labels                             │
│ self-supervised   │           │                                    │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Deep learning     │ Idea only │ Context for transformers           │
├───────────────────┼───────────┼────────────────────────────────────┤
│ NLP               │ Idea only │ The field LLMs came from           │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Embeddings        │ Deep      │ Foundation of Parts 7 and 8        │
│                   │ intuition │                                    │
├───────────────────┼───────────┼────────────────────────────────────┤
│ Gradients,        │ Optional  │ Only needed to train models        │
│ backpropagation,  │           │                                    │
│ calculus          │           │                                    │
└───────────────────┴───────────┴────────────────────────────────────┘
```

---

## Table of contents

- [2.1 Basic probability](#21-basic-probability)
- [2.2 Basic statistics](#22-basic-statistics)
- [2.3 Vectors](#23-vectors)
- [2.4 Matrices](#24-matrices)
- [2.5 Dot product](#25-dot-product)
- [2.6 Vector similarity](#26-vector-similarity)
- [2.7 Neural networks](#27-neural-networks)
- [2.8 Training vs inference (the mechanics)](#28-training-vs-inference-the-mechanics)
- [2.9 Supervised, unsupervised and self-supervised learning](#29-supervised-unsupervised-and-self-supervised-learning)
- [2.10 Deep learning](#210-deep-learning)
- [2.11 Natural Language Processing (NLP)](#211-natural-language-processing-nlp)
- [2.12 Embeddings](#212-embeddings)
- [Common mistakes](#common-mistakes)
- [Summary](#summary)
- [Revision checklist](#revision-checklist)
- [Related files](#related-files)

---

## 2.1 Basic probability

🟢 **Essential (intuition)** · `[Concept]`

**What it is:** probability is a number between **0** (impossible) and **1** (certain) that says how
likely something is. Probabilities of all possible outcomes add up to 1.

**Why you need it:** an LLM does not "know" the next word. It produces a **probability distribution**
over every possible next token, then *samples* one. This single fact explains:

- why the same prompt can give different answers (sampling),
- what temperature does (reshapes the distribution — Part 3),
- why hallucinations happen (a fluent but wrong token can still be likely).

**Key terms**

```text
┌──────────────┬─────────────────────────────┬───────────────────────┐
│ Term         │ Meaning                     │ Example               │
╞══════════════╪═════════════════════════════╪═══════════════════════╡
│ Probability  │ Likelihood from 0 to 1      │ P(rain) = 0.3         │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Distribution │ Probabilities for all       │ Dice: each face 1/6   │
│              │ outcomes, summing to 1      │                       │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Sampling     │ Randomly picking an outcome │ Rolling the dice      │
│              │ according to its            │                       │
│              │ probability                 │                       │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Conditional  │ Probability given something │ P(next word = "Paris" │
│ probability  │ already happened. Written   │ | "capital of France  │
│              │ P(A | B)                    │ is")                  │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Argmax /     │ Always picking the single   │ Always choose "Paris" │
│ greedy       │ most likely outcome         │                       │
└──────────────┴─────────────────────────────┴───────────────────────┘
```

**Beginner example:** after the text `"I drank a cup of"`, a model might output:

```text
┌──────────────────┬─────────────┐
│ Next token       │ Probability │
╞══════════════════╪═════════════╡
│ " coffee"        │ 0.52        │
├──────────────────┼─────────────┤
│ " tea"           │ 0.31        │
├──────────────────┼─────────────┤
│ " water"         │ 0.09        │
├──────────────────┼─────────────┤
│ " hot"           │ 0.05        │
├──────────────────┼─────────────┤
│ …everything else │ 0.03        │
└──────────────────┴─────────────┘
```

Greedy picking always says "coffee". Sampling says "coffee" about half the time, "tea" about a third of the time.

**Code: sampling from a distribution** (▶ Runnable: `npx tsx sample.ts`)

```ts
// sample.ts — how an LLM picks the next token, in miniature
type Distribution = Record<string, number>;

function sample(dist: Distribution): string {
  const r = Math.random(); // uniform number in [0, 1)
  let cumulative = 0;
  for (const [token, p] of Object.entries(dist)) {
    cumulative += p;
    if (r < cumulative) return token;
  }
  return Object.keys(dist).at(-1)!; // guard against floating-point rounding
}

const next: Distribution = { " coffee": 0.52, " tea": 0.31, " water": 0.09, " hot": 0.05, " juice": 0.03 };

const counts: Record<string, number> = {};
for (let i = 0; i < 10_000; i++) {
  const t = sample(next);
  counts[t] = (counts[t] ?? 0) + 1;
}
console.log(counts);
```

**Line by line:** we draw a random number, walk through the tokens adding up their probabilities, and
return the first token whose running total exceeds the random number. Over 10,000 draws each token
appears roughly in proportion to its probability.

**Expected output (approximately):** `{ " coffee": 5210, " tea": 3080, " water": 905, " hot": 507, " juice": 298 }`

**🧩 Full Stack analogy:** weighted load balancing. A load balancer sending 52% of traffic to server A
and 31% to server B is sampling from a distribution.

**🎯 Senior insight:** "the model is non-deterministic" isn't a bug to remove; it's a property to
design around. Even with randomness reduced, providers don't guarantee bit-identical outputs, so tests
must check *properties* of outputs (valid JSON, contains citation, correct label), not exact strings.

---

## 2.2 Basic statistics

🟡 **Good to know** · `[Concept]`

You need statistics mostly to **read evaluation results and production metrics correctly**.

```text
┌────────────────┬─────────────────────────┬─────────────────────────┐
│ Concept        │ Meaning                 │ Where you'll use it     │
╞════════════════╪═════════════════════════╪═════════════════════════╡
│ Mean (average) │ Sum ÷ count             │ Average eval score      │
├────────────────┼─────────────────────────┼─────────────────────────┤
│ Median (p50)   │ Middle value when       │ Typical latency         │
│                │ sorted                  │                         │
├────────────────┼─────────────────────────┼─────────────────────────┤
│ Percentiles    │ Value below which 95% / │ Tail latency of LLM     │
│ (p95, p99)     │ 99% of samples fall     │ calls (Part 17)         │
├────────────────┼─────────────────────────┼─────────────────────────┤
│ Variance /     │ How spread out values   │ How consistent a prompt │
│ standard       │ are                     │ is across runs          │
│ deviation      │                         │                         │
├────────────────┼─────────────────────────┼─────────────────────────┤
│ Sample size    │ How many examples you   │ Is "accuracy went from  │
│                │ measured                │ 82% to 85%" real or     │
│                │                         │ noise?                  │
├────────────────┼─────────────────────────┼─────────────────────────┤
│ Precision      │ Of the items you        │ Moderation,             │
│                │ flagged, how many were  │ classification          │
│                │ correct                 │                         │
├────────────────┼─────────────────────────┼─────────────────────────┤
│ Recall         │ Of all correct items,   │ Retrieval quality in    │
│                │ how many you found      │ RAG (Part 8, 13)        │
└────────────────┴─────────────────────────┴─────────────────────────┘
```

**Example — why averages lie for LLM latency:**

```text
10 requests: 1.1s 1.2s 1.0s 1.3s 1.1s 1.2s 1.0s 1.1s 1.2s 14.0s
Mean   = 2.42s   ← looks bad for everyone
Median = 1.15s   ← typical user experience
p95    ≈ 14s     ← 1 in 20 users waits 14 seconds; this is what you must fix
```

**Example — precision vs recall in retrieval:** a search returns 5 chunks; 3 are relevant (precision =
3/5 = 60%). There were 4 relevant chunks in the database and you found 3 (recall = 3/4 = 75%). In RAG,
low recall means the answer is missing information; low precision means the prompt is filled with noise.

**🎯 Senior insight:** with a 50-example eval set, a 2-point change is often noise. Run multiple times,
grow the dataset, and look at *which* examples changed before claiming an improvement.

---

## 2.3 Vectors

🟢 **Essential (intuition)** · `[Concept]`

**What it is:** a vector is simply an **ordered list of numbers**. In TypeScript: `number[]`.

```ts
const point2D: number[] = [3, 4];              // 2 dimensions
const color: number[] = [255, 128, 0];         // 3 dimensions (RGB)
const embedding: number[] = [0.012, -0.044, /* …1,536 numbers… */ 0.031]; // many dimensions
```

**Why it exists:** a vector lets you describe something with several numeric properties at once and
compare things mathematically. A vector is also a **point in space** (or an arrow from the origin to that point).

**Terminology**

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Term                    │ Meaning                                  │
╞═════════════════════════╪══════════════════════════════════════════╡
│ Dimension               │ Number of values in the vector           │
│                         │ (`length`)                               │
├─────────────────────────┼──────────────────────────────────────────┤
│ Component               │ One value in the vector                  │
├─────────────────────────┼──────────────────────────────────────────┤
│ Magnitude (length /     │ How long the arrow is: √(x² + y² + …)    │
│ norm)                   │                                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ Direction               │ Where the arrow points, regardless of    │
│                         │ length                                   │
├─────────────────────────┼──────────────────────────────────────────┤
│ Vector space            │ The space all the vectors live in        │
└─────────────────────────┴──────────────────────────────────────────┘
```

**Intuition with a toy example:** describe movies with 3 numbers `[action, romance, comedy]`, each from 0 to 1.

```text
┌──────────────┬─────────────────────┐
│ Movie        │ Vector              │
╞══════════════╪═════════════════════╡
│ Die Hard     │ `[0.9, 0.1, 0.2]`   │
├──────────────┼─────────────────────┤
│ Mad Max      │ `[0.95, 0.05, 0.1]` │
├──────────────┼─────────────────────┤
│ The Notebook │ `[0.05, 0.95, 0.1]` │
├──────────────┼─────────────────────┤
│ Superbad     │ `[0.1, 0.2, 0.95]`  │
└──────────────┴─────────────────────┘
```

Movies that are similar have vectors that **point in similar directions**. Die Hard and Mad Max are close;
The Notebook points elsewhere. That is the whole idea behind semantic search.

```mermaid
flowchart LR
    subgraph Space["Imagine a 3D space"]
        A["Die Hard [0.9,0.1,0.2]"] --- B["Mad Max [0.95,0.05,0.1]"]
        C["The Notebook [0.05,0.95,0.1]"]
        D["Superbad [0.1,0.2,0.95]"]
    end
```

The line between Die Hard and Mad Max shows they sit close together; the other two are far away in
different directions.

**The leap to embeddings:** real embeddings have hundreds or thousands of dimensions (e.g. 768, 1,024,
1,536, 3,072), and the dimensions are **not human-readable labels** like "action". They are learned by a
model. But the principle is identical: similar meaning → nearby vectors.

---

## 2.4 Matrices

🟡 **Good to know (idea only)** · `[Concept]`

**What it is:** a matrix is a **grid of numbers** — rows and columns. In TypeScript: `number[][]`.

```ts
const m: number[][] = [
  [1, 2, 3],
  [4, 5, 6],
]; // a 2×3 matrix (2 rows, 3 columns)
```

**Why you need the idea:** a neural network layer is essentially *"multiply the input vector by a
matrix of learned numbers, then apply a simple function"*. An LLM's **parameters** are mostly the numbers
in huge matrices. "A 70-billion-parameter model" means roughly 70 billion numbers stored in matrices.

**Matrix × vector (intuition):** each row of the matrix produces one output number by taking a dot
product (2.5) with the input vector. So a matrix **transforms** one vector into another.

```ts
function matVec(m: number[][], v: number[]): number[] {
  return m.map((row) => row.reduce((sum, w, i) => sum + w * v[i], 0));
}
console.log(matVec([[1, 2, 3], [4, 5, 6]], [1, 0, 1])); // [4, 10]
```

**Why GPUs:** inference is billions of these multiply-and-add operations. GPUs do thousands of them in
parallel. That is why model hosting is expensive and why providers charge per token.

🔵 *Matrix multiplication rules, transposes, eigenvalues etc. are not needed for this handbook.*

---

## 2.5 Dot product

🟢 **Essential** · `[Concept]`

**What it is:** the dot product of two vectors of the same length is: multiply matching components,
then add everything up. The result is a **single number**.

```
a = [1, 2, 3]
b = [4, 5, 6]
a · b = 1×4 + 2×5 + 3×6 = 4 + 10 + 18 = 32
```

**Why it matters:** the dot product measures **how much two vectors point in the same direction**
(scaled by their lengths).

```text
┌───────────────────────────┬────────────────┐
│ Situation                 │ Dot product    │
╞═══════════════════════════╪════════════════╡
│ Same direction            │ Large positive │
├───────────────────────────┼────────────────┤
│ Perpendicular (unrelated) │ ≈ 0            │
├───────────────────────────┼────────────────┤
│ Opposite directions       │ Negative       │
└───────────────────────────┴────────────────┘
```

```ts
function dot(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error(`Dimension mismatch: ${a.length} vs ${b.length}`);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

console.log(dot([0.9, 0.1, 0.2], [0.95, 0.05, 0.1])); // 0.88  (Die Hard · Mad Max: similar)
console.log(dot([0.9, 0.1, 0.2], [0.05, 0.95, 0.1])); // 0.16  (Die Hard · The Notebook: different)
```

**Where you'll see it:** vector databases offer "dot product" as a similarity metric; attention inside
transformers is built from dot products (Part 3); matrix multiplication is many dot products.

⚠️ **Mistake:** comparing embeddings from **different models** or with **different dimensions**. The
numbers mean different things; the result is meaningless (or a crash). Always embed queries and documents with the same model.

---

## 2.6 Vector similarity

🟢 **Essential** · `[Concept]`

**What it is:** a number that says how similar two vectors are. Three common measures:

```text
┌────────────┬───────────────┬───────┬─────────┬─────────────────────┐
│ Measure    │ Formula idea  │ Range │ Higher  │ Notes               │
│            │               │       │ means   │                     │
╞════════════╪═══════════════╪═══════╪═════════╪═════════════════════╡
│ Cosine     │ dot(a,b) ÷    │ −1 to │ More    │ Ignores length,     │
│ similarity │ (‖a‖ × ‖b‖)   │ 1     │ similar │ compares direction  │
│            │               │       │         │ only. Most common   │
│            │               │       │         │ for text embeddings │
├────────────┼───────────────┼───────┼─────────┼─────────────────────┤
│ Dot        │ dot(a,b)      │ any   │ More    │ Equals cosine when  │
│ product    │               │       │ similar │ vectors are         │
│            │               │       │         │ normalized (length  │
│            │               │       │         │ 1); fastest         │
├────────────┼───────────────┼───────┼─────────┼─────────────────────┤
│ Euclidean  │ straight-line │ 0 to  │ Less    │ Smaller = closer    │
│ distance   │ distance      │ ∞     │ similar │                     │
│ (L2)       │               │       │         │                     │
└────────────┴───────────────┴───────┴─────────┴─────────────────────┘
```

**Normalization:** dividing a vector by its length so its length becomes 1. After normalization, cosine
similarity and dot product give the same ranking. Many embedding APIs return normalized vectors already
(check the model's docs — Part 7).

**Code — all three** (▶ Runnable)

```ts
// similarity.ts
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const norm = (a: number[]) => Math.sqrt(dot(a, a));
const cosine = (a: number[], b: number[]) => dot(a, b) / (norm(a) * norm(b));
const euclidean = (a: number[], b: number[]) =>
  Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0));
const normalize = (a: number[]) => { const n = norm(a); return a.map((x) => x / n); };

const dieHard = [0.9, 0.1, 0.2];
const madMax = [0.95, 0.05, 0.1];
const notebook = [0.05, 0.95, 0.1];

console.log("cosine(DieHard, MadMax)   =", cosine(dieHard, madMax).toFixed(3));
console.log("cosine(DieHard, Notebook) =", cosine(dieHard, notebook).toFixed(3));
console.log("euclid(DieHard, MadMax)   =", euclidean(dieHard, madMax).toFixed(3));
console.log("dot of normalized = cosine:", dot(normalize(dieHard), normalize(madMax)).toFixed(3));
```

**Expected output**

```text
cosine(DieHard, MadMax)   = 0.992
cosine(DieHard, Notebook) = 0.180
euclid(DieHard, MadMax)   = 0.122
dot of normalized = cosine: 0.992
```

**Similarity search in one picture**

```mermaid
flowchart LR
    Q["Query: 'explosive action film'"] --> E["Embedding model"] --> QV["Query vector"]
    QV --> C{"Compare with every stored vector<br/>(cosine similarity)"}
    DB[("Stored movie vectors")] --> C
    C --> R["Top-k most similar:<br/>1. Mad Max 0.97<br/>2. Die Hard 0.95"]
```

**How to read it:** the user's query becomes a vector using the *same* model as the stored items; we
compare it with stored vectors and return the closest ones ("top-k"). Comparing with *every* vector is
slow for millions of items, so vector databases use **approximate nearest neighbour** indexes (Part 7).

**🧩 Full Stack analogy:** it's `ORDER BY similarity DESC LIMIT 5` — but the "similarity" column is
computed from meaning, not from exact text matches like SQL `LIKE '%action%'`.

---

## 2.7 Neural networks

🟡 **Good to know (idea only)** · `[Concept]`

**What it is:** a neural network is a function made of **layers**. Each layer takes a vector, multiplies
it by a matrix of learned numbers (**weights**), adds learned offsets (**biases**), and applies a simple
non-linear function (**activation**). Stacking layers lets the network represent very complex patterns.

```mermaid
flowchart LR
    I1((x1)) --> H1((h1))
    I1 --> H2((h2))
    I2((x2)) --> H1
    I2 --> H2
    I3((x3)) --> H1
    I3 --> H2
    H1 --> O((output))
    H2 --> O
    subgraph Input
        I1
        I2
        I3
    end
    subgraph Hidden["Hidden layer"]
        H1
        H2
    end
```

**How to read it:** every arrow carries a number multiplied by a weight. Each circle ("neuron") adds
its incoming values and applies the activation. The output is a prediction.

**One neuron in code** (✎ illustrative, not how real frameworks are written):

```ts
const relu = (x: number) => Math.max(0, x); // a common activation function

function neuron(inputs: number[], weights: number[], bias: number): number {
  const weighted = inputs.reduce((s, x, i) => s + x * weights[i], bias); // dot product + bias
  return relu(weighted);
}
```

**Terminology**

```text
┌──────────────┬─────────────────────────────────────────────────────┐
│ Term         │ Meaning                                             │
╞══════════════╪═════════════════════════════════════════════════════╡
│ Weight       │ A learned number on a connection — how much one     │
│              │ input matters                                       │
├──────────────┼─────────────────────────────────────────────────────┤
│ Bias         │ A learned offset added to a neuron                  │
├──────────────┼─────────────────────────────────────────────────────┤
│ Parameters   │ All weights and biases together (what "70B          │
│              │ parameters" counts)                                 │
├──────────────┼─────────────────────────────────────────────────────┤
│ Activation   │ Simple non-linear function (ReLU, GELU) that lets   │
│ function     │ networks model non-linear patterns                  │
├──────────────┼─────────────────────────────────────────────────────┤
│ Layer        │ A group of neurons that process input in parallel   │
├──────────────┼─────────────────────────────────────────────────────┤
│ Forward pass │ Running input through all layers to get output (=   │
│              │ inference)                                          │
└──────────────┴─────────────────────────────────────────────────────┘
```

**🧩 Full Stack analogy:** the architecture (number of layers, their sizes) is like your **code**; the
weights are like a gigantic **config file** that training generates. Same code + different weights =
completely different behaviour.

---

## 2.8 Training vs inference (the mechanics)

🟡 **Good to know (idea only)** · `[Concept]`

**Training loop (intuition):**

```mermaid
flowchart LR
    A["Take an example"] --> B["Forward pass:<br/>model predicts"]
    B --> C["Loss: how wrong<br/>was the prediction?"]
    C --> D["Backpropagation:<br/>which weights caused the error?"]
    D --> E["Update weights slightly<br/>(gradient descent)"]
    E --> A
```

Repeat billions of times and the weights gradually encode patterns from the data.

- **Loss:** a number measuring how wrong the prediction was.
- **Gradient descent:** nudging each weight in the direction that reduces the loss.
- **Backpropagation:** the algorithm that efficiently computes those nudges for every weight. 🔵

**Inference** is just the **forward pass** — no loss, no updates. That's why it's far cheaper and why
using a model never changes it.

**🧩 Full Stack analogy:** training is like a CI system that runs millions of test cases and
automatically edits a config file until most tests pass. Inference is production reading that config file.

🔵 *The calculus behind gradients is not needed for application engineering.*

---

## 2.9 Supervised, unsupervised and self-supervised learning

🟡 **Good to know** · `[Concept]`

```text
┌─────────────────┬────────────────┬─────────────┬───────────────────┐
│ Type            │ Data           │ Learns to   │ Example           │
╞═════════════════╪════════════════╪═════════════╪═══════════════════╡
│ Supervised      │ Inputs with    │ Predict the │ Emails labelled   │
│                 │ labels         │ label       │ spam/not spam →   │
│                 │                │             │ spam classifier   │
├─────────────────┼────────────────┼─────────────┼───────────────────┤
│ Unsupervised    │ Inputs without │ Find        │ Group customers   │
│                 │ labels         │ structure   │ into segments     │
│                 │                │             │ (clustering)      │
├─────────────────┼────────────────┼─────────────┼───────────────────┤
│ Self-supervised │ Raw data;      │ Predict     │ Hide the next     │
│                 │ labels created │ hidden      │ word, predict it  │
│                 │ from the data  │ parts of    │ → how LLMs are    │
│                 │ itself         │ the data    │ pretrained        │
├─────────────────┼────────────────┼─────────────┼───────────────────┤
│ Reinforcement   │ Actions +      │ Choose      │ Used in           │
│ learning        │ rewards        │ actions     │ post-training     │
│ Optional        │                │ that        │ LLMs with         │
│                 │                │ maximize    │ human/AI feedback │
│                 │                │ reward      │ (RLHF)            │
└─────────────────┴────────────────┴─────────────┴───────────────────┘
```

**Why self-supervised learning matters:** labelling trillions of words by hand is impossible. But every
sentence on the internet is its own label: given "The capital of France is", the correct next word
"Paris" is already in the text. This is why LLMs could be trained at enormous scale.

---

## 2.10 Deep learning

🟡 **Good to know** · `[Concept]`

Deep learning = neural networks with many layers, trained on large data with GPUs. Three things made it
take off after ~2012: **more data** (the internet), **more compute** (GPUs), and **better architectures**
(the transformer, 2017, which powers every modern LLM — Part 3).

```text
┌─────────────────┬────────────────────┬─────────────────────────────┐
│ Architecture    │ Good at            │ Status for you              │
╞═════════════════╪════════════════════╪═════════════════════════════╡
│ CNN             │ Images             │ Awareness only              │
│ (convolutional) │                    │                             │
├─────────────────┼────────────────────┼─────────────────────────────┤
│ RNN / LSTM      │ Sequences (older   │ Historical — replaced by    │
│                 │ NLP)               │ transformers                │
├─────────────────┼────────────────────┼─────────────────────────────┤
│ Transformer     │ Text, code,        │ Conceptual understanding    │
│                 │ images, audio      │ (Part 3)                    │
├─────────────────┼────────────────────┼─────────────────────────────┤
│ Diffusion       │ Image generation   │ Awareness (Part 19)         │
│ models          │                    │                             │
└─────────────────┴────────────────────┴─────────────────────────────┘
```

**Scaling idea:** bigger models trained on more data with more compute have generally become more
capable, which is why model sizes and costs grew so fast. Newer models also gain capability from better
training data and post-training, not only size.

---

## 2.11 Natural Language Processing (NLP)

🟡 **Good to know** · `[Concept]`

**What it is:** the field of making computers work with human language.

**Classic NLP tasks** — now mostly done with LLMs or embedding models:

```text
┌────────────────┬──────────────────────┬────────────────────────────┐
│ Task           │ Example              │ Today you'd typically use  │
╞════════════════╪══════════════════════╪════════════════════════════╡
│ Classification │ Is this ticket       │ LLM with structured        │
│                │ "billing" or         │ output, or embeddings +    │
│                │ "technical"?         │ classifier                 │
├────────────────┼──────────────────────┼────────────────────────────┤
│ Named entity   │ Extract names,       │ LLM structured extraction  │
│ recognition    │ dates, order IDs     │                            │
├────────────────┼──────────────────────┼────────────────────────────┤
│ Sentiment      │ Is this review       │ LLM or small classifier    │
│ analysis       │ positive?            │                            │
├────────────────┼──────────────────────┼────────────────────────────┤
│ Summarization  │ Shorten a long       │ LLM                        │
│                │ thread               │                            │
├────────────────┼──────────────────────┼────────────────────────────┤
│ Translation    │ EN → FR              │ LLM                        │
├────────────────┼──────────────────────┼────────────────────────────┤
│ Question       │ Answer from a        │ RAG (Part 8)               │
│ answering      │ document             │                            │
├────────────────┼──────────────────────┼────────────────────────────┤
│ Semantic       │ Find documents by    │ Embeddings + vector DB     │
│ search         │ meaning              │ (Part 7)                   │
└────────────────┴──────────────────────┴────────────────────────────┘
```

**Before LLMs:** each task needed its own model, its own labelled data and an ML team.
**After LLMs:** one general model handles most of these tasks from instructions. Specialized small
models still win when you need very low latency, very low cost at huge volume, or on-device processing.

**Keyword search vs semantic search** (preview of Parts 7–8):

```text
┌───────────────────┬────────────────────────┬───────────────────────┐
│                   │ Keyword search (BM25,  │ Semantic search       │
│                   │ SQL `LIKE`,            │ (embeddings)          │
│                   │ Elasticsearch)         │                       │
╞═══════════════════╪════════════════════════╪═══════════════════════╡
│ Query "how to     │ Docs containing those  │ Also "recover account │
│ reset password"   │ words                  │ access", "forgot      │
│ finds…            │                        │ login"                │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Exact IDs / codes │ Excellent              │ (!) Often weak        │
│ (`ERR-4031`)      │                        │                       │
├───────────────────┼────────────────────────┼───────────────────────┤
│ Synonyms and      │ Weak                   │ Strong                │
│ paraphrases       │                        │                       │
└───────────────────┴────────────────────────┴───────────────────────┘
```

That's why production systems often combine both (**hybrid search**, Part 8).

---

## 2.12 Embeddings

🟢 **Essential (intuition)** · `[Concept]`

**What it is:** an **embedding** is a vector that represents the **meaning** of a piece of content
(a word, sentence, paragraph, image). It is produced by an **embedding model**.

**Why it exists:** computers can't compare meaning directly. "How do I cancel my subscription?" and
"Stop my monthly plan" share almost no words but mean the same thing. Embedding both gives two vectors
that are close together, so similarity becomes simple maths (2.6).

**How it works (intuition):** an embedding model is a neural network trained so that texts with similar
meaning end up as nearby vectors and unrelated texts end up far apart. You don't need to know how it
was trained — only that it's a function: `embed(text: string) => number[]` (always the same length for a given model).

```mermaid
flowchart LR
    T1["'Cancel my subscription'"] --> EM["Embedding model"]
    T2["'Stop my monthly plan'"] --> EM
    T3["'Best pizza in Pune'"] --> EM
    EM --> V1["[0.12, -0.40, ...]"]
    EM --> V2["[0.11, -0.38, ...]"]
    EM --> V3["[-0.70, 0.22, ...]"]
    V1 -. "cosine ≈ 0.9 (similar)" .- V2
    V1 -. "cosine ≈ 0.1 (unrelated)" .- V3
```

**Terminology**

```text
┌────────────────┬───────────────────────────────────────────────────┐
│ Term           │ Meaning                                           │
╞════════════════╪═══════════════════════════════════════════════════╡
│ Embedding      │ Vector representing meaning                       │
├────────────────┼───────────────────────────────────────────────────┤
│ Embedding      │ Model that converts content to embeddings         │
│ model          │ (different from a chat LLM)                       │
├────────────────┼───────────────────────────────────────────────────┤
│ Dimensions     │ Length of the vector (fixed per model, e.g.       │
│                │ 1,024)                                            │
├────────────────┼───────────────────────────────────────────────────┤
│ Semantic       │ Closeness of meaning, measured by cosine          │
│ similarity     │ similarity etc.                                   │
├────────────────┼───────────────────────────────────────────────────┤
│ Vector         │ Database optimized to store and search embeddings │
│ database       │ (Part 7)                                          │
└────────────────┴───────────────────────────────────────────────────┘
```

**🧩 Full Stack analogy:** an embedding is like a **hash for meaning** — but unlike a normal hash
(where similar inputs give totally different hashes), similar meanings give similar vectors.

**Embeddings vs LLMs — don't confuse them**

```text
┌───────────┬───────────────────────────────┬────────────────────────┐
│           │ Embedding model               │ Chat LLM               │
╞═══════════╪═══════════════════════════════╪════════════════════════╡
│ Input     │ Text (or image)               │ Prompt / messages      │
├───────────┼───────────────────────────────┼────────────────────────┤
│ Output    │ Fixed-length vector of        │ Generated text         │
│           │ numbers                       │                        │
├───────────┼───────────────────────────────┼────────────────────────┤
│ Typical   │ Search, retrieval,            │ Writing, answering,    │
│ use       │ clustering, dedupe            │ reasoning              │
├───────────┼───────────────────────────────┼────────────────────────┤
│ Cost      │ Very cheap per token          │ More expensive per     │
│           │                               │ token                  │
└───────────┴───────────────────────────────┴────────────────────────┘
```

**Beginner example:** embed 100 FAQ answers once. When a user asks a question, embed the question and
return the FAQ with the highest cosine similarity. No LLM generation needed — that's already a useful
"AI-powered search" feature.

**Full Stack preview:** in Part 7 you'll store embeddings in PostgreSQL with pgvector or MongoDB Atlas
Vector Search, and in Part 8 you'll feed the top results to an LLM to generate an answer with citations (RAG).

**Limitations**

- Embeddings capture *approximate* meaning; they can miss negation ("refund allowed" vs "refund not allowed" may be close).
- Weak on exact identifiers, numbers and rare jargon → combine with keyword search.
- Changing the embedding model means **re-embedding everything**.

---

## Common mistakes

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ (!) Mistake                     │ Instead                          │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Expecting identical LLM outputs │ Assert properties of outputs;    │
│ for identical inputs            │ design for variation             │
├─────────────────────────────────┼──────────────────────────────────┤
│ Using the mean for latency      │ Track p50/p95/p99                │
├─────────────────────────────────┼──────────────────────────────────┤
│ Comparing embeddings from       │ Same model (and version) for     │
│ different models                │ documents and queries            │
├─────────────────────────────────┼──────────────────────────────────┤
│ Treating Euclidean distance     │ For distance, lower is more      │
│ like similarity (higher =       │ similar                          │
│ better)                         │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Believing embeddings understand │ Use keyword/structured filters   │
│ exact facts and numbers         │ for exact matches                │
├─────────────────────────────────┼──────────────────────────────────┤
│ Spending weeks on calculus      │ The intuition in this Part is    │
│ before building                 │ enough for application           │
│                                 │ engineering                      │
└─────────────────────────────────┴──────────────────────────────────┘
```

---

## Summary

- LLMs output a **probability distribution** over next tokens and **sample** from it.
- Use **percentiles** and enough samples when reading metrics and evals.
- A **vector** is a list of numbers = a point/direction in space; an **embedding** is a vector that represents meaning.
- The **dot product** and **cosine similarity** measure how aligned two vectors are; this powers semantic search.
- A **neural network** is layers of matrix multiplications with learned **weights**; parameters = those weights.
- **Training** updates weights (expensive, done by providers); **inference** is a forward pass (what you pay for).
- LLMs were pretrained with **self-supervised learning**: predict the next token in raw text.

---

## Revision checklist

- [ ] I can explain why an LLM can give different answers to the same prompt.
- [ ] I can compute a dot product by hand for two 3-dimensional vectors.
- [ ] I can explain cosine similarity and why normalization makes it equal to the dot product.
- [ ] I know that for Euclidean distance, lower means more similar.
- [ ] I can explain what "parameters" means in "a 70B model".
- [ ] I can explain self-supervised learning in one sentence.
- [ ] I can explain the difference between an embedding model and a chat LLM.
- [ ] I can give an example where keyword search beats semantic search, and vice versa.
- [ ] I know p95 latency matters more than average latency for user experience.

---

## Related files

- Previous: [01-GenAI-Fundamentals.md](01-GenAI-Fundamentals.md)
- Next: [03-LLM-Fundamentals.md](03-LLM-Fundamentals.md)
- Embeddings in practice: [07-Embeddings-and-Vector-Databases.md](07-Embeddings-and-Vector-Databases.md)
- Evaluation metrics in practice: [13-AI-Evaluation-and-Testing.md](13-AI-Evaluation-and-Testing.md)

**Sources:** Goodfellow, Bengio, Courville, *Deep Learning* (2016) — https://www.deeplearningbook.org ·
Google ML Crash Course: Embeddings — https://developers.google.com/machine-learning/crash-course/embeddings ·
3Blue1Brown, *Neural Networks* series (visual intuition) — https://www.3blue1brown.com/topics/neural-networks
