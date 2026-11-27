# Python Handbook — Table of Contents & Learning Roadmap

> A permanent reference for learning Python from zero to confident intermediate/advanced level,
> written for a developer coming from JavaScript / TypeScript / MERN.

---

## How to use this handbook

- Each **Part** lives in its own Markdown file (`01-…md` to `14-…md`).
- Each Part is split into numbered **chapters** (e.g. `1.8 Variables and naming conventions`).
- Every Part ends with: **Key takeaways → Important syntax → Common mistakes → Practice questions → Answers → Revision checklist**.
- 🟨 **JS/TS comparison** boxes show how a concept maps to what you already know.
- ⚠️ marks a common mistake. ✅ marks a best practice.
- All code targets **modern Python 3 (3.10+)**. Version-specific features are labelled, e.g. *(3.12+)*.

### Status

| File | Part | Status |
|---|---|---|
| [01-python-fundamentals.md](01-python-fundamentals.md) | Part 1: Python fundamentals | ✅ Written |
| [02-data-structures.md](02-data-structures.md) | Part 2: Python data structures | ✅ Written (concise) |
| [03-control-flow-and-iteration.md](03-control-flow-and-iteration.md) | Part 3: Control flow and iteration | ✅ Written |
| [04-functions.md](04-functions.md) | Part 4: Functions | ✅ Written (concise) |
| [05-object-oriented-programming.md](05-object-oriented-programming.md) | Part 5: Object-oriented programming | 📝 Outline — next to generate |
| [06-error-handling-and-debugging.md](06-error-handling-and-debugging.md) | Part 6: Error handling and debugging | 📝 Outline |
| [07-modules-packages-and-environments.md](07-modules-packages-and-environments.md) | Part 7: Modules, packages, and environments | 📝 Outline |
| [08-file-handling-and-data-processing.md](08-file-handling-and-data-processing.md) | Part 8: File handling and data processing | 📝 Outline |
| [09-advanced-python-concepts.md](09-advanced-python-concepts.md) | Part 9: Advanced Python concepts | 📝 Outline |
| [10-standard-library.md](10-standard-library.md) | Part 10: Python standard library | 📝 Outline |
| [11-professional-python-code.md](11-professional-python-code.md) | Part 11: Writing professional Python code | 📝 Outline |
| [12-backend-development.md](12-backend-development.md) | Part 12: Python for backend development | 📝 Outline |
| [13-ai-and-llm-development.md](13-ai-and-llm-development.md) | Part 13: Python for AI and LLM development | 📝 Outline |
| [14-reference-and-revision.md](14-reference-and-revision.md) | Part 14: Reference and revision | 📝 Outline |

The original master prompt used to generate this handbook is saved in [master-prompt.md](master-prompt.md).

---

## Detailed table of contents

### Part 1 — Python fundamentals
1.1 What is Python? · 1.2 What Python is used for · 1.3 Installation and setup · 1.4 The Python interpreter · 1.5 Running Python programs · 1.6 Python files and modules · 1.7 Comments · 1.8 Variables and naming conventions · 1.9 Dynamic typing · 1.10 Data types · 1.11 Type conversion · 1.12 Operators · 1.13 Input and output · 1.14 String formatting · 1.15 Basic debugging

### Part 2 — Python data structures
2.1 Strings · 2.2 Lists · 2.3 Tuples · 2.4 Sets · 2.5 Dictionaries · 2.6 Nested data structures · 2.7 Time-complexity summary · 2.8 Comparison with JS arrays, objects, Maps and Sets

### Part 3 — Control flow and iteration
3.1 if / elif / else · 3.2 for loops · 3.3 while loops · 3.4 range() · 3.5 break and continue · 3.6 pass · 3.7 enumerate() · 3.8 zip() · 3.9 Comprehensions (list, dict, set) · 3.10 Conditional expressions · 3.11 Iterables and iterators · 3.12 Generators · 3.13 yield · 3.14 match / case *(3.10+)*

### Part 4 — Functions
4.1 Defining and calling functions · 4.2 Parameters and arguments · 4.3 Positional and keyword arguments · 4.4 Default arguments · 4.5 \*args and \*\*kwargs · 4.6 Return values · 4.7 Scope (LEGB) · 4.8 Local and global variables · 4.9 Lambda functions · 4.10 First-class functions · 4.11 Higher-order functions · 4.12 Closures · 4.13 Recursion · 4.14 Decorators · 4.15 Type hints · 4.16 Docstrings

### Part 5 — Object-oriented programming
5.1 Classes and objects · 5.2 Attributes and methods · 5.3 `__init__()` · 5.4 `self` · 5.5 Instance, class and static methods · 5.6 Encapsulation · 5.7 Inheritance · 5.8 Polymorphism · 5.9 Abstraction · 5.10 Method overriding · 5.11 Composition · 5.12 Properties · 5.13 Magic / dunder methods · 5.14 Dataclasses · 5.15 SOLID principles in Python · 5.16 Python OOP vs JS/TS classes

