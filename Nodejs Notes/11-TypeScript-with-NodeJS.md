# Chapter 11 — TypeScript with Node.js

> **Goal:** set up TypeScript for a Node.js backend the way it works in late 2026 (TypeScript 7, Node's type stripping, the TypeScript 6
> compatibility package), configure it strictly, and use types where they pay off most: domain models, generics, typed Express handlers,
> requests, responses and errors.
>
> **Prerequisites:** [Chapter 5](05-Express-and-API-Development.md) (Express and Zod) and [chapter 10](10-Testing-and-Code-Quality.md)
> (testing and ESLint). [Section 1.6](01-NodeJS-Fundamentals.md#16-the-nodejs-runtime) introduced running `.ts` files with Node.
>
> **Code:** [examples/11-typescript/](examples/11-typescript/), with TypeScript 7.0.2, the TypeScript 6 compatibility package 6.0.2,
> typescript-eslint 8.74.0, @types/node 26.6.7 and @types/express 5.0.6 pinned. `sh run-all.sh` type-checks, builds, lints, tests and shows
> the compiler errors in `bad/`. Every result is identical on Node 24 and 26.

---

## Table of contents

- [11.1 What TypeScript does for a Node.js backend](#111-what-typescript-does-for-a-nodejs-backend)
- [11.2 Setting up TypeScript](#112-setting-up-typescript)
- [11.3 TypeScript configuration](#113-typescript-configuration)
- [11.4 Types and interfaces](#114-types-and-interfaces)
- [11.5 Generics](#115-generics)
- [11.6 Utility types](#116-utility-types)
- [11.7 Type-safe Express APIs](#117-type-safe-express-apis)
- [11.8 Request and response typing](#118-request-and-response-typing)
- [11.9 Error handling with TypeScript](#119-error-handling-with-typescript)
- [11.10 Type-aware linting](#1110-type-aware-linting)
- [11.11 Project structure and best practices](#1111-project-structure-and-best-practices)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 11.1 What TypeScript does for a Node.js backend

### Introduction

**TypeScript** is JavaScript with type annotations. A **type checker** (`tsc`) reads the annotations and reports code that cannot work: wrong
property names, possibly-undefined values, unhandled cases. Then the types are **removed**: what runs is plain JavaScript.

### Why it matters

The same file, two ways. [bad/compile-errors.ts](examples/11-typescript/bad/compile-errors.ts):

```ts
// file: bad/compile-errors.ts
// Each of these runs under Node's type stripping, and fails at run time or silently misbehaves. tsc catches them.
import type { PaymentResult, Product } from '../src/domain.ts';

export function firstTag(product: Product): string {
  return product.tags[0].toUpperCase();                   // tags may be absent, and [0] may be undefined
}

export function label(result: PaymentResult): string {
  switch (result.status) {
    case 'succeeded': return 'paid';
    case 'declined': return 'declined';
  }                                                       // 'pending' is not handled
}

export function port(): number {
  return process.env.PORT;                                // string | undefined, not number
}

export async function handle(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    console.log(err.message);                             // err is unknown: it may not be an Error
  }
}

export const total = (items: { price: number; qty: number }[]) => items.reduce((sum, i) => sum + i.price * i.quantity, 0);
```

Node runs it, because it only strips types:

```text
label(pending)    = undefined
port()            = undefined undefined
total(items)      = NaN
firstTag          = Cannot read properties of undefined (reading '0')
undefined
```

(The last line is `handle()` printing `err.message` of a thrown string.)

The type checker refuses it:

```text
$ npx tsc --noEmit -p tsconfig.bad.json
bad/compile-errors.ts(6,10): error TS18048: 'product.tags' is possibly 'undefined'.
bad/compile-errors.ts(6,10): error TS2532: Object is possibly 'undefined'.
bad/compile-errors.ts(9,47): error TS2366: Function lacks ending return statement and return type does not include 'undefined'.
bad/compile-errors.ts(17,3): error TS2322: Type 'string | undefined' is not assignable to type 'number'.
bad/compile-errors.ts(24,17): error TS18046: 'err' is of type 'unknown'.
bad/compile-errors.ts(28,110): error TS2339: Property 'quantity' does not exist on type '{ price: number; qty: number; }'.
```

Five silent wrong results or crashes, each reported before the code ran: a missing switch case, a string used as a number, a typo
(`quantity` instead of `qty`).

### What types do not do

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ TypeScript checks           │ TypeScript does not                  │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Your code is consistent     │ Check data coming from outside:      │
│ with its own types          │ requests, databases, APIs, files     │
├─────────────────────────────┼──────────────────────────────────────┤
│ At build or edit time       │ Anything at run time: types are      │
│                             │ erased                               │
├─────────────────────────────┼──────────────────────────────────────┤
│ That you handled undefined, │ That the declared types are true (a  │
│ null, every union case      │ cast can lie)                        │
└─────────────────────────────┴──────────────────────────────────────┘
```

**Every boundary still needs run-time validation.** A request body typed as `CreateProductInput` is only that if a schema checked it. That
is why this chapter infers types **from** Zod schemas ([section 11.7](#117-type-safe-express-apis)).

---

## 11.2 Setting up TypeScript

### The situation in late 2026

```text
┌────────────┬───────────────────────────────────────────────────────┐
│ Piece      │ State                                                 │
╞════════════╪═══════════════════════════════════════════════════════╡
│ TypeScript │ The compiler rewritten in Go: same language, much     │
│ 7.0 (July  │ faster; ships no JavaScript API yet                   │
│ 2026)      │                                                       │
├────────────┼───────────────────────────────────────────────────────┤
│ TypeScript │ The last JavaScript-based compiler; its API is still  │
│ 6.0        │ needed by typescript-eslint and other tools           │
├────────────┼───────────────────────────────────────────────────────┤
│ Node 24,   │ Run .ts files directly by stripping types (1.6); no   │
│ 26         │ type checking                                         │
├────────────┼───────────────────────────────────────────────────────┤
│ tsx        │ Runs TypeScript with esbuild; supports all syntax,    │
│            │ including enums                                       │
└────────────┴───────────────────────────────────────────────────────┘
```

### Three ways to run TypeScript

```text
┌────────────┬──────────────────────┬───────────────┬────────────────┐
│ Approach   │ How                  │ Pros          │ Cons           │
╞════════════╪══════════════════════╪═══════════════╪════════════════╡
│ Node type  │ node src/server.ts   │ No build      │ Erasable       │
│ stripping  │                      │ step; no      │ syntax only;   │
│            │                      │ dependency;   │ .ts imports;   │
│            │                      │ source maps   │ no checking    │
│            │                      │ not needed    │                │
├────────────┼──────────────────────┼───────────────┼────────────────┤
│ Compile,   │ tsc -p               │ Fastest       │ A build step;  │
│ run        │ tsconfig.build.json, │ start; any    │ source maps    │
│ JavaScript │ then node            │ syntax;       │ for stack      │
│            │ dist/server.js       │ classic       │ traces         │
│            │                      │ deploy        │                │
├────────────┼──────────────────────┼───────────────┼────────────────┤
│ tsx        │ tsx src/server.ts    │ All syntax;   │ A dependency;  │
│            │                      │ fast          │ esbuild, not   │
│            │                      │               │ tsc            │
└────────────┴──────────────────────┴───────────────┴────────────────┘
```

In all three, **type checking is a separate step**: `tsc --noEmit` in the editor, in CI, before deploy. The examples run their tests and
development server through type stripping, and build `dist/` for production.

Start-up cost of type stripping, measured by importing the app three times each way:

```text
import app: .ts (stripping) 223 ms | dist .js 181 ms
import app: .ts (stripping) 225 ms | dist .js 181 ms
import app: .ts (stripping) 229 ms | dist .js 168 ms
```

About 45 ms more at start-up for this app: irrelevant for a server, sometimes relevant for CLIs and serverless functions.

### TypeScript 7 and 6 side by side

TypeScript 7 has no JavaScript API yet, so typescript-eslint cannot use it. Trying anyway:

```text
$ npm install typescript@7.0.2 typescript-eslint@8.74.0
npm error code ERESOLVE
npm error peer typescript@">=4.8.4 <6.1.0" from typescript-eslint@8.74.0

$ npm install --legacy-peer-deps ... && npx eslint a.ts
typescript-eslint does not support TS 7.0.
Please see https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0
```

The TypeScript team's recommended setup, used in this project:

```json
"devDependencies": {
  "@typescript/native": "npm:typescript@7.0.2",
  "typescript": "npm:@typescript/typescript6@6.0.2",
  "typescript-eslint": "8.74.0"
}
```

- `@typescript/native` is TypeScript 7 under another name; its binary is `tsc`.
- `typescript` is the **compatibility package**: it re-exports the TypeScript 6 API (what typescript-eslint imports), and its binary is named
  `tsc6`, so the two do not collide.

```text
$ npx tsc -v
Version 7.0.2
$ npx tsc6 -v
Version 6.0.3
$ node -e "console.log(require('typescript').version)"
6.0.3
```

A first attempt aliased TypeScript 7 as `typescript-7` next to plain `typescript@6`. Both packages install a binary called `tsc`, and which one
`node_modules/.bin/tsc` pointed to **changed between two installs**. The compatibility package exists to avoid exactly that.

### How much faster is TypeScript 7?

A generated project of 600 modules with generics and mapped types, type-checked three times with each:

```text
typescript (6.0.3)   run 1: 2487 ms   run 2: 2363 ms   run 3: 2234 ms   memory 200 MB
typescript-7 (7.0.2) run 1:  374 ms   run 2:  393 ms   run 3:  418 ms   memory 135 MB
```

About **6 times faster** here; the TypeScript team reports around 10 times on large codebases. It changes daily work: editor feedback, pre-commit
checks and CI. Both compilers reported identical errors for this chapter's code.

---

## 11.3 TypeScript configuration

### Introduction

`tsconfig.json` tells the compiler which files to check, which JavaScript and module system to target, and how strict to be.

### Code example

```json
{
  // Type checking for development and CI. Node runs the .ts files directly (type stripping), so nothing is emitted here.
  "compilerOptions": {
    "target": "es2024",                       // what Node 24+ supports natively
    "module": "nodenext",                     // follow Node's rules: "type": "module", exports maps, extensions
    "types": ["node"],                        // TypeScript 6 and 7 include no @types packages unless listed
    "lib": ["es2024"],

    "strict": true,                           // all strict checks (the default in TypeScript 6+, stated anyway)
    "noUncheckedIndexedAccess": true,         // array[i] and record[key] may be undefined
    "exactOptionalPropertyTypes": true,       // { a?: string } does not accept { a: undefined }
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noImplicitReturns": true,

    "erasableSyntaxOnly": true,               // forbid enum, namespace, parameter properties: Node cannot strip them
    "verbatimModuleSyntax": true,             // type-only imports must say `import type`, so stripping removes them
    "allowImportingTsExtensions": true,       // import './x.ts', as Node requires when running TypeScript directly
    "noEmit": true,
    "skipLibCheck": true                      // do not type-check node_modules' .d.ts files
  },
  "include": ["src", "test"]
}
```

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Option                     │ Why                                   │
╞════════════════════════════╪═══════════════════════════════════════╡
│ module: nodenext           │ Follows Node's real rules: "type" in  │
│                            │ package.json, exports maps, required  │
│                            │ extensions (1.8)                      │
├────────────────────────────┼───────────────────────────────────────┤
│ types: ["node"]            │ TypeScript 6+ includes no @types      │
│                            │ packages by default: without it,      │
│                            │ node:fs is unknown                    │
├────────────────────────────┼───────────────────────────────────────┤
│ strict                     │ All strict checks; on by default      │
│                            │ since 6.0, stated anyway              │
├────────────────────────────┼───────────────────────────────────────┤
│ noUncheckedIndexedAccess   │ arr[i], obj[key], process.env.X are   │
│                            │ possibly undefined: real bugs         │
├────────────────────────────┼───────────────────────────────────────┤
│ exactOptionalPropertyTypes │ "missing" and "present but undefined" │
│                            │ are different (matters for PATCH,     │
│                            │ 5.9)                                  │
├────────────────────────────┼───────────────────────────────────────┤
│ erasableSyntaxOnly         │ Rejects syntax that Node cannot strip │
│                            │ (enum, namespace, parameter           │
│                            │ properties)                           │
├────────────────────────────┼───────────────────────────────────────┤
│ verbatimModuleSyntax       │ Type-only imports must use import     │
│                            │ type, so stripping can delete them    │
│                            │ safely                                │
├────────────────────────────┼───────────────────────────────────────┤
│ allowImportingTsExtensions │ import './app.ts', which Node         │
│                            │ requires when running .ts directly    │
├────────────────────────────┼───────────────────────────────────────┤
│ skipLibCheck               │ Do not type-check the .d.ts files of  │
│                            │ dependencies: faster, and not your    │
│                            │ bugs                                  │
└────────────────────────────┴───────────────────────────────────────┘
```

Two of these defaults changed in TypeScript 6, which surprised the first test of this chapter. With an empty `tsconfig.json`:

```text
a/x.ts(1,26): error TS2591: Cannot find name 'node:fs/promises'. Do you need to install type definitions for node?
              Try `npm i --save-dev @types/node` and then add 'node' to the types field in your tsconfig.
a/x.ts(6,12): error TS7006: Parameter 'x' implicitly has an 'any' type.
```

`@types/node` **was installed**, but is no longer picked up automatically; and `noImplicitAny` is now on without asking.

### What erasableSyntaxOnly rejects

```ts
// file: bad/not-erasable.ts
// TypeScript features that generate JavaScript. Node cannot strip them; erasableSyntaxOnly makes tsc reject them too.
export enum Status { Pending, Paid }

export class OrderService {
  constructor(private readonly repo: { save(o: unknown): void }) {}   // a "parameter property"
  place() { this.repo.save({}); }
}

export namespace Money { export const currency = 'INR'; }
```

```text
$ npx tsc --noEmit -p tsconfig.bad.json
bad/not-erasable.ts(3,13): error TS1294: This syntax is not allowed when 'erasableSyntaxOnly' is enabled.
bad/not-erasable.ts(6,15): error TS1294: This syntax is not allowed when 'erasableSyntaxOnly' is enabled.
bad/not-erasable.ts(10,18): error TS1294: This syntax is not allowed when 'erasableSyntaxOnly' is enabled.

$ node bad/not-erasable.ts
SyntaxError [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]: TypeScript enum is not supported in strip-only mode
```

The flag turns a run-time failure into an editor error. The replacements:

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Instead of            │ Use                                        │
╞═══════════════════════╪════════════════════════════════════════════╡
│ enum Status {         │ const STATUSES = ['pending', 'paid'] as    │
│ Pending, Paid }       │ const; type Status = (typeof               │
│                       │ STATUSES)[number]                          │
├───────────────────────┼────────────────────────────────────────────┤
│ constructor(private   │ A field declaration and an assignment in   │
│ repo: Repo)           │ the constructor (see errors.ts)            │
├───────────────────────┼────────────────────────────────────────────┤
│ namespace Money { ... │ A module (a file) with exports             │
│ }                     │                                            │
└───────────────────────┴────────────────────────────────────────────┘
```

### The build configuration

```json
{
  // Production build: compile src to dist/*.js. Imports written as './x.ts' are rewritten to './x.js'.
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "noEmit": false,
    "allowImportingTsExtensions": false,
    "rewriteRelativeImportExtensions": true,
    "rootDir": "src",
    "outDir": "dist",
    "sourceMap": true,                        // stack traces point at the .ts source with --enable-source-maps
    "declaration": false
  },
  "include": ["src"]
}
```

`rewriteRelativeImportExtensions` turns `import './errors.ts'` into `import './errors.js'` in the output. The emitted file:

```js
// file: src/app.ts
import express, {} from 'express';
import { toAppError } from './errors.js';
import { createProductRoutes } from './products/routes.js';
export function createApp({ products }) {
```

The `type ErrorRequestHandler` import disappeared (`express, {}`): type-only imports are erased. Run with
`node --enable-source-maps dist/server.js` so that stack traces point at the `.ts` source.

---

## 11.4 Types and interfaces

### Introduction

TypeScript describes the **shape** of values. Two values with the same shape have compatible types, whatever they are called (**structural
typing**), unlike Java or C#.

### Code example: domain types

```ts
// file: src/domain.ts
// Domain types. Most are erased at run time; they exist only to let the compiler check the code.

// Branded types: a number that is specifically an amount of money in cents, not just any number.
declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };
export type Cents = Brand<number, 'Cents'>;
export type ProductId = Brand<string, 'ProductId'>;

export const cents = (value: number): Cents => {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`Invalid amount: ${value}`);
  return value as Cents;
};

export interface Product {
  readonly id: ProductId;
  name: string;
  price: Cents;
  category: Category;
  tags?: string[];                           // optional: may be absent (but never `undefined`, see exactOptionalPropertyTypes)
}

// A union of literal types instead of an enum: erasable, and works as a value list too.
export const CATEGORIES = ['books', 'games', 'music', 'electronics'] as const;
export type Category = (typeof CATEGORIES)[number];

// A discriminated union: the `status` field tells TypeScript which other fields exist.
export type PaymentResult =
  | { status: 'succeeded'; paymentId: string; amount: Cents }
  | { status: 'declined'; reason: 'insufficient_funds' | 'card_expired' | 'fraud_suspected' }
  | { status: 'pending'; checkAgainAt: Date };

export function describePayment(result: PaymentResult): string {
  switch (result.status) {
    case 'succeeded': return `paid ${result.amount} cents (${result.paymentId})`;
    case 'declined': return `declined: ${result.reason}`;
    case 'pending': return `pending until ${result.checkAgainAt.toISOString()}`;
    default: return assertNever(result);       // compile error here if a new status is added and not handled
  }
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}
```

### type or interface?

```text
┌─────────────────────────────────┬─────────────────┬────────────────┐
│ Feature                         │ interface       │ type           │
╞═════════════════════════════════╪═════════════════╪════════════════╡
│ Object shapes                   │ Yes             │ Yes            │
├─────────────────────────────────┼─────────────────┼────────────────┤
│ Unions, intersections, mapped   │ No              │ Yes            │
│ and conditional types           │                 │                │
├─────────────────────────────────┼─────────────────┼────────────────┤
│ Extend                          │ extends         │ &              │
│                                 │                 │ (intersection) │
├─────────────────────────────────┼─────────────────┼────────────────┤
│ Merging declarations with the   │ Yes (used for   │ No             │
│ same name                       │ Express, 11.8)  │                │
├─────────────────────────────────┼─────────────────┼────────────────┤
│ Error messages                  │ Show the name   │ May show the   │
│                                 │                 │ full structure │
└─────────────────────────────────┴─────────────────┴────────────────┘
```

A common convention: `interface` for object shapes that others may extend, `type` for everything else. Consistency matters more than the choice.

### Techniques in domain.ts

**Literal unions instead of enums.** `CATEGORIES` is a runtime array; `Category` is derived from it. One list serves validation (`z.enum(CATEGORIES)`)
and types, and it is erasable.

**Discriminated unions.** `PaymentResult` has three variants, told apart by `status`. Inside `case 'succeeded'`, TypeScript knows `paymentId` and
`amount` exist; outside, accessing `amount` is an error (a type test checks this).

**Exhaustiveness with `never`.** If someone adds `{ status: 'refunded' }` to `PaymentResult`, `assertNever(result)` stops compiling, pointing at every
`switch` that must handle it. This is how types make a change safe across a large codebase.

**Branded types.** `Cents` is a `number` that the compiler will not mix up with other numbers: `const p: Cents = 4999` is an error; only `cents(4999)`
(which validates) or a schema produces one. Prices in rupees, quantities and ids cannot be passed where cents are expected. The brand costs nothing at
run time.

**Optional and readonly.** `id` is `readonly`; `tags?` may be missing. With `exactOptionalPropertyTypes`, `{ tags: undefined }` is **not** a valid
`Product`: absent and undefined are different things (a test checks that the repository never stores the key).

---

## 11.5 Generics

### Introduction

A **generic** is a type with a parameter, like a function has parameters: `Array<T>`, `Promise<T>`, `Map<K, V>`. They let one piece of code work with
many types while keeping the relationship between input and output.

### Code example

```ts
// file: src/result.ts
// A generic Result type: success or failure as a value, checked by the compiler.
export type Result<T, E = Error> = { ok: true; value: T } | { ok: false; error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

// Generic functions keep the relationship between input and output types.
export function mapResult<T, U, E>(result: Result<T, E>, fn: (value: T) => U): Result<U, E> {
  return result.ok ? ok(fn(result.value)) : result;
}

// A generic constraint: any T that has an id of type K.
export function indexBy<T extends { id: K }, K extends PropertyKey>(items: readonly T[]): Map<K, T> {
  return new Map(items.map((item) => [item.id, item]));
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}
```

- **`Result<T, E>`**: success or failure as a value. `mapResult` keeps the error type unchanged and changes only the value type.
- **`indexBy<T extends { id: K }, K extends PropertyKey>`**: a **constraint**. Any array of objects with an `id` works, and the map's key type is
  the id's type. Pass objects without `id`, and it does not compile.
- **`Page<T>`**: one pagination envelope for every list endpoint.
- **Inference**: callers rarely write the type parameters. `indexBy([{ id: 'a', n: 1 }])` gives `Map<string, { id: string; n: number }>`.

### When to use them

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Use generics                       │ Avoid them                    │
╞════════════════════════════════════╪═══════════════════════════════╡
│ The same logic works for many      │ Only one type is ever used    │
│ types (repositories, results,      │                               │
│ pages)                             │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ The output type depends on the     │ You add <T> only to cast to   │
│ input type                         │ it inside (a hidden any)      │
├────────────────────────────────────┼───────────────────────────────┤
│ Library and infrastructure code    │ Business logic: concrete      │
│                                    │ types read better             │
└────────────────────────────────────┴───────────────────────────────┘
```

The `route()` helper of [section 11.7](#117-type-safe-express-apis) is the most important generic in this project: it turns Zod schemas into handler
input types.

---

## 11.6 Utility types

### Introduction

**Utility types** are built-in generics that transform other types.

```text
┌────────────────┬───────────────────────┬───────────────────────────┐
│ Utility        │ Result                │ Typical use               │
╞════════════════╪═══════════════════════╪═══════════════════════════╡
│ Partial<T>     │ All properties        │ Patch inputs (but see the │
│                │ optional              │ PATCH trap in 5.9)        │
├────────────────┼───────────────────────┼───────────────────────────┤
│ Required<T>    │ All properties        │ Defaults filled in        │
│                │ required              │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ Readonly<T>    │ All properties        │ Values that must not      │
│                │ readonly              │ change                    │
├────────────────┼───────────────────────┼───────────────────────────┤
│ Pick<T, K>     │ Only some properties  │ Public view of an entity  │
├────────────────┼───────────────────────┼───────────────────────────┤
│ Omit<T, K>     │ All but some          │ Input without id and      │
│                │ properties            │ createdAt                 │
├────────────────┼───────────────────────┼───────────────────────────┤
│ Record<K, V>   │ Object with keys K    │ Lookup tables             │
│                │ and values V          │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ Exclude<U, X>, │ Remove or keep union  │ Exclude<T[K], undefined>  │
│ Extract<U, X>  │ members               │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ NonNullable<T> │ Without null and      │ After a check             │
│                │ undefined             │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ ReturnType<F>, │ A function's return   │ Types of things you do    │
│ Parameters<F>  │ or parameter types    │ not export                │
├────────────────┼───────────────────────┼───────────────────────────┤
│ Awaited<T>     │ What a promise        │ Awaited<ReturnType<typeof │
│                │ resolves to           │ load>>                    │
└────────────────┴───────────────────────┴───────────────────────────┘
```

### Code examples from the project

```ts
// The app's type, without exporting it from app.ts (test/api.test.ts)
let app: ReturnType<typeof createApp>;

// A mapped type: every property of T, with undefined removed from its type (src/products/repository.ts)
function withoutUndefined<T extends object>(value: T): { [K in keyof T]: Exclude<T[K], undefined> }

// A type derived from a runtime value
export const CATEGORIES = ['books', 'games', 'music', 'electronics'] as const;
export type Category = (typeof CATEGORIES)[number];      // 'books' | 'games' | 'music' | 'electronics'
```

Two operators worth knowing:

- **`as const`** keeps literal types (`'books'` instead of `string`) and makes arrays readonly tuples.
- **`satisfies`** checks a value against a type without widening it: `const config = { port: 3000 } satisfies Partial<Config>` keeps `port` as the literal
  `3000` while ensuring the object fits `Config`.

---

## 11.7 Type-safe Express APIs

### Introduction

Express's types describe `req.body` as `any` and `req.query` as a loose `ParsedQs`. Any property access compiles, and nothing has been validated. The
goal: handlers receive **validated, typed** input, and can only return the documented response shape.

### Code example: schemas as the single source of truth

```ts
// file: src/products/schemas.ts
import { z } from 'zod';
import { CATEGORIES, type Cents, type ProductId } from '../domain.ts';

// One source of truth: the schema validates at run time, and the type is inferred from it.
export const productIdParams = z.object({ id: z.uuid().transform((s) => s as ProductId) });

export const createProductBody = z.strictObject({
  name: z.string().trim().min(1).max(120),
  price: z.number().int().min(0).transform((n) => n as Cents),
  category: z.enum(CATEGORIES),
  tags: z.array(z.string().max(30)).max(10).optional(),
});

export const listProductsQuery = z.object({
  category: z.enum(CATEGORIES).optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().min(1).max(100)).default(20),
});

export type CreateProductInput = z.infer<typeof createProductBody>;   // { name: string; price: Cents; ... }
export type ListProductsQuery = z.infer<typeof listProductsQuery>;
```

`z.infer` produces the TypeScript type from the schema: `CreateProductInput` is `{ name: string; price: Cents; category: Category; tags?: string[] |
undefined }`. Change the schema, and the type, every handler and every test that uses it follow. No duplicate interface can drift out of date.

### Code example: a typed route helper

```ts
// file: src/http/typed-route.ts
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { ValidationError } from '../errors.ts';

// The response envelope, typed: handlers cannot return a body of the wrong shape.
export type ApiResponse<T> = { data: T };

type Schemas = { params?: z.ZodType; query?: z.ZodType; body?: z.ZodType };
type Infer<S> = S extends z.ZodType ? z.output<S> : undefined;
export type Input<S extends Schemas> = { params: Infer<S['params']>; query: Infer<S['query']>; body: Infer<S['body']> };

// A route whose handler receives validated, typed input and must return { status, body: ApiResponse<T> }.
export function route<S extends Schemas, T>(
  schemas: S,
  handler: (input: Input<S>, req: Request) => Promise<{ status?: number; body: ApiResponse<T> }>,
): RequestHandler {
  return async (req: Request, res: Response, _next: NextFunction) => {
    const issues: { path: string; message: string }[] = [];
    const parse = (schema: z.ZodType | undefined, value: unknown, where: string): unknown => {
      if (!schema) return undefined;
      const result = schema.safeParse(value ?? {});
      if (!result.success) issues.push(...result.error.issues.map((i) => ({ path: `${where}.${i.path.join('.')}`, message: i.message })));
      return result.success ? result.data : undefined;
    };
    const input = {
      params: parse(schemas.params, req.params, 'params'),
      query: parse(schemas.query, req.query, 'query'),
      body: parse(schemas.body, req.body, 'body'),
    } as Input<S>;                                   // safe: every present schema succeeded when issues is empty
    if (issues.length > 0) throw new ValidationError(issues);
    const { status = 200, body } = await handler(input, req);
    res.status(status).json(body);
  };
}
```

How the types flow:

```mermaid
flowchart LR
    s["Zod schemas<br/>params, query, body"] -->|"z.output"| i["Input type<br/>{ params, query, body }"]
    i --> h["Handler<br/>typed arguments"]
    h -->|"must return"| r["{ status?, body: ApiResponse&lt;T&gt; }"]
    s -->|"safeParse at run time"| v["Validated values or 422"]
    v --> h
```

- `S extends Schemas` captures exactly which schemas were passed; `Input<S>` maps each to its output type, or `undefined` if absent.
- The handler's return type is checked: returning `{ body: product }` instead of `{ body: { data: product } }` does not compile (a type test checks it).
- Transformations run: `limit` arrives as a **number**, ids as `ProductId`, prices as `Cents`.
- The one cast (`as Input<S>`) is justified in a comment: it is safe because every present schema succeeded. Casts should be rare, local and explained.

### Code example: routes

```ts
// file: src/products/routes.ts
import { Router } from 'express';
import { NotFoundError, AppError } from '../errors.ts';
import { route } from '../http/typed-route.ts';
import type { ProductRepository } from './repository.ts';
import { createProductBody, listProductsQuery, productIdParams } from './schemas.ts';

export function createProductRoutes(products: ProductRepository): Router {
  const router = Router();

  router.get('/', route({ query: listProductsQuery }, async ({ query }) => {
    // query is { category?: Category; limit: number }: limit is already a number here
    return { body: { data: await products.list(query) } };
  }));

  router.get('/:id', route({ params: productIdParams }, async ({ params }) => {
    const product = await products.findById(params.id);
    if (!product) throw new NotFoundError('Product');
    return { body: { data: product } };
  }));

  router.post('/', route({ body: createProductBody }, async ({ body }, req) => {
    if (req.user?.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Only admins can create products');
    return { status: 201, body: { data: await products.insert(body) } };
  }));

  return router;
}
```

No `req.body` and no `req.query` appear in the handlers. In `GET /`, hovering over `query` in an editor shows
`{ category?: Category | undefined; limit: number }`.

### A friction point: Zod and exactOptionalPropertyTypes

The first type check failed:

```text
src/products/routes.ts(13,48): error TS2379: Argument of type '{ category?: "books" | ... | undefined; limit: number; }' is not assignable
to parameter of type '{ category?: "books" | ...; limit: number; }' with 'exactOptionalPropertyTypes: true'.
```

Zod's `.optional()` produces `category?: Category | undefined`; the repository declared `category?: Category`. With `exactOptionalPropertyTypes`,
those differ. The repository's filter type now says `category?: Category | undefined`, with a comment. This is the usual cost of the option: a few
explicit `| undefined`s, in exchange for catching "set to undefined" bugs in updates.

---

## 11.8 Request and response typing

### Adding properties to Express's Request

Authentication middleware sets `req.user` ([chapter 6](06-Authentication-and-Security.md)). To make TypeScript know about it everywhere, extend Express's
`Request` interface with **declaration merging**:

```ts
// file: src/http/express.d.ts
// Declaration merging: add our own property to Express's Request type, for every file in the project.
import 'express-serve-static-core';

declare module 'express-serve-static-core' {
  interface Request {
    user?: { id: string; role: 'customer' | 'admin' };
  }
}
```

Interfaces with the same name in the same module merge. The property is optional (`user?`), because unauthenticated requests do not have it: handlers
must check, as `req.user?.role !== 'admin'` in `routes.ts` does.

### Express's own generics

Without a helper, Express's types take four parameters:

```ts
import type { Request, Response } from 'express';

type Params = { id: string };
type Body = { name: string };
app.post('/products/:id', (req: Request<Params, ApiResponse<Product>, Body>, res: Response<ApiResponse<Product>>) => {
  req.params.id;           // string
  req.body.name;           // string: but only declared, never checked
  res.json({ data: p });   // checked against ApiResponse<Product>
});
```

This types the handler but **does not validate** anything: `req.body` is declared, not checked. Combine it with a validation middleware, or use a helper
like `route()` that does both.

### Typing responses in tests

Supertest's `res.body` is `any`: tests should say what they expect, which also documents the API:

```ts
const created = await request(app).post('/products').set('x-role', 'admin').send(keyboard).expect(201);
const body = created.body as ApiResponse<Product>;
```

Type-aware linting ([section 11.10](#1110-type-aware-linting)) flagged the one place where the first version used `res.body.error.details` without a type
(`no-unsafe-member-access`).

### The tests

```ts
// file: test/api.test.ts
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createMemoryProductRepository } from '../src/products/repository.ts';
import type { Product } from '../src/domain.ts';
import type { ApiResponse } from '../src/http/typed-route.ts';

let app: ReturnType<typeof createApp>;
beforeEach(() => { app = createApp({ products: createMemoryProductRepository() }); });
const keyboard = { name: 'Keyboard', price: 4999, category: 'electronics' };

test('admin creates a product; anyone reads it back', async () => {
  const created = await request(app).post('/products').set('x-role', 'admin').send(keyboard).expect(201);
  const body = created.body as ApiResponse<Product>;                 // response bodies are `any` until you say what they are
  assert.match(body.data.id, /^[0-9a-f-]{36}$/);
  assert.equal('tags' in body.data, false);                          // no "tags": undefined key (exactOptionalPropertyTypes)
  const read = await request(app).get(`/products/${body.data.id}`).expect(200);
  assert.deepEqual(read.body, body);
});

test('validation: types are checked at run time too', async () => {
  const res = await request(app).post('/products').set('x-role', 'admin').send({ ...keyboard, price: '4999', admin: true }).expect(422);
  const { error } = res.body as { error: { details: { path: string }[] } };
  const paths = error.details.map((d) => d.path).sort();
  assert.deepEqual(paths, ['body.', 'body.price']);                  // unknown key, and a string where a number was expected
  await request(app).get('/products/not-a-uuid').expect(422);
  await request(app).get('/products?limit=500').expect(422);
});

test('query strings are converted: limit arrives as a number', async () => {
  for (let i = 0; i < 3; i++) await request(app).post('/products').set('x-role', 'admin').send({ ...keyboard, name: `K${i}` });
  await request(app).post('/products').set('x-role', 'admin').send({ ...keyboard, name: 'Novel', category: 'books' });
  const res = await request(app).get('/products?limit=2&category=electronics').expect(200);
  assert.equal((res.body as ApiResponse<Product[]>).data.length, 2);
  const books = await request(app).get('/products?category=books').expect(200);
  assert.deepEqual((books.body as ApiResponse<Product[]>).data.map((p) => p.name), ['Novel']);
});

test('errors: 403 for customers, 404 for missing, 400 for broken JSON, 500 hides details', async () => {
  await request(app).post('/products').set('x-role', 'customer').send(keyboard).expect(403);
  await request(app).get('/products/00000000-0000-4000-8000-000000000000').expect(404);
  await request(app).post('/products').set('x-role', 'admin').set('content-type', 'application/json').send('{"name":').expect(400);
  const broken = createApp({ products: { ...createMemoryProductRepository(), list: async () => { throw new Error('db password=x'); } } });
  const res = await request(broken).get('/products').expect(500);
  assert.equal(JSON.stringify(res.body).includes('password'), false);
});
```

```text
$ npm test
ℹ tests 9
ℹ pass 9
ℹ fail 0
```

### Testing the types themselves

Some guarantees are compile-time only: "a plain number is not `Cents`". A **type test** writes code that must **not** compile, marked with
`@ts-expect-error`. If the line stops being an error (because someone loosened a type), `tsc` fails with "Unused '@ts-expect-error' directive".

```ts
// file: test/types.check.ts
// Compile-time tests: `tsc --noEmit` fails if any line marked @ts-expect-error is NOT an error.
// They check that the types reject what they should. They never run.
import type { Cents, PaymentResult, Product, ProductId } from '../src/domain.ts';
import { cents } from '../src/domain.ts';
import type { CreateProductInput } from '../src/products/schemas.ts';
import { route } from '../src/http/typed-route.ts';
import { productIdParams } from '../src/products/schemas.ts';

declare const id: ProductId;
declare const price: Cents;

// @ts-expect-error a plain number is not Cents: it must go through cents() or a schema
export const p1: Cents = 4999;
export const p2: Cents = cents(4999);

// @ts-expect-error a plain string is not a ProductId
export const i1: ProductId = 'abc';

// @ts-expect-error exactOptionalPropertyTypes: an optional property cannot be set to undefined
export const prod: Product = { id, name: 'x', price, category: 'books', tags: undefined };

// @ts-expect-error 'toys' is not a Category
export const input: CreateProductInput = { name: 'x', price, category: 'toys' };

export function amountOf(r: PaymentResult): Cents | undefined {
  // @ts-expect-error amount exists only after checking status === 'succeeded'
  const a = r.amount;
  void a;
  return r.status === 'succeeded' ? r.amount : undefined;
}

// The handler's input is inferred from the schemas: params.id is a ProductId.
export const good = route({ params: productIdParams }, async ({ params }) => {
  const typedId: ProductId = params.id;
  return { body: { data: typedId } };
});

// The response body must match ApiResponse<T>. (TypeScript reports this on the route() call, not on the return line.)
// @ts-expect-error body must be { data: T }, not a bare value
export const bad = route({ params: productIdParams }, async ({ params }) => ({ body: params.id }));
```

The file is part of `npm run typecheck`; it never runs. One lesson from writing it: TypeScript reported the wrong response body on the `route(...)` call,
not on the `return` line, so the directive had to move above the call. Replacing `Cents` with plain `number` made this check fail, as intended.

---

## 11.9 Error handling with TypeScript

### Introduction

Anything can be thrown in JavaScript: an `Error`, a string, `null`. So TypeScript types the variable in `catch (err)` as **`unknown`**, and you must
narrow it before use.

### Code example

```ts
// file: src/errors.ts
// Errors as a small class hierarchy. Classes are erasable as long as they do not use parameter properties.
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, options?: { details?: unknown; cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = options?.details;
  }
}

export class NotFoundError extends AppError {
  constructor(what: string) { super(404, 'NOT_FOUND', `${what} was not found`); }
}

export class ValidationError extends AppError {
  constructor(details: { path: string; message: string }[]) { super(422, 'VALIDATION_FAILED', 'The request is not valid', { details }); }
}

// `catch (err)` gives `unknown`: anything can be thrown. Narrow it before using it.
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (isHttpError(err)) return new AppError(err.status, err.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST', err.message);
  return new AppError(500, 'INTERNAL', 'Something went wrong', { cause: err });
}

// A type guard: a function whose return type tells TypeScript what `value` is when it returns true.
function isHttpError(value: unknown): value is { status: number; message: string; expose: true } {
  return typeof value === 'object' && value !== null
    && 'status' in value && typeof value.status === 'number' && value.status >= 400 && value.status < 500
    && 'expose' in value && value.expose === true && 'message' in value && typeof value.message === 'string';
}
```

- **Error classes** carry `status` and `code`, and narrow with `instanceof`.
- **`toAppError(unknown)`** is the single place where any thrown value becomes a known error. The Express error handler calls it first, because Express types
  `err` as `any`.
- **A type guard** (`value is { status: number; ... }`) tells TypeScript what a value is when the function returns true. The guard checks each property it
  claims; a guard that lies is worse than none.
- **Only client errors (4xx) that are marked `expose`** keep their message. A test checks that a thrown object with status 500, or without `expose`, becomes
  a generic 500 that hides its message.

### Throwing or returning Result?

```text
┌───────────┬──────────────────────┬─────────────┬───────────────────┐
│ Approach  │ Pros                 │ Cons        │ Use for           │
╞═══════════╪══════════════════════╪═════════════╪═══════════════════╡
│ throw     │ Short; Express       │ Not visible │ Failures the      │
│ AppError  │ handles it; stack    │ in function │ caller cannot     │
│           │ traces               │ types       │ handle locally    │
├───────────┼──────────────────────┼─────────────┼───────────────────┤
│ return    │ The type says it can │ More code   │ Expected outcomes │
│ Result<T, │ fail; the compiler   │ at every    │ the caller must   │
│ E>        │ makes callers check  │ call        │ decide on         │
└───────────┴──────────────────────┴─────────────┴───────────────────┘
```

The same advice as [section 2.9](02-JavaScript-for-NodeJS.md#29-error-handling), now with the compiler enforcing the `Result` side. A mix works well:
`Result` inside the domain ("coupon expired" is an expected answer), exceptions at the edges.

---

## 11.10 Type-aware linting

### Introduction

Some bugs are valid TypeScript. **typescript-eslint** with type information finds them, using the type checker. This is where the most valuable rule for
async code lives: `no-floating-promises`, which [chapter 10](10-Testing-and-Code-Quality.md#1010-eslint-and-prettier) could not use in plain JavaScript.

### Code example

```js
// file: eslint.config.js
// Type-aware linting: rules that use the TypeScript type checker (needs the TypeScript JavaScript API, so TypeScript 6).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'test/types.check.ts'] },   // that file contains deliberate type errors
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['bad/*.ts', 'eslint.config.js'] }, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', {     // a promise neither awaited nor handled
        // node:test's test() and describe() return promises that the runner handles: not floating.
        allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['test', 'describe', 'it', 'suite'] }],
      }],
      '@typescript-eslint/no-misused-promises': 'error',         // a promise where a boolean or a void callback is expected
      '@typescript-eslint/consistent-type-imports': 'error',     // import type { ... } (verbatimModuleSyntax)
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Reported only correct code here (async fakes and repositories without await), as in chapter 10.
      '@typescript-eslint/require-await': 'off',
    },
  },
  { files: ['**/*.js'], extends: [tseslint.configs.disableTypeChecked] },
);
```

```ts
// file: bad/floating.ts
// Bugs that only type-aware linting finds: tsc accepts all of this.
declare function sendReceipt(orderId: string): Promise<void>;
declare const orders: string[];

export function afterCheckout(orderId: string): void {
  sendReceipt(orderId);                                   // not awaited, errors are lost: an unhandled rejection
}

export async function notifyAll(): Promise<void> {
  orders.forEach(async (id) => { await sendReceipt(id); });   // forEach ignores the promises (2.7)
  if (sendReceipt('x')) console.log('sent');              // a promise is always truthy
}
```

```text
$ npx eslint bad/floating.ts
   7:3   error  Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler
                or be explicitly marked as ignored with the `void` operator           @typescript-eslint/no-floating-promises
  11:18  error  Promise returned in function argument where a void return was expected  @typescript-eslint/no-misused-promises
  12:7   error  Expected non-Promise value in a boolean conditional                     @typescript-eslint/no-misused-promises
```

All three are bugs from [section 2.7](02-JavaScript-for-NodeJS.md#27-asyncawait): a forgotten `await` (an unhandled rejection), `forEach` with an async
callback, and a promise used as a condition (always true). `tsc` also reports the last one (TS2801), but not the first two.

### Tuning

The first lint run on the clean code reported **16 problems**, none of them a bug:

- `no-floating-promises` flagged every `test(...)` call, because Node's `test()` returns a promise that the runner handles. The documented fix is
  `allowForKnownSafeCalls` for `node:test`.
- `require-await` flagged `async` fakes and repositories without `await`, as in chapter 10. Turned off.
- `no-unsafe-member-access` found one real gap: an untyped `res.body.error` in a test. Fixed with a type.
- The type-test file, full of deliberate errors, is excluded.

Type-aware rules need the type checker, so linting is slower than without types. Run it in CI and in the editor; for pre-commit hooks, lint only changed
files.

---

## 11.11 Project structure and best practices

### Layout

```text
11-typescript/
├── package.json             scripts call tsc (7) and tsc6
├── tsconfig.json            strict checking of src and test; noEmit
├── tsconfig.build.json      emits dist/, rewriting .ts imports
├── tsconfig.bad.json        type-checks the deliberately broken files
├── eslint.config.js         type-aware rules
├── src/
│   ├── server.ts            process start-up
│   ├── app.ts               Express app, error handler
│   ├── domain.ts            branded types, unions, exhaustiveness
│   ├── result.ts            generic helpers
│   ├── errors.ts            error classes, unknown to AppError
│   ├── http/                typed route helper, Express augmentation
│   └── products/            schemas, repository, routes
├── test/
│   ├── *.test.ts            run by node --test with type stripping
│   └── types.check.ts       compile-time tests
└── dist/                    build output (gitignored)
```

### The scripts

```json
"dev": "node --watch src/server.ts",
"start": "node dist/server.js",
"typecheck": "tsc --noEmit",
"typecheck:ts6": "tsc6 --noEmit",
"build": "tsc -p tsconfig.build.json",
"test": "node --test \"test/**/*.test.ts\"",
"lint": "eslint src test"
```

```text
$ sh run-all.sh
[exit 0] npx tsc -v | [exit 0] npm run typecheck | [exit 0] npm run typecheck:ts6 | [exit 0] npm run build | [exit 0] npm test
[exit 0] npx eslint src test | [exit 1] tsc on bad/ (expected) | [exit 1] eslint bad/floating.ts (expected) | [exit 1] node bad/not-erasable.ts (expected)
```

The safeguards were checked the usual way: 15 changes to the source, one at a time, against `typecheck` plus tests. Four were missed at first (two
conditions in the error guard, the category filter, the `undefined`-stripping in the repository); tests were added for each. One interesting case:
stripping `undefined` keys turned out to matter only for code calling the repository **directly**, since JSON over HTTP can never contain `undefined`.

### Best practices

- **Strict from day one.** Turning on `strict` or `noUncheckedIndexedAccess` in a large existing codebase produces thousands of errors; in a new one, none.
- **Types from schemas** at every boundary: requests, environment variables ([section 5.9](05-Express-and-API-Development.md#59-request-validation)),
  database rows, responses of other services.
- **Avoid `any`.** Use `unknown` and narrow it. Enable typescript-eslint's `no-explicit-any` and `no-unsafe-*` rules.
- **Casts (`as`) are promises the compiler cannot check.** Keep them rare, local, and explained in a comment.
- **Type-check in CI**, separately from tests: tests run with type stripping and would not notice type errors.
- **Libraries** you publish need `.d.ts` files (`declaration: true`), an `exports` map with a `types` condition, and probably compiled JavaScript, since
  Node does not strip types inside `node_modules`.
- **Monorepos** use project references (`references` and `composite: true`) so that each package is checked once; TypeScript 7 builds them in parallel.

---

## Best practices

1. **Use TypeScript 7 for checking and building**; keep the `@typescript/typescript6` compatibility package for typescript-eslint until it supports 7.
2. **Run TypeScript directly with Node** in development and tests (type stripping), and type-check as a separate step.
3. **Enable `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`, `verbatimModuleSyntax`**, and set `types: ["node"]`.
4. **Use `module: nodenext`** and `.ts` extensions in relative imports; rewrite them in the build.
5. **Literal unions instead of enums**; discriminated unions with `assertNever` for exhaustiveness.
6. **Brand important primitives** (money, ids) that are easy to mix up.
7. **Infer types from schemas**; never write a separate interface that duplicates a schema.
8. **Typed route helpers**: validated input in, typed response envelope out.
9. **`unknown` in catch**, one conversion function, type guards that check what they claim.
10. **Type-aware lint rules**: `no-floating-promises`, `no-misused-promises`, `consistent-type-imports`; tune away the noise.
11. **Test the types** with `@ts-expect-error` checks for guarantees that matter.
12. **Ship JavaScript with source maps** in production, or run `.ts` directly and accept the small start-up cost.

---

## Common mistakes

```text
┌─────────────────────┬─────────────────┬────────────────────────────┐
│ Mistake             │ Result          │ Fix                        │
╞═════════════════════╪═════════════════╪════════════════════════════╡
│ Believing types     │ Invalid data    │ Schemas at every boundary  │
│ validate requests   │ reaches the     │                            │
│                     │ database        │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Running .ts with    │ Type errors     │ Type-check in CI           │
│ Node and never      │ reach           │                            │
│ running tsc         │ production      │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ enum, namespace,    │ Node cannot run │ erasableSyntaxOnly;        │
│ parameter           │ the file        │ literal unions             │
│ properties          │                 │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Missing types:      │ Node modules    │ Add it                     │
│ ["node"] in         │ not found by    │                            │
│ TypeScript 6+       │ tsc             │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Two packages        │ The wrong       │ @typescript/typescript6    │
│ providing tsc       │ compiler runs   │ (tsc6) +                   │
│                     │                 │ @typescript/native         │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Forcing             │ It refuses to   │ Run it on the TypeScript 6 │
│ typescript-eslint   │ run             │ API                        │
│ onto TypeScript 7   │                 │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ import { SomeType } │ Breaks under    │ verbatimModuleSyntax,      │
│ without import type │ type stripping  │ consistent-type-imports    │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Extensionless       │ Module not      │ .ts extensions, rewritten  │
│ relative imports    │ found at run    │ by the build (11.3)        │
│                     │ time            │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ any for request     │ No checking at  │ unknown, schemas,          │
│ bodies and errors   │ all             │ toAppError                 │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ as casts to silence │ Lies the        │ Narrow with checks or      │
│ errors              │ compiler cannot │ schemas                    │
│                     │ catch           │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Duplicate interface │ Drift between   │ z.infer                    │
│ next to a schema    │ them            │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Optional property   │ Different from  │ exactOptionalPropertyTypes │
│ set to undefined    │ absent; PATCH   │                            │
│                     │ bugs            │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Ignoring arr[i]     │ Crashes on      │ noUncheckedIndexedAccess   │
│ possibly undefined  │ empty arrays    │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Switch without      │ New union       │ assertNever                │
│ exhaustiveness      │ members         │                            │
│ check               │ silently        │                            │
│                     │ unhandled       │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Turning on every    │ Noise, ignored  │ Keep rules that find bugs  │
│ lint rule           │ warnings        │                            │
└─────────────────────┴─────────────────┴────────────────────────────┘
```

---

## Key takeaways

- TypeScript finds inconsistencies **in your code**; schemas check data **from outside**. You need both.
- In late 2026: **TypeScript 7** (native, about 6 times faster here) for `tsc`; the **TypeScript 6 compatibility package** for tools that need the API.
- **Node runs `.ts` directly** by stripping types; it never checks them. Write erasable TypeScript and type-check separately.
- **TypeScript 6+ defaults changed**: `types` is empty, `strict` is on.
- **Discriminated unions, `never`, branded types and literal unions** turn domain rules into compile errors.
- **Generics** keep input and output types connected; **utility and mapped types** derive types instead of repeating them.
- A **typed route helper** joins Zod validation and TypeScript inference: validated, typed input; checked response shapes.
- **`unknown` in `catch`** plus a single conversion function keeps error handling honest.
- **Type-aware linting** catches floating and misused promises that the compiler accepts.

---

## Practical exercises

**1. Add a payment status.** Add `{ status: 'refunded'; refundId: string }` to `PaymentResult`. What does the compiler report, and where? Fix it.

<details>
<summary>Solution</summary>

`tsc` reports an error in `describePayment` at `assertNever(result)`: `Argument of type '{ status: "refunded"; refundId: string; }' is not assignable
to parameter of type 'never'`. Every switch with an exhaustiveness check is listed. Add `case 'refunded': return \`refunded (${result.refundId})\`;` and add the
case to the test.

</details>

**2. Type a PATCH route.** Add `PATCH /products/:id` using `route()`, with a body schema where every field is optional and no defaults apply. Which types does
the handler see, and how do you pass only the provided fields to the repository under `exactOptionalPropertyTypes`?

<details>
<summary>Hint</summary>

`createProductBody.partial()` (without defaults, see [section 5.9](05-Express-and-API-Development.md#59-request-validation)) gives
`{ name?: string | undefined; ... }`. Give the repository an `update(id, changes: Partial<Omit<Product, 'id'>>)` and pass `withoutUndefined(body)`, so that a
missing field is never written as `undefined`. Add a type test that `{ id: ... }` in the body is rejected.

</details>

**3. Brand another type.** Make `OrderId` a branded string and change a function to require it. Then try to pass a `ProductId`. What happens, and why is it
useful?

<details>
<summary>Solution</summary>

`Argument of type 'ProductId' is not assignable to parameter of type 'OrderId'`. Both are strings at run time, but the brands differ, so the compiler stops
the mix-up: no more "deleted product 42 instead of order 42".

</details>

**4. Remove the casts.** Search `src/` for `as` casts. For each, decide whether it can be replaced by a check, a schema or better types, and explain the ones
that must stay.

**5. Convert chapter 5.** Convert [examples/05-express](examples/05-express/) to TypeScript with this chapter's tsconfig. Which errors appear first, and which of them
are real bugs?

<details>
<summary>Hint</summary>

Expect missing `import type`, `.js` imports to rename to `.ts`, `req.valid` unknown to Express's `Request` (declare it, or move to a `route()` helper), `process.env`
values possibly undefined, and `catch (err)` uses of `err.message`. Treat each `noUncheckedIndexedAccess` error as a question: can this really be missing?

</details>

**6. Measure your own project.** Type-check a project you work on with `npx tsc6 --noEmit --extendedDiagnostics` and with TypeScript 7
(`npx tsc --noEmit --extendedDiagnostics`). Compare total time and memory, and check that the error lists are identical.

---

## Related files

- Previous: [10-Testing-and-Code-Quality.md](10-Testing-and-Code-Quality.md)
- [00-README.md](00-README.md): roadmap
- [examples/11-typescript/](examples/11-typescript/): all code; `sh run-all.sh`
- Next: [12-Production-and-Deployment.md](12-Production-and-Deployment.md): configuration, Docker, CI/CD, process management, deployment, troubleshooting

## Sources

- [Announcing TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) (running side by side with TypeScript 6.0)
- [TypeScript: TSConfig reference](https://www.typescriptlang.org/tsconfig/) and [TypeScript handbook](https://www.typescriptlang.org/docs/handbook/)
- [Node.js 26: Modules: TypeScript](https://nodejs.org/docs/latest-v26.x/api/typescript.html)
- [typescript-eslint: typed linting](https://typescript-eslint.io/getting-started/typed-linting) and
  [no-floating-promises](https://typescript-eslint.io/rules/no-floating-promises/)
- [Zod: type inference](https://zod.dev/basics#inferring-types)
