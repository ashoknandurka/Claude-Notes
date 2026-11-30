# Master Prompt: Create My Complete GenAI Handbook for a Full Stack Engineer

> Saved for continuing the handbook. To generate the next file, ask:
> "Generate `<NN-File-Name>.md` following master-prompt.md and the style of the existing files."

Act as an expert Generative AI engineer, Senior Full Stack Engineer, AI application architect, technical interviewer, and technical documentation writer.

Your task is to create a **complete, beginner-friendly Generative AI Engineering handbook specifically designed for a Full Stack Software Engineer.**

I want to learn Generative AI from absolute zero and create permanent technical notes that I can use throughout my software development career.

My goal is to become a Senior Full Stack Engineer who can confidently design, develop, integrate, secure, evaluate, and deploy production-ready GenAI applications.

## 1. My background

- I have approximately 5 years of software development experience.
- My primary stack is React, TypeScript, Node.js, Express, and MongoDB.
- I understand frontend development, backend development, REST APIs, databases, authentication, and application architecture.
- I am completely new to Generative AI.
- I do not know AI, ML, deep learning, LLMs, embeddings, RAG, or AI agents.

Teach me GenAI from absolute zero. Use my existing software engineering knowledge to explain new concepts through familiar examples from frontend and backend development. Do not teach JavaScript, TypeScript, React, or Node.js from scratch.

## 2. Primary reference

Use https://roadmap.sh/ai-engineer as the primary reference. Prioritize topics directly relevant to Full Stack GenAI development. Explain foundational AI/ML only to the depth required for application engineering. Cover LLM integration, RAG, agents, and production architecture in detail. Include advanced concepts when important for senior-level decisions. Clearly identify topics that are optional or primarily relevant to ML Engineers and AI Researchers. Focus on practical GenAI application engineering rather than AI research or model training.

## 3. My learning objective

Build real-world GenAI features: AI chat applications, AI-powered search, document question-answering, RAG-based knowledge assistants, AI customer support, AI agents that use external tools, AI features in existing web apps, AI workflow automation, AI apps connected to databases and external APIs. Make them reliable, secure, scalable, cost-efficient, and maintainable.

## 4. Teaching approach

For every concept: (1) what it is in simple English, (2) why it exists, (3) what problem it solves, (4) how it works, (5) terminology, (6) analogy, (7) beginner example, (8) practical Full Stack example, (9) step-by-step explanation, (10) diagrams/tables/flowcharts, (11) common mistakes, (12) limitations and trade-offs, (13) when to use / not use, (14) production usage, (15) what a senior engineer should understand. Simple English without sacrificing technical accuracy. Assume no AI terminology.

## 5. Complete syllabus

