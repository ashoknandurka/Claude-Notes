# Part 7 — Embeddings and Vector Databases

> **Goal of this Part:** understand embeddings deeply enough to build **semantic search** correctly,
> covering how text becomes vectors, how similarity is measured, how vector indexes make search fast, and
> how to store and query vectors in PostgreSQL (pgvector), MongoDB Atlas, Pinecone, Qdrant, Weaviate and
> Chroma. This is the retrieval half of RAG (Part 8).
>
> **Prerequisites:** [02-AI-and-ML-Foundations.md](02-AI-and-ML-Foundations.md) (vectors, dot product,
> cosine similarity, embeddings intro), [04-LLM-API-Integration.md](04-LLM-API-Integration.md) (API keys, retries, cost).
> **Next:** [08-RAG.md](08-RAG.md)

**Labels:** `[Concept]` · `[Provider API]` (embedding APIs) · `[Library]` (database clients) · `[App engineering]`.

> **Version note (verified November 2026):** code type-checks against `openai` 7, `@huggingface/transformers` 4,
> `pg` 8 + `pgvector` (Node client 0.3; PostgreSQL extension 0.8+), `mongodb` 7, `@pinecone-database/pinecone` 9,
> `@qdrant/js-client-rest` 1.20, `weaviate-client` 3 and `chromadb` 3. Embedding model names change: they are read from config.

---

## Table of contents

