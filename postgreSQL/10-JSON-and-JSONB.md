# Chapter 10 — JSON, JSONB, Arrays and Custom Types

> **Goal of this chapter:** use PostgreSQL's document features with confidence: store, query,
> update, validate and index JSONB; know exactly when a value belongs in JSONB and when it belongs in
> a real column; turn JSON into rows and rows into JSON for your API; master arrays; and define
> composite types. Along the way you will meet the traps that silently return wrong results:
> text comparisons of numbers, `jsonb_set` erasing a whole document, CHECK constraints that pass on
> missing keys, and JavaScript values that change type on their way to the database.
>
> **Prerequisites:** [03-Data-Types.md](03-Data-Types.md) (§ 3.15-3.18 introduced arrays, JSONB and
> domains), [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md),
> [08-Indexes.md](08-Indexes.md) (§ 8.16).
> **Next:** [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)

---

## Table of contents

**JSON and JSONB**
- [10.1 Setup](#101-setup)
- [10.2 Why JSON in a relational database?](#102-why-json-in-a-relational-database)
- [10.3 json vs jsonb](#103-json-vs-jsonb)
- [10.4 JSON value types, and two kinds of NULL](#104-json-value-types-and-two-kinds-of-null)
- [10.5 Reading values: arrows, paths and subscripts](#105-reading-values-arrows-paths-and-subscripts)
- [10.6 Casting extracted values: the text-comparison trap](#106-casting-extracted-values-the-text-comparison-trap)
- [10.7 Containment and key-existence operators](#107-containment-and-key-existence-operators)
- [10.8 JSONPath](#108-jsonpath)
- [10.9 SQL/JSON standard functions (PostgreSQL 16-17)](#109-sqljson-standard-functions-postgresql-16-17)
- [10.10 Turning JSON into rows](#1010-turning-json-into-rows)
- [10.11 Turning rows into JSON](#1011-turning-rows-into-json)
- [10.12 Modifying JSONB](#1012-modifying-jsonb)
- [10.13 Validating JSONB with constraints](#1013-validating-jsonb-with-constraints)
- [10.14 Indexing JSONB](#1014-indexing-jsonb)
- [10.15 JSONB or columns? Designing hybrid tables](#1015-jsonb-or-columns-designing-hybrid-tables)

**Arrays and custom types**
- [10.16 Arrays in depth](#1016-arrays-in-depth)
- [10.17 Composite types](#1017-composite-types)

**Application integration**
- [10.18 JSON, arrays and Node.js](#1018-json-arrays-and-nodejs)
- [10.19 MongoDB queries translated to JSONB](#1019-mongodb-queries-translated-to-jsonb)

**Wrap-up**
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 10.1 Setup

🟢 **Essential**

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/10-json.sql   # load / reset
docker exec -it pg-learn psql -U dev -d catalog
```

Script: [sql/10-json.sql](sql/10-json.sql). Then `\pset null '(null)'`.

```text
┌─────────────────┬────────────────────────────────┬─────────────────┐
│ Table           │ Contents                       │ Used for        │
╞═════════════════╪════════════════════════════════╪═════════════════╡
│ products        │ 3 laptops, 2 shirts, 2 books;  │ Querying,       │
│                 │ common fields as columns,      │ indexing,       │
│                 │ category-specific fields in    │ validating      │
│                 │ attributes jsonb; tags text[]  │ JSONB; arrays   │
├─────────────────┼────────────────────────────────┼─────────────────┤
│ customers       │ settings jsonb (theme,         │ Updating nested │
│                 │ notifications...), interests   │ JSONB           │
│                 │ text[]                         │                 │
├─────────────────┼────────────────────────────────┼─────────────────┤
│ orders          │ items stored as a jsonb array  │ Expanding JSON  │
│                 │ of {sku, qty, price}           │ into rows;      │
│                 │                                │ migrating JSON  │
│                 │                                │ to a table      │
├─────────────────┼────────────────────────────────┼─────────────────┤
│ webhook_events  │ Raw Stripe-like payloads       │ Keeping         │
│                 │ stored as json                 │ payloads        │
│                 │                                │ exactly as      │
│                 │                                │ received        │
└─────────────────┴────────────────────────────────┴─────────────────┘
```

A laptop's `attributes`:

```json
{"cpu": "M4 Pro", "ram_gb": 32, "storage": {"type": "ssd", "size_gb": 1024},
 "ports": ["usb-c", "usb-c", "hdmi"], "weight_kg": 1.6}
```

A shirt's `attributes` has completely different keys (`material`, `color`, `sizes`, `care`), which is
exactly the situation JSONB is designed for.

---

# Part 1 — JSON and JSONB

## 10.2 Why JSON in a relational database?

🟢 **Essential**

Chapters 4 and 5 argued for tables, columns and constraints. JSONB does not contradict that; it fills
the gaps where a fixed set of columns is the wrong model:

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Good use of JSONB              │ Why                               │
╞════════════════════════════════╪═══════════════════════════════════╡
│ Attributes that differ by type │ One table, without dozens of      │
│ (laptop specs vs shirt sizes)  │ mostly-NULL columns or an EAV     │
│                                │ design (ch 04.10)                 │
├────────────────────────────────┼───────────────────────────────────┤
│ User preferences and feature   │ Many optional keys, read and      │
│ flags                          │ written as a whole, rarely        │
│                                │ queried across users              │
├────────────────────────────────┼───────────────────────────────────┤
│ Payloads from third parties    │ Shape controlled by someone else; │
│ (webhooks, API responses)      │ keep the original for auditing    │
│                                │ and replay                        │
├────────────────────────────────┼───────────────────────────────────┤
│ Metadata, tags with values,    │ Flexible, user-defined structure  │
│ form answers                   │                                   │
├────────────────────────────────┼───────────────────────────────────┤
│ Snapshots (an order's shipping │ Stored once, never queried by     │
│ address at the time of         │ parts                             │
│ purchase)                      │                                   │
├────────────────────────────────┼───────────────────────────────────┤
│ API response caching /         │ Pre-built documents               │
│ denormalized read models       │                                   │
└────────────────────────────────┴───────────────────────────────────┘
```

```text
┌───────────────────────────────────────┬────────────────────────────┐
│ Bad use of JSONB                      │ Use instead                │
╞═══════════════════════════════════════╪════════════════════════════╡
│ Fields every row has and that you     │ Real columns               │
│ filter, sort or join on (email,       │                            │
│ status, price, customer_id)           │                            │
├───────────────────────────────────────┼────────────────────────────┤
│ Relationships (an array of order item │ A child table with foreign │
│ objects that you report on)           │ keys                       │
├───────────────────────────────────────┼────────────────────────────┤
│ Data that needs constraints (unique,  │ Columns (constraints on    │
│ foreign keys, NOT NULL)               │ JSONB are possible but     │
│                                       │ limited, 10.13)            │
├───────────────────────────────────────┼────────────────────────────┤
│ Mirroring MongoDB documents           │ Model the domain (ch       │
│ one-to-one                            │ 04.11)                     │
└───────────────────────────────────────┴────────────────────────────┘
```

🍃 **MongoDB comparison:** a `jsonb` column gives you a MongoDB-style document **inside** a row, with
operators similar to MongoDB's query language (10.19), GIN indexes on the whole document, and the full
power of SQL around it (joins, transactions, constraints on the other columns). The usual
recommendation is a **hybrid**: columns for the stable core, JSONB for the variable edge (10.15).

---

## 10.3 json vs jsonb

🟢 **Essential**

```sql
SELECT '{"b": 1,  "a": 2, "a": 3}'::json  AS as_json,
       '{"b": 1,  "a": 2, "a": 3}'::jsonb AS as_jsonb;
```

```text
          as_json          |     as_jsonb
---------------------------+------------------
 {"b": 1,  "a": 2, "a": 3} | {"a": 3, "b": 1}
(1 row)
```

```text
┌─────────────────────┬──────────────────┬───────────────────────────┐
│                     │ json             │ jsonb                     │
╞═════════════════════╪══════════════════╪═══════════════════════════╡
│ Storage             │ The exact input  │ A decomposed binary       │
│                     │ text             │ format                    │
├─────────────────────┼──────────────────┼───────────────────────────┤
│ Whitespace, key     │ Preserved        │ Not preserved (keys       │
│ order               │                  │ sorted by length, then    │
│                     │                  │ alphabetically)           │
├─────────────────────┼──────────────────┼───────────────────────────┤
│ Duplicate keys      │ All kept         │ Last one wins             │
├─────────────────────┼──────────────────┼───────────────────────────┤
│ Validation on input │ Yes (must be     │ Yes                       │
│                     │ valid JSON)      │                           │
├─────────────────────┼──────────────────┼───────────────────────────┤
│ Speed of writing    │ Slightly faster  │ Slightly slower           │
│                     │ (no conversion)  │                           │
├─────────────────────┼──────────────────┼───────────────────────────┤
│ Speed of reading /  │ Re-parsed on     │ Fast: no parsing needed   │
│ querying            │ every access     │                           │
├─────────────────────┼──────────────────┼───────────────────────────┤
│ Operators @>, ?,    │ No (most         │ Yes                       │
│ ?|, ?&, jsonpath    │ functions need   │                           │
│ @?, @@              │ jsonb)           │                           │
├─────────────────────┼──────────────────┼───────────────────────────┤
│ GIN indexing        │ No               │ Yes                       │
├─────────────────────┼──────────────────┼───────────────────────────┤
│ Equality /          │ No               │ Yes                       │
│ comparison          │                  │                           │
│ operators           │                  │                           │
└─────────────────────┴──────────────────┴───────────────────────────┘
```

Numbers in `jsonb` are stored as PostgreSQL `numeric`, so they keep their exact value and even trailing
zeros:

```sql
SELECT '{"price": 1.50}'::jsonb AS trailing_zero,
       '{"n": 1e3}'::jsonb AS exponent,
       '{"big": 12345678901234567890}'::jsonb AS big;
```

```text
  trailing_zero  |  exponent   |              big
-----------------+-------------+-------------------------------
 {"price": 1.50} | {"n": 1000} | {"big": 12345678901234567890}
(1 row)
```

(The database keeps every digit; whether your **JavaScript** code does is another story, 10.18.)

`jsonb` is **not** always smaller: for this tiny document, `pg_column_size` reports 31 bytes as `json`
and 44 bytes as `jsonb`, because of the binary format's headers. For larger documents the difference
usually shrinks or reverses, and large values of either type are compressed automatically (TOAST,
chapter 3.21).

**Rule:** use `jsonb` for everything you query or update. Use `json` only to store **exactly what you
received** (for example `webhook_events.payload`, so a signature can be re-verified byte-for-byte or a
payload replayed as-is), and cast to `jsonb` when you query it: `payload::jsonb @> '...'`.

---

## 10.4 JSON value types, and two kinds of NULL

🟢 **Essential**

JSON has six value types; `jsonb_typeof` reports them:

```sql
SELECT jsonb_typeof('{"a":1}') AS obj, jsonb_typeof('[1,2]') AS arr, jsonb_typeof('"x"') AS str,
       jsonb_typeof('42') AS num, jsonb_typeof('true') AS bool, jsonb_typeof('null') AS jnull;
```

```text
  obj   |  arr  |  str   |  num   |  bool   | jnull
--------+-------+--------+--------+---------+-------
 object | array | string | number | boolean | null
(1 row)
```

### JSON null vs SQL NULL

A JSON document can **contain** a `null` value, which is different from the SQL `NULL` you get when a
key does not exist:

```sql
-- BK-002 has "language": null and no "missing" key
SELECT attributes->'language'              AS json_null,
       attributes->>'language'             AS as_text,
       attributes->'missing'               AS missing,
       jsonb_typeof(attributes->'language') AS type
FROM products WHERE sku = 'BK-002';
```

```text
 json_null | as_text | missing | type
-----------+---------+---------+------
 null      | (null)  | (null)  | null
(1 row)
```

```text
┌──────────────────────────┬─────────────────────────────┬───────────┐
│ Expression               │ Key present with JSON null  │ Key       │
│                          │                             │ absent    │
╞══════════════════════════╪═════════════════════════════╪═══════════╡
│ col->'key'               │ 'null'::jsonb (a JSON       │ SQL NULL  │
│                          │ value)                      │           │
├──────────────────────────┼─────────────────────────────┼───────────┤
│ col->>'key'              │ SQL NULL                    │ SQL NULL  │
├──────────────────────────┼─────────────────────────────┼───────────┤
│ col ? 'key'              │ true                        │ false     │
├──────────────────────────┼─────────────────────────────┼───────────┤
│ jsonb_typeof(col->'key') │ 'null'                      │ SQL NULL  │
└──────────────────────────┴─────────────────────────────┴───────────┘
```

```sql
SELECT 'null'::jsonb IS NULL AS json_null_is_sql_null, NULL::jsonb IS NULL AS sql_null;
```

```text
 json_null_is_sql_null | sql_null
-----------------------+----------
 f                     | t
(1 row)
```

To tell "explicitly null" from "not provided" (important for PATCH endpoints), use `?` or
`jsonb_typeof`, not `->>`.

Invalid JSON is rejected at input:

```text
ERROR:  invalid input syntax for type json
DETAIL:  Token "bad" is invalid.
CONTEXT:  JSON data, line 1: {bad...
```

---

## 10.5 Reading values: arrows, paths and subscripts

🟢 **Essential**

```text
┌──────────────┬──────────────┬────────────────────────┬─────────────┐
│ Operator     │ Returns      │ Example                │ Result      │
╞══════════════╪══════════════╪════════════════════════╪═════════════╡
│ -> 'key'     │ jsonb        │ attributes->'storage'  │ {"type":    │
│              │              │                        │ "ssd",      │
│              │              │                        │ "size_gb":  │
│              │              │                        │ 1024}       │
├──────────────┼──────────────┼────────────────────────┼─────────────┤
│ ->> 'key'    │ text         │ attributes->>'cpu'     │ M4 Pro      │
├──────────────┼──────────────┼────────────────────────┼─────────────┤
│ -> 0 / ->> 0 │ jsonb / text │ attributes->'ports'->0 │ "usb-c"     │
│              │ (array       │                        │             │
│              │ element)     │                        │             │
├──────────────┼──────────────┼────────────────────────┼─────────────┤
│ -> -1        │ Last element │ attributes->'ports'->> │ hdmi        │
│              │ (negative    │ -1                     │             │
│              │ index)       │                        │             │
├──────────────┼──────────────┼────────────────────────┼─────────────┤
│ #> '{a,b}'   │ jsonb at a   │ attributes#>'{storage, │ "ssd"       │
│              │ path         │ type}'                 │             │
├──────────────┼──────────────┼────────────────────────┼─────────────┤
│ #>> '{a,b}'  │ text at a    │ attributes#>>'{storage │ 1024        │
│              │ path         │ ,size_gb}'             │             │
├──────────────┼──────────────┼────────────────────────┼─────────────┤
│ ['key']      │ jsonb        │ attributes['storage'][ │ 1024        │
│ (PostgreSQL  │ (subscript)  │ 'size_gb']             │             │
│ 14+)         │              │                        │             │
└──────────────┴──────────────┴────────────────────────┴─────────────┘
```

```sql
SELECT name,
       attributes->'storage'              AS storage_jsonb,
       attributes->'storage'->>'type'     AS storage_type,
       attributes#>>'{storage,size_gb}'   AS size_gb,
       attributes->'ports'->0             AS first_port,
       attributes->'ports'->>-1           AS last_port
FROM products WHERE category = 'laptop' ORDER BY id;
```

```text
      name      |          storage_jsonb           | storage_type | size_gb | first_port | last_port
----------------+----------------------------------+--------------+---------+------------+-----------
 DevBook Pro 14 | {"type": "ssd", "size_gb": 1024} | ssd          | 1024    | "usb-c"    | hdmi
 DevBook Air 13 | {"type": "ssd", "size_gb": 512}  | ssd          | 512     | "usb-c"    | usb-c
 Budget Book 15 | {"type": "hdd", "size_gb": 1000} | hdd          | 1000    | "usb-a"    | ethernet
(3 rows)
```

Notice `first_port` keeps its quotes (`"usb-c"`, a jsonb string) while `last_port` has none (text). The
**single arrow** keeps JSON, the **double arrow** gives text:

```sql
SELECT pg_typeof(attributes->'ram_gb') AS arrow, pg_typeof(attributes->>'ram_gb') AS double_arrow
FROM products WHERE sku = 'LP-001';
```

```text
 arrow | double_arrow
-------+--------------
 jsonb | text
(1 row)
```

**Chain with `->` and finish with `->>`**: `attributes->'storage'->>'type'`. Use `->` to keep navigating,
`->>` for the final value you compare or display.

### Subscripting (PostgreSQL 14+)

```sql
SELECT name, attributes['cpu'] AS cpu, attributes['storage']['size_gb'] AS size
FROM products WHERE category = 'laptop' ORDER BY id;
```

```text
      name      |    cpu     | size
----------------+------------+------
 DevBook Pro 14 | "M4 Pro"   | 1024
 DevBook Air 13 | "M4"       | 512
 Budget Book 15 | "i5-1335U" | 1000
(3 rows)
```

Subscripts return `jsonb` (like `->`), read naturally for JavaScript developers, and also work in
`UPDATE ... SET col['key'] = ...` (10.12).

Missing keys and out-of-range indexes return `NULL` rather than an error, which is convenient but means
a **typo in a key name silently returns NULL**. Section 10.8 shows `strict` jsonpath for when you want an
error.

---

## 10.6 Casting extracted values: the text-comparison trap

🟢 **Essential** — the most common JSONB bug.

"Laptops with more than 16 GB of RAM":

```sql
SELECT name, attributes->>'ram_gb' AS ram
FROM products
WHERE attributes->>'ram_gb' > '16'
ORDER BY id;
```

```text
      name      | ram
----------------+-----
 DevBook Pro 14 | 32
 Budget Book 15 | 8
(2 rows)
```

**The 8 GB laptop matched.** `->>` returns **text**, so `'8' > '16'` is compared character by character
(`'8'` comes after `'1'`), exactly as JavaScript compares `"8" > "16"` (true). Changing the threshold
makes it worse:

```sql
SELECT name FROM products WHERE attributes->>'ram_gb' > '8';
```

```text
 name
------
(0 rows)
```

Cast to the right type:

```sql
SELECT name, attributes->>'ram_gb' AS ram
FROM products
WHERE (attributes->>'ram_gb')::int > 16;
```

```text
      name      | ram
----------------+-----
 DevBook Pro 14 | 32
(1 row)
```

Comparing **jsonb to jsonb** also works, because jsonb numbers compare numerically:
`WHERE attributes->'ram_gb' > '16'::jsonb`. Casting is clearer and lets you use expression indexes.

```sql
SELECT name, (attributes->>'weight_kg')::numeric AS kg
FROM products WHERE category = 'laptop'
ORDER BY (attributes->>'weight_kg')::numeric;          -- sort numerically too
```

```text
      name      | kg
----------------+-----
 DevBook Air 13 | 1.2
 DevBook Pro 14 | 1.6
 Budget Book 15 | 2.1
(3 rows)
```

### Casting behaviour

```text
┌───────────────────────────────────────┬────────────────────────────┐
│ Situation                             │ Result                     │
╞═══════════════════════════════════════╪════════════════════════════╡
│ Key missing:                          │ NULL (no error)            │
│ (attributes->>'pages')::int on a      │                            │
│ shirt                                 │                            │
├───────────────────────────────────────┼────────────────────────────┤
│ Key present but not a number: ('{"x": │ ERROR: invalid input       │
│ "abc"}'::jsonb->>'x')::int            │ syntax for type integer:   │
│                                       │ "abc"                      │
├───────────────────────────────────────┼────────────────────────────┤
│ Boolean: (settings->>'beta')::boolean │ 'true'/'false' cast fine   │
├───────────────────────────────────────┼────────────────────────────┤
│ Timestamp:                            │ ISO 8601 strings cast fine │
│ (payload->>'created')::timestamptz    │                            │
└───────────────────────────────────────┴────────────────────────────┘
```

One bad value in one row makes the whole query fail. Either validate types on write (10.13) or use
`JSON_VALUE(... RETURNING int DEFAULT NULL ON ERROR)` (10.9) for untrusted documents.

---

## 10.7 Containment and key-existence operators

🟢 **Essential**

```text
┌───────────────────┬─────────────────────────┬──────────────────────┐
│ Operator          │ Meaning                 │ Example              │
╞═══════════════════╪═════════════════════════╪══════════════════════╡
│ a @> b            │ a contains b (b's keys  │ attributes @>        │
│                   │ and values all appear   │ '{"storage":         │
│                   │ in a, at any depth of   │ {"type": "ssd"}}'    │
│                   │ matching structure)     │                      │
├───────────────────┼─────────────────────────┼──────────────────────┤
│ a <@ b            │ a is contained in b     │ '{"a": 1}' <@ '{"a": │
│                   │                         │ 1, "b": 2}'          │
├───────────────────┼─────────────────────────┼──────────────────────┤
│ ? 'key'           │ Top-level key exists    │ attributes ?         │
│                   │ (or array contains the  │ 'refurbished'        │
│                   │ string)                 │                      │
├───────────────────┼─────────────────────────┼──────────────────────┤
│ ?|                │ Any of these keys exist │ attributes ?|        │
│ array['k1','k2']  │                         │ array['isbn',        │
│                   │                         │ 'refurbished']       │
├───────────────────┼─────────────────────────┼──────────────────────┤
│ ?&                │ All of these keys exist │ attributes ?&        │
│ array['k1','k2']  │                         │ array['author',      │
│                   │                         │ 'isbn']              │
└───────────────────┴─────────────────────────┴──────────────────────┘
```

```sql
SELECT name FROM products WHERE attributes @> '{"storage": {"type": "ssd"}}' ORDER BY id;
```

```text
      name
----------------
 DevBook Pro 14
 DevBook Air 13
(2 rows)
```

Containment with arrays means "the array contains these elements" (in any position):

```sql
SELECT name FROM products WHERE attributes @> '{"ports": ["hdmi"]}' ORDER BY id;
```

```text
      name
----------------
 DevBook Pro 14
 Budget Book 15
(2 rows)
```

```sql
SELECT name FROM products WHERE attributes ?| array['isbn', 'refurbished'] ORDER BY id;
```

```text
                 name
---------------------------------------
 Budget Book 15
 Designing Data-Intensive Applications
(2 rows)
```

Note: `?` checks **top-level** keys only; for nested keys use containment or jsonpath
(`attributes @? '$.storage.type'`). In psql and SQL these operators are fine, but some client libraries
treat `?` as a parameter placeholder (JDBC, some PHP drivers). The `pg` driver for Node.js uses `$1`, so
`?` is safe there.

`@>` and `?` are the operators **GIN indexes accelerate** (10.14). Prefer `@>` over `->>` equality for
filters on JSONB.

---

## 10.8 JSONPath

🟡 **Important**

**JSONPath** is a small query language for navigating JSON, part of the SQL standard (PostgreSQL 12+).
It can filter inside arrays and compare values with their JSON types, without casting.

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ Syntax                       │ Meaning                             │
╞══════════════════════════════╪═════════════════════════════════════╡
│ $                            │ The whole document                  │
├──────────────────────────────┼─────────────────────────────────────┤
│ $.storage.size_gb            │ Navigate keys                       │
├──────────────────────────────┼─────────────────────────────────────┤
│ $.ports[*]                   │ Every array element                 │
├──────────────────────────────┼─────────────────────────────────────┤
│ $.ports[0], $.ports[last]    │ First / last element                │
├──────────────────────────────┼─────────────────────────────────────┤
│ ? (@.qty > 1)                │ Filter: keep items where the        │
│                              │ condition holds (@ is the current   │
│                              │ item)                               │
├──────────────────────────────┼─────────────────────────────────────┤
│ @ starts with "usb",         │ String tests                        │
│ like_regex "^usb"            │                                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ exists(@.gift_wrap)          │ Key presence inside a filter        │
├──────────────────────────────┼─────────────────────────────────────┤
│ lax / strict                 │ Error mode (below)                  │
└──────────────────────────────┴─────────────────────────────────────┘
```

Operators that take a jsonpath:

```sql
-- @? : does the path return any item?
SELECT name FROM products WHERE attributes @? '$.storage ? (@.size_gb >= 1000)' ORDER BY id;
```

```text
      name
----------------
 DevBook Pro 14
 Budget Book 15
(2 rows)
```

```sql
-- @@ : is the predicate true?
SELECT name FROM products WHERE attributes @@ '$.ram_gb > 8' ORDER BY id;
```

```text
      name
----------------
 DevBook Pro 14
 DevBook Air 13
(2 rows)
```

No cast needed: jsonpath compares numbers as numbers. Functions return matching items:

```sql
SELECT name, jsonb_path_query_array(attributes, '$.ports[*] ? (@ starts with "usb")') AS usb_ports
FROM products WHERE category = 'laptop' ORDER BY id;
```

```text
      name      |     usb_ports
----------------+--------------------
 DevBook Pro 14 | ["usb-c", "usb-c"]
 DevBook Air 13 | ["usb-c", "usb-c"]
 Budget Book 15 | ["usb-a", "usb-c"]
(3 rows)
```

```sql
-- Items ordered in quantities above 1, across all orders
SELECT jsonb_path_query(items, '$[*] ? (@.qty > 1).sku') AS bulk_sku FROM orders ORDER BY id;
```

```text
 bulk_sku
----------
 "BK-001"
 "SH-002"
(2 rows)
```

```sql
SELECT id,
       jsonb_path_query_first(items, '$[*].price')                AS first_price,
       jsonb_path_exists(items, '$[*] ? (@.gift_wrap == true)')   AS has_gift
FROM orders ORDER BY id;
```

```text
 id | first_price | has_gift
----+-------------+----------
  1 | 1099.00     | f
  2 | 49.00       | f
  3 | 59.00       | t
(3 rows)
```

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Function                       │ Returns                           │
╞════════════════════════════════╪═══════════════════════════════════╡
│ jsonb_path_exists(doc, path)   │ boolean (same as @?)              │
├────────────────────────────────┼───────────────────────────────────┤
│ jsonb_path_match(doc, path)    │ boolean result of a predicate     │
│                                │ (same as @@)                      │
├────────────────────────────────┼───────────────────────────────────┤
│ jsonb_path_query(doc, path)    │ One row per matching item         │
│                                │ (set-returning)                   │
├────────────────────────────────┼───────────────────────────────────┤
│ jsonb_path_query_array(doc,    │ All matches as one jsonb array    │
│ path)                          │                                   │
├────────────────────────────────┼───────────────────────────────────┤
│ jsonb_path_query_first(doc,    │ The first match, or NULL          │
│ path)                          │                                   │
└────────────────────────────────┴───────────────────────────────────┘
```

Paths can take **variables** (safe for user input): `jsonb_path_exists(attributes, '$.ram_gb ? (@ >= $min)',
jsonb_build_object('min', $1))`.

### lax vs strict

By default paths are **lax**: structural mismatches are silently ignored. **strict** raises errors:

```sql
SELECT jsonb_path_query('{"a": [1,2,3]}', 'lax $.a.b');      -- (0 rows)
SELECT jsonb_path_query('{"a": [1,2,3]}', 'strict $.a.b');
```

```text
ERROR:  jsonpath member accessor can only be applied to an object
```

Lax mode is convenient for querying varied documents; strict mode is useful in validation code where a
wrong shape should be loud.

---

## 10.9 SQL/JSON standard functions (PostgreSQL 16-17)

🟡 **Important**

PostgreSQL 16 and 17 added the SQL-standard JSON functions found in Oracle, SQL Server and DB2. They are
portable, and offer explicit type conversion and error handling.

### JSON_VALUE, JSON_QUERY, JSON_EXISTS (PostgreSQL 17)

```sql
SELECT JSON_VALUE(attributes, '$.storage.size_gb' RETURNING int) AS size_gb,
       JSON_QUERY(attributes, '$.ports')                         AS ports,
       JSON_EXISTS(attributes, '$.refurbished')                  AS refurb
FROM products WHERE category = 'laptop' ORDER BY id;
```

```text
 size_gb |                 ports                  | refurb
---------+----------------------------------------+--------
    1024 | ["usb-c", "usb-c", "hdmi"]             | f
     512 | ["usb-c", "usb-c"]                     | f
    1000 | ["usb-a", "usb-c", "hdmi", "ethernet"] | t
(3 rows)
```

```text
┌───────────────────────┬────────────────────┬───────────────────────┐
│ Function              │ Returns            │ Comparable to         │
╞═══════════════════════╪════════════════════╪═══════════════════════╡
│ JSON_VALUE(doc, path  │ A scalar, cast to  │ (doc #>> path)::type, │
│ RETURNING type)       │ type               │ with ON EMPTY / ON    │
│                       │                    │ ERROR handling        │
├───────────────────────┼────────────────────┼───────────────────────┤
│ JSON_QUERY(doc, path) │ A JSON fragment    │ doc #> path           │
│                       │ (object/array)     │                       │
├───────────────────────┼────────────────────┼───────────────────────┤
│ JSON_EXISTS(doc,      │ boolean            │ doc @? path           │
│ path)                 │                    │                       │
└───────────────────────┴────────────────────┴───────────────────────┘
```

`JSON_VALUE(... RETURNING int DEFAULT 0 ON ERROR)` returns 0 instead of failing on a non-numeric value,
which helps with untrusted documents.

### JSON_TABLE (PostgreSQL 17)

`JSON_TABLE` turns JSON into a relational table with typed columns, defaults and line numbers, in one
declarative expression:

```sql
SELECT t.*
FROM orders o,
     JSON_TABLE(o.items, '$[*]' COLUMNS (
         line      FOR ORDINALITY,
         sku       text    PATH '$.sku',
         qty       int     PATH '$.qty',
         price     numeric PATH '$.price',
         gift_wrap boolean PATH '$.gift_wrap' DEFAULT false ON EMPTY
     )) AS t
WHERE o.id = 3;
```

```text
 line |  sku   | qty | price | gift_wrap
------+--------+-----+-------+-----------
    1 | SH-001 |   1 | 59.00 | f
    2 | BK-002 |   1 | 39.00 | t
(2 rows)
```

### IS JSON and constructors (PostgreSQL 16)

```sql
SELECT '{"a": 1}' IS JSON AS valid, '{"a": 1' IS JSON AS invalid,
       '[1,2]' IS JSON OBJECT AS is_object, '[1,2]' IS JSON ARRAY AS is_array;
```

```text
 valid | invalid | is_object | is_array
-------+---------+-----------+----------
 t     | f       | f         | t
(1 row)
```

`IS JSON` tests **text** without raising an error: useful when importing data from a `text` column of
unknown quality (`WHERE raw IS JSON`). `json_object('a': 1, 'b': 'x')` and `json_array(1, 2, 3)` are the
standard constructors.

```text
┌───────────────┬────────────────────────────┬───────────────────────┐
│ Task          │ PostgreSQL-specific (all   │ SQL standard (16/17+) │
│               │ versions)                  │                       │
╞═══════════════╪════════════════════════════╪═══════════════════════╡
│ Scalar as a   │ (doc->>'k')::int           │ JSON_VALUE(doc, '$.k' │
│ typed value   │                            │ RETURNING int)        │
├───────────────┼────────────────────────────┼───────────────────────┤
│ JSON fragment │ doc->'k', doc #> '{a,b}'   │ JSON_QUERY(doc,       │
│               │                            │ '$.a.b')              │
├───────────────┼────────────────────────────┼───────────────────────┤
│ Exists        │ doc @? '$.k', doc ? 'k'    │ JSON_EXISTS(doc,      │
│               │                            │ '$.k')                │
├───────────────┼────────────────────────────┼───────────────────────┤
│ JSON to rows  │ jsonb_to_recordset,        │ JSON_TABLE            │
│               │ jsonb_array_elements       │                       │
├───────────────┼────────────────────────────┼───────────────────────┤
│ Valid JSON    │ (none without error)       │ text IS JSON          │
│ test          │                            │                       │
├───────────────┼────────────────────────────┼───────────────────────┤
│ Build         │ jsonb_build_object,        │ json_object,          │
│               │ jsonb_agg                  │ json_arrayagg         │
└───────────────┴────────────────────────────┴───────────────────────┘
```

Both styles work; the PostgreSQL-specific operators are more common in existing code and work with GIN
indexes directly (`@>`, `?`, `@?`).

---

## 10.10 Turning JSON into rows

🟢 **Essential** — how you report on, join and migrate JSON data.

### Objects: one row per key

```sql
SELECT key, value FROM products, jsonb_each_text(attributes) WHERE sku = 'BK-001';
```

```text
  key   |      value
--------+------------------
 isbn   | 978-1449373320
 pages  | 616
 author | Martin Kleppmann
 format | paperback
(4 rows)
```

(`jsonb_each` returns `value` as jsonb, `jsonb_each_text` as text; `jsonb_object_keys` returns only the
keys.)

### Arrays: one row per element

```sql
SELECT o.id AS order_id,
       item->>'sku'            AS sku,
       (item->>'qty')::int     AS qty,
       (item->>'price')::numeric AS price
FROM orders o, jsonb_array_elements(o.items) AS item
ORDER BY o.id, sku;
```

```text
 order_id |  sku   | qty |  price
----------+--------+-----+---------
        1 | BK-001 |   2 |   45.00
        1 | LP-002 |   1 | 1099.00
        2 | SH-002 |   3 |   49.00
        3 | BK-002 |   1 |   39.00
        3 | SH-001 |   1 |   59.00
(5 rows)
```

`FROM orders o, jsonb_array_elements(o.items)` is an implicit `CROSS JOIN LATERAL` (chapter 6.16): the
function runs once per order. `jsonb_array_elements_text` returns text elements
(`jsonb_array_elements_text(attributes->'sizes')` gives S, M, L).

### Typed records: jsonb_to_recordset

Declare the columns and their types once:

```sql
SELECT o.id AS order_id, i.*
FROM orders o,
     jsonb_to_recordset(o.items) AS i(sku text, qty int, price numeric, gift_wrap boolean)
ORDER BY o.id, i.sku;
```

```text
 order_id |  sku   | qty |  price  | gift_wrap
----------+--------+-----+---------+-----------
        1 | BK-001 |   2 |   45.00 | (null)
        1 | LP-002 |   1 | 1099.00 | (null)
        2 | SH-002 |   3 |   49.00 | (null)
        3 | BK-002 |   1 |   39.00 | t
        3 | SH-001 |   1 |   59.00 | (null)
(5 rows)
```

Now the JSON behaves like a table, so you can aggregate and join it:

```sql
-- Units sold per product: JSON items joined to the products table
SELECT p.name, sum(i.qty) AS units_sold
FROM orders o
CROSS JOIN LATERAL jsonb_to_recordset(o.items) AS i(sku text, qty int)
JOIN products p ON p.sku = i.sku
GROUP BY p.name
ORDER BY units_sold DESC, p.name;
```

```text
                 name                  | units_sold
---------------------------------------+------------
 Oxford Shirt                          |          3
 Designing Data-Intensive Applications |          2
 DevBook Air 13                        |          1
 Linen Shirt                           |          1
 PostgreSQL Internals                  |          1
(5 rows)
```

Keys not listed are ignored; listed keys that are missing become NULL.

### Using a declared type: jsonb_populate_record(set)

If a composite type (10.17) already describes the shape, reuse it instead of repeating a column list.
Values are converted to the declared types (here the string `"2"` becomes the integer 2), and unknown
keys are ignored:

```sql
CREATE TYPE item_line AS (sku text, qty int, price numeric);

SELECT (jsonb_populate_record(NULL::item_line, '{"sku": "X", "qty": "2", "price": 9.5, "extra": 1}')).*;
```

```text
 sku | qty | price
-----+-----+-------
 X   |   2 |   9.5
(1 row)
```

```sql
SELECT * FROM jsonb_populate_recordset(NULL::item_line, (SELECT items FROM orders WHERE id = 1));
```

```text
  sku   | qty |  price
--------+-----+---------
 LP-002 |   1 | 1099.00
 BK-001 |   2 |   45.00
(2 rows)
```

Passing a table's row type works the same way (`NULL::order_items`), which is handy for inserting a JSON
request body into a table.

### Line numbers

To keep array positions, use `WITH ORDINALITY` with a function that does **not** take a column list:

```sql
SELECT o.id, e.line_no, e.item->>'sku' AS sku
FROM orders o
CROSS JOIN LATERAL jsonb_array_elements(o.items) WITH ORDINALITY AS e(item, line_no);
```

(`jsonb_to_recordset(...) WITH ORDINALITY AS i(sku text, ...)` fails with `WITH ORDINALITY cannot be used
with a column definition list`; `JSON_TABLE`'s `FOR ORDINALITY` column is the other option.)

---

## 10.11 Turning rows into JSON

🟢 **Essential** — build exactly the response your front end expects.

```sql
SELECT jsonb_build_object('id', id, 'name', full_name, 'interests', interests) AS customer
FROM customers ORDER BY id LIMIT 2;
```

```text
                             customer
------------------------------------------------------------------
 {"id": 1, "name": "Asha Rao", "interests": ["laptops", "books"]}
 {"id": 2, "name": "Ben Carter", "interests": ["shirts"]}
(2 rows)
```

PostgreSQL arrays become JSON arrays automatically. A whole row, minus a sensitive column:

```sql
SELECT to_jsonb(c) - 'settings' AS without_settings FROM customers c WHERE id = 2;
```

```text
                                     without_settings
-------------------------------------------------------------------------------------------
 {"id": 2, "email": "ben@example.com", "full_name": "Ben Carter", "interests": ["shirts"]}
(1 row)
```

Aggregates build arrays and objects from many rows:

```sql
SELECT jsonb_agg(jsonb_build_object('sku', sku, 'price', price) ORDER BY price DESC) AS top_books
FROM products WHERE category = 'book';
```

```text
                               top_books
------------------------------------------------------------------------
 [{"sku": "BK-001", "price": 45.00}, {"sku": "BK-002", "price": 39.00}]
(1 row)
```

```sql
SELECT jsonb_object_agg(sku, price ORDER BY sku) AS price_list FROM products WHERE category = 'shirt';
```

```text
             price_list
------------------------------------
 {"SH-001": 59.00, "SH-002": 49.00}
(1 row)
```

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Function                      │ Builds                             │
╞═══════════════════════════════╪════════════════════════════════════╡
│ jsonb_build_object(k1, v1,    │ An object from pairs               │
│ k2, v2, ...)                  │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ jsonb_build_array(v1, v2,     │ An array                           │
│ ...)                          │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ to_jsonb(value_or_row)        │ Any value or a whole row (column   │
│                               │ names become keys)                 │
├───────────────────────────────┼────────────────────────────────────┤
│ jsonb_agg(expr ORDER BY ...)  │ An array from many rows (NULL when │
│                               │ there are no rows)                 │
├───────────────────────────────┼────────────────────────────────────┤
│ jsonb_object_agg(key, value)  │ An object from many rows           │
├───────────────────────────────┼────────────────────────────────────┤
│ jsonb_strip_nulls(doc)        │ Removes keys whose value is null   │
│                               │ (recursively); {"a": 1, "b": null} │
│                               │ -> {"a": 1}                        │
├───────────────────────────────┼────────────────────────────────────┤
│ jsonb_pretty(doc)             │ Indented text, for display only    │
├───────────────────────────────┼────────────────────────────────────┤
│ row_to_json / json_agg /      │ The json (not jsonb) equivalents,  │
│ json_build_object             │ which preserve key order           │
└───────────────────────────────┴────────────────────────────────────┘
```

A complete nested API response (order with customer and items, using product names from a join) is in
the exercise (task 6), and chapter 6.18 compared this approach with the N+1 problem.

Details worth knowing:

- `jsonb_agg` over zero rows returns **NULL**, not `[]`: wrap with `coalesce(jsonb_agg(...), '[]')`.
- `jsonb` sorts keys (shorter first); if your API contract or snapshot tests depend on key order, use the
  `json_` functions.
- `timestamptz` values become ISO 8601 strings (`"2026-11-02T10:00:00+00:00"`), and `numeric` values become
  JSON numbers, which matters in JavaScript (10.18).

---

## 10.12 Modifying JSONB

🟢 **Essential**

### The functions and operators

```text
┌─────────────────┬─────────────────────────┬────────────────────────┐
│ Operation       │ Syntax                  │ Effect                 │
╞═════════════════╪═════════════════════════╪════════════════════════╡
│ Set a value at  │ jsonb_set(doc, '{a,b}', │ Replaces or adds the   │
│ a path          │ new_value)              │ last key; parents must │
│                 │                         │ exist                  │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Insert into an  │ jsonb_insert(doc,       │ Inserts before         │
│ array           │ '{arr,0}', value)       │ position 0 (or after,  │
│                 │                         │ with true)             │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Shallow merge   │ doc || '{"k": v}'       │ Top-level keys from    │
│                 │                         │ the right side win     │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Remove a key    │ doc - 'key' / doc -     │ Removes top-level keys │
│                 │ array['k1','k2']        │                        │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Remove an array │ doc - 2                 │ Removes the element at │
│ element         │                         │ index 2                │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Remove at a     │ doc #- '{a,b}'          │ Removes a nested key   │
│ path            │                         │                        │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Subscript       │ SET col['a']['b'] =     │ Like jsonb_set, and    │
│ assignment      │ value                   │ creates missing        │
│ (14+)           │                         │ parents                │
└─────────────────┴─────────────────────────┴────────────────────────┘
```

Each one returns a **new** document; you assign it back in an `UPDATE`:

```sql
UPDATE customers SET settings = jsonb_set(settings, '{theme}', '"dark"') WHERE id = 2 RETURNING settings;
```

```text
                       settings
------------------------------------------------------
 {"theme": "dark", "notifications": {"email": false}}
```

Note the **double quoting**: the new value must be JSON, so a string is written `'"dark"'`. With a
parameter from your application, use `to_jsonb($1::text)`.

```sql
UPDATE customers SET settings = jsonb_set(settings, '{notifications,sms}', 'true') WHERE id = 2 RETURNING settings;
```

```text
 {"theme": "dark", "notifications": {"sms": true, "email": false}}
```

### ⚠️ Trap 1: jsonb_set does nothing if the parent path is missing

```sql
UPDATE customers SET settings = jsonb_set(settings, '{privacy,share_data}', 'false') WHERE id = 2 RETURNING settings;
```

```text
 {"theme": "dark", "notifications": {"sms": true, "email": false}}
```

`UPDATE 1`, no error, and **no change**: there is no `privacy` object to put `share_data` into.
`jsonb_set` only creates the **last** key of the path. Create the parent first, or merge into it:

```sql
UPDATE customers SET settings = jsonb_set(settings, '{privacy}', '{"share_data": false}') WHERE id = 2 RETURNING settings;
```

```text
 {"theme": "dark", "privacy": {"share_data": false}, "notifications": {"sms": true, "email": false}}
```

A robust "deep set" for one level, which works whether or not the parent exists:

```sql
UPDATE customers
SET settings = jsonb_set(settings, '{notifications}',
                         coalesce(settings->'notifications', '{}') || '{"sms": true}')
WHERE id = $1;
```

Subscript assignment creates missing parents, which is another option on PostgreSQL 14+:

```sql
UPDATE customers SET settings['notifications']['push'] = 'false' WHERE id = 2 RETURNING settings;
```

```text
 {"theme": "dark", "privacy": {"share_data": false}, "language": "fr", "notifications": {"push": false, "email": false}}
```

### ⚠️ Trap 2: a SQL NULL erases the whole document

```sql
UPDATE customers SET settings = jsonb_set(settings, '{theme}', to_jsonb(NULL::text)) WHERE id = 2;
```

```text
ERROR:  null value in column "settings" of relation "customers" violates not-null constraint
DETAIL:  Failing row contains (2, ben@example.com, Ben Carter, {shirts}, null).
```

`jsonb_set` is **strict**: if any argument is SQL NULL, the result is NULL, so the **entire** settings
document would be replaced by NULL. Here the `NOT NULL` constraint saved the data; without it, every
preference of this user would be silently erased. This happens in real APIs when a client sends
`{"theme": null}` and the code passes `null` as a parameter.

`jsonb_set_lax` (PostgreSQL 13+) handles NULL explicitly:

```sql
SELECT jsonb_set_lax('{"theme": "dark", "lang": "en"}', '{theme}', NULL)                               AS default_use_json_null,
       jsonb_set_lax('{"theme": "dark", "lang": "en"}', '{theme}', NULL, true, 'delete_key')           AS delete_key,
       jsonb_set_lax('{"theme": "dark", "lang": "en"}', '{theme}', NULL, true, 'return_target')        AS unchanged;
```

```text
     default_use_json_null     |   delete_key   |            unchanged
-------------------------------+----------------+---------------------------------
 {"lang": "en", "theme": null} | {"lang": "en"} | {"lang": "en", "theme": "dark"}
(1 row)
```

**Rules:** make JSONB columns `NOT NULL DEFAULT '{}'`; use `jsonb_set_lax`, or `coalesce($1, 'null')`, when
a value may be NULL.

### ⚠️ Trap 3: || is a shallow merge

```sql
SELECT '{"a": {"x": 1}, "b": 2}'::jsonb || '{"a": {"y": 2}, "c": 3}'::jsonb AS shallow_merge;
```

```text
          shallow_merge
---------------------------------
 {"a": {"y": 2}, "b": 2, "c": 3}
(1 row)
```

`a.x` disappeared: the right side's `a` **replaced** the left side's `a`, it was not merged into it.
(JavaScript's `{...left, ...right}` behaves the same way.) For nested updates, use `jsonb_set` per path or
merge the nested object explicitly as above. PostgreSQL has no built-in deep merge.

### Removing keys and elements

```sql
SELECT '{"a": 1, "b": 2, "c": 3}'::jsonb - 'b'              AS remove_key,
       '{"a": 1, "b": 2}'::jsonb - array['a','b']           AS remove_keys,
       '["x","y","z"]'::jsonb - 1                           AS remove_index,
       '{"a": {"b": {"c": 1, "d": 2}}}'::jsonb #- '{a,b,c}' AS remove_path;
```

```text
    remove_key    | remove_keys | remove_index |      remove_path
------------------+-------------+--------------+------------------------
 {"a": 1, "c": 3} | {}          | ["x", "z"]   | {"a": {"b": {"d": 2}}}
(1 row)
```

### Arrays inside JSONB

```sql
-- Append (|| with a JSON value appends to an array)
UPDATE products SET attributes = jsonb_set(attributes, '{ports}', (attributes->'ports') || '"thunderbolt"')
WHERE sku = 'LP-002' RETURNING attributes->'ports';
-- ["usb-c", "usb-c", "thunderbolt"]

-- Insert at the front
UPDATE products SET attributes = jsonb_insert(attributes, '{ports,0}', '"magsafe"')
WHERE sku = 'LP-002' RETURNING attributes->'ports';
-- ["magsafe", "usb-c", "usb-c", "thunderbolt"]
```

Changing **one object inside an array** (quantity of one order line) requires rebuilding the array:

```sql
UPDATE orders
SET items = (SELECT jsonb_agg(CASE WHEN e->>'sku' = 'SH-002' THEN jsonb_set(e, '{qty}', '5') ELSE e END)
             FROM jsonb_array_elements(items) e)
WHERE id = 2
RETURNING items;
```

```text
 [{"qty": 5, "sku": "SH-002", "price": 49.00}, {"qty": 1, "sku": "BK-002", "price": 39.00}]
```

When you find yourself writing this regularly, the array items want to be **rows in a child table**
(10.15 and exercise task 8).

### How JSONB updates work physically

PostgreSQL does not modify a JSONB value in place. **Every update writes a complete new copy of the
document** (and a new row version, chapter 9.8). Consequences:

- Updating one flag in a 50 KB document writes 50 KB (plus WAL). Keep frequently changing values (counters,
  `last_seen_at`) in **columns**, not inside large documents.
- Two **concurrent** updates of different keys are safe **when done in SQL** (`jsonb_set(settings, ...)`):
  the second `UPDATE` waits for the first and re-applies its change to the new version (chapter 9.11). They
  are **not** safe when the application reads the document, modifies it in JavaScript and writes the whole
  object back: that is a lost update (chapter 9.14). Prefer targeted SQL updates over "save the whole
  settings object".

---

## 10.13 Validating JSONB with constraints

🟡 **Important**

The database does not know the intended shape of a JSONB document, but `CHECK` constraints can enforce the
parts that matter:

```sql
CREATE TABLE prefs (
    user_id   bigint PRIMARY KEY,
    settings  jsonb NOT NULL DEFAULT '{}',
    CONSTRAINT prefs_settings_is_object
        CHECK (jsonb_typeof(settings) = 'object'),
    CONSTRAINT prefs_theme_valid
        CHECK (settings->>'theme' IS NULL OR settings->>'theme' IN ('light', 'dark', 'system')),
    CONSTRAINT prefs_notifications_object
        CHECK (NOT settings ? 'notifications' OR jsonb_typeof(settings->'notifications') = 'object')
);

INSERT INTO prefs VALUES (1, '{"theme": "dark"}');            -- OK
INSERT INTO prefs VALUES (2, '[1, 2]');
INSERT INTO prefs VALUES (3, '{"theme": "neon"}');
INSERT INTO prefs VALUES (4, '{"notifications": "yes"}');
```

```text
ERROR:  new row for relation "prefs" violates check constraint "prefs_settings_is_object"
ERROR:  new row for relation "prefs" violates check constraint "prefs_theme_valid"
ERROR:  new row for relation "prefs" violates check constraint "prefs_notifications_object"
```

Required keys and their types:

```sql
CONSTRAINT laptop_fields CHECK (
    attributes ?& array['cpu', 'ram_gb']                       -- keys present
    AND jsonb_typeof(attributes->'ram_gb') = 'number'          -- correct type
)
```

`{"cpu": "M4", "ram_gb": "16"}` (string) and `{"cpu": "M4"}` (missing) are both rejected.

### ⚠️ The NULL trap in JSONB constraints

Rule: "every shirt must have a non-empty `sizes` array". A natural first attempt:

```sql
ALTER TABLE products ADD CONSTRAINT shirts_have_sizes CHECK (
    category <> 'shirt'
    OR (jsonb_typeof(attributes->'sizes') = 'array' AND jsonb_array_length(attributes->'sizes') > 0)
);

INSERT INTO products (sku, name, category, price, attributes)
VALUES ('SH-003', 'No Size Shirt', 'shirt', 30, '{"color": "red"}');
```

```text
INSERT 0 1
```

**Accepted.** The key is missing, so `jsonb_typeof(attributes->'sizes')` is NULL, the comparison is NULL,
`false OR NULL` is NULL, and a CHECK only rejects **false** (chapter 5.7):

```sql
SELECT jsonb_typeof(NULL::jsonb) AS typeof_missing,
       ('shirt' <> 'shirt' OR (jsonb_typeof(NULL::jsonb) = 'array')) AS check_result;
```

```text
 typeof_missing | check_result
----------------+--------------
 (null)         | (null)
(1 row)
```

Make the condition definitely false when the key is missing, with `?` or `coalesce`:

```sql
ALTER TABLE products ADD CONSTRAINT shirts_have_sizes CHECK (
    category <> 'shirt'
    OR coalesce(jsonb_typeof(attributes->'sizes') = 'array'
                AND jsonb_array_length(attributes->'sizes') > 0, false)
);
```

```text
INSERT ... '{"color": "red"}'   -> ERROR:  new row for relation "products" violates check constraint "shirts_have_sizes"
INSERT ... '{"sizes": []}'      -> ERROR:  new row for relation "products" violates check constraint "shirts_have_sizes"
INSERT ... '{"sizes": ["M"]}'   -> INSERT 0 1
INSERT ... (a book) '{}'        -> INSERT 0 1
```

**Test every JSONB constraint with a document that omits the key.**

### How far to go

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ Validation                   │ Where                               │
╞══════════════════════════════╪═════════════════════════════════════╡
│ The document is an object    │ CHECK jsonb_typeof(...) = 'object'  │
│ (not an array or scalar)     │                                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ A few critical keys exist    │ CHECK with ?&, jsonb_typeof,        │
│ and have the right type      │ coalesce(..., false)                │
├──────────────────────────────┼─────────────────────────────────────┤
│ Allowed values for a key     │ CHECK (doc->>'k' IN (...))          │
├──────────────────────────────┼─────────────────────────────────────┤
│ A full schema (nested        │ Application validation (Zod, JSON   │
│ shapes, formats, optional    │ Schema with Ajv) on write           │
│ fields)                      │                                     │
├──────────────────────────────┼─────────────────────────────────────┤
│ JSON Schema inside the       │ Extensions such as pg_jsonschema    │
│ database                     │ (not included in core PostgreSQL)   │
└──────────────────────────────┴─────────────────────────────────────┘
```

If you find yourself writing many CHECKs on the same keys, those keys probably deserve to be columns.

---

## 10.14 Indexing JSONB

🟡 **Important** (chapter 8.16 introduced this; here with a 200,000-row table)

The test table `big_products` has 200,000 documents like
`{"brand": "acme", "color": "red", "rating": 4.6, "dims": {"w": 12, "h": 40}}`, 31 MB.

### GIN for containment

```sql
EXPLAIN (ANALYZE, TIMING OFF, COSTS OFF)
SELECT count(*) FROM big_products WHERE attributes @> '{"brand": "acme", "color": "red"}';
```

Without an index: parallel sequential scan, **41.9 ms**. With a `jsonb_path_ops` GIN index:

```text
 Aggregate (actual rows=1 loops=1)
   ->  Bitmap Heap Scan on big_products (actual rows=10000 loops=1)
         Recheck Cond: (attributes @> '{"brand": "acme", "color": "red"}'::jsonb)
         Heap Blocks: exact=3846
         ->  Bitmap Index Scan on big_products_attr_pathops (actual rows=10000 loops=1)
               Index Cond: (attributes @> '{"brand": "acme", "color": "red"}'::jsonb)
 Execution Time: 15.203 ms
```

### jsonb_ops (default) vs jsonb_path_ops

```text
           index           |  size
---------------------------+---------
 big_products_attr_gin     | 3184 kB      <- USING gin (attributes)
 big_products_attr_pathops | 2392 kB      <- USING gin (attributes jsonb_path_ops)
```

The `jsonb_path_ops` index is 25% smaller and faster for `@>`, but supports only `@>`, `@?` and `@@`. Key
existence (`?`) needs the default operator class. For a rare key (`discontinued` on 1% of rows):

```text
 Without a jsonb_ops index:  Parallel Seq Scan ... Filter: (attributes ? 'discontinued'::text)   30.9 ms
 With    a jsonb_ops index:  Bitmap Index Scan on big_products_attr_gin                           1.5 ms
```

(For a key that **every** document has, PostgreSQL correctly ignores the index: there is nothing to skip.)

### B-tree expression indexes for one key

GIN cannot help with ranges or sorting. For `(attributes->>'rating')::numeric >= 4.5`:

```sql
CREATE INDEX big_products_rating_idx ON big_products (((attributes->>'rating')::numeric));
```

```text
 Bitmap Index Scan on big_products_rating_idx (actual rows=24000 loops=1)
   Index Cond: (((attributes ->> 'rating'::text))::numeric >= 4.5)
 Execution Time: 9.487 ms        (was 44.3 ms with a sequential scan)
```

The query must use **exactly** the indexed expression, including the cast (chapter 8.12).

```text
┌──────────────────────────────────────┬─────────────────────────────┐
│ Query                                │ Index                       │
╞══════════════════════════════════════╪═════════════════════════════╡
│ doc @> '{"k": "v"}', doc @> '{"a":   │ GIN (doc jsonb_path_ops)    │
│ {"b": 1}}'                           │                             │
├──────────────────────────────────────┼─────────────────────────────┤
│ doc ? 'k', doc ?| ..., doc ?& ...    │ GIN (doc) (default          │
│                                      │ jsonb_ops)                  │
├──────────────────────────────────────┼─────────────────────────────┤
│ doc @? '$.path ? (...)', doc @@      │ GIN, either operator class  │
│ '...'                                │                             │
├──────────────────────────────────────┼─────────────────────────────┤
│ (doc->>'k') = $1, frequently, on one │ B-tree ((doc->>'k'))        │
│ key                                  │                             │
├──────────────────────────────────────┼─────────────────────────────┤
│ (doc->>'k')::numeric range or ORDER  │ B-tree                      │
│ BY                                   │ (((doc->>'k')::numeric))    │
├──────────────────────────────────────┼─────────────────────────────┤
│ Only some rows have the key          │ Partial: ... WHERE doc ?    │
│                                      │ 'k'                         │
├──────────────────────────────────────┼─────────────────────────────┤
│ doc->>'k' ILIKE '%x%'                │ GIN ((doc->>'k')            │
│                                      │ gin_trgm_ops)               │
└──────────────────────────────────────┴─────────────────────────────┘
```

Remember from chapter 8.16: `attributes->>'color' = 'red'` does **not** use a GIN index; write it as
`attributes @> '{"color": "red"}'`, or add a B-tree expression index.

---

## 10.15 JSONB or columns? Designing hybrid tables

🟢 **Essential** — the design decision behind everything in this chapter.

### Decision guide

```mermaid
flowchart TD
    A{"Does (almost) every row have this field?"} -- "Yes" --> B{"Do you filter, sort, join,<br/>aggregate or constrain on it?"}
    A -- "No, it depends on type/category" --> C{"Do you query it across rows often?"}
    B -- "Yes" --> COL["Column"]
    B -- "No" --> D{"Is it large or rarely read?"}
    D -- "Yes" --> J2["jsonb (or a 1:1 side table)"]
    D -- "No" --> COL
    C -- "Yes, a few keys" --> GEN["jsonb + generated column<br/>or expression index for those keys"]
    C -- "No" --> J1["jsonb"]
    A -- "It is a list of things with<br/>their own attributes" --> T["Child table"]
```

```text
┌───────────────────┬─────────────────┬──────────────────────────────┐
│ Concern           │ Columns         │ JSONB                        │
╞═══════════════════╪═════════════════╪══════════════════════════════╡
│ Schema changes    │ Migration       │ None: write new keys anytime │
│                   │ (ALTER TABLE)   │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Types             │ Enforced        │ Anything goes unless CHECKed │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Constraints (NOT  │ Full support    │ Limited (CHECK; unique via   │
│ NULL, UNIQUE, FK) │                 │ expression index)            │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Planner           │ Per column      │ No per-key statistics        │
│ statistics        │                 │ (expression indexes and      │
│                   │                 │ generated columns add them)  │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Storage per row   │ Compact; column │ Keys repeated in every       │
│                   │ names not       │ document                     │
│                   │ stored          │                              │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Updating one      │ Writes the new  │ Rewrites the whole document  │
│ value             │ row version     │ as well                      │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ Querying          │ Simple SQL, any │ Operators, casts,            │
│                   │ index           │ GIN/expression indexes       │
├───────────────────┼─────────────────┼──────────────────────────────┤
│ ORM support       │ Excellent       │ Typed as unknown/any; you    │
│                   │                 │ add types (Zod, TS           │
│                   │                 │ interfaces)                  │
└───────────────────┴─────────────────┴──────────────────────────────┘
```

### The hybrid pattern

The `products` table in this chapter is the pattern most applications should start from:

```sql
CREATE TABLE products (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku         text          NOT NULL UNIQUE,          -- core: every product, filtered, unique
    name        text          NOT NULL,
    category    text          NOT NULL,                 -- core: filtered and grouped
    price       numeric(10,2) NOT NULL,                 -- core: sorted, summed, constrained
    tags        text[]        NOT NULL DEFAULT '{}',    -- simple list of labels
    attributes  jsonb         NOT NULL DEFAULT '{}'     -- variable: depends on category
);
```

### Promoting a hot key to a column

When a JSONB key becomes important (product managers start filtering by brand), promote it without
changing the write path, using a **generated column** (chapter 3.19):

```sql
ALTER TABLE big_products ADD COLUMN brand text GENERATED ALWAYS AS (attributes->>'brand') STORED;
CREATE INDEX big_products_brand_idx ON big_products (brand);
ANALYZE big_products;

EXPLAIN SELECT * FROM big_products WHERE brand = 'acme';
```

```text
 Bitmap Heap Scan on big_products  (cost=442.16..4967.50 rows=39467 width=129)
   Recheck Cond: (brand = 'acme'::text)
   ->  Bitmap Index Scan on big_products_brand_idx  (cost=0.00..432.30 rows=39467 width=0)
```

The application keeps writing `attributes`; PostgreSQL maintains `brand`, which now has its own statistics,
can be indexed, sorted and displayed like any column, and is visible to every ORM. (Adding a stored
generated column rewrites the table; on a large table, plan it like any other heavy migration.)

### Normalizing a JSON array into a table

`orders.items` was convenient to write, but every report needs `jsonb_to_recordset`, there is no foreign
key from items to products, and changing one line means rebuilding the array. The exercise (task 8) migrates
it to an `order_items` table in one `INSERT ... SELECT`, and verifies that totals match. That is the normal
evolution: **start flexible, promote structure as the access patterns become clear**.

---

# Part 2 — Arrays and custom types

## 10.16 Arrays in depth

🟡 **Important**

Chapter 3.15 introduced arrays. This section is the reference.

### Creating arrays

```sql
SELECT ARRAY[1,2,3]                                                       AS arr,
       '{a,b,c}'::text[]                                                  AS literal,
       ARRAY(SELECT name FROM products WHERE category = 'shirt' ORDER BY name) AS from_query;
```

```text
   arr   | literal |           from_query
---------+---------+--------------------------------
 {1,2,3} | {a,b,c} | {"Linen Shirt","Oxford Shirt"}
(1 row)
```

`ARRAY(subquery)` turns a one-column query into an array; `array_agg(expr ORDER BY ...)` does the same as
an aggregate (with `GROUP BY`).

### Size, access and search

```sql
SELECT array_length(ARRAY[10,20,30], 1) AS len, cardinality(ARRAY[10,20,30]) AS card,
       array_length('{}'::int[], 1) AS empty_len, cardinality('{}'::int[]) AS empty_card;
```

```text
 len | card | empty_len | empty_card
-----+------+-----------+------------
   3 |    3 |    (null) |          0
(1 row)
```

⚠️ `array_length` of an empty array is **NULL**, not 0: `WHERE array_length(tags, 1) = 0` never matches. Use
`cardinality(tags) = 0` (or `tags = '{}'`).

```sql
SELECT (ARRAY[10,20,30,40,50])[2:3]        AS slice,
       (ARRAY[10,20,30])[5]                AS out_of_range,
       array_position(ARRAY['a','b','c'], 'b') AS pos,
       array_positions(ARRAY[1,2,1], 1)    AS positions;
```

```text
  slice  | out_of_range | pos | positions
---------+--------------+-----+-----------
 {20,30} |       (null) |   2 | {1,3}
(1 row)
```

Arrays are **1-based**, slices are inclusive (`[2:3]` is the 2nd and 3rd element), and out-of-range access
returns NULL.

### Modifying

```sql
SELECT array_append(ARRAY[1,2], 3) AS app, array_prepend(0, ARRAY[1,2]) AS prep,
       array_cat(ARRAY[1,2], ARRAY[3,4]) AS cat, array_remove(ARRAY[1,2,1,3], 1) AS removed,
       array_replace(ARRAY[1,2,1], 1, 9) AS replaced;
```

```text
   app   |  prep   |    cat    | removed | replaced
---------+---------+-----------+---------+----------
 {1,2,3} | {0,1,2} | {1,2,3,4} | {2,3}   | {9,2,9}
(1 row)
```

`||` also concatenates: `ARRAY[1,2] || 3` and `ARRAY[1,2] || ARRAY[3,4]`. In an `UPDATE`:
`SET tags = array_append(tags, 'featured')`, `SET tags = array_remove(tags, 'sale')`. To add without
duplicates: `SET tags = ARRAY(SELECT DISTINCT unnest(tags || ARRAY['featured']))`.

### Querying array columns

```sql
SELECT name, tags FROM products WHERE tags && ARRAY['sale', 'new'] ORDER BY id;     -- overlap: any of
```

```text
      name      |       tags
----------------+-------------------
 DevBook Pro 14 | {new,featured}
 Budget Book 15 | {sale}
 Oxford Shirt   | {bestseller,sale}
(3 rows)
```

```sql
SELECT name FROM products WHERE tags @> ARRAY['bestseller', 'sale'];               -- contains: all of
-- Oxford Shirt
SELECT name FROM products WHERE cardinality(tags) = 0;                              -- empty
-- PostgreSQL Internals
```

### Arrays to rows and back

```sql
SELECT tag, ord FROM products, unnest(tags) WITH ORDINALITY AS t(tag, ord) WHERE sku = 'LP-001';
```

```text
   tag    | ord
----------+-----
 new      |   1
 featured |   2
(2 rows)
```

A tag cloud:

```sql
SELECT tag, count(*) AS products FROM products, unnest(tags) AS tag GROUP BY tag ORDER BY products DESC, tag;
```

```text
    tag     | products
------------+----------
 bestseller |        3
 sale       |        2
 featured   |        1
 new        |        1
 summer     |        1
(5 rows)
```

Deduplicating and sorting an array:

```sql
SELECT ARRAY(SELECT DISTINCT unnest(ARRAY['b','a','b'])) AS dedup,
       ARRAY(SELECT unnest(ARRAY[3,1,2]) ORDER BY 1)     AS sorted;
```

```text
 dedup | sorted
-------+---------
 {a,b} | {1,2,3}
(1 row)
```

(`DISTINCT` happened to return `{a,b}` sorted here; add `ORDER BY` if order matters.)

### Text conversion

```sql
SELECT array_to_string(ARRAY['a','b',NULL,'c'], ', ')  AS joined,
       array_to_string(ARRAY['a',NULL], ', ', '?')     AS with_null,
       string_to_array('a,b,,c', ',')                  AS split;
```

```text
 joined  | with_null |   split
---------+-----------+------------
 a, b, c | a, ?      | {a,b,"",c}
(1 row)
```

### Multidimensional arrays

```sql
SELECT ARRAY[[1,2],[3,4]] AS matrix, (ARRAY[[1,2],[3,4]])[2][1] AS cell, array_dims(ARRAY[[1,2],[3,4]]) AS dims;
```

```text
    matrix     | cell |    dims
---------------+------+------------
 {{1,2},{3,4}} |    3 | [1:2][1:2]
(1 row)
```

They must be **rectangular**: `ARRAY[[1,2],[3]]` fails with `multidimensional arrays must have array
expressions with matching dimensions`. Arrays of arrays with different lengths ("jagged arrays") need
`jsonb`. In application schemas, multidimensional arrays are rare.

### ANY and ALL with NULLs

```sql
SELECT 1 = ANY(ARRAY[1,2,3]) AS any_match, 5 > ALL(ARRAY[1,2,3]) AS all_match, NULL = ANY(ARRAY[1]) AS null_any;
```

```text
 any_match | all_match | null_any
-----------+-----------+----------
 t         | t         | (null)
(1 row)
```

### Arrays vs JSONB arrays vs child tables

```text
┌────────────────┬───────────────┬───────────────────┬───────────────┐
│                │ text[] /      │ jsonb array       │ Child table   │
│                │ int[]         │                   │               │
╞════════════════╪═══════════════╪═══════════════════╪═══════════════╡
│ Element type   │ One SQL type, │ Any JSON values,  │ Full columns  │
│                │ enforced      │ mixed             │               │
├────────────────┼───────────────┼───────────────────┼───────────────┤
│ Element        │ No            │ Yes (objects)     │ Yes           │
│ attributes     │               │                   │               │
│ (qty, price)   │               │                   │               │
├────────────────┼───────────────┼───────────────────┼───────────────┤
│ Foreign keys   │ No            │ No                │ Yes           │
│ from elements  │               │                   │               │
├────────────────┼───────────────┼───────────────────┼───────────────┤
│ GIN index      │ Yes (@>, &&)  │ Yes (@>)          │ B-tree on     │
│                │               │                   │ columns       │
├────────────────┼───────────────┼───────────────────┼───────────────┤
│ Driver mapping │ JS array      │ Must              │ Rows          │
│ in Node.js     │ (automatic)   │ JSON.stringify on │               │
│                │               │ write (10.18)     │               │
├────────────────┼───────────────┼───────────────────┼───────────────┤
│ Best for       │ Tags, roles,  │ Small variable    │ Order items,  │
│                │ allowed IPs   │ lists inside      │ members,      │
│                │               │ documents         │ anything      │
│                │               │                   │ reported on   │
└────────────────┴───────────────┴───────────────────┴───────────────┘
```

Converting between them: `to_jsonb(ARRAY['x','y'])` gives `["x", "y"]`;
`ARRAY(SELECT jsonb_array_elements_text('["x","y"]'))` gives `{x,y}`.

---

## 10.17 Composite types

🔵 **Optional** for most applications · 🟡 **Important** for functions (chapter 11)

A **composite type** is a named row structure: several fields with their own types, usable as a single
value. Every table automatically defines one (its row type); `CREATE TYPE ... AS (...)` defines standalone
ones.

```sql
CREATE TYPE address AS (street text, city text, postal_code text, country char(2));

CREATE TABLE warehouses (
    id        int PRIMARY KEY,
    name      text    NOT NULL,
    location  address NOT NULL
);

INSERT INTO warehouses VALUES
    (1, 'Main',   ROW('12 Dock Rd', 'Pune', '411001', 'IN')),
    (2, 'EU Hub', ('5 Hafenstr', 'Hamburg', '20457', 'DE'));        -- ROW is optional

SELECT name, location FROM warehouses ORDER BY id;
```

```text
  name  |            location
--------+---------------------------------
 Main   | ("12 Dock Rd",Pune,411001,IN)
 EU Hub | ("5 Hafenstr",Hamburg,20457,DE)
(2 rows)
```

Access fields with **parentheses around the column** (otherwise PostgreSQL thinks `location` is a table
name):

```sql
SELECT name, (location).city, (location).country FROM warehouses ORDER BY id;
SELECT name FROM warehouses WHERE (location).country = 'DE';                     -- EU Hub
UPDATE warehouses SET location.postal_code = '411002' WHERE id = 1 RETURNING location;
```

```text
  name  |  city   | country
--------+---------+---------
 Main   | Pune    | IN
 EU Hub | Hamburg | DE
```

`to_jsonb` turns them into nested objects:

```text
 {"id": 2, "name": "EU Hub", "location": {"city": "Hamburg", "street": "5 Hafenstr", "country": "DE", "postal_code": "20457"}}
```

### When to use them

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ Use                              │ Recommendation                  │
╞══════════════════════════════════╪═════════════════════════════════╡
│ Return several values from a     │ Yes: composite types (or        │
│ function                         │ RETURNS TABLE) are the standard │
│                                  │ tool (ch 11)                    │
├──────────────────────────────────┼─────────────────────────────────┤
│ Describe the shape for           │ Yes (10.10)                     │
│ jsonb_populate_record(set)       │                                 │
├──────────────────────────────────┼─────────────────────────────────┤
│ Group related values in a query: │ Occasionally useful             │
│ (min(price),                     │                                 │
│ max(price))::price_range         │                                 │
├──────────────────────────────────┼─────────────────────────────────┤
│ As table column types (address)  │ Usually no: separate columns    │
│                                  │ (street, city, ...) or jsonb    │
│                                  │ are easier for ORMs, drivers    │
│                                  │ and indexes                     │
└──────────────────────────────────┴─────────────────────────────────┘
```

The `pg` driver returns composite values as **text** (`'("12 Dock Rd",Pune,411001,IN)'`), which you would
have to parse; prefer `to_jsonb(location)` or separate columns in queries your application reads.

### Custom types recap

```text
┌───────────────────┬──────────────────────────────────────┬─────────┐
│ Kind              │ Create with                          │ Chapter │
╞═══════════════════╪══════════════════════════════════════╪═════════╡
│ Enum              │ CREATE TYPE status AS ENUM ('a',     │ 03.14   │
│                   │ 'b')                                 │         │
├───────────────────┼──────────────────────────────────────┼─────────┤
│ Domain (type +    │ CREATE DOMAIN email_address AS text  │ 03.18   │
│ constraint)       │ CHECK (...)                          │         │
├───────────────────┼──────────────────────────────────────┼─────────┤
│ Composite         │ CREATE TYPE address AS (street text, │ 10.17   │
│                   │ ...)                                 │         │
├───────────────────┼──────────────────────────────────────┼─────────┤
│ Range             │ Built in (tstzrange, daterange...);  │ 03.17   │
│                   │ CREATE TYPE ... AS RANGE for custom  │         │
│                   │ ones                                 │         │
├───────────────────┼──────────────────────────────────────┼─────────┤
│ Base types        │ Extensions (PostGIS geometry,        │ ch 16   │
│ (written in C)    │ pgvector vector, citext)             │         │
└───────────────────┴──────────────────────────────────────┴─────────┘
```

---

# Part 3 — Application integration

## 10.18 JSON, arrays and Node.js

🟢 **Essential** — every behaviour below was tested with the `pg` driver (8.x).

### Reading

`json` and `jsonb` columns arrive already **parsed**:

```text
typeof settings: object | email_flag: true boolean | items is array: true
price type inside jsonb: number 1099
```

- Objects and arrays become JavaScript objects and arrays; JSON booleans become booleans.
- ⚠️ **Numbers inside JSONB become JavaScript `number`s.** `1099.00` arrives as `1099` (the trailing zeros
  that PostgreSQL kept are gone), and large values lose precision:

```text
bigint in jsonb -> [{"v":{"big":12345678901234567000}}]       (stored: 12345678901234567890)
```

  A `numeric` **column** arrives as an exact string (chapter 3.22); the same number **inside JSONB** arrives
  as a lossy float. Store money and large IDs inside JSON as **strings** (`"price": "1099.00"`), or keep them
  in columns.

### Writing

```text
object param               -> [{"data":{"n":1,"theme":"dark"}}]
array param into jsonb     -> ERROR 22P02 invalid input syntax for type json
array param stringified    -> [{"data":[{"qty":1,"sku":"A"}]}]
array param into text[]    -> [{"list":["sale","new"]}]
```

The driver converts a JavaScript **object** parameter to JSON automatically, but converts a JavaScript
**array** to a **PostgreSQL array literal** (`{...}`), because that is what `text[]` columns need. Sending a
JS array to a `jsonb` column therefore fails. **Always `JSON.stringify` values for `json`/`jsonb` parameters**,
which is unambiguous for objects and arrays alike:

```ts
// jsonb column: stringify (works for objects AND arrays)
await pool.query('UPDATE orders SET items = $1 WHERE id = $2', [JSON.stringify(items), orderId]);

// text[] column: pass the JS array as-is
await pool.query('UPDATE products SET tags = $1 WHERE id = $2', [['sale', 'new'], productId]);

// filter by a list of values: = ANY with a JS array
await pool.query('SELECT * FROM products WHERE sku = ANY($1)', [['BK-001', 'SH-002']]);

// containment with a parameter
await pool.query('SELECT name FROM products WHERE attributes @> $1', [JSON.stringify({ storage: { type: 'ssd' } })]);
```

Other conversions:

```text
date in object             -> [{"v":{"at":"2026-11-28T10:00:00.000Z"}}]
jsonb_set with param       -> [{"v":{"theme":"light"}}]
jsonb_set with null param  -> [{"v":null}]
```

- `Date` objects inside a JSON parameter become ISO strings (via `JSON.stringify`), so they come back as
  **strings**, not `Date`s.
- A `null` parameter in `jsonb_set` returns NULL for the whole document (10.12). Guard PATCH handlers:

```ts
// PATCH /me/settings  { "theme": "light" } or { "theme": null } to reset
await pool.query(
  `UPDATE customers
   SET settings = jsonb_set_lax(settings, '{theme}', to_jsonb($1::text), true, 'delete_key')
   WHERE id = $2`,
  [body.theme ?? null, userId],
);
```

### Typing JSONB in TypeScript

The driver types JSONB results as `any`. Give them a type at the boundary, and validate untrusted input:

```ts
import { z } from 'zod';

const Settings = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  language: z.string().optional(),
  notifications: z.object({ email: z.boolean(), sms: z.boolean(), push: z.boolean() }).partial().optional(),
});
type Settings = z.infer<typeof Settings>;

const settings: Settings = Settings.parse(row.settings);   // validates what came from the database
```

Validating on **write** with the same schema keeps application and database (CHECK constraints, 10.13) in
agreement. Prisma maps `jsonb` to `Prisma.JsonValue`, Drizzle to a type you declare with
`jsonb('settings').$type<Settings>()` (chapter 14).

---

## 10.19 MongoDB queries translated to JSONB

🟢 **Essential** for MongoDB developers — `doc` is a `jsonb` column.

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ MongoDB                  │ PostgreSQL (jsonb)                      │
╞══════════════════════════╪═════════════════════════════════════════╡
│ { "a": 1 }               │ doc @> '{"a": 1}'                       │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "a.b": "x" }           │ doc @> '{"a": {"b": "x"}}'  or          │
│                          │ doc->'a'->>'b' = 'x'                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "a": { $gt: 5 } }      │ (doc->>'a')::numeric > 5  or  doc @@    │
│                          │ '$.a > 5'                               │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "a": { $in: ["x", "y"] │ doc->>'a' = ANY('{x,y}')                │
│ } }                      │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "a": { $exists: true } │ doc ? 'a' (top level)  or  doc @?       │
│ }                        │ '$.a.b' (nested)                        │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "a": null } (null or   │ doc->>'a' IS NULL                       │
│ missing)                 │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "tags": "x" } (array   │ doc @> '{"tags": ["x"]}'                │
│ contains)                │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "tags": { $all: ["x",  │ doc @> '{"tags": ["x", "y"]}'           │
│ "y"] } }                 │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "items": { $elemMatch: │ doc @? '$.items[*] ? (@.qty > 1)'       │
│ { qty: { $gt: 1 } } } }  │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ { "tags": { $size: 2 } } │ jsonb_array_length(doc->'tags') = 2     │
├──────────────────────────┼─────────────────────────────────────────┤
│ { $or: [ {...}, {...} ]  │ (...) OR (...)                          │
│ }                        │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ projection { "a.b": 1 }  │ SELECT doc->'a'->'b'                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ $set: { "a.b": 1 }       │ jsonb_set(doc, '{a,b}', '1')  or  SET   │
│                          │ doc['a']['b'] = '1'                     │
├──────────────────────────┼─────────────────────────────────────────┤
│ $unset: { "a": "" }      │ doc - 'a'  /  doc #- '{a,b}'            │
├──────────────────────────┼─────────────────────────────────────────┤
│ $inc: { "views": 1 }     │ jsonb_set(doc, '{views}',               │
│                          │ to_jsonb((doc->>'views')::int + 1));    │
│                          │ better: a column                        │
├──────────────────────────┼─────────────────────────────────────────┤
│ $push: { "tags": "x" }   │ jsonb_set(doc, '{tags}', doc->'tags' || │
│                          │ '"x"')                                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ $pull: { "tags": "x" }   │ jsonb_set(doc, '{tags}', (doc->'tags')  │
│                          │ - 'x')                                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ $unwind: "$items"        │ jsonb_array_elements(doc->'items') /    │
│                          │ jsonb_to_recordset / JSON_TABLE         │
├──────────────────────────┼─────────────────────────────────────────┤
│ $group                   │ GROUP BY on extracted, cast values      │
├──────────────────────────┼─────────────────────────────────────────┤
│ createIndex({ "a.b": 1   │ CREATE INDEX ON t ((doc->'a'->>'b'))    │
│ })                       │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ wildcard / multikey      │ CREATE INDEX ON t USING gin (doc        │
│ index                    │ jsonb_path_ops)                         │
└──────────────────────────┴─────────────────────────────────────────┘
```

(`- 'x'` on a JSONB array removes all string elements equal to `'x'`, which matches `$pull` for strings.)

---

## Common mistakes

```text
┌──────────────────────┬─────────────────┬───────────────────────────┐
│ Mistake              │ Consequence     │ Fix                       │
╞══════════════════════╪═════════════════╪═══════════════════════════╡
│ Comparing ->>        │ Wrong rows ('8' │ Cast: (doc->>'k')::int,   │
│ results as text (ram │ > '16')         │ or compare jsonb to jsonb │
│ > '16')              │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ ->> 'key' = 'x'      │ Seq Scan        │ doc @> '{"key": "x"}' or  │
│ filters with only a  │                 │ a B-tree expression index │
│ GIN index            │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ jsonb_set on a path  │ Silent no-op    │ Create the parent, merge  │
│ whose parent does    │                 │ with coalesce(... ,       │
│ not exist            │                 │ '{}'), or subscript       │
│                      │                 │ assignment                │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ jsonb_set with a     │ Whole document  │ jsonb_set_lax; NOT NULL   │
│ NULL value           │ becomes NULL    │ DEFAULT '{}' on the       │
│                      │                 │ column                    │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Expecting || to      │ Nested keys     │ jsonb_set per path; merge │
│ deep-merge           │ lost            │ nested objects explicitly │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ CHECK constraints    │ Invalid         │ coalesce(..., false) or ? │
│ that evaluate to     │ documents       │ 'key'; test with the key  │
│ NULL when a key is   │ accepted        │ omitted                   │
│ missing              │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Using json instead   │ Slow, no GIN,   │ jsonb (keep json only for │
│ of jsonb for queried │ missing         │ raw payloads)             │
│ data                 │ operators       │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Core, filtered       │ No constraints, │ Columns; promote with a   │
│ fields inside JSONB  │ awkward         │ generated column          │
│                      │ queries, weak   │                           │
│                      │ statistics      │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Order lines or       │ No FKs, hard    │ A child table             │
│ members inside a     │ reporting,      │                           │
│ JSONB array          │ array rebuilds  │                           │
│                      │ on update       │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Read-modify-write of │ Lost updates of │ Targeted jsonb_set        │
│ whole documents in   │ other keys      │ updates in SQL            │
│ the app              │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Frequently updated   │ Whole document  │ Separate columns          │
│ counters inside big  │ rewritten each  │                           │
│ documents            │ time            │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Passing a JS array   │ 22P02 invalid   │ JSON.stringify            │
│ as a jsonb parameter │ input syntax    │                           │
│                      │ for type json   │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Money or big IDs as  │ Precision loss  │ Strings in JSON, or       │
│ JSON numbers         │ in JavaScript   │ columns                   │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ array_length(arr, 1) │ Never true      │ cardinality(arr) = 0      │
│ = 0 for empty arrays │ (NULL)          │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ jsonb_agg over no    │ null instead of │ coalesce(jsonb_agg(...),  │
│ rows                 │ [] in the API   │ '[]')                     │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Composite type       │ Driver returns  │ Separate columns or       │
│ columns read by the  │ unparsed text   │ to_jsonb()                │
│ app                  │                 │                           │
└──────────────────────┴─────────────────┴───────────────────────────┘
```

---

## Best practices

1. **Columns for the stable core, JSONB for the variable edge** (the hybrid pattern).
2. **`jsonb` NOT NULL DEFAULT '{}'** (or `'[]'`), plus `CHECK (jsonb_typeof(col) = 'object')`.
3. **Cast extracted values** to their real types before comparing or sorting.
4. **Filter with `@>`** (GIN-indexable) rather than `->>` equality on JSONB.
5. **Index deliberately**: GIN `jsonb_path_ops` for containment, default GIN for `?`, B-tree expression
   indexes for hot keys with ranges or sorting.
6. **Update with targeted SQL** (`jsonb_set`, `jsonb_set_lax`, subscripts, `-`, `#-`), never by rewriting the
   whole document from the application.
7. **Validate critical keys with CHECK constraints**, tested with missing keys, and full shapes in the
   application (Zod / JSON Schema).
8. **Promote keys that become important** to generated columns, and arrays of things to child tables.
9. **Use `json` only for raw payloads** you must keep byte-for-byte.
10. **Use `text[]` for simple lists**, `cardinality()` for emptiness, `&&` / `@>` with GIN for search.
11. **In Node.js, `JSON.stringify` JSON parameters**, keep money and big integers out of JSON numbers, and
    type JSONB with a validated schema.
12. **Build API responses in SQL** with `jsonb_build_object` / `jsonb_agg` when it removes N+1 queries
    (chapter 6.18).

---

## Key takeaways

- Use `jsonb` (binary, indexable, deduplicated keys) for data you query; `json` only to keep exact text.
- JSON null is a value; a missing key gives SQL NULL; `?` tells them apart.
- `->` returns jsonb, `->>` text; `#>`/`#>>` follow paths; subscripts (`doc['a']['b']`) work in 14+.
- `->>` returns **text**: cast before comparing numbers, or `'8' > '16'` will be true.
- `@>` (containment) and `?`, `?|`, `?&` (keys) are the GIN-indexable filters; jsonpath (`@?`, `@@`,
  `jsonb_path_query`) filters inside arrays with typed comparisons.
- PostgreSQL 17 adds `JSON_TABLE`, `JSON_VALUE`, `JSON_QUERY`, `JSON_EXISTS`; 16 added `IS JSON`.
- `jsonb_array_elements`, `jsonb_to_recordset` and `JSON_TABLE` turn JSON into rows; `jsonb_build_object`,
  `jsonb_agg`, `to_jsonb` turn rows into JSON.
- `jsonb_set` silently ignores missing parents and returns NULL for a NULL value (use `jsonb_set_lax`); `||`
  merges only the top level.
- JSONB CHECK constraints pass when a key is missing unless you force `false` with `coalesce` or `?`.
- GIN `jsonb_path_ops` is smaller and fast for `@>`; default GIN supports `?`; B-tree expression indexes serve
  ranges on one key.
- Every JSONB update rewrites the whole document; keep hot values in columns.
- Promote important keys with generated columns; move arrays of things into child tables.
- Arrays are 1-based; `cardinality()` not `array_length()` for emptiness; `unnest` and `array_agg` convert
  between arrays and rows.
- Composite types structure function results and JSON shapes; as columns they are awkward for applications.
- In Node.js, JSON numbers lose precision and JS arrays are sent as PostgreSQL arrays: `JSON.stringify` JSON
  parameters.

---

## Practical exercise

Use the catalog database ([sql/10-json.sql](sql/10-json.sql)).

1. **Filter on specs.** Find laptops with at least 16 GB of RAM **and** an SSD of at least 512 GB, cheapest
   first, showing RAM and storage size as integers.
2. **Report on JSON order lines.** For each product: units sold and revenue, computed from `orders.items`,
   with product names from `products`. Highest revenue first.
3. **PATCH preferences safely.** Write one `UPDATE` that sets `notifications.sms = true` for customers 1 and
   3. Customer 3 has no `notifications` object at all; existing notification flags must be kept.
4. **Validate shirts.** Add a constraint so that every shirt has a non-empty `sizes` array. Prove that a shirt
   **without** a `sizes` key is rejected, and that books are unaffected.
5. **Index a filter.** The shop's "white products" filter runs `WHERE attributes @> '{"color": "white"}'`.
   Which index do you create? Confirm with `EXPLAIN` (use `SET enable_seqscan = off` on this tiny table to see
   the index being considered).
6. **Build an API response.** Return order 1 as one JSON document: `orderId`, `placedAt`, `customer
   {id, name}`, `items` (sku, product name, qty, lineTotal) and `total`.
7. **Tag statistics.** Count products per tag within each category, with subtotals per category and a grand
   total (hint: `GROUP BY ROLLUP`).
8. **Promote structure.** Migrate `orders.items` into a proper `order_items` table (with a line number and a
   foreign key to products), and prove that every order's total is unchanged.

<details>
<summary><strong>Show solutions</strong></summary>

**1.** Containment for the type, casts for the numbers.

```sql
SELECT name,
       (attributes->>'ram_gb')::int             AS ram_gb,
       (attributes#>>'{storage,size_gb}')::int  AS storage_gb
FROM products
WHERE category = 'laptop'
  AND (attributes->>'ram_gb')::int >= 16
  AND attributes @> '{"storage": {"type": "ssd"}}'
  AND (attributes#>>'{storage,size_gb}')::int >= 512
ORDER BY price;
```

```text
      name      | ram_gb | storage_gb
----------------+--------+------------
 DevBook Air 13 |     16 |        512
 DevBook Pro 14 |     32 |       1024
(2 rows)
```

Filtering on `category = 'laptop'` first also protects the casts from documents without these keys.

**2.**

```sql
SELECT p.name, sum(i.qty) AS units, sum(i.qty * i.price) AS revenue
FROM orders o
CROSS JOIN LATERAL jsonb_to_recordset(o.items) AS i(sku text, qty int, price numeric)
JOIN products p ON p.sku = i.sku
GROUP BY p.name
ORDER BY revenue DESC;
```

```text
                 name                  | units | revenue
---------------------------------------+-------+---------
 DevBook Air 13                        |     1 | 1099.00
 Oxford Shirt                          |     3 |  147.00
 Designing Data-Intensive Applications |     2 |   90.00
 Linen Shirt                           |     1 |   59.00
 PostgreSQL Internals                  |     1 |   39.00
(5 rows)
```

**3.** Merge into the existing (or empty) `notifications` object, then set it back.

```sql
UPDATE customers
SET settings = jsonb_set(settings, '{notifications}',
                         coalesce(settings->'notifications', '{}') || '{"sms": true}')
WHERE id IN (1, 3)
RETURNING id, settings;
```

```text
 id |                                             settings
----+--------------------------------------------------------------------------------------------------
  1 | {"theme": "dark", "language": "en", "notifications": {"sms": true, "push": true, "email": true}}
  3 | {"notifications": {"sms": true}}
(2 rows)
```

`jsonb_set(settings, '{notifications,sms}', 'true')` alone would have silently done nothing for customer 3
(10.12, trap 1). `UPDATE customers SET settings['notifications']['sms'] = 'true'` is the PostgreSQL 14+
alternative.

**4.** Force the condition to `false` when the key is missing:

```sql
ALTER TABLE products ADD CONSTRAINT shirts_have_sizes CHECK (
    category <> 'shirt'
    OR coalesce(jsonb_typeof(attributes->'sizes') = 'array'
                AND jsonb_array_length(attributes->'sizes') > 0, false)
);
```

```text
shirt '{"color": "red"}'  -> ERROR:  new row for relation "products" violates check constraint "shirts_have_sizes"
shirt '{"sizes": []}'     -> ERROR:  new row for relation "products" violates check constraint "shirts_have_sizes"
shirt '{"sizes": ["M"]}'  -> INSERT 0 1
book  '{}'                -> INSERT 0 1
```

Without `coalesce(..., false)`, the first insert is **accepted** (10.13). Equivalent fix: start the inner
condition with `attributes ? 'sizes' AND ...`.

**5.** A GIN `jsonb_path_ops` index serves `@>`:

```sql
CREATE INDEX products_attributes_gin ON products USING gin (attributes jsonb_path_ops);

SET enable_seqscan = off;      -- only to see the plan on a 7-row table
EXPLAIN (COSTS OFF) SELECT name FROM products WHERE attributes @> '{"color": "white"}';
RESET enable_seqscan;
```

```text
                           QUERY PLAN
-----------------------------------------------------------------
 Bitmap Heap Scan on products
   Recheck Cond: (attributes @> '{"color": "white"}'::jsonb)
   ->  Bitmap Index Scan on products_attributes_gin
         Index Cond: (attributes @> '{"color": "white"}'::jsonb)
(4 rows)
```

With normal settings, PostgreSQL uses a sequential scan on 7 rows, which is correct (chapter 8.13). If the
filter is only ever on `color`, a B-tree on `((attributes->>'color'))` with `WHERE attributes->>'color' = $1`
is an equally good choice.

**6.**

```sql
SELECT jsonb_pretty(jsonb_build_object(
    'orderId',  o.id,
    'placedAt', o.placed_at,
    'customer', jsonb_build_object('id', c.id, 'name', c.full_name),
    'items',    (SELECT jsonb_agg(jsonb_build_object('sku', i.sku, 'name', p.name, 'qty', i.qty,
                                                     'lineTotal', i.qty * i.price) ORDER BY i.sku)
                 FROM jsonb_to_recordset(o.items) AS i(sku text, qty int, price numeric)
                 JOIN products p ON p.sku = i.sku),
    'total',    (SELECT sum(i.qty * i.price)
                 FROM jsonb_to_recordset(o.items) AS i(qty int, price numeric))
)) AS response
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.id = 1;
```

```text
                           response
--------------------------------------------------------------
 {                                                           +
     "items": [                                              +
         {                                                   +
             "qty": 2,                                       +
             "sku": "BK-001",                                +
             "name": "Designing Data-Intensive Applications",+
             "lineTotal": 90.00                              +
         },                                                  +
         {                                                   +
             "qty": 1,                                       +
             "sku": "LP-002",                                +
             "name": "DevBook Air 13",                       +
             "lineTotal": 1099.00                            +
         }                                                   +
     ],                                                      +
     "total": 1189.00,                                       +
     "orderId": 1,                                           +
     "customer": {                                           +
         "id": 1,                                            +
         "name": "Asha Rao"                                  +
     },                                                      +
     "placedAt": "2026-11-02T10:00:00+00:00"                 +
 }
(1 row)
```

In Node.js, select the `jsonb` value without `jsonb_pretty`; remember that `lineTotal` and `total` arrive as
JavaScript numbers (10.18).

**7.** `ROLLUP (category, tag)` adds a subtotal row per category (`tag` NULL) and a grand total (both NULL):

```sql
SELECT category, tag, count(*) AS products
FROM products, unnest(tags) AS tag
GROUP BY ROLLUP (category, tag)
ORDER BY category NULLS LAST, tag NULLS FIRST;
```

```text
 category |    tag     | products
----------+------------+----------
 book     | (null)     |        1
 book     | bestseller |        1
 laptop   | (null)     |        4
 laptop   | bestseller |        1
 laptop   | featured   |        1
 laptop   | new        |        1
 laptop   | sale       |        1
 shirt    | (null)     |        3
 shirt    | bestseller |        1
 shirt    | sale       |        1
 shirt    | summer     |        1
 (null)   | (null)     |        8
(12 rows)
```

The counts are **tag assignments**, not products: a product with two tags counts twice in its category's
subtotal. The book "PostgreSQL Internals" has no tags, so `unnest` produced no rows for it. (`GROUPING SETS` and
`CUBE` are the related tools for other subtotal combinations.)

**8.**

```sql
CREATE TABLE order_items (
    order_id    bigint        NOT NULL REFERENCES orders(id),
    line_no     int           NOT NULL,
    product_id  bigint        NOT NULL REFERENCES products(id),
    quantity    int           NOT NULL CHECK (quantity > 0),
    unit_price  numeric(10,2) NOT NULL,
    gift_wrap   boolean       NOT NULL DEFAULT false,
    PRIMARY KEY (order_id, line_no)
);

INSERT INTO order_items (order_id, line_no, product_id, quantity, unit_price, gift_wrap)
SELECT o.id, e.line_no, p.id,
       (e.item->>'qty')::int, (e.item->>'price')::numeric,
       coalesce((e.item->>'gift_wrap')::boolean, false)
FROM orders o
CROSS JOIN LATERAL jsonb_array_elements(o.items) WITH ORDINALITY AS e(item, line_no)
JOIN products p ON p.sku = e.item->>'sku';
```

```text
INSERT 0 5
```

```text
 order_id | line_no | product_id | quantity | unit_price | gift_wrap
----------+---------+------------+----------+------------+-----------
        1 |       1 |          2 |        1 |    1099.00 | f
        1 |       2 |          6 |        2 |      45.00 | f
        2 |       1 |          5 |        3 |      49.00 | f
        3 |       1 |          4 |        1 |      59.00 | f
        3 |       2 |          7 |        1 |      39.00 | t
(5 rows)
```

Verify before dropping the JSON column:

```sql
SELECT o.id,
       (SELECT sum((e->>'qty')::int * (e->>'price')::numeric) FROM jsonb_array_elements(o.items) e) AS json_total,
       (SELECT sum(quantity * unit_price) FROM order_items oi WHERE oi.order_id = o.id)              AS table_total
FROM orders o ORDER BY o.id;
```

```text
 id | json_total | table_total
----+------------+-------------
  1 |    1189.00 |     1189.00
  2 |     147.00 |      147.00
  3 |      98.00 |       98.00
(3 rows)
```

Notes: `jsonb_to_recordset(...) WITH ORDINALITY AS i(sku text, ...)` fails with `WITH ORDINALITY cannot be used
with a column definition list`, which is why the solution numbers the lines with `jsonb_array_elements`. The
inner `JOIN products` would **silently drop** lines whose SKU does not exist; compare the row count with
`SELECT sum(jsonb_array_length(items)) FROM orders` (5 here) before trusting the migration. In production, run
the whole migration in one transaction (chapter 9) and keep the old column until the application has switched.

</details>

---

## Related files

- Previous: [09-Transactions.md](09-Transactions.md)
- Next: [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)
- Arrays, JSONB and domains (introduction): [03-Data-Types.md § 3.15-3.18](03-Data-Types.md#315-arrays)
- Hybrid design and MongoDB translation: [04-Database-Design.md § 4.11](04-Database-Design.md#411-from-mongodb-documents-to-tables)
- CHECK constraints and NULL: [05-Constraints-and-Relationships.md § 5.7](05-Constraints-and-Relationships.md#57-check)
- Nested JSON responses and N+1: [06-Joins-and-Subqueries.md § 6.18](06-Joins-and-Subqueries.md#618-nested-json-for-apis-and-the-n1-problem)
- GIN and expression indexes: [08-Indexes.md § 8.16](08-Indexes.md#816-indexing-jsonb-and-arrays)
- Lost updates: [09-Transactions.md § 9.14](09-Transactions.md#914-the-lost-update-problem-five-solutions)
- Prisma and Drizzle JSON types: [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)

**Sources**

- JSON types — <https://www.postgresql.org/docs/17/datatype-json.html>
- JSON functions and operators (incl. SQL/JSON, JSON_TABLE, jsonpath) — <https://www.postgresql.org/docs/17/functions-json.html>
- jsonb indexing — <https://www.postgresql.org/docs/17/datatype-json.html#JSON-INDEXING>
- jsonb subscripting — <https://www.postgresql.org/docs/17/datatype-json.html#JSONB-SUBSCRIPTING>
- Arrays — <https://www.postgresql.org/docs/17/arrays.html>; array functions — <https://www.postgresql.org/docs/17/functions-array.html>
- Composite types — <https://www.postgresql.org/docs/17/rowtypes.html>
- GROUPING SETS, ROLLUP, CUBE — <https://www.postgresql.org/docs/17/queries-table-expressions.html#QUERIES-GROUPING-SETS>
- PostgreSQL 17 release notes (JSON_TABLE, SQL/JSON query functions) — <https://www.postgresql.org/docs/17/release-17.html>
- node-postgres type conversion (arrays, JSON) — <https://node-postgres.com/features/queries#parameterized-query> and <https://node-postgres.com/features/types>
- MongoDB query operators, for comparison — <https://www.mongodb.com/docs/manual/reference/operator/query/>
