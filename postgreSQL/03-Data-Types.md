# Chapter 3 — Data Types

> **Goal of this chapter:** choose the right data type for every column you will ever create,
> and understand how each type behaves: its range, precision, storage, sorting, time-zone rules
> and the traps that cause production bugs. You will also learn PostgreSQL's richer types
> (UUID, enum, arrays, JSONB, ranges, network types), how to define your own (domains), computed
> columns, how type conversion works, and how every type arrives in your TypeScript code.
>
> **Prerequisites:** [01-PostgreSQL-Fundamentals.md](01-PostgreSQL-Fundamentals.md) (§ 1.12 gave
> the short list), [02-SQL-Essentials.md](02-SQL-Essentials.md).
> **Next:** [04-Database-Design.md](04-Database-Design.md)

---

## Table of contents

- [3.1 Why data types matter](#31-why-data-types-matter)
- [3.2 Quick chooser: which type should I use?](#32-quick-chooser-which-type-should-i-use)
- [3.3 Integer types](#33-integer-types)
- [3.4 Exact decimals: numeric](#34-exact-decimals-numeric)
- [3.5 Floating point: real and double precision](#35-floating-point-real-and-double-precision)
- [3.6 Storing money correctly](#36-storing-money-correctly)
- [3.7 Text types](#37-text-types)
- [3.8 Boolean](#38-boolean)
- [3.9 Date and time types](#39-date-and-time-types)
- [3.10 Time zones in depth](#310-time-zones-in-depth)
- [3.11 Intervals and date arithmetic](#311-intervals-and-date-arithmetic)
- [3.12 UUID](#312-uuid)
- [3.13 Auto-generated IDs: identity vs serial](#313-auto-generated-ids-identity-vs-serial)
- [3.14 Enums (and their alternatives)](#314-enums-and-their-alternatives)
- [3.15 Arrays](#315-arrays)
- [3.16 JSON and JSONB (overview)](#316-json-and-jsonb-overview)
- [3.17 Other useful types: bytea, inet, ranges](#317-other-useful-types-bytea-inet-ranges)
- [3.18 Custom types: domains](#318-custom-types-domains)
- [3.19 Generated columns](#319-generated-columns)
- [3.20 Type conversion and casting](#320-type-conversion-and-casting)
- [3.21 Storage size of each type](#321-storage-size-of-each-type)
- [3.22 How types arrive in TypeScript](#322-how-types-arrive-in-typescript)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

> **Try it yourself:** every example runs in an empty database:
> `CREATE DATABASE data_types;` then `\c data_types`. The Docker image uses the **UTC** time zone,
> which the time outputs below assume. Run `\pset null '(null)'` to see NULLs.

---

## 3.1 Why data types matter

🟢 **Essential**

In PostgreSQL **every column has exactly one type**, and every value written to it must be
valid for that type. The type is a contract, enforced on every `INSERT` and `UPDATE`.

The type you choose decides:

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Decision           │ Example of getting it wrong                   │
╞════════════════════╪═══════════════════════════════════════════════╡
│ Which values are   │ A price column of type text accepts 'free!!'  │
│ allowed            │                                               │
├────────────────────┼───────────────────────────────────────────────┤
│ Precision and      │ A float price turns 0.1 + 0.2 into            │
│ range              │ 0.30000000000000004; an integer ID overflows  │
│                    │ at 2.1 billion                                │
├────────────────────┼───────────────────────────────────────────────┤
│ How values sort    │ Text sorts '5' after '19.99'; a timestamp     │
│ and compare        │ without time zone compares wall-clock times   │
│                    │ from different zones                          │
├────────────────────┼───────────────────────────────────────────────┤
│ Which operators    │ You cannot do date arithmetic on a text       │
│ and indexes work   │ column, or use a range index on it            │
├────────────────────┼───────────────────────────────────────────────┤
│ Storage size and   │ A UUID stored as text uses 40 bytes instead   │
│ speed              │ of 16, in the table and in every index        │
├────────────────────┼───────────────────────────────────────────────┤
│ What your          │ bigint and numeric arrive as strings;         │
│ TypeScript code    │ timestamptz as a Date                         │
│ receives           │                                               │
└────────────────────┴───────────────────────────────────────────────┘
```

### MongoDB comparison

🍃 MongoDB stores a **type per value**, not per field. Two documents in the same collection can
have `price: 19.99` (Double) and `price: "19.99"` (String), and queries like `{ price: { $gt: 10 } }`
silently skip the string one. Schema validation or Mongoose can enforce types, but only if you
configure them, and only for writes that go through them.

PostgreSQL makes the opposite trade-off: **types are fixed up front**, so every row is guaranteed
to have a valid value, and the cost is that changing a type later needs a migration
(section 3.20).

---

## 3.2 Quick chooser: which type should I use?

🟢 **Essential** — come back to this table whenever you design a table.

```text
┌─────────────────────┬──────────────────────┬───────────────────────┐
│ What you are        │ Use                  │ Avoid                 │
│ storing             │                      │                       │
╞═════════════════════╪══════════════════════╪═══════════════════════╡
│ Primary key /       │ bigint GENERATED     │ integer (overflow),   │
│ foreign key         │ ALWAYS AS IDENTITY,  │ serial (legacy)       │
│                     │ or uuid              │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ ID exposed in URLs  │ uuid (v7 for         │ Sequential integers   │
│ / generated by      │ ordered, v4 for      │ (guessable)           │
│ clients             │ random)              │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Count, quantity,    │ integer              │ numeric (slower),     │
│ age, small number   │                      │ text                  │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Very large counter  │ bigint               │ integer               │
│ (views, bytes)      │                      │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Money, prices,      │ numeric(12,2), or    │ real, double          │
│ exact quantities    │ bigint cents         │ precision, money      │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Measurements,       │ double precision     │ numeric when speed    │
│ scores, coordinates │                      │ matters more than     │
│                     │                      │ exactness             │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Percentage / rate   │ numeric(5,2) or      │ integer (loses        │
│                     │ double precision     │ decimals)             │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Names, emails,      │ text (+ CHECK if a   │ char(n)               │
│ descriptions, any   │ limit is a business  │                       │
│ string              │ rule)                │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Fixed-format codes  │ text with CHECK, or  │ Unchecked text        │
│ (ISO country,       │ char(2)/char(3) with │                       │
│ currency)           │ CHECK                │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Yes / no flag       │ boolean NOT NULL     │ text 'Y'/'N', integer │
│                     │ DEFAULT ...          │ 0/1                   │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Point in time       │ timestamptz          │ timestamp (no time    │
│ (created_at,        │                      │ zone), text, bigint   │
│ paid_at)            │                      │ epoch                 │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Calendar date       │ date                 │ timestamptz at        │
│ (birthday, due      │                      │ midnight              │
│ date)               │                      │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Time of day         │ time                 │ text '09:00'          │
│ (opening time)      │                      │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Duration            │ interval (or integer │ text '2 hours'        │
│                     │ seconds)             │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Fixed set of states │ enum type, or text + │ Unchecked text        │
│                     │ CHECK, or a lookup   │                       │
│                     │ table                │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Small list of       │ text[]               │ A comma-separated     │
│ simple values       │                      │ text column           │
│ (tags)              │                      │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Flexible /          │ jsonb                │ json, text containing │
│ schemaless          │                      │ JSON                  │
│ attributes          │                      │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Files, images       │ Object storage (S3)  │ bytea for large files │
│                     │ + a text URL/key     │                       │
│                     │ column               │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ IP addresses        │ inet                 │ text                  │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Time slots, price   │ tstzrange,           │ Two separate columns  │
│ bands               │ daterange, numrange  │ (when you need        │
│                     │                      │ overlap checks)       │
└─────────────────────┴──────────────────────┴───────────────────────┘
```

```mermaid
flowchart TD
    A{"What kind of value?"} --> N["Number"]
    A --> T["Text"]
    A --> D["Date / time"]
    A --> I["Identifier"]
    A --> S["One of a fixed set"]
    A --> F["Flexible structure"]
    N --> N1{"Must be exact?<br/>(money, quantities)"}
    N1 -- "Yes, has decimals" --> NUM["numeric(p, s)"]
    N1 -- "Yes, whole numbers" --> INT["integer / bigint"]
    N1 -- "No (measurements)" --> DBL["double precision"]
    T --> TXT["text<br/>(+ CHECK for rules)"]
    D --> D1{"A moment in time?"}
    D1 -- "Yes" --> TSZ["timestamptz"]
    D1 -- "Only a calendar day" --> DATE["date"]
    D1 -- "A duration" --> INTV["interval"]
    I --> I1{"Exposed publicly or<br/>generated outside the DB?"}
    I1 -- "No" --> BIG["bigint identity"]
    I1 -- "Yes" --> UUID["uuid"]
    S --> ENUM["enum, CHECK,<br/>or lookup table (3.14)"]
    F --> JSONB["jsonb"]
```

---

## 3.3 Integer types

🟢 **Essential**

```text
┌───────────┬─────────┬───────┬──────────────────┬───────────────────┐
│ Type      │ Aliases │ Bytes │ Range            │ Typical use       │
╞═══════════╪═════════╪═══════╪══════════════════╪═══════════════════╡
│ smallint  │ int2    │ 2     │ -32,768 to       │ Small             │
│           │         │       │ 32,767           │ enumerations,     │
│           │         │       │                  │ priority 1-5      │
│           │         │       │                  │ (rarely worth it) │
├───────────┼─────────┼───────┼──────────────────┼───────────────────┤
│ integer   │ int,    │ 4     │ about -2.1       │ Counts,           │
│           │ int4    │       │ billion to 2.1   │ quantities, ages, │
│           │         │       │ billion          │ years             │
├───────────┼─────────┼───────┼──────────────────┼───────────────────┤
│ bigint    │ int8    │ 8     │ about -9.2       │ Primary keys,     │
│           │         │       │ quintillion to   │ foreign keys,     │
│           │         │       │ 9.2 quintillion  │ large counters    │
│           │         │       │ (9.2 x 10^18)    │                   │
└───────────┴─────────┴───────┴──────────────────┴───────────────────┘
```

```sql
SELECT 32767::smallint AS max_smallint, 2147483647::integer AS max_int,
       9223372036854775807::bigint AS max_bigint;
```

```text
 max_smallint |  max_int   |     max_bigint
--------------+------------+---------------------
        32767 | 2147483647 | 9223372036854775807
(1 row)
```

### Overflow is an error, not a wrap-around

```sql
SELECT 2147483647::integer + 1;
```

```text
ERROR:  integer out of range
```

That is safer than silently wrapping to a negative number (as C does), but it still means your
application stops working. The classic production incident: an `integer` primary key reaches
2,147,483,647 and **every insert into the table fails**:

```text
ERROR:  nextval: reached maximum value of sequence "ids_int_id_seq" (2147483647)
```

Fixing it means changing the column (and every foreign key pointing at it) to `bigint`, which
rewrites the table under a heavy lock. Avoid the problem by **using `bigint` for all keys from the
start**. The extra 4 bytes per row are almost never significant.

### Converting decimals to integers rounds

```sql
SELECT 3.7::integer AS rounds, 3.5::integer AS half_up, (-3.5)::integer AS neg_half,
       trunc(3.7)::integer AS truncated;
```

```text
 rounds | half_up | neg_half | truncated
--------+---------+----------+-----------
      4 |       4 |       -4 |         3
(1 row)
```

Casting rounds to the nearest integer (halves away from zero). Use `trunc()` or `floor()` when you
mean "drop the fraction". And remember from chapter 2: **integer / integer = integer** (`7 / 2 = 3`).

---

## 3.4 Exact decimals: numeric

🟢 **Essential**

`numeric` (alias `decimal`) stores numbers **exactly**, in decimal, with up to 131,072 digits
before the point and 16,383 after. It is the type for money and anything where rounding errors are
unacceptable.

### numeric(precision, scale)

```text
┌──────────────┬─────────────────────────┬───────────────────────────┐
│ Declaration  │ Meaning                 │ Allowed range             │
╞══════════════╪═════════════════════════╪═══════════════════════════╡
│ numeric      │ Any precision and scale │ Anything                  │
│              │ (unconstrained)         │                           │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ numeric(7,   │ 7 digits in total, 2    │ -99999.99 to 99999.99     │
│ 2)           │ after the point         │                           │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ numeric(12,  │ 12 digits, 2 decimals   │ up to 9,999,999,999.99    │
│ 2)           │                         │ (good default for money)  │
├──────────────┼─────────────────────────┼───────────────────────────┤
│ numeric(5,   │ 5 digits, 2 decimals    │ up to 999.99              │
│ 2)           │                         │ (percentages)             │
└──────────────┴─────────────────────────┴───────────────────────────┘
```

- **Precision** = total number of significant digits.
- **Scale** = digits after the decimal point.

```sql
CREATE TABLE prices (amount numeric(7,2));
INSERT INTO prices VALUES (12.345), (12.344), (99999.99);
SELECT * FROM prices;
```

```text
  amount
----------
    12.35
    12.34
 99999.99
(3 rows)
```

Extra decimals are **rounded** to the scale on insert (12.345 → 12.35). Values too large for the
precision are **rejected**:

```sql
INSERT INTO prices VALUES (100000.00);
```

```text
ERROR:  numeric field overflow
DETAIL:  A field with precision 7, scale 2 must round to an absolute value less than 10^5.
```

### Rounding rules differ by type

```sql
SELECT 12.345::numeric(10,2) AS cast_round,
       round(2.5)                    AS r1,
       round(3.5)                    AS r2,
       round(2.5::double precision)  AS r3_float;
```

```text
 cast_round | r1 | r2 | r3_float
------------+----+----+----------
      12.35 |  3 |  4 |        2
(1 row)
```

`numeric` rounds **half away from zero** (2.5 → 3). `double precision` rounds **half to even**
("banker's rounding", 2.5 → 2). Yet another reason to keep money in `numeric`.

### Trade-offs

```text
┌────────────────┬──────────────────────────┬────────────────────────┐
│                │ numeric                  │ double precision       │
╞════════════════╪══════════════════════════╪════════════════════════╡
│ Exact          │ Yes                      │ No                     │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Speed of       │ Slower (software decimal │ Fast (CPU hardware)    │
│ arithmetic     │ math)                    │                        │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Size           │ Variable (about 2 bytes  │ 8 bytes                │
│                │ per 4 digits + overhead) │                        │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Special values │ NaN, Infinity            │ NaN, Infinity,         │
│                │ (PostgreSQL 14+)         │ -Infinity              │
├────────────────┼──────────────────────────┼────────────────────────┤
│ Use for        │ Money, quantities,       │ Science, statistics,   │
│                │ anything users add up    │ ML scores, coordinates │
└────────────────┴──────────────────────────┴────────────────────────┘
```

For a typical web application, the speed difference is irrelevant: the bottleneck is I/O, not
arithmetic. **When in doubt, choose `numeric`.**

---

## 3.5 Floating point: real and double precision

🟢 **Essential**

```text
┌────────────────┬─────────────┬───────┬─────────────────────────────┐
│ Type           │ Aliases     │ Bytes │ Precision                   │
╞════════════════╪═════════════╪═══════╪═════════════════════════════╡
│ real           │ float4      │ 4     │ about 6 significant decimal │
│                │             │       │ digits                      │
├────────────────┼─────────────┼───────┼─────────────────────────────┤
│ double         │ float8,     │ 8     │ about 15 significant        │
│ precision      │ float       │       │ decimal digits              │
└────────────────┴─────────────┴───────┴─────────────────────────────┘
```

Floating-point types store numbers in **binary**, like JavaScript's `number`. Many decimal values
(0.1, 0.2) have no exact binary representation, so they are stored approximately:

```sql
SELECT 0.1::double precision + 0.2::double precision AS float_sum,
       0.1::numeric + 0.2::numeric                   AS numeric_sum;
```

```text
      float_sum      | numeric_sum
---------------------+-------------
 0.30000000000000004 |         0.3
(1 row)
```

Same result as `0.1 + 0.2` in JavaScript. Now add 0.1 a thousand times:

```sql
SELECT sum(0.1::double precision) AS float_total, sum(0.1::numeric) AS numeric_total
FROM generate_series(1, 1000);
```

```text
   float_total    | numeric_total
------------------+---------------
 99.9999999999986 |         100.0
(1 row)
```

Errors accumulate. In an invoice table with thousands of lines, totals stop matching and
`WHERE total = 100.00` stops finding rows.

`generate_series(1, 1000)` produces the numbers 1 to 1000 as rows; it is very handy for generating
test data.

**When floats are right:** sensor readings, ratings averages, latitude/longitude (or better,
PostGIS), ML scores, physics. Anything where "approximately" is correct, and where you never test
for exact equality.

> Never use `real` (float4) unless storage is critical: 6 digits of precision is surprisingly
> little (`123456.7` and `123456.8` may become equal).

---

## 3.6 Storing money correctly

🟢 **Essential**

There are three serious options, and one trap:

```text
┌──────────────────┬───────────┬─────────────────┬───────────────────┐
│ Option           │ Example   │ Pros            │ Cons              │
╞══════════════════╪═══════════╪═════════════════╪═══════════════════╡
│ numeric(12,2)    │ 1999.99   │ Exact; readable │ Currencies with 0 │
│                  │           │ in SQL; easy    │ or 3 decimals     │
│                  │           │ reports         │ need care;        │
│                  │           │                 │ arrives as a      │
│                  │           │                 │ string in Node.js │
├──────────────────┼───────────┼─────────────────┼───────────────────┤
│ bigint minor     │ 199999    │ Exact; fast;    │ Must divide by    │
│ units (cents)    │           │ same model as   │ 100 for display;  │
│                  │           │ Stripe and most │ each currency has │
│                  │           │ payment APIs;   │ its own minor     │
│                  │           │ integer math in │ unit              │
│                  │           │ JS              │                   │
├──────────────────┼───────────┼─────────────────┼───────────────────┤
│ numeric with a   │ 1999.9900 │ Room for tax    │ Must round        │
│ higher scale,    │           │ and FX          │ explicitly before │
│ e.g.             │           │ calculations    │ charging          │
│ numeric(14,4)    │           │ before rounding │                   │
├──────────────────┼───────────┼─────────────────┼───────────────────┤
│ money type       │ $1,999.99 │ Looks           │ Formatting and    │
│ (trap)           │           │ convenient      │ meaning depend on │
│                  │           │                 │ the server's      │
│                  │           │                 │ lc_monetary       │
│                  │           │                 │ locale; no        │
│                  │           │                 │ currency stored;  │
│                  │           │                 │ awkward to use    │
│                  │           │                 │ from drivers      │
└──────────────────┴───────────┴─────────────────┴───────────────────┘
```

```sql
SELECT '1234.56'::money AS m;
```

```text
     m
-----------
 $1,234.56
(1 row)
```

The `$` comes from the server's locale setting, not from your data. Restore the same dump on a
server with a different `lc_monetary` and the values are interpreted differently. **Do not use the
`money` type.**

### A good default for money

```sql
CREATE TABLE payments (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    amount       numeric(12,2) NOT NULL CHECK (amount >= 0),
    currency     char(3)       NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),   -- ISO 4217: USD, INR, EUR
    created_at   timestamptz   NOT NULL DEFAULT now()
);
```

Rules that matter more than the type:

1. **Always store the currency next to the amount.** An amount without a currency is meaningless
   once you sell in more than one country.
2. **Round once, deliberately**, at a defined business step (for example per line item, then sum),
   and use the same rule everywhere.
3. **Never do money math in JavaScript `number`s.** Keep it in SQL, or use a decimal library
   (`decimal.js`, `big.js`) or integer cents in your code.

---

## 3.7 Text types

🟢 **Essential**

```text
┌──────────────────────┬───────────────┬─────────────────────────────┐
│ Type                 │ Meaning       │ Behaviour                   │
╞══════════════════════╪═══════════════╪═════════════════════════════╡
│ text                 │ Any length    │ The default choice          │
│                      │ string        │                             │
├──────────────────────┼───────────────┼─────────────────────────────┤
│ varchar(n) /         │ At most n     │ Error if longer (on         │
│ character varying(n) │ characters    │ insert/update)              │
├──────────────────────┼───────────────┼─────────────────────────────┤
│ varchar (no n)       │ Same as text  │ Any length                  │
├──────────────────────┼───────────────┼─────────────────────────────┤
│ char(n) /            │ Exactly n     │ Pads with spaces; trailing  │
│ character(n)         │ characters    │ spaces ignored in           │
│                      │               │ comparison                  │
└──────────────────────┴───────────────┴─────────────────────────────┘
```

### text vs varchar(n): there is no performance difference

In PostgreSQL, `text`, `varchar` and `varchar(n)` use the **same storage** and run at the **same
speed**. `varchar(n)` only adds a length check. (This is different from MySQL and SQL Server, where
the choice affects storage, so you may see `varchar(255)` everywhere in code ported from them.)

```sql
CREATE TABLE text_demo (code char(5), country varchar(2), bio text);
INSERT INTO text_demo (country) VALUES ('IND');
```

```text
ERROR:  value too long for type character varying(2)
```

So the question is only: **is the maximum length a real business rule?**

```text
┌───────────────────┬──────────────────────┬─────────────────────────┐
│ Column            │ Recommendation       │ Why                     │
╞═══════════════════╪══════════════════════╪═════════════════════════╡
│ name, title,      │ text                 │ No natural maximum;     │
│ description,      │                      │ varchar(255) is an      │
│ address           │                      │ arbitrary leftover from │
│                   │                      │ other databases         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ email             │ text (+ CHECK on     │ Valid emails can be up  │
│                   │ format, or a domain, │ to 254 chars; the       │
│                   │ 3.18)                │ format matters more     │
│                   │                      │ than the length         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Username, slug    │ text + CHECK         │ Either is fine; CHECK   │
│ with a product    │ (length(x) BETWEEN 3 │ gives a clearer error   │
│ rule              │ AND 30), or          │ and is easier to change │
│                   │ varchar(30)          │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ ISO codes         │ char(2) / char(3)    │ Fixed length is a real  │
│ (country,         │ with CHECK, or text  │ rule here               │
│ currency)         │ with CHECK           │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ User-generated    │ text (+ CHECK        │ Protects against        │
│ long content      │ (length(x) <= 10000) │ megabyte-sized          │
│                   │ to stop abuse)       │ "comments"              │
└───────────────────┴──────────────────────┴─────────────────────────┘
```

Changing `varchar(50)` to `varchar(100)` later is cheap (a metadata change). Changing a CHECK is
also cheap. Shrinking either requires checking all existing rows.

### ⚠️ Explicit casts truncate silently

```sql
SELECT 'IND'::varchar(2) AS explicit_cast_truncates;
```

```text
 explicit_cast_truncates
-------------------------
 IN
(1 row)
```

**Inserting** a too-long value is an error, but **casting** it with `::varchar(2)` silently cuts
it. Never cast user input to `varchar(n)` to "make it fit".

### char(n): avoid it except for fixed codes

```sql
INSERT INTO text_demo VALUES ('AB', 'IN', 'Hello');
SELECT code, length(code) AS len, code || '|' AS padded, octet_length(code) FROM text_demo;
```

```text
 code  | len | padded | octet_length
-------+-----+--------+--------------
 AB    |   2 | AB|    |            5
(1 row)
```

`char(5)` stores `'AB   '` (padded to 5 characters, 5 bytes), but `length()` ignores the padding,
and concatenation drops it. These inconsistent rules confuse everyone. Use `text`.

### Unicode: characters vs bytes

Databases created by the Docker image use **UTF-8**, so any language and emoji work. Lengths are
measured in **characters**, not bytes:

```sql
SELECT length('héllo') AS chars, octet_length('héllo') AS bytes,
       length('日本') AS jp_chars, octet_length('日本') AS jp_bytes,
       length('👍') AS emoji_chars, octet_length('👍') AS emoji_bytes;
```

```text
 chars | bytes | jp_chars | jp_bytes | emoji_chars | emoji_bytes
-------+-------+----------+----------+-------------+-------------
     5 |     6 |        2 |        6 |           1 |           4
(1 row)
```

JavaScript's `'👍'.length` is **2** (it counts UTF-16 code units), while PostgreSQL says **1**. If
you validate length in both places, they can disagree for emoji. Use `[...str].length` in JavaScript
to count the same way PostgreSQL does.

### Case sensitivity

```sql
SELECT 'Asha' = 'asha' AS case_sensitive, lower('Asha') = lower('asha') AS with_lower;
```

```text
 case_sensitive | with_lower
----------------+------------
 f              | t
(1 row)
```

Text comparison is **case-sensitive**. For emails and usernames you usually want case-insensitive
uniqueness, so that `Asha@Example.com` and `asha@example.com` cannot both register. Options:

```text
┌────────────────────┬────────────────────────┬──────────────────────┐
│ Approach           │ How                    │ Note                 │
╞════════════════════╪════════════════════════╪══════════════════════╡
│ Normalize on write │ Store                  │ Simple and explicit; │
│                    │ lower(trim(email));    │ recommended          │
│                    │ CHECK (email =         │                      │
│                    │ lower(email))          │                      │
├────────────────────┼────────────────────────┼──────────────────────┤
│ Unique index on an │ CREATE UNIQUE INDEX ON │ Query with WHERE     │
│ expression         │ users (lower(email))   │ lower(email) =       │
│                    │                        │ lower($1) (ch 08)    │
├────────────────────┼────────────────────────┼──────────────────────┤
│ citext extension   │ CREATE EXTENSION       │ Case-insensitive     │
│                    │ citext; email citext   │ type; convenient,    │
│                    │ UNIQUE                 │ but an extension     │
├────────────────────┼────────────────────────┼──────────────────────┤
│ Nondeterministic   │ CREATE COLLATION ...   │ Powerful but         │
│ collation          │ (deterministic =       │ advanced; some       │
│                    │ false)                 │ operations (LIKE)    │
│                    │                        │ have limits          │
└────────────────────┴────────────────────────┴──────────────────────┘
```

### Writing string literals

```sql
SELECT E'line1\nline2'  AS escaped,          -- E'' enables backslash escapes
       $$It's easy$$    AS dollar_quoted,    -- $$...$$: no escaping needed (used in functions, ch 11)
       'It''s easy'     AS doubled_quote;    -- standard: double the single quote
```

```text
 escaped | dollar_quoted | doubled_quote
---------+---------------+---------------
 line1  +| It's easy     | It's easy
 line2   |               |
(1 row)
```

The `+` at the end of `line1` is psql showing a newline inside the value. In application code you
never write these escapes yourself: you pass values as **parameters** (`$1`) and the driver
handles everything (chapter 13).

---

## 3.8 Boolean

🟢 **Essential**

`boolean` holds `true`, `false`, or `NULL`. It takes 1 byte.

PostgreSQL accepts several spellings on input:

```sql
SELECT 'yes'::boolean AS a, 'off'::boolean AS b, '1'::boolean AS c, 't'::boolean AS d, 'TRUE'::boolean AS e;
```

```text
 a | b | c | d | e
---+---+---+---+---
 t | f | t | t | t
(1 row)
```

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ Accepted as true                 │ Accepted as false               │
╞══════════════════════════════════╪═════════════════════════════════╡
│ true, 't', 'yes', 'y', 'on', '1' │ false, 'f', 'no', 'n', 'off',   │
│                                  │ '0'                             │
└──────────────────────────────────┴─────────────────────────────────┘
```

Anything else is an error: `invalid input syntax for type boolean: "maybe"`. psql displays `t`/`f`;
Node.js receives real `true`/`false`.

### Make booleans NOT NULL

A nullable boolean has **three** states: true, false and unknown. That is almost never intended,
and it means `WHERE NOT is_verified` silently skips the NULL rows (chapter 2.6). Unless "unknown"
is genuinely meaningful, write:

```sql
is_verified boolean NOT NULL DEFAULT false
```

### When a boolean should be a timestamp

```text
┌─────────────────┬────────────────────────┬─────────────────────────┐
│ Instead of      │ Consider               │ Why                     │
╞═════════════════╪════════════════════════╪═════════════════════════╡
│ is_deleted      │ deleted_at timestamptz │ You also know when;     │
│ boolean         │                        │ NULL means not deleted  │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ is_verified     │ verified_at            │ Audit trail for free    │
│ boolean         │ timestamptz            │                         │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ is_paid boolean │ paid_at timestamptz    │ Payment has a time and  │
│                 │ (and a status enum)    │ usually more states     │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ is_admin        │ A role column or roles │ Requirements always     │
│ boolean         │ table                  │ grow beyond two roles   │
└─────────────────┴────────────────────────┴─────────────────────────┘
```

---

## 3.9 Date and time types

🟢 **Essential**

```text
┌──────────────┬─────────────┬───────┬────────────────┬──────────────┐
│ Type         │ Stores      │ Bytes │ Example        │ Use for      │
╞══════════════╪═════════════╪═══════╪════════════════╪══════════════╡
│ timestamptz  │ An absolute │ 8     │ 2026-11-28     │ created_at,  │
│ (timestamp   │ moment,     │       │ 09:30:00+00    │ paid_at, any │
│ with time    │ stored as   │       │                │ event: the   │
│ zone)        │ UTC         │       │                │ default      │
├──────────────┼─────────────┼───────┼────────────────┼──────────────┤
│ timestamp    │ A date and  │ 8     │ 2026-11-28     │ Rare: a      │
│ (without     │ wall-clock  │       │ 09:30:00       │ local "wall  │
│ time zone)   │ time, no    │       │                │ clock" value │
│              │ zone        │       │                │ with the     │
│              │             │       │                │ zone stored  │
│              │             │       │                │ elsewhere    │
├──────────────┼─────────────┼───────┼────────────────┼──────────────┤
│ date         │ A calendar  │ 4     │ 2026-11-28     │ Birthdays,   │
│              │ date        │       │                │ due dates,   │
│              │             │       │                │ holidays,    │
│              │             │       │                │ reporting    │
│              │             │       │                │ days         │
├──────────────┼─────────────┼───────┼────────────────┼──────────────┤
│ time         │ A time of   │ 8     │ 09:30:00       │ Opening      │
│ (without     │ day         │       │                │ hours, alarm │
│ time zone)   │             │       │                │ times        │
├──────────────┼─────────────┼───────┼────────────────┼──────────────┤
│ timetz       │ Time of day │ 12    │ 09:30:00+05:30 │ Avoid; the   │
│              │ with offset │       │                │ docs         │
│              │             │       │                │ themselves   │
│              │             │       │                │ discourage   │
│              │             │       │                │ it           │
├──────────────┼─────────────┼───────┼────────────────┼──────────────┤
│ interval     │ A duration  │ 16    │ 1 day 02:30:00 │ Durations,   │
│              │             │       │                │ subscription │
│              │             │       │                │ periods, "30 │
│              │             │       │                │ minutes"     │
└──────────────┴─────────────┴───────┴────────────────┴──────────────┘
```

All timestamp types have **microsecond** resolution (6 decimals). JavaScript `Date` has
**millisecond** resolution, so a value round-tripped through JavaScript loses the last three
digits. This matters when you use a timestamp as a pagination cursor (chapter 2.8): compare with
care, or truncate in SQL with `date_trunc('milliseconds', ts)`.

### Input formats

Prefer **ISO 8601** (`YYYY-MM-DD HH:MI:SS+offset`) everywhere. It is unambiguous:

```sql
SELECT '28/11/2026'::date;
```

```text
ERROR:  date/time field value out of range: "28/11/2026"
HINT:  Perhaps you need a different "datestyle" setting.
```

```sql
SELECT '11/12/2026'::date AS ambiguous;     -- November 12 or 11 December?
```

```text
 ambiguous
------------
 2026-11-12
(1 row)
```

The default `DateStyle` is `ISO, MDY` (US order). Never rely on it. Parse other formats explicitly:

```sql
SELECT to_date('28/11/2026', 'DD/MM/YYYY') AS parsed,
       to_char('2026-11-28 09:30'::timestamptz, 'DD Mon YYYY, HH12:MI AM') AS pretty;
```

```text
   parsed   |        pretty
------------+-----------------------
 2026-11-28 | 28 Nov 2026, 09:30 AM
(1 row)
```

From Node.js you pass a JavaScript `Date` (or an ISO string from `date.toISOString()`), and the
driver sends an unambiguous value.

### Special values

```sql
SELECT 'infinity'::timestamptz AS inf, '-infinity'::date AS neg_inf,
       'today'::date AS today, 'tomorrow'::date AS tomorrow;
```

```text
   inf    |  neg_inf  |   today    |  tomorrow
----------+-----------+------------+------------
 infinity | -infinity | 2026-11-28 | 2026-11-29
(1 row)
```

`'infinity'` is useful for "valid until further notice" columns. Be aware that JavaScript cannot
represent it (the `pg` driver returns the string `'infinity'`), so many teams use NULL instead.

### now() vs clock_timestamp()

```sql
BEGIN;
SELECT now() = now() AS same_in_tx, clock_timestamp() = clock_timestamp() AS clock_same;
COMMIT;
```

```text
 same_in_tx | clock_same
------------+------------
 t          | f
(1 row)
```

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Function                │ Returns                                  │
╞═════════════════════════╪══════════════════════════════════════════╡
│ now(),                  │ Start time of the current transaction    │
│ current_timestamp       │ (constant inside it)                     │
├─────────────────────────┼──────────────────────────────────────────┤
│ statement_timestamp()   │ Start time of the current statement      │
├─────────────────────────┼──────────────────────────────────────────┤
│ clock_timestamp()       │ The actual current time; changes during  │
│                         │ a statement                              │
├─────────────────────────┼──────────────────────────────────────────┤
│ current_date            │ Today's date in the session time zone    │
└─────────────────────────┴──────────────────────────────────────────┘
```

`now()` being constant is a feature: every row inserted in one transaction gets the same
`created_at`, so they sort together.

---

## 3.10 Time zones in depth

🟢 **Essential** — time-zone bugs are among the most common production bugs in web apps.

### What timestamptz really does

Despite its name, `timestamptz` does **not** store a time zone. It stores an **absolute moment**
(internally UTC). The zone is used only at the edges:

```mermaid
flowchart LR
    A["Input:<br/>'2026-11-28 09:30+05:30'"] -->|"convert to UTC"| B["Stored:<br/>2026-11-28 04:00 UTC"]
    B -->|"convert to the session<br/>TimeZone setting"| C["Output in UTC session:<br/>2026-11-28 04:00:00+00"]
    B --> D["Output in Asia/Kolkata session:<br/>2026-11-28 09:30:00+05:30"]
    B --> E["Output in America/New_York session:<br/>2026-11-27 23:00:00-05"]
```

`timestamp` (without time zone) stores the **wall-clock digits** and **throws the offset away**.

### A demonstration you should run once

```sql
CREATE TABLE tz_demo (label text, ts timestamp, tstz timestamptz);
INSERT INTO tz_demo VALUES ('payment', '2026-11-28 09:30:00+05:30', '2026-11-28 09:30:00+05:30');

SHOW timezone;                                   -- Etc/UTC in Docker
SELECT label, ts, tstz FROM tz_demo;
```

```text
  label  |         ts          |          tstz
---------+---------------------+------------------------
 payment | 2026-11-28 09:30:00 | 2026-11-28 04:00:00+00
(1 row)
```

`ts` silently **ignored** the `+05:30`. `tstz` converted the moment to UTC. Now change the session
time zone, as if the same query came from a server or user in another country:

```sql
SET timezone = 'Asia/Kolkata';
SELECT label, ts, tstz FROM tz_demo;
```

```text
  label  |         ts          |           tstz
---------+---------------------+---------------------------
 payment | 2026-11-28 09:30:00 | 2026-11-28 09:30:00+05:30
(1 row)
```

```sql
SET timezone = 'America/New_York';
SELECT label, ts, tstz FROM tz_demo;
```

```text
  label  |         ts          |          tstz
---------+---------------------+------------------------
 payment | 2026-11-28 09:30:00 | 2026-11-27 23:00:00-05
(1 row)

RESET timezone;
```

```text
┌───────────────────┬─────────┬──────────────┬───────────────────────┐
│ Session time zone │ ts      │ tstz shows   │ Same moment?          │
│                   │ shows   │              │                       │
╞═══════════════════╪═════════╪══════════════╪═══════════════════════╡
│ UTC               │ 09:30   │ 04:00 UTC    │ tstz: yes, always     │
├───────────────────┼─────────┼──────────────┼───────────────────────┤
│ Asia/Kolkata      │ 09:30   │ 09:30 IST    │ ts: just digits;      │
│                   │         │              │ which moment is       │
│                   │         │              │ unknown               │
├───────────────────┼─────────┼──────────────┼───────────────────────┤
│ America/New_York  │ 09:30   │ 23:00 the    │                       │
│                   │         │ day before   │                       │
└───────────────────┴─────────┴──────────────┴───────────────────────┘
```

`tstz` always represents **the same instant**; only its display changes. `ts` always shows the
same **digits**, but nobody can tell which instant they mean.

```sql
SELECT '2026-11-28 09:30:00+00'::timestamptz = '2026-11-28 15:00:00+05:30'::timestamptz AS same_instant;
-- t
```

### Converting with AT TIME ZONE

`AT TIME ZONE` converts **between** the two types:

```sql
SELECT tstz AT TIME ZONE 'Asia/Kolkata'      AS kolkata_wall_clock,
       tstz AT TIME ZONE 'America/New_York'  AS ny_wall_clock,
       pg_typeof(tstz AT TIME ZONE 'Asia/Kolkata')
FROM tz_demo;
```

```text
 kolkata_wall_clock  |    ny_wall_clock    |          pg_typeof
---------------------+---------------------+-----------------------------
 2026-11-28 09:30:00 | 2026-11-27 23:00:00 | timestamp without time zone
(1 row)
```

```text
┌───────────────────┬─────────────┬─────────────┬────────────────────┐
│ Expression        │ Input type  │ Output type │ Meaning            │
╞═══════════════════╪═════════════╪═════════════╪════════════════════╡
│ tstz AT TIME ZONE │ timestamptz │ timestamp   │ "What did the      │
│ 'Asia/Kolkata'    │             │             │ clock on the wall  │
│                   │             │             │ in Kolkata show at │
│                   │             │             │ this moment?"      │
├───────────────────┼─────────────┼─────────────┼────────────────────┤
│ ts AT TIME ZONE   │ timestamp   │ timestamptz │ "These wall-clock  │
│ 'Asia/Kolkata'    │             │             │ digits were in     │
│                   │             │             │ Kolkata; which     │
│                   │             │             │ moment is that?"   │
└───────────────────┴─────────────┴─────────────┴────────────────────┘
```

```sql
SELECT '2026-11-28 09:30:00'::timestamp AT TIME ZONE 'Asia/Kolkata' AS interpreted_as_kolkata;
```

```text
 interpreted_as_kolkata
------------------------
 2026-11-28 04:00:00+00
(1 row)
```

Use **IANA zone names** (`'Asia/Kolkata'`, `'Europe/Berlin'`, `'America/New_York'`), not fixed
offsets like `'+05:30'` or abbreviations like `'EST'`. Names know about daylight saving time (DST);
offsets do not. (Also note: POSIX-style offsets in `AT TIME ZONE` have the **opposite sign** of ISO
offsets, one more reason to use names.) The list is in `SELECT * FROM pg_timezone_names;`.

### Daylight saving time and interval arithmetic

US clocks jump forward one hour on 8 March 2026. In a New York session:

```sql
SET timezone = 'America/New_York';
SELECT '2026-03-07 12:00'::timestamptz + interval '1 day'    AS plus_1_day,
       '2026-03-07 12:00'::timestamptz + interval '24 hours' AS plus_24_hours;
RESET timezone;
```

```text
       plus_1_day       |     plus_24_hours
------------------------+------------------------
 2026-03-08 12:00:00-04 | 2026-03-08 13:00:00-04
(1 row)
```

`'1 day'` means "same wall-clock time tomorrow" (only 23 real hours here). `'24 hours'` means
exactly 24 hours of elapsed time. For "remind me at the same time tomorrow", use days in the user's
zone; for "expires in 24 hours", use hours.

### The rules for application developers

1. **Use `timestamptz` for every moment in time.** There is almost never a reason to use
   `timestamp` for `created_at`-style columns.
2. **Keep servers, containers and database sessions in UTC.** Then psql output, logs and
   `date_trunc('day', ...)` behave predictably.
3. **Store the user's or venue's IANA time zone** in its own `text` column when local time matters
   (for example `users.timezone = 'Asia/Kolkata'`).
4. **Convert to local time only for display or local-calendar logic**, using `AT TIME ZONE`
   with that column, or in the front end with `Intl.DateTimeFormat`.
5. **Store future local events carefully.** "Meetup at 18:30 Berlin time next June" should
   arguably be stored as local `timestamp` + zone name, because governments occasionally change DST
   rules; a stored UTC moment would then show the wrong local time. For past events and most app
   data, `timestamptz` is correct.
6. **"Today" depends on where you are.** `current_date` is the date in the session zone. For a
   user's "today", compute `(now() AT TIME ZONE user_tz)::date`.

🍃 **MongoDB comparison:** BSON `Date` is a UTC millisecond count, like `timestamptz` with lower
resolution. MongoDB has no equivalent of `timestamp` without time zone, so teams coming from
MongoDB only need to remember: **pick `timestamptz`**.

---

## 3.11 Intervals and date arithmetic

🟢 **Essential**

```sql
SELECT '2026-11-28'::date + 7                       AS next_week,
       '2026-12-25'::date - '2026-11-28'::date      AS days_between,
       '2026-01-31'::date + interval '1 month'      AS jan31_plus_month,
       '2024-02-29'::date + interval '1 year'       AS leap_plus_year;
```

```text
 next_week  | days_between |  jan31_plus_month   |   leap_plus_year
------------+--------------+---------------------+---------------------
 2026-12-05 |           27 | 2026-02-28 00:00:00 | 2025-02-28 00:00:00
(1 row)
```

```text
┌───────────────────┬─────────────┬──────────────────────────────────┐
│ Operation         │ Result type │ Note                             │
╞═══════════════════╪═════════════╪══════════════════════════════════╡
│ date + integer    │ date        │ Adds days                        │
├───────────────────┼─────────────┼──────────────────────────────────┤
│ date - date       │ integer     │ Number of days                   │
├───────────────────┼─────────────┼──────────────────────────────────┤
│ date + interval   │ timestamp   │ Returns a timestamp, not a date; │
│                   │             │ cast back with ::date if needed  │
├───────────────────┼─────────────┼──────────────────────────────────┤
│ timestamptz +     │ timestamptz │ The everyday operation: now() +  │
│ interval          │             │ interval '15 minutes'            │
├───────────────────┼─────────────┼──────────────────────────────────┤
│ timestamptz -     │ interval    │ Duration between two moments     │
│ timestamptz       │             │                                  │
├───────────────────┼─────────────┼──────────────────────────────────┤
│ interval * number │ interval    │ interval '1 day 2 hours' * 3 = 3 │
│                   │             │ days 06:00:00                    │
└───────────────────┴─────────────┴──────────────────────────────────┘
```

⚠️ **Month arithmetic clamps to the end of the month:** 31 January + 1 month = 28 February. Then
28 February + 1 month = 28 March, not 31 March. For monthly billing, compute every due date from
the **original** anchor date (`anchor + n * interval '1 month'`), not from the previous due date.

### Interval functions

```sql
SELECT interval '1 day 2 hours' * 3               AS tripled,
       interval '90 minutes'                      AS ninety,
       justify_hours(interval '36 hours')         AS justified,
       extract(epoch from interval '1 hour')      AS seconds;
```

```text
     tripled     |  ninety  |   justified    |   seconds
-----------------+----------+----------------+-------------
 3 days 06:00:00 | 01:30:00 | 1 day 12:00:00 | 3600.000000
(1 row)
```

`extract(epoch from interval)` gives total seconds, the easiest format to send to JavaScript.

```sql
SELECT age('2026-11-28'::date, '1995-04-12'::date) AS age_value,
       extract(year from age('2026-11-28'::date, '1995-04-12'::date)) AS years;
```

```text
        age_value        | years
-------------------------+-------
 31 years 7 mons 16 days |    31
(1 row)
```

### Storing durations

`interval` is the natural type for "subscription length" or "reminder offset". If the value must
travel to JavaScript and back often, an `integer` of seconds (or minutes) can be simpler: the `pg`
driver returns intervals as objects (`{ hours: 1, minutes: 30 }`), not numbers.

---

## 3.12 UUID

🟢 **Essential**

A **UUID** (universally unique identifier) is a 128-bit value written as 32 hexadecimal digits:
`a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11`. It can be generated anywhere (database, Node.js, mobile
app) with practically no risk of collision.

```sql
CREATE TABLE api_keys (
    id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    label  text NOT NULL
);

INSERT INTO api_keys (label) VALUES ('mobile app'), ('partner') RETURNING id, label;
```

```text
                  id                  |   label
--------------------------------------+------------
 0abed007-d6d1-401d-a4c7-b09a78c12f97 | mobile app
 f1970d22-1cf4-4bc9-b231-c8a6982a8f81 | partner
(2 rows)
```

(Your values will differ: they are random.) `gen_random_uuid()` creates a **version 4** (random)
UUID and is built in since PostgreSQL 13.

The `uuid` type validates and normalizes input:

```sql
SELECT 'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11'::uuid AS normalized;   -- stored lowercase
SELECT 'not-a-uuid'::uuid;   -- ERROR:  invalid input syntax for type uuid: "not-a-uuid"
```

### UUID v4 vs v7

🟡 **Important**

```text
┌────────────────┬─────────────────────────────┬─────────────────────┐
│                │ UUID v4                     │ UUID v7             │
╞════════════════╪═════════════════════════════╪═════════════════════╡
│ Content        │ 122 random bits             │ 48-bit millisecond  │
│                │                             │ timestamp + random  │
│                │                             │ bits                │
├────────────────┼─────────────────────────────┼─────────────────────┤
│ Order          │ Random                      │ Roughly increasing  │
│                │                             │ over time           │
├────────────────┼─────────────────────────────┼─────────────────────┤
│ Generate in    │ gen_random_uuid() (13+)     │ uuidv7()            │
│ PostgreSQL     │                             │ (PostgreSQL 18+)    │
├────────────────┼─────────────────────────────┼─────────────────────┤
│ Generate in    │ crypto.randomUUID()         │ the uuid package:   │
│ Node.js        │                             │ v7()                │
├────────────────┼─────────────────────────────┼─────────────────────┤
│ Index          │ New values land on random   │ New values append   │
│ behaviour on   │ index pages: more I/O, more │ to the end of the   │
│ big tables     │ page splits                 │ index, like bigint  │
├────────────────┼─────────────────────────────┼─────────────────────┤
│ Leaks creation │ No                          │ Yes (to the         │
│ time           │                             │ millisecond)        │
└────────────────┴─────────────────────────────┴─────────────────────┘
```

On PostgreSQL 18:

```sql
SELECT uuidv7() AS a, uuidv7() AS b,
       uuid_extract_timestamp(uuidv7()) AS embedded_time,
       uuid_extract_version(uuidv7()) AS version;
```

```text
                  a                   |                  b                   |       embedded_time        | version
--------------------------------------+--------------------------------------+----------------------------+---------
 01a2219d-412f-7571-a13a-4498760399ae | 01a2219d-412f-75e6-b086-aa9dce9700f8 | 2026-11-28 10:04:43.695+00 |       7
(1 row)
```

Values generated later sort later. On PostgreSQL 17 and older, generate v7 UUIDs in your
application, or use v4.

### bigint or UUID for primary keys?

```text
┌─────────────────────────────┬─────────────────┬────────────────────┐
│                             │ bigint identity │ uuid               │
╞═════════════════════════════╪═════════════════╪════════════════════╡
│ Size                        │ 8 bytes         │ 16 bytes (also in  │
│                             │                 │ every foreign key  │
│                             │                 │ and index)         │
├─────────────────────────────┼─────────────────┼────────────────────┤
│ Readable / easy to type in  │ Yes: order      │ No                 │
│ support tickets             │ 10452           │                    │
├─────────────────────────────┼─────────────────┼────────────────────┤
│ Guessable / enumerable in   │ Yes: leaks      │ No                 │
│ URLs (/orders/10453)        │ volume, invites │                    │
│                             │ scraping        │                    │
├─────────────────────────────┼─────────────────┼────────────────────┤
│ Generate before inserting   │ No: the         │ Yes                │
│ (offline apps, idempotent   │ database        │                    │
│ APIs, merging databases)    │ assigns it      │                    │
├─────────────────────────────┼─────────────────┼────────────────────┤
│ Insert performance at scale │ Excellent       │ v7: excellent; v4: │
│                             │                 │ noticeably worse   │
│                             │                 │ on very large      │
│                             │                 │ tables             │
└─────────────────────────────┴─────────────────┴────────────────────┘
```

A common, robust pattern combines both: an internal `bigint` key for joins plus a public `uuid`
column for URLs and APIs:

```sql
CREATE TABLE orders (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,     -- internal, used in joins
    public_id  uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),      -- external, used in URLs
    ...
);
```

🍃 **MongoDB comparison:** an `ObjectId` is 12 bytes: a 4-byte timestamp followed by random and
counter bytes. It is conceptually very close to UUID v7, and it is why MongoDB `_id` values sort by
creation time. If you liked that property, use UUID v7.

> ⚠️ **Never store UUIDs in a `text` column.** As text, a UUID takes about 40 bytes instead of 16,
> compares more slowly, and accepts invalid values.

---

## 3.13 Auto-generated IDs: identity vs serial

🟢 **Essential** (sequences in detail: chapter 9)

PostgreSQL has two ways to auto-number a column. Both use a **sequence** (a database counter)
behind the scenes.

```sql
-- Modern, SQL-standard (PostgreSQL 10+)
CREATE TABLE a_identity (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text);

-- Legacy PostgreSQL shorthand
CREATE TABLE a_serial (id serial PRIMARY KEY, name text);
```

`serial` is just shorthand for "integer column with a default that calls a sequence":

```sql
\d a_serial
```

```text
 Column |  Type   | Nullable |               Default
--------+---------+----------+--------------------------------------
 id     | integer | not null | nextval('a_serial_id_seq'::regclass)
 name   | text    |          |
```

### Why identity is better

A `serial` column lets you insert your own value, and the sequence does not notice:

```sql
INSERT INTO a_serial (id, name) VALUES (1, 'manual');   -- allowed
INSERT INTO a_serial (name) VALUES ('auto');            -- sequence still gives 1!
```

```text
ERROR:  duplicate key value violates unique constraint "a_serial_pkey"
DETAIL:  Key (id)=(1) already exists.
```

This happens in real life after importing data or copying rows between environments.

```text
┌────────────────────┬──────────────┬────────────────┬───────────────┐
│                    │ serial /     │ GENERATED      │ GENERATED BY  │
│                    │ bigserial    │ ALWAYS AS      │ DEFAULT AS    │
│                    │              │ IDENTITY       │ IDENTITY      │
╞════════════════════╪══════════════╪════════════════╪═══════════════╡
│ Standard SQL       │ No           │ Yes            │ Yes           │
├────────────────────┼──────────────┼────────────────┼───────────────┤
│ Manual values      │ Yes,         │ Only with      │ Yes (same     │
│ allowed            │ silently     │ OVERRIDING     │ duplicate     │
│                    │              │ SYSTEM VALUE   │ risk as       │
│                    │              │                │ serial)       │
├────────────────────┼──────────────┼────────────────┼───────────────┤
│ Default type       │ integer      │ Whatever you   │ Whatever you  │
│                    │ (serial)     │ declare: use   │ declare       │
│                    │              │ bigint         │               │
├────────────────────┼──────────────┼────────────────┼───────────────┤
│ Sequence ownership │ Separate     │ Tied to the    │ Tied to the   │
│ and permissions    │ object to    │ column         │ column        │
│                    │ manage       │                │               │
├────────────────────┼──────────────┼────────────────┼───────────────┤
│ Recommendation     │ Legacy code  │ Default choice │ When you must │
│                    │ only         │                │ import        │
│                    │              │                │ existing IDs  │
└────────────────────┴──────────────┴────────────────┴───────────────┘
```

**Use `bigint GENERATED ALWAYS AS IDENTITY`.** Many ORMs (Prisma's `@default(autoincrement())`)
still generate `serial`; chapter 14 shows how to handle that.

Remember from chapter 1: identity values are **never reused**, so gaps after failed inserts and
rollbacks are normal.

---

## 3.14 Enums (and their alternatives)

🟡 **Important**

An **enum** is a custom type with a fixed, ordered list of allowed values.

```sql
CREATE TYPE order_status AS ENUM ('pending', 'paid', 'shipped', 'delivered', 'cancelled');

CREATE TABLE orders (
    id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    status  order_status NOT NULL DEFAULT 'pending'
);

INSERT INTO orders (status) VALUES ('shipped'), ('pending'), ('delivered'), ('paid');
INSERT INTO orders (status) VALUES ('refunded');
```

```text
ERROR:  invalid input value for enum order_status: "refunded"
LINE 1: INSERT INTO orders (status) VALUES ('refunded');
                                            ^
```

### Enums sort by declaration order, not alphabetically

```sql
SELECT id, status FROM orders ORDER BY status;
```

```text
 id |  status
----+-----------
  2 | pending
  4 | paid
  1 | shipped
  3 | delivered
(4 rows)
```

So comparisons follow the business flow:

```sql
SELECT id, status FROM orders WHERE status >= 'shipped';
```

```text
 id |  status
----+-----------
  1 | shipped
  3 | delivered
(2 rows)
```

### Changing an enum

```sql
ALTER TYPE order_status ADD VALUE 'refunded' AFTER 'delivered';      -- add (cheap)
ALTER TYPE order_status RENAME VALUE 'paid' TO 'payment_received';   -- rename (PostgreSQL 10+)
SELECT enum_range(NULL::order_status);
```

```text
                           enum_range
-----------------------------------------------------------------
 {pending,payment_received,shipped,delivered,refunded,cancelled}
(1 row)
```

But you **cannot remove** a value or reorder values. That requires creating a new type and
migrating every column that uses it. Also, a value added with `ADD VALUE` cannot be used inside
the same transaction that added it, which matters for migration tools that wrap each migration in
a transaction.

### Enum vs CHECK vs lookup table

```text
┌─────────────┬───────────────┬─────────────────┬────────────────────┐
│             │ enum type     │ text + CHECK    │ Lookup table +     │
│             │               │ (status IN      │ foreign key        │
│             │               │ (...))          │                    │
╞═════════════╪═══════════════╪═════════════════╪════════════════════╡
│ Example     │ status        │ status text     │ status_id          │
│             │ order_status  │ CHECK (status   │ REFERENCES         │
│             │               │ IN ('pending',  │ order_statuses(id) │
│             │               │ ...))           │                    │
├─────────────┼───────────────┼─────────────────┼────────────────────┤
│ Storage     │ 4 bytes       │ Length of the   │ Size of the key    │
│             │               │ text            │                    │
├─────────────┼───────────────┼─────────────────┼────────────────────┤
│ Add a value │ ALTER TYPE    │ Change the      │ INSERT a row       │
│             │ ... ADD VALUE │ CHECK           │                    │
│             │               │ constraint      │                    │
├─────────────┼───────────────┼─────────────────┼────────────────────┤
│ Remove a    │ Hard (new     │ Change the      │ DELETE the row (if │
│ value       │ type +        │ CHECK           │ unused)            │
│             │ migration)    │                 │                    │
├─────────────┼───────────────┼─────────────────┼────────────────────┤
│ Custom sort │ Yes           │ No              │ Yes (a sort_order  │
│ order       │ (declaration  │ (alphabetical)  │ column)            │
│             │ order)        │                 │                    │
├─────────────┼───────────────┼─────────────────┼────────────────────┤
│ Extra data  │ No            │ No              │ Yes                │
│ per value   │               │                 │                    │
│ (label,     │               │                 │                    │
│ color,      │               │                 │                    │
│ is_final)   │               │                 │                    │
├─────────────┼───────────────┼─────────────────┼────────────────────┤
│ Values      │ No            │ No              │ Yes                │
│ editable by │               │                 │                    │
│ admins at   │               │                 │                    │
│ run time    │               │                 │                    │
├─────────────┼───────────────┼─────────────────┼────────────────────┤
│ ORM support │ Good (Prisma  │ Good            │ Good               │
│             │ enum)         │                 │                    │
└─────────────┴───────────────┴─────────────────┴────────────────────┘
```

Practical guidance:

- **Small, stable sets that change only with code** (order status, user role in a simple app):
  enum or `text + CHECK`. Many teams prefer `text + CHECK` because removing a value is easy.
- **Sets that business users manage** (product categories, countries, ticket types): a **lookup
  table** (chapter 5).

🍃 MongoDB: Mongoose `enum: [...]` validation, but enforced only by Mongoose. Here every client
and every script is validated by the database.

---

## 3.15 Arrays

🟡 **Important** (more in chapter 10)

Any type can be made into an array by adding `[]`: `text[]`, `integer[]`, `uuid[]`.

```sql
CREATE TABLE articles (
    id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title  text   NOT NULL,
    tags   text[] NOT NULL DEFAULT '{}'
);

INSERT INTO articles (title, tags) VALUES
    ('Intro to SQL',       ARRAY['sql', 'beginner']),          -- ARRAY constructor
    ('Indexing deep dive', '{postgres,performance,sql}'),      -- array literal
    ('Hello world',        '{}');                              -- empty array

SELECT title, tags, tags[1] AS first_tag, cardinality(tags) AS n FROM articles;
```

```text
       title        |            tags            | first_tag | n
--------------------+----------------------------+-----------+---
 Intro to SQL       | {sql,beginner}             | sql       | 2
 Indexing deep dive | {postgres,performance,sql} | postgres  | 3
 Hello world        | {}                         | (null)    | 0
(3 rows)
```

⚠️ **Arrays are 1-based**: `tags[1]` is the first element, unlike JavaScript. An out-of-range index
returns NULL, not an error.

### Querying arrays

```text
┌─────────────────┬───────────────────────────────┬──────────────────┐
│ Question        │ SQL                           │ MongoDB          │
╞═════════════════╪═══════════════════════════════╪══════════════════╡
│ Contains this   │ 'sql' = ANY(tags)             │ { tags: 'sql' }  │
│ value?          │                               │                  │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ Contains all of │ tags @> ARRAY['sql',          │ { tags: { $all:  │
│ these?          │ 'performance']                │ [...] } }        │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ Contains any of │ tags && ARRAY['beginner',     │ { tags: { $in:   │
│ these?          │ 'performance']                │ [...] } }        │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ Number of       │ cardinality(tags)             │ { $size: '$tags' │
│ elements        │                               │ }                │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ One row per     │ unnest(tags)                  │ $unwind          │
│ element         │                               │                  │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ Append          │ array_append(tags, 'x') or    │ $push            │
│                 │ tags || 'x'                   │                  │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ Remove          │ array_remove(tags, 'x')       │ $pull            │
└─────────────────┴───────────────────────────────┴──────────────────┘
```

```sql
SELECT title FROM articles WHERE tags @> ARRAY['sql', 'performance'];
```

```text
       title
--------------------
 Indexing deep dive
(1 row)
```

```sql
SELECT title, unnest(tags) AS tag FROM articles WHERE id = 2;
```

```text
       title        |     tag
--------------------+-------------
 Indexing deep dive | postgres
 Indexing deep dive | performance
 Indexing deep dive | sql
(3 rows)
```

`@>` and `&&` can use a **GIN index** (chapter 8), so tag searches stay fast on large tables.

### Array or separate table?

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Use an array when          │ Use a child table when                │
╞════════════════════════════╪═══════════════════════════════════════╡
│ Values are simple          │ Each item has its own attributes      │
│ (strings, numbers)         │ (quantity, price, added_by)           │
├────────────────────────────┼───────────────────────────────────────┤
│ The list is small (tens of │ The list can grow large               │
│ items)                     │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ You read and write the     │ You update or query individual items  │
│ list as a whole            │ often                                 │
├────────────────────────────┼───────────────────────────────────────┤
│ Items do not reference     │ Items must be foreign keys (arrays    │
│ other tables               │ cannot have foreign keys)             │
├────────────────────────────┼───────────────────────────────────────┤
│ Example: tags, feature     │ Example: order items, comments, tag   │
│ flags, allowed IPs         │ table shared across entities          │
└────────────────────────────┴───────────────────────────────────────┘
```

Arrays are **not** a replacement for relationships. `product_ids bigint[]` on an order cannot be
protected by foreign keys and cannot hold a quantity: that is what an `order_items` table is for
(chapter 4).

---

## 3.16 JSON and JSONB (overview)

🟡 **Important** (full chapter: 10)

PostgreSQL has two JSON types. **Use `jsonb`.**

```sql
SELECT '{"b": 1, "a": 2, "a": 3}'::json  AS json_keeps_text,
       '{"b": 1, "a": 2, "a": 3}'::jsonb AS jsonb_normalizes;
```

```text
     json_keeps_text      | jsonb_normalizes
--------------------------+------------------
 {"b": 1, "a": 2, "a": 3} | {"a": 3, "b": 1}
(1 row)
```

```text
┌────────────────────────┬────────────────────┬──────────────────────┐
│                        │ json               │ jsonb                │
╞════════════════════════╪════════════════════╪══════════════════════╡
│ Stored as              │ The original text  │ A parsed binary      │
│                        │                    │ format               │
├────────────────────────┼────────────────────┼──────────────────────┤
│ Keeps key order,       │ Yes                │ No (last duplicate   │
│ whitespace and         │                    │ key wins, keys       │
│ duplicate keys         │                    │ reordered)           │
├────────────────────────┼────────────────────┼──────────────────────┤
│ Write speed            │ Slightly faster    │ Slightly slower      │
│                        │ (no parsing)       │                      │
├────────────────────────┼────────────────────┼──────────────────────┤
│ Read / query speed     │ Slower (re-parsed  │ Fast                 │
│                        │ every time)        │                      │
├────────────────────────┼────────────────────┼──────────────────────┤
│ Indexable (GIN),       │ No                 │ Yes                  │
│ containment operators  │                    │                      │
├────────────────────────┼────────────────────┼──────────────────────┤
│ Use for                │ Logging the exact  │ Everything else      │
│                        │ original payload   │                      │
└────────────────────────┴────────────────────┴──────────────────────┘
```

A quick taste:

```sql
CREATE TABLE user_settings (
    user_id  bigint PRIMARY KEY,
    prefs    jsonb NOT NULL DEFAULT '{}'
);

INSERT INTO user_settings VALUES
    (1, '{"theme": "dark", "language": "en", "notifications": {"email": true, "sms": false}}');

SELECT prefs->'notifications'               AS as_jsonb,
       prefs->>'theme'                      AS as_text,
       prefs->'notifications'->>'email'     AS email_on,
       prefs #>> '{notifications,sms}'      AS sms
FROM user_settings;
```

```text
           as_jsonb            | as_text | email_on |  sms
-------------------------------+---------+----------+-------
 {"sms": false, "email": true} | dark    | true     | false
(1 row)
```

`->` returns JSON, `->>` returns text. `@>` tests containment:
`WHERE prefs @> '{"theme": "dark"}'`. Invalid JSON is rejected on insert
(`invalid input syntax for type json`).

**The rule of thumb:** if you know a field exists, filter on it, join on it, or need a constraint on
it, make it a **real column**. Use `jsonb` for the genuinely variable part: user preferences,
third-party webhook payloads, per-category product attributes. Chapter 10 covers operators,
indexing and design trade-offs in depth.

---

## 3.17 Other useful types: bytea, inet, ranges

### bytea: binary data

🔵 **Optional**

```sql
SELECT '\xDEADBEEF'::bytea AS bytes, octet_length('\xDEADBEEF'::bytea) AS len;
```

```text
   bytes    | len
------------+-----
 \xdeadbeef |   4
(1 row)
```

`bytea` stores raw bytes; the `pg` driver returns a Node.js `Buffer`. It is fine for small binary
values (hashes, encryption nonces, small thumbnails). **Do not store user uploads in the
database**: put files in object storage (S3, GCS, R2) and store the key/URL and metadata (size,
mime type, checksum) in a table. Large binary values bloat backups and replication and waste
database memory.

### inet and cidr: IP addresses

🔵 **Optional**

```sql
SELECT '192.168.1.25'::inet                              AS ip,
       '192.168.1.25'::inet << '192.168.1.0/24'::cidr    AS in_subnet,
       family('2001:db8::1'::inet)                       AS ipv6_family;
```

```text
      ip      | in_subnet | ipv6_family
--------------+-----------+-------------
 192.168.1.25 | t         |           6
(1 row)
```

`inet` validates IPv4 and IPv6 (`'999.1.1.1'` is rejected) and supports subnet operators. Useful for
audit logs, rate limiting and IP allow-lists.

### Range types: time slots and bookings

🟡 **Important** — a PostgreSQL superpower for scheduling apps.

A **range** stores a start and an end as one value:

```text
┌────────────────┬──────────────────┬────────────────────────────────┐
│ Type           │ Range of         │ Example                        │
╞════════════════╪══════════════════╪════════════════════════════════╡
│ int4range,     │ integers         │ '[1,10)'                       │
│ int8range      │                  │                                │
├────────────────┼──────────────────┼────────────────────────────────┤
│ numrange       │ numeric          │ '[0,99.99]'                    │
├────────────────┼──────────────────┼────────────────────────────────┤
│ daterange      │ date             │ '[2026-12-01,2026-12-05)'      │
├────────────────┼──────────────────┼────────────────────────────────┤
│ tsrange,       │ timestamp,       │ '[2026-12-01 09:00+00,         │
│ tstzrange      │ timestamptz      │ 2026-12-01 10:00+00)'          │
└────────────────┴──────────────────┴────────────────────────────────┘
```

`[` means inclusive, `)` means exclusive. Use **half-open** ranges `[start, end)` for time, for the
same reason as chapter 2's date filters: 09:00-10:00 and 10:00-11:00 then touch but do not overlap.

```sql
SELECT '[2026-12-01, 2026-12-05)'::daterange @> '2026-12-04'::date AS contains,
       '[1,10)'::int4range && '[10,20)'::int4range                 AS overlaps,
       '[2026-12-01,2026-12-05]'::daterange                        AS canonical;
```

```text
 contains | overlaps |        canonical
----------+----------+-------------------------
 t        | f        | [2026-12-01,2026-12-06)
(1 row)
```

Discrete ranges (dates, integers) are normalized to `[start, end)` form.

**The killer feature: exclusion constraints.** "A room cannot be double-booked" is very hard to
enforce correctly in application code (two requests checking at the same time both see the slot as
free). PostgreSQL enforces it in one line:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;     -- lets the index combine = with &&

CREATE TABLE room_bookings (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id   integer   NOT NULL,
    during    tstzrange NOT NULL,
    EXCLUDE USING gist (room_id WITH =, during WITH &&)     -- same room AND overlapping time: forbidden
);

INSERT INTO room_bookings (room_id, during) VALUES
    (101, '[2026-12-01 09:00+00, 2026-12-01 10:00+00)'),
    (101, '[2026-12-01 10:00+00, 2026-12-01 11:00+00)'),     -- touches, does not overlap: OK
    (102, '[2026-12-01 09:30+00, 2026-12-01 10:30+00)');     -- different room: OK

INSERT INTO room_bookings (room_id, during) VALUES
    (101, '[2026-12-01 09:30+00, 2026-12-01 10:30+00)');     -- overlaps 09:00-10:00
```

```text
ERROR:  conflicting key value violates exclusion constraint "room_bookings_room_id_during_excl"
DETAIL:  Key (room_id, during)=(101, ["2026-12-01 09:30:00+00","2026-12-01 10:30:00+00")) conflicts with existing key (room_id, during)=(101, ["2026-12-01 09:00:00+00","2026-12-01 10:00:00+00")).
```

Querying "what is booked at 09:45?":

```sql
SELECT room_id, lower(during) AS starts, upper(during) AS ends
FROM room_bookings
WHERE during @> '2026-12-01 09:45+00'::timestamptz
ORDER BY room_id;
```

```text
 room_id |         starts         |          ends
---------+------------------------+------------------------
     101 | 2026-12-01 09:00:00+00 | 2026-12-01 10:00:00+00
     102 | 2026-12-01 09:30:00+00 | 2026-12-01 10:30:00+00
(2 rows)
```

Use ranges for bookings, shifts, rental periods, price validity periods and subscriptions. 🍃
MongoDB has no equivalent; you would need two fields plus application-level locking.

---

## 3.18 Custom types: domains

🟡 **Important**

A **domain** is an existing type plus constraints, with a name. Define a rule once, reuse it in
every table:

```sql
CREATE DOMAIN email_address AS text
    CHECK (VALUE ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

CREATE DOMAIN positive_money AS numeric(12,2)
    CHECK (VALUE > 0);

CREATE TABLE invoices (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    billing_email  email_address  NOT NULL,
    amount         positive_money NOT NULL
);

INSERT INTO invoices (billing_email, amount) VALUES ('billing@acme.com', 250);   -- OK
INSERT INTO invoices (billing_email, amount) VALUES ('not-an-email', 250);
INSERT INTO invoices (billing_email, amount) VALUES ('a@b.co', 0);
```

```text
ERROR:  value for domain email_address violates check constraint "email_address_check"
ERROR:  value for domain positive_money violates check constraint "positive_money_check"
```

`VALUE` refers to the value being checked. The email regex above is deliberately loose ("something
@ something . something"); real validation is done by sending a confirmation email.

```text
┌──────────────────────────────────────┬─────────────────────────────┐
│ Use a domain when                    │ Use a plain CHECK when      │
╞══════════════════════════════════════╪═════════════════════════════╡
│ The same rule applies to columns in  │ The rule involves several   │
│ many tables (email, money, slug,     │ columns (ends_at >          │
│ country code)                        │ starts_at)                  │
├──────────────────────────────────────┼─────────────────────────────┤
│ You want the rule to have a name     │ The rule is specific to one │
│ visible in \d output and errors      │ column of one table         │
└──────────────────────────────────────┴─────────────────────────────┘
```

Domains are one kind of **custom data type**. PostgreSQL also has **composite types**
(`CREATE TYPE address AS (street text, city text, zip text)`, a row-shaped value) and the enum and
range types you already saw. Composite types are mostly used as function return types (chapter 11);
for stored data, separate columns or `jsonb` are usually easier to work with from Node.js.

---

## 3.19 Generated columns

🟡 **Important**

A **generated column** is computed from other columns of the same row, automatically:

```sql
CREATE TABLE order_lines (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    unit_price  numeric(10,2) NOT NULL,
    quantity    integer       NOT NULL CHECK (quantity > 0),
    line_total  numeric(12,2) GENERATED ALWAYS AS (unit_price * quantity) STORED
);

INSERT INTO order_lines (unit_price, quantity) VALUES (24.50, 3) RETURNING *;
```

```text
 id | unit_price | quantity | line_total
----+------------+----------+------------
  1 |      24.50 |        3 |      73.50
(1 row)
```

```sql
UPDATE order_lines SET quantity = 5 RETURNING *;
```

```text
 id | unit_price | quantity | line_total
----+------------+----------+------------
  1 |      24.50 |        5 |     122.50
(1 row)
```

It is always consistent, because nobody can write it directly:

```text
ERROR:  cannot insert a non-DEFAULT value into column "line_total"
DETAIL:  Column "line_total" is a generated column.
```

```text
┌──────────┬────────────┬──────────┬────────┬───────────┬────────────┐
│ Kind     │ Keyword    │ Computed │ Stored │ Indexable │ Available  │
│          │            │          │ on     │           │            │
│          │            │          │ disk   │           │            │
╞══════════╪════════════╪══════════╪════════╪═══════════╪════════════╡
│ Stored   │ STORED     │ On       │ Yes    │ Yes       │ PostgreSQL │
│          │            │ INSERT / │        │           │ 12+        │
│          │            │ UPDATE   │        │           │            │
├──────────┼────────────┼──────────┼────────┼───────────┼────────────┤
│ Virtual  │ VIRTUAL    │ On read  │ No     │ No        │ PostgreSQL │
│          │ (default   │          │        │           │ 18+        │
│          │ in 18 if   │          │        │           │            │
│          │ you omit   │          │        │           │            │
│          │ the        │          │        │           │            │
│          │ keyword)   │          │        │           │            │
└──────────┴────────────┴──────────┴────────┴───────────┴────────────┘
```

Rules: the expression may only use columns of the **same row** and **immutable** functions (no
`now()`, no subqueries, no other tables). Good uses: totals, a normalized search key like
`lower(email)`, a `full_name` from first and last name, extracting a JSONB field into an indexable
column.

---

## 3.20 Type conversion and casting

🟢 **Essential**

### Explicit casts

```sql
SELECT '123'::integer + 1          AS a,
       123::text || '!'            AS b,
       CAST('2026-11-28' AS date)  AS c,
       '3.99'::numeric(10,2)       AS d,
       'true'::boolean             AS e;
```

```text
  a  |  b   |     c      |  d   | e
-----+------+------------+------+---
 124 | 123! | 2026-11-28 | 3.99 | t
(1 row)
```

Invalid input is an error (`'12abc'::integer` → `invalid input syntax for type integer: "12abc"`);
surrounding whitespace is tolerated (`'  42  '::integer` → 42).

### Implicit conversion: quoted literals adapt, columns do not

A **quoted literal** has no fixed type until it is used, so PostgreSQL converts it to whatever
it is compared with:

```sql
SELECT id FROM orders WHERE id = '2';    -- works: '2' becomes a bigint
```

But **a column of one type is never silently compared with a different type**:

```sql
CREATE TABLE legacy_products (id integer PRIMARY KEY, price text, created text);
INSERT INTO legacy_products VALUES (1, '19.99', '2026-01-15'), (2, '5', '2026-02-01');

SELECT * FROM legacy_products WHERE price > 6;
```

```text
ERROR:  operator does not exist: text > integer
LINE 1: SELECT * FROM legacy_products WHERE price > 6;
                                                  ^
HINT:  No operator matches the given name and argument types. You might need to add explicit type casts.
```

This strictness is a feature: MySQL and JavaScript would silently convert and give surprising
results. It is also why storing numbers as text is so painful. Look at how text sorts:

```sql
SELECT id, price FROM legacy_products ORDER BY price DESC;
```

```text
 id | price
----+-------
  2 | 5
  1 | 19.99
(2 rows)
```

Text compares character by character, so `'5'` > `'1...'`. Wrong for prices, dates in non-ISO
formats, version numbers and anything else numeric.

### Changing a column's type: ALTER COLUMN ... TYPE ... USING

```sql
ALTER TABLE legacy_products ALTER COLUMN price TYPE numeric(10,2);
```

```text
ERROR:  column "price" cannot be cast automatically to type numeric
HINT:  You might need to specify "USING price::numeric(10,2)".
```

`USING` gives the conversion expression for existing rows:

```sql
ALTER TABLE legacy_products
    ALTER COLUMN price   TYPE numeric(10,2) USING price::numeric(10,2),
    ALTER COLUMN created TYPE date          USING created::date;

SELECT id, price FROM legacy_products ORDER BY price DESC;
```

```text
 id | price
----+-------
  1 | 19.99
  2 |  5.00
(2 rows)
```

> 🏭 **In production:** most type changes **rewrite the whole table** while holding an
> `ACCESS EXCLUSIVE` lock, blocking all reads and writes. On a large table that can be minutes of
> downtime. The safe pattern is: add a new column, backfill it in batches, switch the application,
> drop the old column (chapter 14). Exceptions that are instant: increasing a `varchar(n)` limit,
> and `varchar(n)` → `text`.

### Result types of mixed expressions

```sql
SELECT pg_typeof(1 + 1.5)                                  AS int_plus_numeric,
       pg_typeof(1 + 1.5::float8)                          AS int_plus_float,
       pg_typeof(now() - '2026-01-01'::timestamptz)        AS ts_minus_ts,
       pg_typeof('2026-12-25'::date - current_date)        AS date_minus_date;
```

```text
 int_plus_numeric |  int_plus_float  | ts_minus_ts | date_minus_date
------------------+------------------+-------------+-----------------
 numeric          | double precision | interval    | integer
(1 row)
```

### Formatting and parsing functions

```text
┌──────────────────────┬──────────────────────────┬──────────────────┐
│ Function             │ Example                  │ Result           │
╞══════════════════════╪══════════════════════════╪══════════════════╡
│ to_char(number,      │ to_char(1234.5,          │ '1,234.50'       │
│ format)              │ 'FM9,999.00')            │                  │
├──────────────────────┼──────────────────────────┼──────────────────┤
│ to_number(text,      │ to_number('1,234.50',    │ 1234.50          │
│ format)              │ '9G999D99')              │                  │
├──────────────────────┼──────────────────────────┼──────────────────┤
│ to_char(timestamp,   │ to_char(now(),           │ '2026-11-28'     │
│ format)              │ 'YYYY-MM-DD')            │                  │
├──────────────────────┼──────────────────────────┼──────────────────┤
│ to_date(text,        │ to_date('28/11/2026',    │ 2026-11-28       │
│ format)              │ 'DD/MM/YYYY')            │                  │
├──────────────────────┼──────────────────────────┼──────────────────┤
│ to_timestamp(epoch   │ to_timestamp(1764322200) │ timestamptz      │
│ seconds)             │                          │                  │
├──────────────────────┼──────────────────────────┼──────────────────┤
│ extract(epoch from   │ extract(epoch from       │ Seconds since    │
│ ts)                  │ now())                   │ 1970 (multiply   │
│                      │                          │ by 1000 for JS)  │
└──────────────────────┴──────────────────────────┴──────────────────┘
```

Format for display in the front end when you can (`Intl.NumberFormat`, `Intl.DateTimeFormat`), so
it follows the user's locale. Use `to_char` for exports and reports.

---

## 3.21 Storage size of each type

🔵 **Optional** (useful when tables reach millions of rows)

`pg_column_size()` shows how many bytes a value takes:

```sql
SELECT pg_column_size(1::smallint) AS smallint, pg_column_size(1::integer) AS int,
       pg_column_size(1::bigint) AS bigint, pg_column_size(1.5::double precision) AS float8,
       pg_column_size(true) AS bool;
```

```text
 smallint | int | bigint | float8 | bool
----------+-----+--------+--------+------
        2 |   4 |      8 |      8 |    1
(1 row)
```

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Type                  │ Size on disk                               │
╞═══════════════════════╪════════════════════════════════════════════╡
│ boolean               │ 1 byte                                     │
├───────────────────────┼────────────────────────────────────────────┤
│ smallint / integer /  │ 2 / 4 / 8 bytes                            │
│ bigint                │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ real / double         │ 4 / 8 bytes                                │
│ precision             │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ numeric               │ Variable: roughly 2 bytes per 4 decimal    │
│                       │ digits, plus a small header                │
├───────────────────────┼────────────────────────────────────────────┤
│ date                  │ 4 bytes                                    │
├───────────────────────┼────────────────────────────────────────────┤
│ timestamp /           │ 8 bytes                                    │
│ timestamptz / time    │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ interval              │ 16 bytes                                   │
├───────────────────────┼────────────────────────────────────────────┤
│ uuid                  │ 16 bytes (the same UUID as text: 37+       │
│                       │ bytes)                                     │
├───────────────────────┼────────────────────────────────────────────┤
│ text / varchar        │ Length in bytes + 1 byte header (short     │
│                       │ values) or 4 bytes (long values)           │
├───────────────────────┼────────────────────────────────────────────┤
│ jsonb, arrays         │ Variable; large values are compressed and  │
│                       │ stored out of line (TOAST)                 │
└───────────────────────┴────────────────────────────────────────────┘
```

Two practical consequences:

- **Indexes multiply type sizes.** A `uuid` key is 16 bytes in the table, in its primary key index,
  in every foreign key column referencing it, and in each of their indexes.
- **Column order affects padding** a little (8-byte types are aligned to 8-byte boundaries). Putting
  `bigint`/`timestamptz` columns before `boolean`/`smallint` ones can save a few bytes per row. Only
  worth thinking about for tables with hundreds of millions of rows.

**Large values are handled automatically.** Text, JSONB and array values over about 2 KB are
compressed and moved to a side table (**TOAST**, "The Oversized-Attribute Storage Technique"), so a
large `description` column does not slow down queries that do not select it. A single value can be
up to 1 GB, but you should never get close.

---

## 3.22 How types arrive in TypeScript

🟢 **Essential** (configuration details in chapter 13)

The `pg` driver converts PostgreSQL values to JavaScript values. The defaults surprise most people
once:

```text
┌────────────────┬───────────────────────┬───────────────────────────┐
│ PostgreSQL     │ JavaScript value (pg  │ Why / what to do          │
│ type           │ defaults)             │                           │
╞════════════════╪═══════════════════════╪═══════════════════════════╡
│ smallint,      │ number                │ Safe                      │
│ integer        │                       │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ bigint (int8)  │ string, e.g.          │ JS number loses precision │
│                │ '9007199254740993'    │ above 2^53 - 1. Parse to  │
│                │                       │ BigInt or number if       │
│                │                       │ values stay small, or     │
│                │                       │ keep as string            │
├────────────────┼───────────────────────┼───────────────────────────┤
│ numeric        │ string, e.g.          │ Exactness: parse with a   │
│                │ '1999.99'             │ decimal library for math, │
│                │                       │ or keep as string for     │
│                │                       │ display                   │
├────────────────┼───────────────────────┼───────────────────────────┤
│ real, double   │ number                │                           │
│ precision      │                       │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ text, varchar, │ string                │                           │
│ char           │                       │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ boolean        │ boolean               │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ timestamptz,   │ Date                  │ timestamp (no zone) is    │
│ timestamp      │                       │ interpreted in the        │
│                │                       │ Node.js process time      │
│                │                       │ zone: another reason to   │
│                │                       │ avoid it                  │
├────────────────┼───────────────────────┼───────────────────────────┤
│ date           │ Date (local midnight) │ Often surprising; many    │
│                │                       │ teams configure pg to     │
│                │                       │ return the 'YYYY-MM-DD'   │
│                │                       │ string                    │
├────────────────┼───────────────────────┼───────────────────────────┤
│ interval       │ object, e.g. { hours: │ Or use extract(epoch from │
│                │ 1, minutes: 30 }      │ ...) in SQL               │
├────────────────┼───────────────────────┼───────────────────────────┤
│ uuid           │ string                │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ json, jsonb    │ Parsed object / array │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ text[],        │ Array                 │                           │
│ integer[]      │                       │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ bytea          │ Buffer                │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ enum           │ string                │                           │
├────────────────┼───────────────────────┼───────────────────────────┤
│ NULL           │ null                  │                           │
└────────────────┴───────────────────────┴───────────────────────────┘
```

The `bigint` row affects every `count(*)`, which returns `bigint`:

```ts
const { rows } = await pool.query('SELECT count(*) AS n FROM orders');
console.log(typeof rows[0].n);   // 'string'  -> '10', not 10
```

Common fixes: cast in SQL (`count(*)::int AS n`), or register a parser once at startup:

```ts
import { types } from 'pg';

// int8 (OID 20) -> number. Only safe if your values stay below Number.MAX_SAFE_INTEGER.
types.setTypeParser(20, (value) => Number.parseInt(value, 10));
```

ORMs have their own mappings: Prisma maps `bigint` to JavaScript `BigInt` and `numeric` to a
`Decimal` object (chapter 14).

---

## Common mistakes

```text
┌─────────────────────┬────────────────────────┬─────────────────────┐
│ Mistake             │ Consequence            │ Fix                 │
╞═════════════════════╪════════════════════════╪═════════════════════╡
│ Float types for     │ Rounding errors;       │ numeric(12,2) or    │
│ money               │ totals that do not     │ bigint cents        │
│                     │ match                  │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ The money type      │ Locale-dependent       │ numeric + a         │
│                     │ meaning; no currency   │ currency column     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Money without a     │ Amounts become         │ Always store        │
│ currency column     │ ambiguous              │ currency            │
│                     │ internationally        │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ integer primary     │ Inserts fail at        │ bigint identity     │
│ keys                │ 2,147,483,647          │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ serial instead of   │ Duplicate keys after   │ GENERATED ALWAYS AS │
│ identity            │ manual inserts/imports │ IDENTITY            │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ timestamp instead   │ Offsets silently       │ timestamptz         │
│ of timestamptz      │ dropped; wrong times   │                     │
│                     │ across zones           │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ BETWEEN or 23:59:59 │ Misses the last second │ Half-open ranges: < │
│ for "end of day"    │ / microseconds         │ next day            │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Ambiguous date      │ Day and month swapped  │ ISO 8601 or         │
│ strings             │                        │ to_date() with a    │
│ ('11/12/2026')      │                        │ format              │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ varchar(255)        │ Arbitrary limits; no   │ text; CHECK only    │
│ everywhere          │ speed benefit in       │ for real rules      │
│                     │ PostgreSQL             │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ char(n) for normal  │ Padding and comparison │ text                │
│ strings             │ surprises              │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Numbers or dates    │ Wrong sorting ('5' >   │ Proper types;       │
│ stored as text      │ '19.99'); no           │ migrate with USING  │
│                     │ arithmetic; type       │                     │
│                     │ errors                 │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ UUIDs stored as     │ 2.5x storage; invalid  │ uuid type           │
│ text                │ values accepted        │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Nullable booleans   │ Three states; NOT is_x │ boolean NOT NULL    │
│                     │ skips NULLs            │ DEFAULT ...         │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Case-sensitive      │ Duplicate accounts     │ Normalize to        │
│ unique emails       │ (Asha@ vs asha@)       │ lowercase, or       │
│                     │                        │ unique index on     │
│                     │                        │ lower(email)        │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Arrays of IDs       │ No foreign keys; no    │ A child / join      │
│ instead of a join   │ per-item data          │ table (ch 04, 05)   │
│ table               │                        │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Everything in a     │ No constraints, harder │ Real columns for    │
│ jsonb column        │ queries, weaker        │ known fields; jsonb │
│                     │ statistics             │ for the variable    │
│                     │                        │ part                │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Large files in      │ Bloated database,      │ Object storage + a  │
│ bytea               │ backups and            │ key column          │
│                     │ replication            │                     │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Doing money math    │ 0.1 + 0.2 errors in    │ SQL numeric,        │
│ with JS numbers     │ the API                │ decimal library, or │
│                     │                        │ integer cents       │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Treating pg's       │ '10' + 1 = '101' in    │ Cast in SQL or      │
│ bigint/numeric      │ JavaScript             │ configure parsers   │
│ strings as numbers  │                        │                     │
└─────────────────────┴────────────────────────┴─────────────────────┘
```

---

## Best practices

1. **Keys:** `bigint GENERATED ALWAYS AS IDENTITY`; add a `uuid` public ID when IDs appear in URLs.
2. **Money:** `numeric(12,2)` (or integer minor units) **plus** a currency column. Never `float` or `money`.
3. **Time:** `timestamptz` for moments, `date` for calendar days, `interval` for durations. Servers in
   UTC; store IANA zone names for users and venues.
4. **Text:** `text` by default; `CHECK` constraints for real rules; normalize emails to lowercase.
5. **Booleans:** `NOT NULL DEFAULT ...`; consider a `_at` timestamp instead.
6. **Fixed sets:** enum or `text + CHECK` for code-owned sets; a lookup table for admin-owned ones.
7. **Arrays** for small lists of simple values; **tables** for anything with attributes or relationships.
8. **jsonb** (never `json`) for truly variable data; promote fields to columns when you start filtering on them.
9. **Domains** for rules shared across tables; **generated columns** for derived values.
10. **Ranges + exclusion constraints** for anything that must not overlap.
11. **Plan type changes as migrations**: they can rewrite and lock tables.
12. **Know your driver's mappings** (`bigint` and `numeric` as strings) and decide once, at startup.

---

## Key takeaways

- Every column has one type, enforced on every write; choosing well prevents a whole class of bugs.
- Integers: `integer` for counts, `bigint` for keys. Overflow is an error that stops inserts.
- `numeric` is exact (money); `double precision` is approximate (measurements), like JavaScript numbers.
- `text` and `varchar(n)` perform identically; use length limits only when they are business rules.
- `timestamptz` stores an absolute moment and converts on display; `timestamp` throws offsets away.
  `AT TIME ZONE` converts between them; always use IANA zone names.
- `'1 day'` and `'24 hours'` differ across DST changes; month arithmetic clamps to month end.
- `uuid` takes 16 bytes; v7 is time-ordered (PostgreSQL 18 `uuidv7()`), v4 is random.
- Use identity columns, not `serial`.
- Enums sort in declaration order and cannot drop values; `text + CHECK` and lookup tables are alternatives.
- Arrays are 1-based and great for tags; they are not a substitute for relationships.
- Use `jsonb`, not `json`; real columns for known fields.
- Range types with exclusion constraints prevent double bookings at the database level.
- PostgreSQL never silently compares mismatched column types; changing a type needs `USING` and often rewrites the table.
- In Node.js, `bigint` and `numeric` arrive as **strings** by default.

---

## Practical exercise

You are building an **event-ticketing** app. Design the `events` table with the best type and
constraint for each requirement:

1. An internal ID for joins, and a **non-guessable public ID** for URLs.
2. A title, required, **at most 120 characters**, not just spaces.
3. A URL slug: unique, lowercase letters, digits and single hyphens only (`react-india-2026`).
4. A category: one of `conference`, `meetup`, `workshop`.
5. Start and end moments. The end must be after the start.
6. The venue's time zone (for showing local times), defaulting to UTC.
7. A ticket price, exact, never negative, default 0, with a 3-letter uppercase currency code (default `USD`).
8. A capacity: a positive whole number.
9. Whether the event is online (required, default false).
10. A list of tags.
11. Free-form metadata (sponsors, livestream flag, level...).
12. A creation timestamp.

Then insert these three events and write the queries below:

```text
React India 2026        conference  10 Dec 2026 09:00 - 11 Dec 2026 18:00  Asia/Kolkata
                        INR 2499, capacity 800, tags react + javascript,
                        metadata: sponsors ["Acme"], livestream true
Postgres Meetup Berlin  meetup      3 Dec 2026 18:30 - 21:00               Europe/Berlin
                        free (EUR), capacity 60, tags postgres + sql
Node.js Workshop        workshop    20 Jan 2027 10:00 - 16:00              America/New_York
                        USD 149, capacity 25, tags node + javascript,
                        metadata: level "intermediate"
```

- **Q1.** Each event's start in the **venue's local time**, and its duration.
- **Q2.** Events starting in the **30 days from 2026-11-28** (half-open range).
- **Q3.** Events tagged `javascript`.
- **Q4.** A display label: `'Free'` for price 0, otherwise like `INR 2,499.00`.
- **Q5.** Events with a livestream.
- **Q6.** Try three invalid inserts: end before start, slug `'Bad Slug'`, category `'hackathon'`.

<details>
<summary><strong>Show solution</strong></summary>

```sql
CREATE DATABASE ticketing;
\c ticketing

CREATE TYPE event_category AS ENUM ('conference', 'meetup', 'workshop');

CREATE TABLE events (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,                      -- 1
    public_id       uuid           NOT NULL UNIQUE DEFAULT gen_random_uuid(),             -- 1
    title           varchar(120)   NOT NULL CHECK (length(trim(title)) > 0),              -- 2
    slug            text           NOT NULL UNIQUE
                                   CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),             -- 3
    category        event_category NOT NULL,                                              -- 4
    starts_at       timestamptz    NOT NULL,                                              -- 5
    ends_at         timestamptz    NOT NULL,                                              -- 5
    venue_timezone  text           NOT NULL DEFAULT 'UTC',                                -- 6
    ticket_price    numeric(10,2)  NOT NULL DEFAULT 0 CHECK (ticket_price >= 0),          -- 7
    currency        char(3)        NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),-- 7
    capacity        integer        NOT NULL CHECK (capacity > 0),                         -- 8
    is_online       boolean        NOT NULL DEFAULT false,                                -- 9
    tags            text[]         NOT NULL DEFAULT '{}',                                 -- 10
    metadata        jsonb          NOT NULL DEFAULT '{}',                                 -- 11
    created_at      timestamptz    NOT NULL DEFAULT now(),                                -- 12
    CHECK (ends_at > starts_at)                                                           -- 5
);

INSERT INTO events (title, slug, category, starts_at, ends_at, venue_timezone,
                    ticket_price, currency, capacity, tags, metadata) VALUES
    ('React India 2026', 'react-india-2026', 'conference',
     '2026-12-10 09:00 Asia/Kolkata', '2026-12-11 18:00 Asia/Kolkata', 'Asia/Kolkata',
     2499.00, 'INR', 800, '{react,javascript}', '{"sponsors": ["Acme"], "livestream": true}'),
    ('Postgres Meetup Berlin', 'postgres-berlin-12', 'meetup',
     '2026-12-03 18:30 Europe/Berlin', '2026-12-03 21:00 Europe/Berlin', 'Europe/Berlin',
     0, 'EUR', 60, '{postgres,sql}', '{}'),
    ('Node.js Workshop', 'node-workshop-nyc', 'workshop',
     '2027-01-20 10:00 America/New_York', '2027-01-20 16:00 America/New_York', 'America/New_York',
     149.00, 'USD', 25, '{node,javascript}', '{"level": "intermediate"}');
```

Notice the input format `'2026-12-10 09:00 Asia/Kolkata'`: a timestamptz literal can name the zone
it is written in, so you can enter local times and PostgreSQL stores the correct moment.

**Q1.**

```sql
SELECT title,
       starts_at AT TIME ZONE venue_timezone AS local_start,
       ends_at - starts_at                   AS duration
FROM events
ORDER BY starts_at;
```

```text
         title          |     local_start     |    duration
------------------------+---------------------+----------------
 Postgres Meetup Berlin | 2026-12-03 18:30:00 | 02:30:00
 React India 2026       | 2026-12-10 09:00:00 | 1 day 09:00:00
 Node.js Workshop       | 2027-01-20 10:00:00 | 06:00:00
(3 rows)
```

`AT TIME ZONE` accepts a **column**, so each row is converted to its own venue's zone.

**Q2.**

```sql
SELECT title, starts_at
FROM events
WHERE starts_at >= '2026-11-28'
  AND starts_at <  timestamptz '2026-11-28' + interval '30 days'
ORDER BY starts_at;
```

```text
         title          |       starts_at
------------------------+------------------------
 Postgres Meetup Berlin | 2026-12-03 17:30:00+00
 React India 2026       | 2026-12-10 03:30:00+00
(2 rows)
```

Displayed in UTC (the session zone): 18:30 Berlin = 17:30 UTC; 09:00 Kolkata = 03:30 UTC.

**Q3.**

```sql
SELECT title FROM events WHERE 'javascript' = ANY(tags) ORDER BY title;
```

```text
      title
------------------
 Node.js Workshop
 React India 2026
(2 rows)
```

**Q4.**

```sql
SELECT title, ticket_price, currency,
       CASE
           WHEN ticket_price = 0 THEN 'Free'
           ELSE currency || ' ' || to_char(ticket_price, 'FM999,990.00')
       END AS price_label
FROM events
ORDER BY ticket_price;
```

```text
         title          | ticket_price | currency | price_label
------------------------+--------------+----------+--------------
 Postgres Meetup Berlin |         0.00 | EUR      | Free
 Node.js Workshop       |       149.00 | USD      | USD 149.00
 React India 2026       |      2499.00 | INR      | INR 2,499.00
(3 rows)
```

`FM` removes padding spaces; `0` before the decimal point guarantees `0.50` rather than `.50`.

**Q5.**

```sql
SELECT title FROM events WHERE metadata @> '{"livestream": true}';
```

```text
      title
------------------
 React India 2026
(1 row)
```

**Q6.**

```sql
INSERT INTO events (title, slug, category, starts_at, ends_at, capacity)
VALUES ('Bad', 'bad', 'meetup', '2026-12-01 10:00+00', '2026-12-01 09:00+00', 10);
-- ERROR:  new row for relation "events" violates check constraint "events_check"

INSERT INTO events (title, slug, category, starts_at, ends_at, capacity)
VALUES ('Bad', 'Bad Slug', 'meetup', '2026-12-01 10:00+00', '2026-12-01 11:00+00', 10);
-- ERROR:  new row for relation "events" violates check constraint "events_slug_check"

INSERT INTO events (title, slug, category, starts_at, ends_at, capacity)
VALUES ('Bad', 'hackathon', 'hackathon', '2026-12-01 10:00+00', '2026-12-01 11:00+00', 10);
-- ERROR:  invalid input value for enum event_category: "hackathon"
```

**Design notes:**

- `varchar(120)` is justified because 120 characters is a stated product rule. `slug` uses `text`
  because the regex CHECK is the real rule.
- The unnamed table-level CHECK got the generated name `events_check`. In real projects, name
  constraints so error messages are meaningful in logs and in your API's error mapping:
  `CONSTRAINT events_end_after_start CHECK (ends_at > starts_at)` (chapter 5).
- `venue_timezone` is not validated here. A bad name like `'Mars/Base'` would make `AT TIME ZONE`
  fail at query time. Validate it in the API against `Intl.supportedValuesOf('timeZone')`, or in the
  database against `pg_timezone_names` with a trigger (chapter 11).
- Tags as `text[]` are fine for display and filtering. If tags needed descriptions, owners or
  counts across entities, a `tags` table and an `event_tags` join table would be better (chapter 4).

</details>

---

## Related files

- Previous: [02-SQL-Essentials.md](02-SQL-Essentials.md)
- Next: [04-Database-Design.md](04-Database-Design.md)
- Constraints in depth (named constraints, CHECK, foreign keys): [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md)
- Indexes on expressions, arrays (GIN) and ranges (GiST): [08-Indexes.md](08-Indexes.md)
- Sequences and identity in depth: [09-Transactions.md](09-Transactions.md)
- JSONB in depth: [10-JSON-and-JSONB.md](10-JSON-and-JSONB.md)
- Driver type parsing: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)

**Sources**

- Data types overview — <https://www.postgresql.org/docs/17/datatype.html>
- Numeric types — <https://www.postgresql.org/docs/17/datatype-numeric.html>
- Monetary type (and its locale dependence) — <https://www.postgresql.org/docs/17/datatype-money.html>
- Character types — <https://www.postgresql.org/docs/17/datatype-character.html>
- Date/time types and time zones — <https://www.postgresql.org/docs/17/datatype-datetime.html>
- Date/time functions and AT TIME ZONE — <https://www.postgresql.org/docs/17/functions-datetime.html>
- UUID type and functions (uuidv7 in 18) — <https://www.postgresql.org/docs/18/functions-uuid.html>
- Enumerated types — <https://www.postgresql.org/docs/17/datatype-enum.html>
- Arrays — <https://www.postgresql.org/docs/17/arrays.html>
- JSON types — <https://www.postgresql.org/docs/17/datatype-json.html>
- Range types and exclusion constraints — <https://www.postgresql.org/docs/17/rangetypes.html>
- Domains — <https://www.postgresql.org/docs/17/sql-createdomain.html>
- Generated columns (VIRTUAL in 18) — <https://www.postgresql.org/docs/18/ddl-generated-columns.html>
- PostgreSQL wiki, "Don't Do This" — <https://wiki.postgresql.org/wiki/Don't_Do_This>
- node-postgres type parsing — <https://node-postgres.com/features/types>