- [7.1 What embeddings are](#71-what-embeddings-are)
- [7.2 Why embeddings are needed](#72-why-embeddings-are-needed)
- [7.3 Text-to-vector conversion and semantic meaning](#73-text-to-vector-conversion-and-semantic-meaning)
- [7.4 Embedding models](#74-embedding-models)
- [7.5 Vector dimensions](#75-vector-dimensions)
- [7.6 Generating embeddings in Node.js](#76-generating-embeddings-in-nodejs)
- [7.7 Similarity search: cosine, dot product, Euclidean](#77-similarity-search-cosine-dot-product-euclidean)
- [7.8 Vector normalization](#78-vector-normalization)
- [7.9 Brute-force search (and when it's enough)](#79-brute-force-search-and-when-its-enough)
- [7.10 Indexing and approximate nearest neighbor search](#710-indexing-and-approximate-nearest-neighbor-search)
- [7.11 Vector databases](#711-vector-databases)
- [7.12 Metadata filtering](#712-metadata-filtering)
- [7.13 PostgreSQL with pgvector](#713-postgresql-with-pgvector)
- [7.14 MongoDB Atlas Vector Search](#714-mongodb-atlas-vector-search)
- [7.15 Pinecone](#715-pinecone)
- [7.16 Qdrant](#716-qdrant)
- [7.17 Weaviate](#717-weaviate)
- [7.18 Chroma](#718-chroma)
- [7.19 How to choose a vector database](#719-how-to-choose-a-vector-database)
- [7.20 Embedding use cases beyond search](#720-embedding-use-cases-beyond-search)
- [7.21 Embeddings in production](#721-embeddings-in-production)
- [Common mistakes](#common-mistakes) · [Summary](#summary) · [Revision checklist](#revision-checklist) · [Related files](#related-files)

---

## 7.1 What embeddings are

🟢 **Essential** · `[Concept]`

**In simple English:** an **embedding** is a list of numbers (a vector) that represents the **meaning**
of a piece of content. Content with similar meaning gets similar vectors.

**Terminology**

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Term                   │ Meaning                                   │
╞════════════════════════╪═══════════════════════════════════════════╡
│ Embedding / embedding  │ Fixed-length `number[]` representing      │
│ vector                 │ content                                   │
├────────────────────────┼───────────────────────────────────────────┤
│ Embedding model        │ Neural network that maps content →        │
│                        │ embedding                                 │
├────────────────────────┼───────────────────────────────────────────┤
│ Dimensions             │ Length of the vector (e.g. 384, 768,      │
│                        │ 1,024, 1,536, 3,072)                      │
├────────────────────────┼───────────────────────────────────────────┤
│ Vector space /         │ The "space" all vectors from one model    │
│ embedding space        │ live in                                   │
├────────────────────────┼───────────────────────────────────────────┤
│ Semantic similarity    │ How close two meanings are, measured by   │
│                        │ vector similarity                         │
├────────────────────────┼───────────────────────────────────────────┤
│ Nearest neighbors      │ The stored vectors closest to a query     │
│                        │ vector                                    │
├────────────────────────┼───────────────────────────────────────────┤
│ Top-k                  │ The k most similar results                │
└────────────────────────┴───────────────────────────────────────────┘
```

**🧩 Full Stack analogy:** think of an embedding as **GPS coordinates for meaning**. Two restaurants in
the same street have close coordinates; "refund policy" and "how do I get my money back" have close
embeddings. A vector database is like a geospatial index that answers "what's near this point?"

**🎯 Senior insight:** an embedding is only meaningful **relative to other embeddings from the same
model**. A vector from model A compared with a vector from model B is noise, even if both have 1,024
dimensions.

---

## 7.2 Why embeddings are needed

🟢 **Essential** · `[Concept]`

**The problem:** traditional search matches **words**, not **meaning**.

```text
┌────────────────┬───────────────────┬────────────────┬──────────────┐
│ User searches  │ Document says     │ Keyword search │ Semantic     │
│                │                   │ (SQL `LIKE`,   │ search       │
│                │                   │ basic          │ (embeddings) │
│                │                   │ full-text)     │              │
╞════════════════╪═══════════════════╪════════════════╪══════════════╡
│ "get my money  │ "Refund policy:   │ No shared      │ Found        │
│ back"          │ request a refund  │ words          │              │
│                │ within 30 days"   │                │              │
├────────────────┼───────────────────┼────────────────┼──────────────┤
│ "laptop won't  │ "Troubleshooting: │ No             │ Yes          │
│ turn on"       │ device does not   │                │              │
│                │ power up"         │                │              │
├────────────────┼───────────────────┼────────────────┼──────────────┤
│ "cancel        │ "How to stop your │ No             │ Yes          │
│ subscription"  │ monthly plan"     │                │              │
├────────────────┼───────────────────┼────────────────┼──────────────┤
│ "ERR_4031"     │ "Error ERR_4031:  │ Exact match    │ (!) Often    │
│                │ payment token     │                │ weak         │
│                │ expired"          │                │              │
├────────────────┼───────────────────┼────────────────┼──────────────┤
│ "invoice       │ Invoice record    │ Yes            │ No           │
│ INV-2026-0042" │                   │                │              │
└────────────────┴───────────────────┴────────────────┴──────────────┘
```

**What embeddings solve:** synonyms, paraphrases, typos (partially), cross-language matches (with
multilingual models), and conceptual queries ("cheap gift for a coffee lover").

**What they don't solve:** exact identifiers, codes, numbers, rare jargon, and precise filters ("orders
from last week"). That's why production search combines **semantic + keyword + structured filters**
(hybrid search, Part 8.10).

**Where you'll use them:** semantic search, RAG retrieval (Part 8), recommendations, deduplication,
classification, clustering and anomaly detection (7.20).

---

## 7.3 Text-to-vector conversion and semantic meaning

🟢 **Essential** · `[Concept]`

```mermaid
flowchart LR
    subgraph Ingestion["Ingestion (once per document / on change)"]
        D["Documents<br/>FAQ, policies, products"] --> CH["Split into chunks<br/>(Part 8)"]
        CH --> EM1["Embedding model"]
        EM1 --> V["Vectors + metadata<br/>{id, text, source, tenantId}"]
        V --> DB[("Vector database<br/>+ ANN index")]
    end
    subgraph Query["Query (every search)"]
        Q["User query<br/>'get my money back'"] --> EM2["Same embedding model"]
        EM2 --> QV["Query vector"]
        QV --> S{"Nearest-neighbor search<br/>+ metadata filter"}
        DB --> S
        S --> R["Top-k chunks with scores"]
    end
```

**How to read it:** there are two pipelines. **Ingestion** runs when content is created or changes:
content is chunked, embedded, and stored with metadata. **Query** runs per search: the query is embedded
with the **same model**, then the database finds the closest stored vectors, filtered by metadata (for
example, only this tenant's documents).

**How the model captures "meaning" (intuition):** embedding models are trained with **contrastive
learning**. They see huge numbers of pairs that should be close (a question and its answer, a title and
its article, a sentence and its paraphrase) and pairs that should be far apart, and are trained to pull
matching pairs together and push others away. After training, position in the space encodes topic,
intent, style and other properties. 🔵 *Training details are an ML-engineer topic.*

**What "similar" means depends on the model's training.** Some models are tuned for *question → answer
passage* retrieval; others for *sentence ↔ sentence* similarity; others for code. Pick a model trained for
your task (7.4).

**Asymmetric retrieval:** a short question ("refund window?") and a long passage that answers it are
different kinds of text. Many models therefore ask you to mark the input type, for example
`input_type: "query" | "document"` (Voyage, Cohere), a task type (Gemini), or a text prefix such as
`"query: "` / `"passage: "` (some open models). Using the wrong type or omitting it can noticeably lower
retrieval quality. **Read the model card.**

---

## 7.4 Embedding models

🟢 **Essential** · `[Provider API]` + `[Concept]`

**Options (November 2026; verify current model names and prices)**

```text
┌─────────────┬──────────────────────────┬───────────────────────────┐
│ Provider /  │ Example models           │ Notes                     │
│ source      │                          │                           │
╞═════════════╪══════════════════════════╪═══════════════════════════╡
│ OpenAI      │ `text-embedding-3-small` │ `dimensions` parameter    │
│             │ (1,536 dims),            │ shortens vectors; widely  │
│             │ `text-embedding-3-large` │ used                      │
│             │ (3,072 dims)             │                           │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Google      │ Gemini embedding models  │ Task types (retrieval     │
│ Gemini      │                          │ query/document,           │
│             │                          │ similarity,               │
│             │                          │ classification);          │
│             │                          │ configurable output       │
│             │                          │ dimensions                │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Voyage AI   │ `voyage-*` general,      │ Anthropic's recommended   │
│             │ code, legal, finance,    │ embedding partner         │
│             │ multilingual models      │ (Anthropic has no         │
│             │                          │ embedding API of its      │
│             │                          │ own); `input_type`        │
│             │                          │ query/document            │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Cohere      │ Embed (multilingual,     │ `input_type`; strong      │
│             │ multimodal)              │ multilingual support      │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Jina AI     │ Jina embeddings          │ Long-context and          │
│             │                          │ multilingual options      │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Open-weight │ BGE, E5, GTE, Nomic,     │ Free, run locally or      │
│ (Hugging    │ `all-MiniLM-L6-v2` (384  │ self-host; data stays in  │
│ Face)       │ dims) via Sentence       │ your infrastructure       │
│             │ Transformers /           │                           │
│             │ Transformers.js          │                           │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Cloud       │ Bedrock, Vertex AI,      │ Same models inside your   │
│ platforms   │ Azure                    │ cloud account             │
└─────────────┴──────────────────────────┴───────────────────────────┘
```

⚠️ **Anthropic does not offer an embedding model.** If your chat model is Claude, you still need a
separate embedding provider (Voyage, OpenAI, Cohere, Gemini or open-source). That's normal: chat and
embedding models are chosen independently.

**How to choose**

```text
┌─────────────┬──────────────────────────────────────────────────────┐
│ Criterion   │ Question                                             │
╞═════════════╪══════════════════════════════════════════════════════╡
│ Retrieval   │ Build 50–200 (query → correct document) pairs and    │
│ quality on  │ measure recall@k (7.21, Part 13). Public             │
│ your data   │ leaderboards like MTEB are a starting point, not a   │
│             │ decision                                             │
├─────────────┼──────────────────────────────────────────────────────┤
│ Languages   │ Do users search in Hindi, Spanish…? Use a            │
│             │ multilingual model                                   │
├─────────────┼──────────────────────────────────────────────────────┤
│ Domain      │ Code, legal, medical, finance: domain-specific       │
│             │ models can help                                      │
├─────────────┼──────────────────────────────────────────────────────┤
│ Max input   │ Models cap input tokens per text (often 512–32K);    │
│ length      │ longer text is truncated or rejected                 │
├─────────────┼──────────────────────────────────────────────────────┤
│ Dimensions  │ Storage, memory and speed scale with dimensions      │
│             │ (7.5)                                                │
├─────────────┼──────────────────────────────────────────────────────┤
│ Cost        │ Usually very cheap per token, but re-embedding       │
│             │ millions of chunks adds up                           │
├─────────────┼──────────────────────────────────────────────────────┤
│ Data        │ Hosted API vs local model                            │
│ residency / │                                                      │
│ privacy     │                                                      │
├─────────────┼──────────────────────────────────────────────────────┤
│ Latency     │ Query embedding sits on the critical path of every   │
│             │ search (typically tens of ms)                        │
├─────────────┼──────────────────────────────────────────────────────┤
│ Stability   │ Will the model be deprecated? Changing models means  │
│             │ re-embedding everything                              │
└─────────────┴──────────────────────────────────────────────────────┘
```

**🎯 Senior insight:** the embedding model is a **schema decision**, not a config tweak. Every stored
vector is tied to it. Store `embeddingModel` (and version/dimensions) next to every vector so you can
migrate safely (7.21).

---

## 7.5 Vector dimensions

🟡 **Good to know** · `[Concept]`

**What it is:** the number of values in each vector. It is fixed by the model (some models let you
choose a smaller size).

**Trade-offs**

```text
┌──────────────────────────────────────────────┬─────────────────────┐
│ More dimensions                              │ Fewer dimensions    │
╞══════════════════════════════════════════════╪═════════════════════╡
│ Can capture more nuance (often slightly      │ Less storage and    │
│ better quality)                              │ memory              │
├──────────────────────────────────────────────┼─────────────────────┤
│ More storage: 1M vectors × 3,072 dims × 4    │ 1M × 384 × 4 bytes  │
│ bytes ≈ 12.3 GB (raw float32)                │ ≈ 1.5 GB            │
├──────────────────────────────────────────────┼─────────────────────┤
│ Slower similarity computations               │ Faster search,      │
│                                              │ smaller indexes     │
└──────────────────────────────────────────────┴─────────────────────┘
```

**Storage formula:** `bytes ≈ count × dimensions × 4` (float32), plus index overhead (HNSW indexes often
add a significant fraction on top).

**Shortening embeddings:** some models (e.g. OpenAI `text-embedding-3-*`, Gemini embeddings, and
"Matryoshka"-trained open models) are trained so that the **first N dimensions** remain useful. You can
request `dimensions: 512`, keeping most of the quality at a fraction of the storage. Re-normalize after
truncating (7.8) if you truncate manually; APIs that accept a `dimensions` parameter handle this for you.

**Quantization** 🟡: storing each dimension in fewer bits (float16, int8, or even 1 bit with *binary
quantization*) cuts memory 2–32× with some loss of accuracy. Many vector databases (pgvector `halfvec`/
`bit`, Qdrant, Weaviate, Pinecone, MongoDB Atlas) support it, often combined with **rescoring** the top
candidates using full-precision vectors.

---

## 7.6 Generating embeddings in Node.js

🟢 **Essential** · `[Provider API]` + `[Library]`

### Option A: local, free, no API key (Transformers.js)

Good for learning, prototypes, and privacy-sensitive data. Runs a small open model inside Node.

```ts
// src/embed-local.ts  ▶ Runnable: npm i @huggingface/transformers (Node 20+; downloads the model on first run)
import { pipeline } from "@huggingface/transformers";

// all-MiniLM-L6-v2: a small (384-dim) sentence-similarity model, good for demos
const extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");

export async function embedLocal(texts: string[]): Promise<number[][]> {
  // mean pooling turns per-token vectors into one vector per text; normalize → length 1 (7.8)
  const output = await extractor(texts, { pooling: "mean", normalize: true });
  return output.tolist() as number[][];
}

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0); // = cosine for normalized vectors

const [refund, moneyBack, pizza] = await embedLocal([
  "Refund policy: you can request a refund within 30 days.",
  "How do I get my money back?",
  "Best pizza places in Pune",
]);

console.log("dimensions:", refund.length);
console.log("refund vs money back:", dot(refund, moneyBack).toFixed(3));
console.log("refund vs pizza:     ", dot(refund, pizza).toFixed(3));
```

**Expected output (approximate; exact values depend on model version):**

```text
dimensions: 384
refund vs money back: ~0.5
refund vs pizza:      ~0.0
```

**What to notice:** the related pair scores much higher than the unrelated pair, even though they share
almost no words. Note also that scores are **relative**: 0.5 can be a strong match for one model and a
weak one for another. Never hard-code a threshold without testing it on your own data (7.21).

### Option B: hosted API (OpenAI embeddings)

```ts
// src/embeddings/openai-embedder.ts
import OpenAI from "openai";

export interface Embedder {
  readonly model: string;
  readonly dimensions: number;
  embed(texts: string[], kind: "query" | "document"): Promise<number[][]>;
}

export class OpenAIEmbedder implements Embedder {
  private client: OpenAI;

  constructor(
    apiKey: string,
    readonly model = "text-embedding-3-small",
    readonly dimensions = 1536,
  ) {
    this.client = new OpenAI({ apiKey, maxRetries: 3, timeout: 30_000 });
  }

  /** OpenAI embeddings don't distinguish query vs document; other providers do (input_type / task type). */
  async embed(texts: string[], _kind: "query" | "document"): Promise<number[][]> {
    if (texts.length === 0) return [];
    // Inputs must be non-empty; replace newlines (harmless, and avoids odd tokenization of formatting-only text)
    const input = texts.map((t) => t.replace(/\s+/g, " ").trim() || " ");
    const res = await this.client.embeddings.create({
      model: this.model,
      input,
      dimensions: this.dimensions,
      encoding_format: "float",
    });
    // Results carry an index; sort defensively so output order always matches input order
    return [...res.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
}
```

**Line by line**

- `Embedder` is our own interface (`[App engineering]`), so the rest of the code doesn't depend on a
  provider. The `kind` argument exists because many providers need it, even though OpenAI ignores it.
- `input` accepts an **array**: always embed in **batches** (one request for many texts), which is far
  faster and cheaper in overhead than one request per text. Providers cap batch size and total tokens per
  request; split large batches (7.21).
- `dimensions` shortens vectors for models that support it.
- Results are re-sorted by `index` so vectors always line up with inputs.

**Other providers, same shape** (`[Provider API]`, check docs for current model names):

```ts
// ✎ Gemini (fragment; @google/genai)
// const res = await ai.models.embedContent({ model: GEMINI_EMBED_MODEL, contents: texts,
//   config: { taskType: "RETRIEVAL_DOCUMENT", outputDimensionality: 768 } });
// const vectors = res.embeddings?.map((e) => e.values ?? []);
```

---

## 7.7 Similarity search: cosine, dot product, Euclidean

🟢 **Essential** · `[Concept]` (recap of Part 2.6, with database specifics)

```text
┌──────────────┬───────────────┬────────┬────────────────────────────┐
│ Metric       │ Measures      │ Better │ Use when                   │
│              │               │ is…    │                            │
╞══════════════╪═══════════════╪════════╪════════════════════════════╡
│ Cosine       │ Angle between │ Higher │ Default for text           │
│ similarity   │ vectors       │ (max   │ embeddings                 │
│              │ (direction    │ 1)     │                            │
│              │ only)         │        │                            │
├──────────────┼───────────────┼────────┼────────────────────────────┤
│ Cosine       │ Same, as a    │ Lower  │ What many databases return │
│ distance = 1 │ distance      │ (min   │                            │
│ − cosine     │               │ 0)     │                            │
│ similarity   │               │        │                            │
├──────────────┼───────────────┼────────┼────────────────────────────┤
│ Dot product  │ Direction ×   │ Higher │ Vectors are normalized     │
│ (inner       │ lengths       │        │ (then equal to cosine, and │
│ product)     │               │        │ fastest) or the model docs │
│              │               │        │ recommend it               │
├──────────────┼───────────────┼────────┼────────────────────────────┤
│ Euclidean    │ Straight-line │ Lower  │ Some image/other models;   │
│ (L2)         │ distance      │        │ equivalent ranking to      │
│ distance     │               │        │ cosine for normalized      │
│              │               │        │ vectors                    │
└──────────────┴───────────────┴────────┴────────────────────────────┘
```

**Which metric?** Use **the one the embedding model was trained for** (stated in its docs). For most
text embedding models that's cosine; if vectors are normalized, cosine, dot product and L2 give the **same
ranking**, so choose dot product for speed.

**The same metric in each database** (a frequent source of confusion):

```text
┌──────────┬──────────────┬──────────────────────────┬───────────────┐
│ Database │ Cosine       │ Dot product              │ L2            │
╞══════════╪══════════════╪══════════════════════════╪═══════════════╡
│ pgvector │ `<=>`        │ `<#>` returns negative   │ `<->`         │
│          │ returns      │ inner product (so `ORDER │               │
│          │ cosine       │ BY` ascending works)     │               │
│          │ distance     │                          │               │
├──────────┼──────────────┼──────────────────────────┼───────────────┤
│ MongoDB  │ `similarity: │ `"dotProduct"`           │ `"euclidean"` │
│ Atlas    │ "cosine"`    │                          │               │
├──────────┼──────────────┼──────────────────────────┼───────────────┤
│ Pinecone │ `metric:     │ `"dotproduct"`           │ `"euclidean"` │
│          │ "cosine"`    │                          │               │
├──────────┼──────────────┼──────────────────────────┼───────────────┤
│ Qdrant   │ `distance:   │ `"Dot"`                  │ `"Euclid"`    │
│          │ "Cosine"`    │                          │               │
├──────────┼──────────────┼──────────────────────────┼───────────────┤
│ Weaviate │ `cosine`     │ `dot`                    │ `l2-squared`  │
│          │ (returns     │                          │               │
│          │ distance)    │                          │               │
├──────────┼──────────────┼──────────────────────────┼───────────────┤
│ Chroma   │ `"cosine"`   │ `"ip"`                   │ `"l2"`        │
│          │              │                          │ (default)     │
└──────────┴──────────────┴──────────────────────────┴───────────────┘
```

⚠️ **Classic bug:** treating a **distance** as a similarity. With pgvector's `<=>`, a result of `0.12` is
*very close*, not "12% similar". Convert if you show scores: `similarity = 1 - distance`.

---

## 7.8 Vector normalization

🟡 **Good to know** · `[Concept]`

**What it is:** scaling a vector to length 1 by dividing each component by the vector's length.

```ts
// src/vectors.ts
export const dot = (a: number[], b: number[]) => {
  if (a.length !== b.length) throw new Error(`Dimension mismatch: ${a.length} vs ${b.length}`);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
export const norm = (a: number[]) => Math.sqrt(dot(a, a));
export const normalize = (a: number[]) => {
  const n = norm(a);
  if (n === 0) throw new Error("Cannot normalize a zero vector");
  return a.map((x) => x / n);
};
export const cosine = (a: number[], b: number[]) => dot(a, b) / (norm(a) * norm(b));
```

**Why it matters**

- After normalization, **dot product = cosine similarity**, and dot product is cheaper to compute.
- Some indexes and quantization methods assume normalized vectors.
- Many embedding APIs **already return normalized vectors** (for example, OpenAI documents its embeddings
  as normalized to length 1). Check, don't assume: `norm(v) ≈ 1`.
- If you **truncate** dimensions yourself (7.5), the result is no longer normalized; normalize again.

---

## 7.9 Brute-force search (and when it's enough)

🟢 **Essential** · `[Concept]` + `[App engineering]`

**What it is:** compare the query with **every** stored vector and sort. Also called **exact**,
**flat** or **k-NN** search. It returns the true nearest neighbors (100% recall).

```ts
// src/brute-force.ts  ▶ Runnable (no dependencies)
import { cosine } from "./vectors.js";

interface Item { id: string; text: string; vector: number[] }

export function topK(query: number[], items: Item[], k: number) {
  return items
    .map((item) => ({ id: item.id, text: item.text, score: cosine(query, item.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

// Toy 3-dimensional "embeddings": [refunds, shipping, account]
const items: Item[] = [
  { id: "faq-1", text: "How to request a refund", vector: [0.9, 0.1, 0.1] },
  { id: "faq-2", text: "Shipping times and tracking", vector: [0.1, 0.95, 0.05] },
  { id: "faq-3", text: "Reset your password", vector: [0.05, 0.1, 0.95] },
  { id: "faq-4", text: "Refunds for damaged deliveries", vector: [0.7, 0.6, 0.05] },
];

const query = [0.8, 0.4, 0.1]; // pretend embedding of "my package arrived broken, money back?"
console.log(topK(query, items, 2));
```

**Expected output**

```text
[
  { id: 'faq-4', text: 'Refunds for damaged deliveries', score: 0.9687376459210562 },
  { id: 'faq-1', text: 'How to request a refund', score: 0.9390942243562396 }
]
```

**Cost:** O(n × d) per query. 100K vectors × 1,536 dims ≈ 150M multiply-adds, which is tens of milliseconds
in optimized code. Fine for small datasets, too slow for millions of vectors at high QPS.

**When brute force is enough**

- Up to roughly tens of thousands of vectors (measure for your hardware and latency budget).
- When a strict metadata filter narrows candidates to a small set first (e.g. "this user's 200 notes").
- As the **ground truth** for measuring the recall of an ANN index (7.10).

---

## 7.10 Indexing and approximate nearest neighbor search

🟢 **Essential (concept)** · 🔵 internals optional · `[Concept]`

**What it is:** an **ANN (approximate nearest neighbor)** index finds *almost* the nearest neighbors
much faster than brute force, by searching only a small part of the data.

**Trade-off:** speed vs **recall** (the fraction of the true top-k that the index returns). Typical
production settings achieve high recall (often 95–99%) at a tiny fraction of brute-force cost.

### HNSW (Hierarchical Navigable Small World): the most common index

```mermaid
flowchart TB
    subgraph L2["Layer 2 (few nodes, long links)"]
        A2((A)) --- E2((E))
    end
    subgraph L1["Layer 1 (more nodes)"]
        A1((A)) --- C1((C)) --- E1((E)) --- G1((G))
    end
    subgraph L0["Layer 0 (all nodes, short links)"]
        A0((A)) --- B0((B)) --- C0((C)) --- D0((D)) --- E0((E)) --- F0((F)) --- G0((G)) --- H0((H))
    end
    A2 -.-> A1
    E2 -.-> E1
    A1 -.-> A0
    C1 -.-> C0
    E1 -.-> E0
    G1 -.-> G0
```

**How to read it:** vectors are nodes in a graph, linked to their near neighbors. The top layers are
sparse "highways" for big jumps; the bottom layer contains every vector. A search starts at the top,
greedily moves toward the query, drops a layer, and repeats, like flying to the right city, then driving to
the street, then walking to the house.

**🧩 Full Stack analogy:** a skip list, but in many dimensions.

**Key HNSW parameters**

```text
┌───────────────────┬───────────────────┬────────────────────────────┐
│ Parameter         │ Meaning           │ Higher value →             │
╞═══════════════════╪═══════════════════╪════════════════════════════╡
│ `m`               │ Links per node    │ Better recall, more        │
│                   │                   │ memory, slower build       │
├───────────────────┼───────────────────┼────────────────────────────┤
│ `ef_construction` │ Candidate list    │ Better index quality,      │
│                   │ size while        │ slower build               │
│                   │ building          │                            │
├───────────────────┼───────────────────┼────────────────────────────┤
│ `ef_search`       │ Candidate list    │ Better recall, slower      │
│ (query time)      │ size while        │ queries (the main runtime  │
│                   │ searching         │ knob)                      │
└───────────────────┴───────────────────┴────────────────────────────┘
```

### Other index types (awareness)

```text
┌──────────────┬─────────────────────┬───────────────────────────────┐
│ Index        │ Idea                │ Notes                         │
╞══════════════╪═════════════════════╪═══════════════════════════════╡
│ IVF /        │ Cluster vectors     │ Faster build, less memory     │
│ IVFFlat      │ into lists; search  │ than HNSW; needs data present │
│              │ only the nearest    │ before building; recall       │
│              │ clusters (`probes`) │ depends on `lists`/`probes`   │
├──────────────┼─────────────────────┼───────────────────────────────┤
│ Flat         │ Brute force         │ Exact; for small sets         │
├──────────────┼─────────────────────┼───────────────────────────────┤
│ DiskANN /    │ Graph index stored  │ Very large datasets with less │
│ disk-based   │ mostly on SSD       │ RAM                           │
├──────────────┼─────────────────────┼───────────────────────────────┤
│ Product /    │ Compressed vectors  │ Combine with any index to cut │
│ scalar /     │                     │ memory                        │
│ binary       │                     │                               │
│ quantization │                     │                               │
└──────────────┴─────────────────────┴───────────────────────────────┘
```

**🎯 Senior insight:** measure recall. Take 100 real queries, compute exact top-10 by brute force,
compare with your index's top-10, and tune `ef_search`. A misconfigured index silently returns worse
results, and the LLM then answers from the wrong documents.

---

## 7.11 Vector databases

🟢 **Essential** · `[Concept]`

**What it is:** a database (or database feature) that stores vectors with metadata and supports fast
similarity search, usually with ANN indexes, metadata filtering, and CRUD operations.

**What a vector database adds over "an array of vectors"**

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Capability              │ Why you need it                          │
╞═════════════════════════╪══════════════════════════════════════════╡
│ ANN indexes             │ Millisecond search over millions of      │
│                         │ vectors                                  │
├─────────────────────────┼──────────────────────────────────────────┤
│ Metadata storage &      │ Tenant isolation, permissions,           │
│ filtering               │ categories, dates (7.12)                 │
├─────────────────────────┼──────────────────────────────────────────┤
│ CRUD & upserts          │ Keep vectors in sync when documents      │
│                         │ change or are deleted                    │
├─────────────────────────┼──────────────────────────────────────────┤
│ Persistence,            │ It's production data                     │
│ replication, backups    │                                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ Hybrid search (some)    │ Combine keyword (BM25) and vector scores │
│                         │ (Part 8)                                 │
├─────────────────────────┼──────────────────────────────────────────┤
│ Multi-tenancy features  │ Namespaces/partitions per customer       │
├─────────────────────────┼──────────────────────────────────────────┤
│ Scaling                 │ Sharding, replicas, serverless           │
└─────────────────────────┴──────────────────────────────────────────┘
```

**Two families**

```text
┌────────────────────────────────────────────────────────────────────┐
│ Family: Vector features in your existing database                  │
╞══════════╤═════════════════════════════════════════════════════════╡
│ Examples │ PostgreSQL + pgvector, MongoDB Atlas Vector Search,     │
│          │ Elasticsearch/OpenSearch, Redis, Supabase (Postgres)    │
├──────────┼─────────────────────────────────────────────────────────┤
│ Pros     │ One database: joins/transactions with app data,         │
│          │ existing backups, auth and ops; no sync pipeline        │
├──────────┼─────────────────────────────────────────────────────────┤
│ Cons     │ Very large scale or specialized features may need       │
│          │ tuning                                                  │
├──────────┴─────────────────────────────────────────────────────────┤
│ Family: Dedicated vector databases                                 │
╞══════════╤═════════════════════════════════════════════════════════╡
│ Examples │ Pinecone, Qdrant, Weaviate, Chroma, Milvus, LanceDB     │
├──────────┼─────────────────────────────────────────────────────────┤
│ Pros     │ Built for vectors: advanced quantization, filtering,    │
│          │ hybrid search, scale                                    │
├──────────┼─────────────────────────────────────────────────────────┤
│ Cons     │ Another system to run/pay for; keep in sync with your   │
│          │ source of truth                                         │
├──────────┴─────────────────────────────────────────────────────────┤
│ Family: (library, not a database)                                  │
╞══════════╤═════════════════════════════════════════════════════════╡
│ Examples │ FAISS, hnswlib                                          │
├──────────┼─────────────────────────────────────────────────────────┤
│ Pros     │ Fast in-process indexes                                 │
├──────────┼─────────────────────────────────────────────────────────┤
│ Cons     │ No persistence/filtering/CRUD by themselves             │
└──────────┴─────────────────────────────────────────────────────────┘
```

**🧩 Full Stack analogy:** it's the same decision as "Postgres full-text search vs Elasticsearch". Start
with what your database already offers; move to a dedicated system when scale or features demand it.

---

## 7.12 Metadata filtering

🟢 **Essential** · `[Concept]`

**What it is:** restricting vector search to records matching conditions, such as
`tenantId = 'acme' AND language = 'en' AND docType IN ('policy','faq')`.

**Why it's essential**

- **Security:** in multi-tenant apps, the filter is **the access-control boundary**. Forgetting it means
  user A's question retrieves user B's documents, and the LLM happily summarizes them. (Part 12, 14)
- **Relevance:** only current documents, the right product, the user's language.
- **Performance:** fewer candidates.

**Pre-filtering vs post-filtering**

```mermaid
flowchart LR
    subgraph Post["Post-filtering (naive)"]
        P1["ANN search: top 10"] --> P2["Apply filter"] --> P3["Maybe only 1 result left ⚠️"]
    end
    subgraph Pre["Filtered search (correct)"]
        F1["Filter applied during the ANN search"] --> F2["Top 10 that match the filter ✅"]
    end
```

**How to read it:** if you search first and filter afterwards, a selective filter (one tenant among
thousands) can leave you with few or zero results, even when many matching documents exist. Use the
database's **filtered search** support: native filters in Pinecone, Qdrant, Weaviate and Chroma; `filter`
fields declared in the MongoDB Atlas index; and in pgvector, a `WHERE` clause with enough candidates
(raise `hnsw.ef_search`, enable iterative index scans in pgvector 0.8+, use partial indexes or
partitioning per tenant for very selective filters).

**Metadata to store with every vector**

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Field                          │ Purpose                           │
╞════════════════════════════════╪═══════════════════════════════════╡
│ `tenantId` / `userId` /        │ Access control filter             │
│ `aclGroups`                    │                                   │
├────────────────────────────────┼───────────────────────────────────┤
│ `sourceId`, `sourceType`,      │ Citations; deletion when the      │
│ `url`/`path`                   │ source is deleted                 │
├────────────────────────────────┼───────────────────────────────────┤
│ `chunkIndex`                   │ Ordering; neighbor expansion      │
│                                │ (Part 8)                          │
├────────────────────────────────┼───────────────────────────────────┤
│ `text` (or a pointer to it)    │ What you send to the LLM          │
├────────────────────────────────┼───────────────────────────────────┤
│ `contentHash`                  │ Skip re-embedding unchanged       │
│                                │ content                           │
├────────────────────────────────┼───────────────────────────────────┤
│ `embeddingModel`, `dimensions` │ Safe model migrations             │
├────────────────────────────────┼───────────────────────────────────┤
│ `language`, `docType`, `tags`, │ Relevance filters, freshness      │
│ `updatedAt`                    │                                   │
└────────────────────────────────┴───────────────────────────────────┘
```

---

## 7.13 PostgreSQL with pgvector

🟢 **Essential** · `[Library]`

**What it is:** an open-source PostgreSQL extension adding a `vector` column type, distance operators and
ANN indexes (HNSW and IVFFlat). Available on most managed Postgres services (AWS RDS/Aurora, Google Cloud
SQL/AlloyDB, Azure, Supabase, Neon).

**Why it's a great default:** vectors live next to your relational data, so you get **joins,
transactions, row-level security, backups and SQL filtering** for free.

### Schema

```sql
-- migrations/001_vectors.sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE document_chunks (
  id              BIGSERIAL PRIMARY KEY,
  tenant_id       TEXT        NOT NULL,
  source_id       TEXT        NOT NULL,
  chunk_index     INT         NOT NULL,
  content         TEXT        NOT NULL,
  content_hash    TEXT        NOT NULL,
  metadata        JSONB       NOT NULL DEFAULT '{}',
  embedding_model TEXT        NOT NULL,
  embedding       vector(1536) NOT NULL,          -- dimension must match the model
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_id, chunk_index)
);

-- ANN index for cosine distance (match the operator class to the query operator!)
CREATE INDEX document_chunks_embedding_hnsw
  ON document_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- B-tree index for the tenant filter
CREATE INDEX document_chunks_tenant ON document_chunks (tenant_id);
```

**Line by line**

- `vector(1536)` fixes the dimension; inserting a different length fails, which protects you from mixing models.
- The HNSW index uses `vector_cosine_ops`, so it accelerates queries using `<=>` (cosine distance). An
  index with `vector_l2_ops` would **not** be used by a `<=>` query.
- `UNIQUE (tenant_id, source_id, chunk_index)` makes re-ingestion an idempotent **upsert**.
- `content_hash` lets ingestion skip unchanged chunks (no re-embedding cost).

### A `VectorStore` interface

Both pgvector and MongoDB implementations below follow this interface, so retrieval code (Part 8) is
database-agnostic.

```ts
// src/vector-store/types.ts
export interface ChunkRecord {
  tenantId: string;
  sourceId: string;
  chunkIndex: number;
  content: string;
  contentHash: string;
  metadata: Record<string, unknown>;
  embeddingModel: string;
  embedding: number[];
}

export interface SearchResult {
  sourceId: string;
  chunkIndex: number;
  content: string;
  metadata: Record<string, unknown>;
  score: number; // similarity: higher is better, normalized across stores
}

export interface VectorStore {
  upsert(records: ChunkRecord[]): Promise<void>;
  search(params: { tenantId: string; embedding: number[]; topK: number; filter?: { sourceIds?: string[] } }): Promise<SearchResult[]>;
  deleteBySource(tenantId: string, sourceId: string): Promise<void>;
}
```

### pgvector implementation

```ts
// src/vector-store/pgvector-store.ts
import pg from "pg";
import pgvector from "pgvector/pg";
import type { ChunkRecord, SearchResult, VectorStore } from "./types.js";

export async function createPgPool(connectionString: string) {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // Teach node-postgres to parse/serialize the vector type on every new connection
  pool.on("connect", (client) => pgvector.registerTypes(client).catch(() => undefined));
  return pool;
}

export class PgVectorStore implements VectorStore {
  constructor(private pool: pg.Pool, private efSearch = 100) {}

  async upsert(records: ChunkRecord[]): Promise<void> {
    if (records.length === 0) return;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const r of records) {
        await client.query(
          `INSERT INTO document_chunks
             (tenant_id, source_id, chunk_index, content, content_hash, metadata, embedding_model, embedding, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
           ON CONFLICT (tenant_id, source_id, chunk_index) DO UPDATE SET
             content = EXCLUDED.content, content_hash = EXCLUDED.content_hash, metadata = EXCLUDED.metadata,
             embedding_model = EXCLUDED.embedding_model, embedding = EXCLUDED.embedding, updated_at = now()`,
          [r.tenantId, r.sourceId, r.chunkIndex, r.content, r.contentHash, r.metadata, r.embeddingModel, pgvector.toSql(r.embedding)],
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async search({ tenantId, embedding, topK, filter }: Parameters<VectorStore["search"]>[0]): Promise<SearchResult[]> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Per-transaction tuning: larger ef_search → better recall (especially with WHERE filters), slower
      await client.query(`SET LOCAL hnsw.ef_search = ${Math.floor(this.efSearch)}`);
      const { rows } = await client.query<{
        source_id: string; chunk_index: number; content: string; metadata: Record<string, unknown>; distance: number;
      }>(
        `SELECT source_id, chunk_index, content, metadata, embedding <=> $1 AS distance
           FROM document_chunks
          WHERE tenant_id = $2
            AND ($3::text[] IS NULL OR source_id = ANY($3))
          ORDER BY embedding <=> $1
          LIMIT $4`,
        [pgvector.toSql(embedding), tenantId, filter?.sourceIds ?? null, topK],
      );
      await client.query("COMMIT");
      return rows.map((r) => ({
        sourceId: r.source_id,
        chunkIndex: r.chunk_index,
        content: r.content,
        metadata: r.metadata,
        score: 1 - Number(r.distance), // cosine distance → similarity
      }));
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteBySource(tenantId: string, sourceId: string): Promise<void> {
    await this.pool.query("DELETE FROM document_chunks WHERE tenant_id = $1 AND source_id = $2", [tenantId, sourceId]);
  }
}
```

**Line by line**

- `pgvector.registerTypes` / `pgvector.toSql` convert between JS arrays and Postgres `vector` values.
- All values are **parameterized** (`$1`, `$2`, …); never interpolate user input into SQL. The only
  interpolated value, `ef_search`, is a number from our own config, forced to an integer.
- `SET LOCAL` applies only inside the transaction, so it doesn't leak to other queries on the pooled connection.
- `ORDER BY embedding <=> $1 LIMIT k` is the pattern the HNSW index accelerates. The `WHERE tenant_id`
  filter is applied **during** the index scan; for very selective filters, raise `ef_search` or enable
  pgvector 0.8's iterative scans (`SET LOCAL hnsw.iterative_scan = relaxed_order`) so you still get k results.
- The upsert loops inside one transaction. For bulk ingestion of thousands of rows, use multi-row inserts
  or `COPY` for speed.

---

## 7.14 MongoDB Atlas Vector Search

🟢 **Essential** · `[Library]`

**What it is:** vector search built into MongoDB Atlas via a **vector search index** and the
`$vectorSearch` aggregation stage. (MongoDB has also been bringing search and vector search to self-managed
deployments; check the current docs for your version and edition.)

**Why it matters for you:** if your app already uses MongoDB, you can store chunks and vectors next to
your other collections and query them with the aggregation pipeline you know.

### Index definition

Vector search indexes are **search indexes** (separate from normal B-tree indexes), defined in JSON and
built asynchronously.

```ts
// src/vector-store/mongo-index.ts  ▶ Run once (or define the index in Atlas UI / Terraform)
import { MongoClient } from "mongodb";

const client = new MongoClient(process.env.MONGODB_URI!);
await client.connect();
const chunks = client.db("app").collection("document_chunks");

await chunks.createSearchIndex({
  name: "chunk_vector_index",
  type: "vectorSearch",
  definition: {
    fields: [
      { type: "vector", path: "embedding", numDimensions: 1536, similarity: "cosine" },
      { type: "filter", path: "tenantId" },   // fields you filter on MUST be declared as filter fields
      { type: "filter", path: "sourceId" },
    ],
  },
});
console.log("Index build started (it becomes queryable once its status is READY).");
await client.close();
```

### MongoDB implementation of `VectorStore`

```ts
// src/vector-store/mongo-store.ts
import type { Collection, Document } from "mongodb";
import type { ChunkRecord, SearchResult, VectorStore } from "./types.js";

interface ChunkDoc extends Omit<ChunkRecord, "embedding"> {
  embedding: number[];
  updatedAt: Date;
}

export class MongoVectorStore implements VectorStore {
  constructor(private collection: Collection<ChunkDoc>, private indexName = "chunk_vector_index") {}

  async upsert(records: ChunkRecord[]): Promise<void> {
    if (records.length === 0) return;
    await this.collection.bulkWrite(
      records.map((r) => ({
        updateOne: {
          filter: { tenantId: r.tenantId, sourceId: r.sourceId, chunkIndex: r.chunkIndex },
          update: { $set: { ...r, updatedAt: new Date() } },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }

  async search({ tenantId, embedding, topK, filter }: Parameters<VectorStore["search"]>[0]): Promise<SearchResult[]> {
    const vectorFilter: Document = { tenantId: { $eq: tenantId } };
    if (filter?.sourceIds?.length) vectorFilter.sourceId = { $in: filter.sourceIds };

    const pipeline: Document[] = [
      {
        $vectorSearch: {
          index: this.indexName,
          path: "embedding",
          queryVector: embedding,
          numCandidates: Math.max(100, topK * 20), // ANN candidates to consider; higher → better recall, slower
          limit: topK,
          filter: vectorFilter,                   // applied during the search (pre-filter)
        },
      },
      {
        $project: {
          _id: 0, sourceId: 1, chunkIndex: 1, content: 1, metadata: 1,
          score: { $meta: "vectorSearchScore" },  // for cosine: normalized to 0..1, higher = more similar
        },
      },
    ];
    return this.collection.aggregate<SearchResult>(pipeline).toArray();
  }

  async deleteBySource(tenantId: string, sourceId: string): Promise<void> {
    await this.collection.deleteMany({ tenantId, sourceId });
  }
}
```

**Line by line**

- Upsert uses a normal unique key `(tenantId, sourceId, chunkIndex)`. Create a regular unique index on
  those fields for idempotent ingestion.
- `$vectorSearch` must be the **first stage** of the pipeline.
- `numCandidates` is the ANN search breadth (similar to `ef_search`). A common starting point is 10–20× `limit`.
- `filter` only works on fields declared as `filter` in the index definition, and is applied during the search.
- `vectorSearchScore` is a similarity score (higher is better). For cosine, MongoDB normalizes it to 0–1.
- Index changes are **eventually consistent**: a just-inserted document becomes searchable shortly after,
  not instantly. Tests that insert and immediately search need to wait for the index.

---

## 7.15 Pinecone

🟡 **Good to know** · `[Library]`

**What it is:** a fully managed, serverless vector database. No servers or index tuning; you pay for
storage and read/write units.

```text
┌───────────────────────────────────┬────────────────────────────────┐
│ Strengths                         │ Considerations                 │
╞═══════════════════════════════════╪════════════════════════════════╡
│ Zero ops; scales automatically    │ Separate system to keep in     │
│                                   │ sync with your DB; vendor      │
│                                   │ lock-in                        │
├───────────────────────────────────┼────────────────────────────────┤
│ Namespaces for multi-tenancy (one │ Metadata size limits per       │
│ namespace per tenant)             │ record                         │
├───────────────────────────────────┼────────────────────────────────┤
│ Metadata filtering, sparse-dense  │ Pricing at very high volume;   │
│ hybrid search, integrated         │ data residency choices limited │
│ embedding & reranking options     │ to offered regions             │
└───────────────────────────────────┴────────────────────────────────┘
```

```ts
// src/vector-store/pinecone-example.ts
import { Pinecone } from "@pinecone-database/pinecone";

const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY! });
// Index created beforehand (console or pc.createIndex) with dimension 1536 and metric "cosine"
const index = pc.index<{ sourceId: string; content: string }>({ name: "support-chunks" });

export async function pineconeDemo(tenantId: string, docVector: number[], queryVector: number[]) {
  const ns = index.namespace(tenantId); // tenant isolation: queries never cross namespaces

  await ns.upsert({ records: [{ id: "faq-1#0", values: docVector, metadata: { sourceId: "faq-1", content: "How to request a refund..." } }] });

  const res = await ns.query({ vector: queryVector, topK: 5, includeMetadata: true });
  return res.matches.map((m) => ({ id: m.id, score: m.score, content: m.metadata?.content }));
}
```

**Note:** Pinecone's SDK API has changed across major versions (e.g. how `upsert` and `index()` take
their arguments). The shape above matches the current SDK; check the version you install.

---

## 7.16 Qdrant

🟡 **Good to know** · `[Library]`

**What it is:** an open-source vector database written in Rust. Self-host (Docker/Kubernetes) or use
Qdrant Cloud.

```text
┌─────────────────────────────────────────────────┬──────────────────┐
│ Strengths                                       │ Considerations   │
╞═════════════════════════════════════════════════╪══════════════════╡
│ Fast, efficient; rich payload (metadata)        │ You operate it   │
│ filtering with payload indexes                  │ if self-hosted   │
├─────────────────────────────────────────────────┼──────────────────┤
│ Quantization (scalar, binary, product),         │ Another data     │
│ multi-vector, sparse vectors for hybrid search  │ store to sync    │
├─────────────────────────────────────────────────┼──────────────────┤
│ Good multi-tenancy patterns (payload-based      │                  │
│ partitioning)                                   │                  │
└─────────────────────────────────────────────────┴──────────────────┘
```

```ts
// src/vector-store/qdrant-example.ts
import { QdrantClient } from "@qdrant/js-client-rest";

const qdrant = new QdrantClient({ url: process.env.QDRANT_URL ?? "http://localhost:6333", apiKey: process.env.QDRANT_API_KEY });

export async function qdrantDemo(tenantId: string, docVector: number[], queryVector: number[]) {
  const name = "support_chunks";
  if (!(await qdrant.collectionExists(name)).exists) {
    await qdrant.createCollection(name, { vectors: { size: docVector.length, distance: "Cosine" } });
    // Index the tenant field so filtered search stays fast
    await qdrant.createPayloadIndex(name, { field_name: "tenantId", field_schema: "keyword" });
  }

  await qdrant.upsert(name, {
    wait: true,
    points: [{ id: 1, vector: docVector, payload: { tenantId, sourceId: "faq-1", content: "How to request a refund..." } }],
  });

  const res = await qdrant.query(name, {
    query: queryVector,
    limit: 5,
    filter: { must: [{ key: "tenantId", match: { value: tenantId } }] },
    with_payload: true,
  });
  return res.points.map((p) => ({ id: p.id, score: p.score, content: p.payload?.content }));
}
```

(Point IDs must be unsigned integers or UUIDs. Map your own string IDs to UUIDs, e.g. a UUIDv5 of
`tenantId:sourceId:chunkIndex`.)

---

## 7.17 Weaviate

🟡 **Good to know** · `[Library]`

**What it is:** an open-source vector database with a schema of **collections** and properties, built-in
**hybrid search** (BM25 + vector), optional **vectorizer modules** (it can call embedding providers for
you), multi-tenancy, and GraphQL/gRPC APIs. Self-hosted or Weaviate Cloud.

```ts
// src/vector-store/weaviate-example.ts
import weaviate from "weaviate-client";

export async function weaviateDemo(queryVector: number[], tenantId: string) {
  const client = await weaviate.connectToWeaviateCloud(process.env.WEAVIATE_URL!, {
    authCredentials: new weaviate.ApiKey(process.env.WEAVIATE_API_KEY!),
  });
  try {
    // Collection "SupportChunk" created beforehand with multi-tenancy enabled
    const chunks = client.collections.get("SupportChunk").withTenant(tenantId);
    const res = await chunks.query.nearVector(queryVector, { limit: 5, returnMetadata: ["distance"] });
    return res.objects.map((o) => ({ content: o.properties.content, distance: o.metadata?.distance }));
  } finally {
    await client.close();
  }
}
```

**Distinctive feature:** `chunks.query.hybrid("refund damaged item", { alpha: 0.5 })` blends keyword and
vector relevance in one call (Part 8.10).

---

## 7.18 Chroma

🟡 **Good to know** · `[Library]`

**What it is:** an open-source, developer-friendly vector database, popular for **prototyping and local
development**. Runs in-process (Python), as a local server, or as Chroma Cloud.

```ts
// src/vector-store/chroma-example.ts
import { ChromaClient } from "chromadb";

// Local server started with `chroma run` (default http://localhost:8000)
const chroma = new ChromaClient({ host: "localhost", port: 8000 });

export async function chromaDemo(tenantId: string, docVector: number[], queryVector: number[]) {
  // We supply our own embeddings, so no embedding function is attached to the collection
  const collection = await chroma.getOrCreateCollection({ name: "support_chunks", embeddingFunction: null });

  await collection.upsert({
    ids: [`${tenantId}:faq-1:0`],
    embeddings: [docVector],
    documents: ["How to request a refund..."],
    metadatas: [{ tenantId, sourceId: "faq-1" }],
  });

  const res = await collection.query({ queryEmbeddings: [queryVector], nResults: 5, where: { tenantId } });
  return res.ids[0].map((id, i) => ({ id, document: res.documents[0][i], distance: res.distances?.[0]?.[i] }));
}
```

**Typical role:** fast to start, great in notebooks and demos. For production, evaluate its operational
model (or Chroma Cloud) against your scale, durability and multi-tenancy needs.

---

## 7.19 How to choose a vector database

🟢 **Essential** · `[App engineering]`

```mermaid
flowchart TD
    A["Need vector search"] --> B{"Already on PostgreSQL<br/>or MongoDB Atlas?"}
    B -- Yes --> C{"Vectors < ~10–50M and<br/>latency/QPS needs moderate?"}
    C -- Yes --> D["✅ Use pgvector / Atlas Vector Search<br/>(one database, joins, transactions, existing ops)"]
    C -- No --> E["Benchmark: tuned pgvector/Atlas vs dedicated DB"]
    B -- No --> F{"Want zero ops?"}
    F -- Yes --> G["Managed: Pinecone, Qdrant Cloud,<br/>Weaviate Cloud, Atlas"]
    F -- No --> H{"Need built-in hybrid search,<br/>advanced quantization, self-hosting?"}
    H -- Yes --> I["Qdrant / Weaviate / Milvus (self-hosted)"]
    H -- No --> J["Prototype: Chroma or in-memory"]
```

**How to read it:** the strongest default for a full stack team is **the database you already run**. Move
to a dedicated vector database when benchmarks on *your* data show you need its scale, features or
performance. The thresholds are rough; measure.

**Comparison**

```text
┌────────────────────────────────────────────────────────────────────┐
│ Type                                                               │
╞══════════════════════════╤═════════════════════════════════════════╡
│ pgvector                 │ Postgres extension                      │
├──────────────────────────┼─────────────────────────────────────────┤
│ MongoDB Atlas Vector     │ Built into Atlas                        │
│ Search                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Pinecone                 │ Managed SaaS                            │
├──────────────────────────┼─────────────────────────────────────────┤
│ Qdrant                   │ OSS DB + cloud                          │
├──────────────────────────┼─────────────────────────────────────────┤
│ Weaviate                 │ OSS DB + cloud                          │
├──────────────────────────┼─────────────────────────────────────────┤
│ Chroma                   │ OSS DB + cloud                          │
├──────────────────────────┴─────────────────────────────────────────┤
│ Ops burden                                                         │
╞══════════════════════════╤═════════════════════════════════════════╡
│ pgvector                 │ Your Postgres                           │
├──────────────────────────┼─────────────────────────────────────────┤
│ MongoDB Atlas Vector     │ Managed                                 │
│ Search                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Pinecone                 │ None                                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Qdrant                   │ Self-host or managed                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Weaviate                 │ Self-host or managed                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Chroma                   │ Low (dev)                               │
├──────────────────────────┴─────────────────────────────────────────┤
│ Joins/transactions with app data                                   │
╞══════════════════════════╤═════════════════════════════════════════╡
│ pgvector                 │ SQL                                     │
├──────────────────────────┼─────────────────────────────────────────┤
│ MongoDB Atlas Vector     │ Aggregation pipeline                    │
│ Search                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Pinecone                 │ No                                      │
├──────────────────────────┼─────────────────────────────────────────┤
│ Qdrant                   │ No                                      │
├──────────────────────────┼─────────────────────────────────────────┤
│ Weaviate                 │ No                                      │
├──────────────────────────┼─────────────────────────────────────────┤
│ Chroma                   │ No                                      │
├──────────────────────────┴─────────────────────────────────────────┤
│ Metadata filtering                                                 │
╞══════════════════════════╤═════════════════════════════════════════╡
│ pgvector                 │ SQL `WHERE` (tune for selectivity)      │
├──────────────────────────┼─────────────────────────────────────────┤
│ MongoDB Atlas Vector     │ Declared filter fields                  │
│ Search                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Pinecone                 │ Yes                                     │
├──────────────────────────┼─────────────────────────────────────────┤
│ Qdrant                   │ Rich                                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Weaviate                 │ Yes                                     │
├──────────────────────────┼─────────────────────────────────────────┤
│ Chroma                   │ Basic                                   │
├──────────────────────────┴─────────────────────────────────────────┤
│ Hybrid (keyword + vector)                                          │
╞══════════════════════════╤═════════════════════════════════════════╡
│ pgvector                 │ With Postgres full-text + fusion (Part  │
│                          │ 8)                                      │
├──────────────────────────┼─────────────────────────────────────────┤
│ MongoDB Atlas Vector     │ With Atlas Search + fusion              │
│ Search                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Pinecone                 │ sparse-dense                            │
├──────────────────────────┼─────────────────────────────────────────┤
│ Qdrant                   │ sparse vectors                          │
├──────────────────────────┼─────────────────────────────────────────┤
│ Weaviate                 │ built-in                                │
├──────────────────────────┼─────────────────────────────────────────┤
│ Chroma                   │ Limited                                 │
├──────────────────────────┴─────────────────────────────────────────┤
│ Multi-tenancy                                                      │
╞══════════════════════════╤═════════════════════════════════════════╡
│ pgvector                 │ Rows/RLS/partitions                     │
├──────────────────────────┼─────────────────────────────────────────┤
│ MongoDB Atlas Vector     │ Filter fields                           │
│ Search                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Pinecone                 │ Namespaces                              │
├──────────────────────────┼─────────────────────────────────────────┤
│ Qdrant                   │ Payload partitioning                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Weaviate                 │ Native tenants                          │
├──────────────────────────┼─────────────────────────────────────────┤
│ Chroma                   │ Collections/metadata                    │
├──────────────────────────┴─────────────────────────────────────────┤
│ Best for                                                           │
╞══════════════════════════╤═════════════════════════════════════════╡
│ pgvector                 │ Postgres shops, ≤ tens of millions of   │
│                          │ vectors                                 │
├──────────────────────────┼─────────────────────────────────────────┤
│ MongoDB Atlas Vector     │ Mongo shops (your stack)                │
│ Search                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Pinecone                 │ Zero-ops scale                          │
├──────────────────────────┼─────────────────────────────────────────┤
│ Qdrant                   │ Performance, filtering, self-host       │
├──────────────────────────┼─────────────────────────────────────────┤
│ Weaviate                 │ Hybrid search, schema, modules          │
├──────────────────────────┼─────────────────────────────────────────┤
│ Chroma                   │ Prototypes, local dev                   │
└──────────────────────────┴─────────────────────────────────────────┘
```

**Decision criteria checklist:** existing stack · vector count and growth · QPS and latency SLO ·
filtering selectivity (multi-tenant?) · hybrid search need · data residency/compliance · ops capacity ·
cost at projected scale · backup/restore and DR · team familiarity.

**🎯 Senior insight:** the hard part of production vector search is rarely the database. It's
**keeping vectors in sync with source data**, **access control**, **retrieval quality evaluation**, and
**model migrations**. A dedicated vector DB adds a sync pipeline to solve; your existing DB often doesn't.

---

## 7.20 Embedding use cases beyond search

🟡 **Good to know** · `[Concept]`

```text
┌─────────────────┬────────────────────────┬─────────────────────────┐
│ Use case        │ How                    │ Example                 │
╞═════════════════╪════════════════════════╪═════════════════════════╡
│ Semantic search │ Nearest neighbors of a │ Help-center search      │
│                 │ query                  │                         │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ RAG retrieval   │ Search → feed results  │ Part 8                  │
│                 │ to an LLM              │                         │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Recommendations │ Nearest neighbors of   │ "Similar products",     │
│                 │ an item or             │ "related articles"      │
│                 │ user-profile vector    │                         │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Deduplication   │ Pairs with similarity  │ Detect duplicate        │
│                 │ above a threshold      │ tickets or              │
│                 │                        │ near-identical products │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Classification  │ Nearest labelled       │ Route tickets without   │
│                 │ examples (k-NN) or a   │ an LLM call, at a       │
│                 │ small classifier on    │ fraction of the cost    │
│                 │ embeddings             │ and latency             │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Clustering      │ Group vectors          │ Discover top complaint  │
│                 │ (k-means, HDBSCAN)     │ themes this week        │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Anomaly         │ Items far from all     │ Unusual transactions or │
│ detection       │ clusters               │ messages                │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Semantic        │ Reuse an LLM answer    │ Part 16                 │
│ caching         │ for a near-identical   │                         │
│                 │ earlier question       │                         │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Tool / route    │ Match the query to     │ Choosing which of 200   │
│ selection       │ tool or route          │ tools to show an agent  │
│                 │ descriptions           │ (Part 9)                │
└─────────────────┴────────────────────────┴─────────────────────────┘
```

**Example: zero-LLM ticket classification with k-NN**

```ts
// src/knn-classify.ts
import { cosine } from "./vectors.js";

interface Labelled { label: string; vector: number[] }

/** Majority vote among the k most similar labelled examples. */
export function knnClassify(query: number[], examples: Labelled[], k = 5): { label: string; confidence: number } {
  const nearest = examples
    .map((e) => ({ label: e.label, score: cosine(query, e.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
  const votes = new Map<string, number>();
  for (const n of nearest) votes.set(n.label, (votes.get(n.label) ?? 0) + 1);
  const [label, count] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
  return { label, confidence: count / nearest.length };
}
```

**🎯 Senior insight:** for high-volume classification, "embed + nearest labelled examples" can be 10–100×
cheaper and faster than an LLM call, and fully deterministic for a given index. Use an LLM for the
low-confidence cases only.

---

## 7.21 Embeddings in production

🟢 **Essential** · `[App engineering]`

### A production embedding service

```ts
// src/embeddings/embedding-service.ts
import { createHash } from "node:crypto";
import type { Embedder } from "./openai-embedder.js";

export const contentHash = (text: string) => createHash("sha256").update(text).digest("hex");

/**
 * Wraps an Embedder with batching and an in-process cache for query embeddings.
 * (Use Redis for a shared cache across servers.)
 */
export class EmbeddingService {
  private queryCache = new Map<string, number[]>();

  constructor(private embedder: Embedder, private batchSize = 96, private maxCacheEntries = 5_000) {}

  get model() { return this.embedder.model; }

  /** Embed many documents in batches; preserves input order. */
  async embedDocuments(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize);
      const vectors = await this.embedder.embed(batch, "document");
      if (vectors.length !== batch.length) throw new Error("Embedding count mismatch");
      for (const v of vectors) {
        if (v.length !== this.embedder.dimensions) throw new Error(`Expected ${this.embedder.dimensions} dims, got ${v.length}`);
      }
      out.push(...vectors);
    }
    return out;
  }

  /** Query embeddings are on the critical path of every search: cache repeated queries. */
  async embedQuery(text: string): Promise<number[]> {
    const key = `${this.embedder.model}:${contentHash(text.trim().toLowerCase())}`;
    const cached = this.queryCache.get(key);
    if (cached) return cached;
    const [vector] = await this.embedder.embed([text], "query");
    if (this.queryCache.size >= this.maxCacheEntries) {
      this.queryCache.delete(this.queryCache.keys().next().value!); // evict oldest (simple FIFO)
    }
    this.queryCache.set(key, vector);
    return vector;
  }
}
```

**Line by line**

- **Batching** keeps request counts low and stays under provider limits on inputs per request.
- **Dimension checks** catch model/config mismatches before bad vectors reach the database.
- **Query cache** keyed by model + normalized text: popular searches skip the embedding call entirely.
  The model is part of the key so a model change never returns stale vectors.
- `contentHash` is also used at ingestion: if a chunk's hash is unchanged, skip re-embedding it.

### Production checklist

```text
┌────────────┬───────────────────────────────────────────────────────┐
│ Concern    │ Practice                                              │
╞════════════╪═══════════════════════════════════════════════════════╡
│ Sync with  │ Re-embed on create/update; delete vectors when the    │
│ source     │ source is deleted (`deleteBySource`); run a periodic  │
│ data       │ reconciliation job                                    │
├────────────┼───────────────────────────────────────────────────────┤
│ Idempotent │ Upsert by `(tenant, source, chunkIndex)`; skip        │
│ ingestion  │ unchanged `contentHash`                               │
├────────────┼───────────────────────────────────────────────────────┤
│ Background │ Ingestion runs in workers (Part 6.20), never in the   │
│ processing │ request path                                          │
├────────────┼───────────────────────────────────────────────────────┤
│ Rate       │ Batch, retry with backoff, cap concurrency per        │
│ limits &   │ provider                                              │
│ retries    │                                                       │
├────────────┼───────────────────────────────────────────────────────┤
│ Access     │ Tenant/ACL metadata on every vector; filter in every  │
│ control    │ query (Part 12, 14)                                   │
├────────────┼───────────────────────────────────────────────────────┤
│ Model      │ Store `embeddingModel` per vector; never mix models   │
│ versioning │ in one index                                          │
├────────────┼───────────────────────────────────────────────────────┤
│ Model      │ Create a new column/collection/index → backfill with  │
│ migration  │ the new model in the background → dual-read and       │
│            │ compare on an eval set → switch reads → delete the    │
│            │ old vectors                                           │
├────────────┼───────────────────────────────────────────────────────┤
│ Quality    │ Golden set of (query → relevant chunk IDs); track     │
│ evaluation │ recall@k and MRR on every change of model, chunking   │
│            │ or index settings (Part 13)                           │
├────────────┼───────────────────────────────────────────────────────┤
│ Similarity │ Calibrate on real data; scores aren't comparable      │
│ thresholds │ across models; often better to always take top-k and  │
│            │ let a reranker/LLM judge relevance (Part 8)           │
├────────────┼───────────────────────────────────────────────────────┤
│ Cost       │ Embedding cost ≈ total tokens × price; re-embedding a │
│            │ corpus is a planned operation; cache queries          │
├────────────┼───────────────────────────────────────────────────────┤
│ Privacy    │ Embeddings are derived from user content and can leak │
│            │ information about it (inversion attacks can           │
│            │ reconstruct approximate text), so treat them with the │
│            │ same sensitivity as the source text; include them in  │
│            │ deletion workflows                                    │
├────────────┼───────────────────────────────────────────────────────┤
│ Monitoring │ Embedding latency, error rate, index size, query      │
│            │ latency p95, recall on the eval set (Part 17)         │
└────────────┴───────────────────────────────────────────────────────┘
```

**Evaluating retrieval in 10 lines** (preview of Part 13):

```ts
// src/eval-recall.ts
import type { VectorStore } from "./vector-store/types.js";
import type { EmbeddingService } from "./embeddings/embedding-service.js";

/** recall@k = fraction of queries where at least one relevant source appears in the top k. */
export async function recallAtK(
  cases: { query: string; relevantSourceIds: string[] }[],
  store: VectorStore, embeddings: EmbeddingService, tenantId: string, k = 5,
): Promise<number> {
  let hits = 0;
  for (const c of cases) {
    const results = await store.search({ tenantId, embedding: await embeddings.embedQuery(c.query), topK: k });
    if (results.some((r) => c.relevantSourceIds.includes(r.sourceId))) hits++;
  }
  return hits / cases.length;
}
```

---

## Common mistakes

```text
┌───────────────────┬─────────────────────┬──────────────────────────┐
│ (!) Mistake       │ Consequence         │ Instead                  │
╞═══════════════════╪═════════════════════╪══════════════════════════╡
│ Different         │ Meaningless         │ Same model + version for │
│ embedding models  │ similarity          │ both; store model name   │
│ for documents and │                     │ per vector               │
│ queries           │                     │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Ignoring          │ Lower retrieval     │ Follow the model card    │
│ `input_type`/task │ quality             │ (query vs document)      │
│ type/prefix       │                     │                          │
│ requirements      │                     │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Treating distance │ Results inverted or │ Know each DB's metric    │
│ as similarity     │ thresholds wrong    │ output; convert          │
│                   │                     │ consistently             │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Index operator    │ Index silently      │ `vector_cosine_ops` ↔    │
│ class ≠ query     │ unused → slow       │ `<=>`; check `EXPLAIN`   │
│ operator          │ sequential scans    │                          │
│ (pgvector)        │                     │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Filtering after   │ Few or zero results │ Filtered search          │
│ ANN search        │ for selective       │ (declared filter fields, │
│                   │ filters             │ `ef_search`, iterative   │
│                   │                     │ scans)                   │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Missing tenant    │ Cross-tenant data   │ Mandatory filter in the  │
│ filter            │ leak through the    │ `VectorStore` API (as    │
│                   │ LLM                 │ above: `tenantId` is     │
│                   │                     │ required)                │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Embedding one     │ Slow, rate-limited  │ Batch                    │
│ text per request  │ ingestion           │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Embedding in the  │ Timeouts, poor UX   │ Background workers       │
│ request path      │                     │                          │
│ during ingestion  │                     │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Never deleting    │ Deleted documents   │ Delete by source;        │
│ vectors           │ still answer        │ reconciliation job       │
│                   │ questions; privacy  │                          │
│                   │ violations          │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Hard-coded        │ Too strict or too   │ Calibrate on your eval   │
│ similarity        │ loose for your      │ set                      │
│ threshold copied  │ model               │                          │
│ from a blog       │                     │                          │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Choosing a        │ Extra sync pipeline │ Start with               │
│ dedicated vector  │ and ops             │ pgvector/Atlas if you're │
│ DB by default     │                     │ already on them;         │
│                   │                     │ benchmark                │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ No retrieval      │ Silent quality      │ recall@k on a golden set │
│ evaluation        │ regressions         │ in CI                    │
├───────────────────┼─────────────────────┼──────────────────────────┤
│ Pure vector       │ Misses exact        │ Hybrid search (Part 8)   │
│ search for        │ matches             │                          │
│ IDs/codes         │                     │                          │
└───────────────────┴─────────────────────┴──────────────────────────┘
```

---

## Summary

- An **embedding** is a vector representing meaning; similar meanings → nearby vectors, **only within one model's space**.
- Embeddings fix keyword search's synonym/paraphrase problem but are weak on exact IDs, so combine them with keyword search and filters.
- Choose embedding models by **retrieval quality on your data**, language, domain, dimensions, cost and privacy. Anthropic has no embedding API; pair Claude with Voyage, OpenAI, Cohere, Gemini or open models.
- **Cosine similarity** is the default; for normalized vectors cosine, dot product and L2 rank identically. Know whether your database returns a **distance or a similarity**.
- **Brute force** is exact and fine for small sets; **ANN indexes (HNSW)** trade a little recall for huge speedups. Tune and **measure recall**.
- **Metadata filtering** is both relevance and **security**; use filtered search, not post-filtering.
- **pgvector** and **MongoDB Atlas Vector Search** are strong defaults when you already run Postgres or MongoDB; Pinecone, Qdrant, Weaviate and Chroma serve zero-ops, performance, hybrid-search and prototyping needs.
- Production embeddings need batching, idempotent upserts, deletion, model versioning and migration, access control, and retrieval evaluation.

---

## Revision checklist

- [ ] I can explain what an embedding is and why vectors from different models can't be compared.
- [ ] I can give three queries where semantic search beats keyword search and two where it loses.
- [ ] I can draw the ingestion and query pipelines for vector search.
- [ ] I know what `input_type` / task type means and why it matters.
- [ ] I can estimate storage for N vectors of D dimensions and name two ways to reduce it.
- [ ] I can generate embeddings locally (Transformers.js) and via an API, in batches.
- [ ] I can explain cosine vs dot product vs L2 and which pgvector operator returns what.
- [ ] I can explain how HNSW works at a high level and what `ef_search` trades off.
- [ ] I can explain pre-filtering vs post-filtering and why tenant filters are a security boundary.
- [ ] I can write a pgvector schema with the correct HNSW operator class and a filtered top-k query.
- [ ] I can define a MongoDB Atlas vector index with filter fields and write a `$vectorSearch` pipeline.
- [ ] I can choose between pgvector, Atlas, Pinecone, Qdrant, Weaviate and Chroma and justify it.
- [ ] I can describe a safe embedding-model migration.
- [ ] I can measure recall@k for a retrieval setup.

---

## Related files

- Previous: [06-FullStack-GenAI-Development.md](06-FullStack-GenAI-Development.md)
- Foundations: [02-AI-and-ML-Foundations.md](02-AI-and-ML-Foundations.md) (vectors, similarity)
- Next: [08-RAG.md](08-RAG.md): chunking, hybrid search, reranking, generation with citations
- Data lifecycle and access control: [12-Database-and-AI-Data-Management.md](12-Database-and-AI-Data-Management.md)
- Retrieval evaluation: [13-AI-Evaluation-and-Testing.md](13-AI-Evaluation-and-Testing.md)
- Semantic caching: [16-Cost-and-Performance-Optimization.md](16-Cost-and-Performance-Optimization.md)
- Back to: [00-README.md](00-README.md)

**Sources (checked November 2026)**

- OpenAI embeddings guide (models, `dimensions`, normalization) — https://developers.openai.com/api/docs
- Anthropic embeddings guidance (Voyage AI partnership) — https://platform.claude.com/docs/en/build-with-claude/embeddings
- Google Gemini embeddings — https://ai.google.dev/gemini-api/docs
- Voyage AI docs — https://docs.voyageai.com · Cohere Embed — https://docs.cohere.com
- Hugging Face Transformers.js — https://huggingface.co/docs/transformers.js · MTEB leaderboard — https://huggingface.co/spaces/mteb/leaderboard
- pgvector (operators, HNSW/IVFFlat, iterative scans) — https://github.com/pgvector/pgvector · Node client — https://github.com/pgvector/pgvector-node
- MongoDB Atlas Vector Search (`$vectorSearch`, index definition, filters, scores) — https://www.mongodb.com/docs/atlas/atlas-vector-search/
- Pinecone docs — https://docs.pinecone.io · Qdrant docs — https://qdrant.tech/documentation · Weaviate docs — https://weaviate.io/developers/weaviate · Chroma docs — https://docs.trychroma.com
- Malkov & Yashunin, *Efficient and robust approximate nearest neighbor search using HNSW graphs* (2016) — https://arxiv.org/abs/1603.09320
- Kusupati et al., *Matryoshka Representation Learning* (2022) — https://arxiv.org/abs/2205.13147
- Morris et al., *Text Embeddings Reveal (Almost) As Much As Text* (embedding inversion, 2023) — https://arxiv.org/abs/2310.06816