### Part 6 — Error handling and debugging
6.1 Syntax errors · 6.2 Runtime errors · 6.3 Exceptions · 6.4 try / except / else / finally · 6.5 raise · 6.6 Custom exceptions · 6.7 Exception hierarchy · 6.8 Debugging techniques · 6.9 Logging · 6.10 Best practices

### Part 7 — Modules, packages, and environments
7.1 import and from-import · 7.2 Creating custom modules · 7.3 Packages · 7.4 `__init__.py` · 7.5 The standard library · 7.6 pip · 7.7 Virtual environments · 7.8 requirements.txt · 7.9 pyproject.toml · 7.10 Dependency management (pip, uv, Poetry) · 7.11 Package installation · 7.12 Project structure · 7.13 `if __name__ == "__main__"`

### Part 8 — File handling and data processing
8.1 Reading and writing files · 8.2 Text files · 8.3 CSV files · 8.4 JSON files · 8.5 Working with paths · 8.6 pathlib · 8.7 File modes · 8.8 Context managers · 8.9 The with statement · 8.10 Environment variables · 8.11 Basic regular expressions · 8.12 Date and time handling

### Part 9 — Advanced Python concepts
9.1 Mutable vs immutable objects · 9.2 References and object identity · 9.3 Shallow vs deep copy · 9.4 Memory management · 9.5 Garbage collection · 9.6 Hashing · 9.7 Equality vs identity · 9.8 Iterators and generators in depth · 9.9 Context managers in depth · 9.10 Decorators in depth · 9.11 Descriptors · 9.12 MRO · 9.13 Multiple inheritance · 9.14 Abstract base classes · 9.15 Protocols · 9.16 Concurrency basics · 9.17 Threading · 9.18 Multiprocessing · 9.19 Async programming · 9.20 async / await · 9.21 asyncio

### Part 10 — Python standard library
os · sys · pathlib · math · random · collections · itertools · functools · datetime · time · json · csv · re · logging · subprocess · shutil · typing · enum · statistics

### Part 11 — Writing professional Python code
PEP 8 · Naming conventions · Clean code · Readability · Type annotations · Code organization · Linting · Formatting · Testing fundamentals · pytest · Unit testing · Mocking · Test coverage · Code review practices · Common anti-patterns

### Part 12 — Python for backend development
HTTP fundamentals · REST APIs · Making API requests · requests and httpx · FastAPI fundamentals · Routes and endpoints · Request/response handling · Path and query parameters · Request body validation · Pydantic · Middleware · Authentication basics · JWT · Database connectivity · SQL and ORM basics · MongoDB with Python · Async API development · API testing · Environment configuration · FastAPI vs Express

### Part 13 — Python for AI and LLM development
NumPy · Pandas · Data processing · Working with APIs · JSON handling · HTTP requests · Environment variables and API keys · LLM API integration · LLM application fundamentals · Embeddings · Vector databases · RAG · LangChain and similar frameworks · AI application architecture

### Part 14 — Reference and revision
Syntax reference · Built-in functions · Built-in types · String / list / dict / set / tuple methods · Important stdlib functions · Exception types · File operations · Type hints · Terminology · Glossary · Cheat sheet

---

## Recommended learning sequence

```mermaid
flowchart TD
    P1[Part 1: Fundamentals] --> P2[Part 2: Data structures]
    P2 --> P3[Part 3: Control flow]
    P3 --> P4[Part 4: Functions]
    P4 --> P6[Part 6: Errors & debugging]
    P4 --> P5[Part 5: OOP]
    P5 --> P7[Part 7: Modules & environments]
    P6 --> P7
    P7 --> P8[Part 8: Files & data]
    P8 --> P10[Part 10: Standard library]
    P10 --> P11[Part 11: Professional code & testing]
    P11 --> P9[Part 9: Advanced concepts]
    P9 --> P12[Part 12: Backend / FastAPI]
    P9 --> P13[Part 13: AI & LLM]
    P14[Part 14: Reference] -.use any time.-> P1
```

| Stage | Parts | Goal | Suggested time |
|---|---|---|---|
| 1. Foundations | 1–3 | Read and write basic Python scripts | 1–2 weeks |
| 2. Building blocks | 4–6 | Write functions and classes, handle errors | 2 weeks |
| 3. Real projects | 7, 8, 10 | Set up projects, use files and the stdlib | 1–2 weeks |
| 4. Professional | 11 | Lint, format, type-check, test | 1 week |
| 5. Deep Python | 9 | Understand the object model, concurrency, async | 2 weeks |
| 6. Specialisation | 12, 13 | Build APIs and AI/LLM apps | 3–4 weeks |

✅ **Tip for JS developers:** Parts 1–4 will feel familiar conceptually. Focus on the *differences*: indentation as syntax, truthiness rules, mutable default arguments, `is` vs `==`, and how iteration works (no index-based `for` loop).