- **Part 1 GenAI fundamentals:** AI, ML, DL, GenAI, LLM, pretrained model, inference, training, token, prompt, model API, traditional vs AI-powered software, AI Engineer vs ML Engineer vs Full Stack GenAI Engineer; relationship diagram.
- **Part 2 Essential AI/ML foundations:** probability, statistics, vectors, matrices, dot product, vector similarity, neural networks, training vs inference, supervised/unsupervised, deep learning, NLP, embeddings — intuitively; mark deep vs high-level.
- **Part 3 LLM fundamentals:** LLM, text generation, next-token prediction, tokenization, context window, parameters, weights, transformer & attention (conceptual), pretraining, fine-tuning overview, inference, temperature, top-p, max output tokens, hallucinations, limitations, knowledge limitations, open vs proprietary; request-to-response flow diagram.
- **Part 4 LLM providers and API integration:** providers, hosted APIs, OpenAI, Anthropic, Gemini, open-source, hosting, model selection, capabilities, context window, latency, pricing, token usage, privacy, rate limits, API keys, env vars, auth, sending prompts, responses, streaming, structured outputs, JSON, errors, retries, timeouts, fallback; Node.js + TypeScript integration; distinguish provider-specific from general concepts.
- **Part 5 Prompt engineering:** system/user prompts, roles, structure, zero-shot, few-shot, role, contextual, templates, variables, output constraints, structured outputs, JSON schema, versioning, optimization, prompt injection, mistakes; poor vs improved prompts; why prompting alone is insufficient.
- **Part 6 Full Stack GenAI:** Frontend (chat UI, message state, history, streaming, SSE, WebSockets overview, loading/error/retry, markdown & code rendering, feedback, cancel, long responses, UX patterns). Backend (LLM service layer, routes, validation, prompt construction, SDK integration, streaming, token tracking, conversation management, errors, rate limiting, authn/authz, cancellation, background processing, logging). Separate AI logic from controllers; recommended architecture.
- **Part 7 Embeddings & vector DBs:** embeddings, text-to-vector, semantic meaning, models, dimensions, similarity search, cosine, dot product, normalization, vector DBs, metadata filtering, indexing, ANN; Pinecone, Qdrant, Weaviate, Chroma, pgvector; how to choose; diagram.
- **Part 8 RAG:** from zero — ingestion, loading, extraction, chunking, size, overlap, embeddings, storage, retrieval, context construction, augmentation, generation, citations, quality, limitations; flowchart; hybrid/keyword/semantic search, reranking, query rewriting, metadata filtering, context optimization, parent-child, multi-query; basic vs advanced; Node.js/TS RAG backend.
- **Part 9 Agents & tool calling:** agent, LLM app vs agent, architecture, tool/function calling, instructions, state, planning, execution, observation, feedback loops, orchestration, single/multi-agent, limitations, reliability; tool schemas, validation, permissions, execution, responses, errors, loops, max limits; when normal workflows are better.
- **Part 10 MCP:** what/why, architecture, clients, servers, tools, resources, prompts, discovery, execution, local/remote, security, auth, permissions, MCP vs REST, MCP vs function calling; full stack integration examples.
- **Part 11 Frameworks:** LangChain, LangGraph, LlamaIndex, Vercel AI SDK, provider SDKs, Hugging Face — what, why, abstractions, pros/cons, when to use, when direct API is better.
- **Part 12 Database & AI data:** MongoDB, PostgreSQL, vector DBs, conversation history, user AI data, document storage, metadata, retrieval access control, connection management, caching, lifecycle, deletion, privacy; database architecture.
- **Part 13 Evaluation & testing:** why different, unit tests, integration, mocking LLMs, testing prompts/structured outputs/RAG/tool calling, golden datasets, regression, metrics, groundedness, faithfulness, relevance, accuracy, hallucination eval, human eval, LLM-as-judge, user feedback; Node.js testing.
- **Part 14 Security:** direct/indirect prompt injection, sensitive data, PII, input/output validation, tool security, agent permissions, RAG security, retrieval access control, API keys, rate limiting, abuse, moderation, secure logging, privacy, best practices; checklist.
- **Part 15 Production architecture:** architecture, frontend/backend responsibilities, API gateway, provider integration, AI service layer, prompt management, retrieval services, vector DBs, caches, background jobs, queues, streaming, DB integration, errors, retries, circuit breakers, rate limiting, fallback, scaling, HA, reliability; diagrams for AI chat, RAG assistant, AI search, agent with tools, production backend.
- **Part 16 Cost & performance:** token pricing, input/output/embedding costs, model selection, prompt/context optimization, semantic & response caching, streaming, latency, parallel calls, batching, rate limits, throughput, routing, cost monitoring, quality vs cost.
- **Part 17 Observability:** logs, prompt logs, token tracking, latency, error rates, model performance, retrieval metrics, cost metrics, distributed tracing, OpenTelemetry, monitoring, debugging, incident management.
- **Part 18 Senior interview reference:** for every major topic — what seniors understand, expected concepts, misconceptions, trade-offs, follow-ups, how to explain. Reasoning, not one-liners.

## 6. Less attention

Training from scratch, maths derivations, research-level DL, new transformer architectures, foundation-model training, distributed training, GPU kernels, advanced RL, research-level fine-tuning — high level only, marked optional/advanced.

## 7. Documentation requirements

Separate Markdown file per major topic (00-README … 18-Interview-Reference). Each file: title, TOC if large, detailed explanations, diagrams, code, comparison tables, common mistakes, best practices, summary & revision checklist, related files. README: roadmap, sequence, file descriptions, dependencies, how to study. **No empty files or placeholder notes.**

## 8. Diagrams

Mermaid flowcharts, architecture, sequence and data-flow diagrams, tables, step-by-step flows. Explain every diagram in simple English. No decorative diagrams.

## 9. Code

Modern idiomatic TypeScript/Node.js; React for frontend; Express for backend. Syntactically correct, necessary imports, line-by-line explanation, expected output, error handling, secure practices, env vars for keys, current official SDKs, pseudocode clearly marked. Distinguish AI concepts / provider APIs / third-party libraries / framework abstractions / application-level engineering.

## 10. Accuracy

Prefer official docs (OpenAI, Anthropic, Google AI, Hugging Face, LangChain, LangGraph, LlamaIndex, MCP, Node.js) and foundational papers. Include links, mention version-specific behavior, separate established concepts from evolving practices, never invent APIs, verify latest stable docs for fast-moving tools.

## 11. Completeness

Do not reduce depth of later sections. Explain both how to use and how it works. Consistent terminology and formatting.

## 12. Generation stages

1. **Planning** — analyze roadmap, TOC, file structure, sequence, prerequisites, essential vs optional.
2. **Creation** — one complete file at a time, in learning order, consistent across files.
3. **Quality review** — missing topics, incorrect explanations, inconsistent terms, missing diagrams, outdated APIs, duplicates, incomplete sections; final completeness checklist.

If a response limit is reached, stop at a clear file boundary and state which file comes next. Never silently skip sections.
