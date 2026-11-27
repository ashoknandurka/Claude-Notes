# Part 3 — Control Flow and Iteration

> **Prerequisites:** [Part 1 — Fundamentals](01-python-fundamentals.md). Basic familiarity with lists (`[1, 2, 3]`) and dictionaries (`{"a": 1}`) helps; they are covered fully in [Part 2](02-data-structures.md).
> **Python version:** examples work on Python 3.10+ unless labelled otherwise.

## Contents

- [3.1 if, elif, else](#31-if-elif-else)
- [3.2 for loops](#32-for-loops)
- [3.3 while loops](#33-while-loops)
- [3.4 range()](#34-range)
- [3.5 break and continue (and loop else)](#35-break-and-continue-and-loop-else)
- [3.6 pass](#36-pass)
- [3.7 enumerate()](#37-enumerate)
- [3.8 zip()](#38-zip)
- [3.9 Comprehensions](#39-comprehensions)
- [3.10 Conditional expressions](#310-conditional-expressions)
- [3.11 Iterables and iterators](#311-iterables-and-iterators)
- [3.12 Generators](#312-generators)
- [3.13 yield](#313-yield)
- [3.14 match / case (3.10+)](#314-match--case-310)
- [Chapter review](#chapter-review)

### Key terms used in this Part

```text
┌─────────────────┬──────────────────────────────────────────────────────┐
│ Term            │ Meaning                                              │
├─────────────────┼──────────────────────────────────────────────────────┤
│ Control flow    │ The order in which statements run; changed by        │
│                 │ conditions and loops.                                │
├─────────────────┼──────────────────────────────────────────────────────┤
│ Block           │ A group of statements indented under a line ending   │
│                 │ in :.                                                │
├─────────────────┼──────────────────────────────────────────────────────┤
│ Iterable        │ Any object you can loop over with for (list, str,    │
│                 │ dict, file, range…).                                 │
├─────────────────┼──────────────────────────────────────────────────────┤
│ Iterator        │ An object that produces values one at a time with    │
│                 │ next(), and remembers its position.                  │
├─────────────────┼──────────────────────────────────────────────────────┤
│ Lazy evaluation │ Producing values only when they are requested,       │
│                 │ instead of all at once.                              │
├─────────────────┼──────────────────────────────────────────────────────┤
│ Generator       │ A function (or expression) that produces a lazy      │
│                 │ iterator using yield.                                │
├─────────────────┼──────────────────────────────────────────────────────┤
│ Comprehension   │ A compact expression that builds a list/dict/set     │
│                 │ from an iterable.                                    │
└─────────────────┴──────────────────────────────────────────────────────┘
```

---

## 3.1 if, elif, else

### What it is
`if` runs a block only when a condition is truthy. `elif` ("else if") checks another condition when the previous ones were falsy. `else` runs when none matched.

### Why it exists
Programs must make decisions: validate input, choose a code path, handle edge cases.

### Syntax

```python
if condition:
    ...            # runs when condition is truthy
elif other_condition:
    ...            # runs when the first is falsy and this is truthy
else:
    ...            # runs when nothing above matched
```

Rules:
- The line ends with a **colon `:`**.
- The block is defined by **indentation** (4 spaces). No braces, no parentheses needed around the condition.
- You can have any number of `elif`s; `elif` and `else` are optional.

### Simple example

```python
temperature = 28

if temperature > 30:
    print("Hot")
elif temperature > 20:
    print("Warm")
else:
    print("Cold")
```

```text
Warm
```

Line by line:
1. `temperature > 30` is `False`, so the first block is skipped.
2. `temperature > 20` is `True`, so `"Warm"` prints.
3. Once one branch runs, the remaining branches are **not checked**.

### Practical example: HTTP status categoriser

```python
def describe_status(code: int) -> str:
    if not 100 <= code <= 599:
        return "invalid status code"
    if code < 200:
        return "informational"
    elif code < 300:
        return "success"
    elif code < 400:
        return "redirect"
    elif code < 500:
        return "client error"
    else:
        return "server error"


for code in (200, 404, 503, 42):
    print(code, "->", describe_status(code))
```

```text
200 -> success
404 -> client error
503 -> server error
42 -> invalid status code
```

The first `if` is a **guard clause**: it handles the bad case early and returns, which avoids deep nesting.

### Conditions use truthiness
Any value can be a condition (see [Part 1, truthiness](01-python-fundamentals.md#bool--booleans)).

```python
username = ""
cart: list[str] = []

if not username:
    print("Please log in")
if cart:
    print("Checkout")
else:
    print("Cart is empty")
```

```text
Please log in
Cart is empty
```

### Combining conditions

```python
age = 25
has_ticket = True

if age >= 18 and has_ticket:
    print("Entry allowed")

if 18 <= age < 65:                  # chained comparison
    print("Working age")

role = "editor"
if role in ("admin", "editor"):     # membership instead of several `or`s
    print("Can edit")
```

```text
Entry allowed
Working age
Can edit
```

### Common mistakes

```python
# ⚠️ Missing colon → SyntaxError
# if x > 5
#     print(x)

# ⚠️ `else if` is not Python — use `elif`

# ⚠️ Wrong: compares role to "admin", then checks whether "editor" is truthy (always True)
role = "viewer"
if role == "admin" or "editor":
    print("This always prints!")

# ✅ Correct
if role == "admin" or role == "editor":
    print("Never printed for viewer")
if role in ("admin", "editor"):
    print("Never printed for viewer")
```

```text
This always prints!
```

⚠️ Assignment `=` is not allowed in an `if` condition (`if x = 5:` is a `SyntaxError`). This protects you from the classic JS bug `if (x = 5)`. If you really want to assign inside a condition, use the walrus operator `:=`.

### 🟨 JS/TS comparison

```text
┌────────────────────┬────────────────────────────────────┐
│ JavaScript         │ Python                             │
├────────────────────┼────────────────────────────────────┤
│ if (x > 5) { ... } │ if x > 5: + indented block         │
├────────────────────┼────────────────────────────────────┤
│ else if            │ elif                               │
├────────────────────┼────────────────────────────────────┤
│ &&, ||, !          │ and, or, not                       │
├────────────────────┼────────────────────────────────────┤
│ switch             │ match / case (see 3.14) or if/elif │
├────────────────────┼────────────────────────────────────┤
│ cond ? a : b       │ a if cond else b (see 3.10)        │
└────────────────────┴────────────────────────────────────┘
```

### Best practices
- ✅ Use guard clauses and early returns to keep nesting shallow.
- ✅ Use `in` for "one of several values".
- ✅ Rely on truthiness for emptiness checks (`if items:`), but use `is None` when `None` specifically matters.
- ✅ For long `if/elif` chains that map a value to a result, consider a dictionary lookup (shown in 3.14).

---

## 3.2 for loops

### What it is
Python's `for` loop **iterates over the items of an iterable**, one at a time. It is a "for-each" loop — equivalent to JavaScript's `for...of`. There is **no C-style `for (let i = 0; i < n; i++)`** loop.

### Why it exists
Most loops in real code walk through a collection. Iterating directly over items is shorter and avoids off-by-one index bugs.

### Syntax

```python
for item in iterable:
    ...   # use item
```

### Simple examples

```python
fruits = ["apple", "banana", "cherry"]
for fruit in fruits:
    print(fruit)

for char in "abc":            # strings are iterable
    print(char, end=" ")
print()
```

```text
apple
banana
cherry
a b c
```

### Looping over dictionaries
Iterating a dict gives its **keys**. Use `.items()` for key–value pairs and `.values()` for values. Dicts keep **insertion order** (guaranteed since 3.7).

```python
prices = {"apple": 1.2, "banana": 0.5, "cherry": 3.0}

for name in prices:
    print(name)

for name, price in prices.items():     # tuple unpacking in the loop
    print(f"{name}: ${price:.2f}")
```

```text
apple
banana
cherry
apple: $1.20
banana: $0.50
cherry: $3.00
```

### Unpacking in the loop target

```python
points = [(0, 0), (3, 4), (6, 8)]
for x, y in points:
    print(f"x={x}, y={y}")
```

```text
x=0, y=0
x=3, y=4
x=6, y=8
```

### How it works internally
`for x in obj:` does roughly this:

```python
iterator = iter(obj)              # ask the object for an iterator
while True:
    try:
        x = next(iterator)        # get the next value
    except StopIteration:         # no more values → stop
        break
    ...                           # loop body
```

This is why `for` works on *anything* iterable — lists, strings, files, database cursors, generators. See 3.11.

### Practical example: total of an order

```python
order = [
    {"item": "keyboard", "qty": 1, "price": 49.99},
    {"item": "mouse", "qty": 2, "price": 19.50},
    {"item": "cable", "qty": 3, "price": 5.00},
]

total = 0.0
for line in order:
    line_total = line["qty"] * line["price"]
    print(f"{line['item']:<10} {line['qty']} x {line['price']:>6.2f} = {line_total:>7.2f}")
    total += line_total

print(f"{'TOTAL':<10} {total:>20.2f}")
```

```text
keyboard   1 x  49.99 =   49.99
mouse      2 x  19.50 =   39.00
cable      3 x   5.00 =   15.00
TOTAL                    103.99
```

### The loop variable stays after the loop

```python
for n in [1, 2, 3]:
    pass
print(n)   # 3 — unlike JS `let`, Python loop variables are not block-scoped
```

```text
3
```

Python has **no block scope**: variables created in `if`/`for`/`while` blocks remain visible in the enclosing function or module.

### Common mistakes

```python
# ⚠️ Modifying a list while iterating over it skips items
nums = [1, 2, 2, 3]
for n in nums:
    if n == 2:
        nums.remove(n)
print(nums)          # [1, 2, 3] — one 2 survived!

# ✅ Build a new list instead (or iterate over a copy: `for n in nums[:]`)
nums = [1, 2, 2, 3]
nums = [n for n in nums if n != 2]
print(nums)          # [1, 3]
```

```text
[1, 2, 3]
[1, 3]
```

- ⚠️ Writing `for i in range(len(items)):` just to do `items[i]` — iterate directly, or use `enumerate()` (3.7).
- ⚠️ Using `for...in` thinking it gives indexes (as in JS `for...in`). Python `for x in list` gives **values**.

### 🟨 JS/TS comparison

```text
┌──────────────────────────────────────────┬─────────────────────────────┐
│ JavaScript                               │ Python                      │
├──────────────────────────────────────────┼─────────────────────────────┤
│ for (const x of arr)                     │ for x in arr:               │
├──────────────────────────────────────────┼─────────────────────────────┤
│ for (const key in obj)                   │ for key in d:               │
├──────────────────────────────────────────┼─────────────────────────────┤
│ for (const [k, v] of                     │ for k, v in d.items():      │
│ Object.entries(obj))                     │                             │
├──────────────────────────────────────────┼─────────────────────────────┤
│ for (let i = 0; i < n; i++)              │ for i in range(n):          │
├──────────────────────────────────────────┼─────────────────────────────┤
│ arr.forEach((x, i) => ...)               │ for i, x in enumerate(arr): │
└──────────────────────────────────────────┴─────────────────────────────┘
```

---

## 3.3 while loops

### What it is
`while` repeats a block **as long as a condition is truthy**. Use it when you don't know in advance how many iterations you need.

### Syntax

```python
while condition:
    ...
```

### Simple example

```python
count = 3
while count > 0:
    print(f"T-minus {count}")
    count -= 1
print("Lift off!")
```

```text
T-minus 3
T-minus 2
T-minus 1
Lift off!
```

### Practical example: retry with backoff

```python
import random
import time


def unreliable_call() -> bool:
    """Simulates a network call that fails sometimes."""
    return random.random() > 0.6


random.seed(1)               # make the demo repeatable
attempt = 0
max_attempts = 5
delay = 0.1

while attempt < max_attempts:
    attempt += 1
    if unreliable_call():
        print(f"Succeeded on attempt {attempt}")
        break
    print(f"Attempt {attempt} failed, retrying in {delay:.1f}s")
    time.sleep(delay)
    delay *= 2               # exponential backoff
else:
    print("All attempts failed")
```

```text
Attempt 1 failed, retrying in 0.1s
Succeeded on attempt 2
```

The `else` on a loop runs only if the loop ended **without `break`** — explained in 3.5.

### Infinite loops with `while True`
Common for servers, menus and input loops. Always provide a `break`.

```python
# Interactive example (requires typing input):
while True:
    command = input("Command (q to quit): ").strip().lower()
    if command == "q":
        break
    print(f"You typed: {command}")
```

### "do-while" in Python
Python has no `do { } while ()`. Use `while True` with a `break` at the end:

```python
n = 10
while True:
    print("Runs at least once, n =", n)
    n += 1
    if n > 5:
        break
```

```text
Runs at least once, n = 10
```

### When to use `for` vs `while`

```text
┌──────────────────────────────────────────────────┬────────────────────┐
│ Situation                                        │ Use                │
├──────────────────────────────────────────────────┼────────────────────┤
│ Walking through a collection or range            │ for                │
├──────────────────────────────────────────────────┼────────────────────┤
│ Repeat until a condition changes (unknown count) │ while              │
├──────────────────────────────────────────────────┼────────────────────┤
│ Polling, retries, event loops, menus             │ while / while True │
└──────────────────────────────────────────────────┴────────────────────┘
```

### Common mistakes
- ⚠️ Forgetting to update the loop variable → infinite loop. Stop a running program with **Ctrl+C** (raises `KeyboardInterrupt`).
- ⚠️ Using `while i < len(items):` with manual `i += 1` when a `for` loop would do.

---

## 3.4 range()

### What it is
`range` produces a sequence of integers. It is **lazy**: it doesn't build a list in memory; it computes values on demand. `range(1_000_000_000)` uses almost no memory.

### Syntax

```python
range(stop)               # 0, 1, ..., stop-1
range(start, stop)        # start, ..., stop-1
range(start, stop, step)  # step may be negative
```

`stop` is always **excluded** (half-open interval `[start, stop)`).

### Examples

```python
print(list(range(5)))          # [0, 1, 2, 3, 4]
print(list(range(2, 6)))       # [2, 3, 4, 5]
print(list(range(0, 10, 3)))   # [0, 3, 6, 9]
print(list(range(5, 0, -1)))   # [5, 4, 3, 2, 1]
print(list(range(5, 0)))       # [] — positive step can't go down

r = range(0, 100, 10)
print(len(r), r[2], 50 in r)   # range supports len, indexing, `in`
print(r)
```

```text
[0, 1, 2, 3, 4]
[2, 3, 4, 5]
[0, 3, 6, 9]
[5, 4, 3, 2, 1]
[]
10 20 True
range(0, 100, 10)
```

`list(...)` is used only to *display* the values. In a `for` loop, use the range directly.

### Practical example: multiplication table

```python
for i in range(1, 4):
    row = ""
    for j in range(1, 6):
        row += f"{i * j:4}"
    print(row)
```

```text
   1   2   3   4   5
   2   4   6   8  10
   3   6   9  12  15
```

### Repeat something N times

```python
for _ in range(3):        # `_` = "I don't need this variable"
    print("Hello")
```

```text
Hello
Hello
Hello
```

### Common mistakes
- ⚠️ Off-by-one: `range(1, 10)` stops at **9**. For 1..10 use `range(1, 11)`.
- ⚠️ `range` only accepts integers: `range(0, 1, 0.1)` → `TypeError`. For float steps, compute: `[i / 10 for i in range(10)]`.
- ⚠️ `range(len(x))` for iterating values — prefer direct iteration or `enumerate`.

### Performance note
`x in range(...)` is computed mathematically — O(1) — not by scanning.

---

## 3.5 break and continue (and loop else)

### What they are
- `break` — exit the innermost loop immediately.
- `continue` — skip the rest of the current iteration and go to the next one.
- Loop `else` — a block after `for`/`while` that runs **only if the loop finished without `break`**.

### break

```python
numbers = [4, 7, 12, 3, 18]
for n in numbers:
    if n > 10:
        print("First number > 10:", n)
        break
```

```text
First number > 10: 12
```

### continue

```python
for n in range(1, 8):
    if n % 2 == 0:
        continue          # skip even numbers
    print(n, end=" ")
print()
```

```text
1 3 5 7
```

### Loop else — the "search" pattern
Think of the `else` as **"no break"**.

```python
def find_user(users: list[str], target: str) -> None:
    for user in users:
        if user == target:
            print(f"Found {target}")
            break
    else:
        print(f"{target} not found")


find_user(["ana", "bo", "cy"], "bo")
find_user(["ana", "bo", "cy"], "zed")
```

```text
Found bo
zed not found
```

Without loop `else`, you would need a "found" flag variable. JavaScript has no equivalent.

⚠️ The loop `else` is unfamiliar to many developers. Use it for search loops, and add a short `# no break` comment if your team isn't used to it.

### Breaking out of nested loops
`break` only exits the **innermost** loop. Common solutions: put the loops in a function and `return`, or use a flag.

```python
def find_pair(nums: list[int], target: int) -> tuple[int, int] | None:
    for i in range(len(nums)):
        for j in range(i + 1, len(nums)):
            if nums[i] + nums[j] == target:
                return nums[i], nums[j]     # exits both loops
    return None


print(find_pair([2, 7, 11, 15], 18))
print(find_pair([1, 2], 10))
```

```text
(7, 11)
None
```

🟨 JS has labelled breaks (`outer: for ... break outer;`). Python has no labels — use a function with `return`.

---

## 3.6 pass

### What it is
`pass` is a statement that **does nothing**. Python requires every block to contain at least one statement; `pass` is a placeholder.

### Why it exists
In JS you can write an empty block `{}`. In Python, an empty indented block is a `SyntaxError`, so you need something there.

```python
def send_email(to: str) -> None:
    pass            # TODO: implement later


class PaymentError(Exception):
    pass            # a custom exception needs no body


for _ in range(3):
    pass            # loop that does nothing
```

### Alternatives
- `...` (the **Ellipsis** literal) also works as a placeholder and is common in type stubs and abstract methods:

```python
def not_ready_yet() -> None:
    ...
```

- A docstring alone is a valid body too:

```python
class Config:
    """Settings container — fields added later."""
```

⚠️ Don't use `pass` to silence errors: `except Exception: pass` hides bugs (Part 6).

---

## 3.7 enumerate()

### What it is
`enumerate(iterable, start=0)` yields pairs of `(index, item)`. It replaces manual counters and `range(len(...))`.

### Syntax and example

```python
tasks = ["write code", "test", "deploy"]

for index, task in enumerate(tasks):
    print(index, task)

for number, task in enumerate(tasks, start=1):
    print(f"{number}. {task}")

print(list(enumerate("ab")))
```

```text
0 write code
1 test
2 deploy
1. write code
2. test
3. deploy
[(0, 'a'), (1, 'b')]
```

### Practical example: report line numbers of errors in a log

```python
log_lines = [
    "INFO server started",
    "ERROR db connection failed",
    "INFO request handled",
    "ERROR timeout",
]

for line_no, line in enumerate(log_lines, start=1):
    if line.startswith("ERROR"):
        print(f"line {line_no}: {line}")
```

```text
line 2: ERROR db connection failed
line 4: ERROR timeout
```

### Compare

```python
# ⚠️ Not idiomatic
for i in range(len(tasks)):
    print(i, tasks[i])

# ⚠️ Manual counter
i = 0
for task in tasks:
    print(i, task)
    i += 1

# ✅ Idiomatic
for i, task in enumerate(tasks):
    print(i, task)
```

🟨 JS: `arr.forEach((item, i) => ...)` or `for (const [i, item] of arr.entries())`. Note Python's order is `(index, item)`; JS `forEach` is `(item, index)`.

---

## 3.8 zip()

### What it is
`zip(*iterables)` walks several iterables **in parallel**, yielding tuples of their corresponding items. Like a zipper joining two sides.

### Examples

```python
names = ["Ana", "Bo", "Cy"]
scores = [91, 78, 85]

for name, score in zip(names, scores):
    print(f"{name}: {score}")

print(list(zip(names, scores)))
print(dict(zip(names, scores)))     # build a dict from two lists
```

```text
Ana: 91
Bo: 78
Cy: 85
[('Ana', 91), ('Bo', 78), ('Cy', 85)]
{'Ana': 91, 'Bo': 78, 'Cy': 85}
```

### Uneven lengths
By default `zip` **stops at the shortest** iterable, silently dropping extras.

```python
print(list(zip([1, 2, 3], ["a", "b"])))
```

```text
[(1, 'a'), (2, 'b')]
```

Options:

```python
from itertools import zip_longest

print(list(zip_longest([1, 2, 3], ["a", "b"], fillvalue="-")))

try:
    list(zip([1, 2, 3], ["a", "b"], strict=True))   # 3.10+
except ValueError as e:
    print("Error:", e)
```

```text
[(1, 'a'), (2, 'b'), (3, '-')]
Error: zip() argument 2 is shorter than argument 1
```

✅ Use `strict=True` when the lists **must** be the same length — it turns silent data loss into a clear error.

### "Unzip" with `*`

```python
pairs = [("x", 1), ("y", 2), ("z", 3)]
letters, numbers = zip(*pairs)
print(letters, numbers)
```

```text
('x', 'y', 'z') (1, 2, 3)
```

`*pairs` unpacks the list into separate arguments: `zip(("x", 1), ("y", 2), ("z", 3))`.

### Practical example: CSV-like rows to dicts

```python
headers = ["id", "name", "email"]
rows = [
    [1, "Ana", "ana@example.com"],
    [2, "Bo", "bo@example.com"],
]

records = [dict(zip(headers, row, strict=True)) for row in rows]
print(records)
```

```text
[{'id': 1, 'name': 'Ana', 'email': 'ana@example.com'}, {'id': 2, 'name': 'Bo', 'email': 'bo@example.com'}]
```

### Iterate pairs of neighbours (3.10+)

```python
from itertools import pairwise

for a, b in pairwise([10, 13, 19, 20]):
    print(f"{a} -> {b}: +{b - a}")
```

```text
10 -> 13: +3
13 -> 19: +6
19 -> 20: +1
```

🟨 JS has no built-in `zip`; you'd write `a.map((x, i) => [x, b[i]])` or use lodash `_.zip`.

---

## 3.9 Comprehensions

### What they are
A **comprehension** builds a new list, dict or set from an iterable in a single expression, optionally filtering items. It replaces the "create empty list → loop → append" pattern.

🟨 Roughly equivalent to JS `arr.filter(...).map(...)`, in one readable expression.

### List comprehension

```python
[expression for item in iterable]
[expression for item in iterable if condition]
```

```python
nums = [1, 2, 3, 4, 5, 6]

squares = [n * n for n in nums]
evens = [n for n in nums if n % 2 == 0]
even_squares = [n * n for n in nums if n % 2 == 0]

print(squares)
print(evens)
print(even_squares)
```

```text
[1, 4, 9, 16, 25, 36]
[2, 4, 6]
[4, 16, 36]
```

Equivalent loop (what the comprehension replaces):

```python
even_squares = []
for n in nums:
    if n % 2 == 0:
        even_squares.append(n * n)
```

Read a comprehension as: **"`n * n`, for each `n` in `nums`, if `n` is even."**

### Transform with if/else (conditional expression in the output)
Filtering `if` goes **at the end**; choosing between two values uses `a if cond else b` **at the start**.

```python
nums = [1, 2, 3, 4]
labels = ["even" if n % 2 == 0 else "odd" for n in nums]
print(labels)
```

```text
['odd', 'even', 'odd', 'even']
```

### Dictionary comprehension

```python
{key_expr: value_expr for item in iterable if condition}
```

```python
words = ["apple", "kiwi", "banana"]
lengths = {w: len(w) for w in words}
print(lengths)

prices = {"apple": 1.2, "kiwi": 0.4, "banana": 0.5}
cheap = {name: p for name, p in prices.items() if p < 1}
print(cheap)

inverted = {v: k for k, v in {"a": 1, "b": 2}.items()}
print(inverted)
```

```text
{'apple': 5, 'kiwi': 4, 'banana': 6}
{'kiwi': 0.4, 'banana': 0.5}
{1: 'a', 2: 'b'}
```

### Set comprehension

```python
emails = ["A@x.com", "b@x.com", "a@X.com"]
unique = {e.lower() for e in emails}
print(sorted(unique))
```

```text
['a@x.com', 'b@x.com']
```

(`sorted` is used because sets have no guaranteed order.)

### Nested comprehensions
Loops are written **in the same order as nested `for` statements**.

```python
matrix = [[1, 2, 3], [4, 5, 6]]
flat = [x for row in matrix for x in row]
print(flat)

transposed = [[row[i] for row in matrix] for i in range(3)]
print(transposed)
```

```text
[1, 2, 3, 4, 5, 6]
[[1, 4], [2, 5], [3, 6]]
```

### Generator expression (lazy comprehension)
Use parentheses instead of brackets to get a **generator** (see 3.12) — values are produced one at a time, with no list built in memory.

```python
total = sum(n * n for n in range(1_000_000))   # no 1M-element list created
print(total)

has_admin = any(u["role"] == "admin" for u in [{"role": "user"}, {"role": "admin"}])
print(has_admin)
```

```text
333332833333500000
True
```

When a generator expression is the only argument of a function, the extra parentheses can be dropped (as above).

### Practical example: cleaning API data

```python
raw_users = [
    {"name": " Ana ", "email": "ANA@EXAMPLE.COM", "active": True},
    {"name": "Bo", "email": "bo@example.com", "active": False},
    {"name": "Cy  ", "email": "Cy@Example.com", "active": True},
]

active_emails = [u["email"].lower() for u in raw_users if u["active"]]
names_by_email = {u["email"].lower(): u["name"].strip() for u in raw_users}

print(active_emails)
print(names_by_email)
```

```text
['ana@example.com', 'cy@example.com']
{'ana@example.com': 'Ana', 'bo@example.com': 'Bo', 'cy@example.com': 'Cy'}
```

### When NOT to use comprehensions
- ⚠️ When the logic needs multiple statements, `try/except`, or more than ~2 conditions — use a normal loop.
- ⚠️ For side effects only: `[print(x) for x in items]` builds a useless list. Use a `for` loop.
- ⚠️ Deeply nested comprehensions (3+ levels) are hard to read.

✅ Comprehension variables do **not** leak: after `[x for x in range(3)]`, `x` is not defined outside (unlike a `for` loop).

### Comparison

```text
┌───────────────────┬──────────────────────────────┬─────────────────────┐
│ Goal              │ JavaScript                   │ Python              │
├───────────────────┼──────────────────────────────┼─────────────────────┤
│ Map               │ arr.map(x => x * 2)          │ [x * 2 for x in     │
│                   │                              │ arr]                │
├───────────────────┼──────────────────────────────┼─────────────────────┤
│ Filter            │ arr.filter(x => x > 0)       │ [x for x in arr if  │
│                   │                              │ x > 0]              │
├───────────────────┼──────────────────────────────┼─────────────────────┤
│ Filter + map      │ arr.filter(f).map(g)         │ [g(x) for x in arr  │
│                   │                              │ if f(x)]            │
├───────────────────┼──────────────────────────────┼─────────────────────┤
│ Object from array │ Object.fromEntries(arr.map(x │ {x["id"]: x for x   │
│                   │ => [x.id, x]))               │ in arr}             │
├───────────────────┼──────────────────────────────┼─────────────────────┤
│ Some / every      │ arr.some(f), arr.every(f)    │ any(f(x) for x in   │
│                   │                              │ arr), all(...)      │
├───────────────────┼──────────────────────────────┼─────────────────────┤
│ Sum               │ arr.reduce((a, b) => a + b,  │ sum(arr)            │
│                   │ 0)                           │                     │
└───────────────────┴──────────────────────────────┴─────────────────────┘
```

---

## 3.10 Conditional expressions

### What it is
A **conditional expression** (often called the "ternary operator") picks one of two values in a single expression.

### Syntax

```python
value_if_true if condition else value_if_false
```

🟨 JS: `condition ? a : b`. Python puts the **condition in the middle**.

### Examples

```python
age = 20
status = "adult" if age >= 18 else "minor"
print(status)

items = 1
print(f"{items} item{'s' if items != 1 else ''}")

def safe_divide(a: float, b: float) -> float | None:
    return a / b if b != 0 else None

print(safe_divide(10, 4), safe_divide(1, 0))
```

```text
adult
1 item
2.5 None
```

### Default values

```python
timeout = None
effective = timeout if timeout is not None else 30
print(effective)

name = ""
display = name or "Anonymous"    # shorter, but replaces ANY falsy value
print(display)
```

```text
30
Anonymous
```

### Common mistakes
- ⚠️ Nesting conditional expressions (`a if x else b if y else c`) quickly becomes unreadable; use `if/elif`.
- ⚠️ The `else` part is **mandatory** — `x if cond` alone is a `SyntaxError` (outside a comprehension filter).

---

## 3.11 Iterables and iterators

This section explains *how* `for` loops work. It is foundational for generators, files, database cursors and async iteration.

### Definitions

```text
┌──────────┬──────────────────────────────┬──────────────────────────────┐
│ Concept  │ Definition                   │ How to recognise it          │
├──────────┼──────────────────────────────┼──────────────────────────────┤
│ Iterable │ An object that can give you  │ Has __iter__(); works with   │
│          │ an iterator.                 │ for, list(), in              │
├──────────┼──────────────────────────────┼──────────────────────────────┤
│ Iterator │ An object that returns the   │ Has __next__() and           │
│          │ next value on each next()    │ __iter__() (returns itself)  │
│          │ call and raises              │                              │
│          │ StopIteration when done.     │                              │
└──────────┴──────────────────────────────┴──────────────────────────────┘
```

All iterators are iterables, but not all iterables are iterators. A list is iterable; `iter(list)` returns an iterator over it.

`__iter__` and `__next__` are **dunder methods** ("double underscore") — special methods Python calls for you (Part 5).

### Using `iter()` and `next()` manually

```python
colors = ["red", "green"]
it = iter(colors)            # get an iterator from the iterable

print(next(it))
print(next(it))
print(next(it, "no more"))   # default value instead of an exception

try:
    next(it)
except StopIteration:
    print("StopIteration raised")
```

```text
red
green
no more
StopIteration raised
```

```mermaid
flowchart LR
    L["list (iterable)"] -- "iter()" --> I["iterator (keeps position)"]
    I -- "next()" --> V1["'red'"]
    I -- "next()" --> V2["'green'"]
    I -- "next()" --> S["StopIteration"]
```

### Iterators are single-use (exhaustible)

```python
it = iter([1, 2, 3])
print(list(it))   # [1, 2, 3]
print(list(it))   # [] — already consumed

nums = [1, 2, 3]
print(list(nums), list(nums))   # a list can be iterated many times
```

```text
[1, 2, 3]
[]
[1, 2, 3] [1, 2, 3]
```

⚠️ This catches people with `zip`, `map`, `filter`, file objects and generators — they are iterators, so a second loop over them yields nothing.

```python
squares = map(lambda x: x * x, [1, 2, 3])
print(sum(squares))   # 14
print(sum(squares))   # 0 — exhausted
```

```text
14
0
```

### Writing your own iterator class

```python
class Countdown:
    """Iterator that counts down from `start` to 1."""

    def __init__(self, start: int) -> None:
        self.current = start

    def __iter__(self) -> "Countdown":
        return self

    def __next__(self) -> int:
        if self.current <= 0:
            raise StopIteration
        value = self.current
        self.current -= 1
        return value


for n in Countdown(3):
    print(n)
```

```text
3
2
1
```

This works but is verbose. **Generators** (next section) do the same in a few lines, and are what you'll normally use.

### Built-ins that consume iterables
`list()`, `tuple()`, `set()`, `dict()`, `sum()`, `min()`, `max()`, `sorted()`, `any()`, `all()`, `"".join()`, unpacking (`a, b = it`), and `in`.

### Lazy built-ins that return iterators
`map()`, `filter()`, `zip()`, `enumerate()`, `reversed()`, `iter()`, file objects, and everything in `itertools` (Part 10).

🟨 JS comparison: Python's iterator protocol is the same idea as JS `[Symbol.iterator]()` returning an object with `next()` → `{value, done}`. Python signals "done" by raising `StopIteration` instead of returning `done: true`.

---

## 3.12 Generators

### What it is
A **generator function** is a function that contains `yield`. Calling it does **not** run its body; it returns a **generator object** — an iterator that runs the function body step by step, pausing at each `yield`.

### Why it exists
- **Memory efficiency:** produce millions of values without storing them all.
- **Lazy pipelines:** process data as a stream (log files, API pages, DB rows).
- **Simplicity:** much shorter than writing an iterator class.

### Simple example

```python
def countdown(start: int):
    while start > 0:
        yield start
        start -= 1


for n in countdown(3):
    print(n)

gen = countdown(2)
print(gen)          # a generator object — nothing has run yet
print(next(gen))
print(next(gen))
print(next(gen, "done"))
```

```text
3
2
1
<generator object countdown at 0x...>
2
1
done
```

(The memory address `0x...` will differ each run.)

### How it works internally

```mermaid
sequenceDiagram
    participant Caller
    participant Gen as countdown(2)
    Caller->>Gen: next()
    Gen-->>Caller: yield 2 (pauses, keeps local state)
    Caller->>Gen: next()
    Gen-->>Caller: yield 1 (pauses)
    Caller->>Gen: next()
    Gen-->>Caller: function ends → StopIteration
```

Local variables (`start`) and the current position are kept **frozen** between `next()` calls.

### Practical example 1: reading a large file lazily

```python
from collections.abc import Iterator
from pathlib import Path


def error_lines(path: Path) -> Iterator[str]:
    """Yield only ERROR lines, reading one line at a time."""
    with path.open() as f:
        for line in f:                 # file objects are lazy iterators too
            if "ERROR" in line:
                yield line.rstrip("\n")


# Demo: create a small log file first
log = Path("demo.log")
log.write_text("INFO ok\nERROR disk full\nINFO ok\nERROR timeout\n")

for line in error_lines(log):
    print(line)

log.unlink()   # clean up
```

```text
ERROR disk full
ERROR timeout
```

This works the same for a 10 GB file — only one line is in memory at a time.

### Practical example 2: paginated API (simulated)

```python
from collections.abc import Iterator

FAKE_API = {1: ["a", "b"], 2: ["c", "d"], 3: ["e"]}   # page -> items


def fetch_page(page: int) -> list[str]:
    return FAKE_API.get(page, [])


def all_items() -> Iterator[str]:
    page = 1
    while True:
        items = fetch_page(page)
        if not items:
            return                     # ends the generator
        yield from items               # yield each item of the list
        page += 1


print(list(all_items()))
```

```text
['a', 'b', 'c', 'd', 'e']
```

The caller just loops over items; pagination is hidden inside the generator.

### Generator pipelines

```python
from collections.abc import Iterable, Iterator


def parse_ints(lines: Iterable[str]) -> Iterator[int]:
    for line in lines:
        line = line.strip()
        if line.isdigit():
            yield int(line)


def only_even(nums: Iterable[int]) -> Iterator[int]:
    for n in nums:
        if n % 2 == 0:
            yield n


data = ["10", "x", "7", "4", " 12 "]
print(sum(only_even(parse_ints(data))))
```

```text
26
```

Each stage pulls one value at a time from the previous stage — like Node.js streams, without the boilerplate.

### Generator expressions
`(expr for x in iterable)` — see 3.9. Use them for one-line transforms; use generator functions for multi-step logic.

### Infinite generators

```python
from itertools import islice


def ids():
    n = 1
    while True:
        yield f"ID-{n:04d}"
        n += 1


print(list(islice(ids(), 3)))   # take the first 3
```

```text
['ID-0001', 'ID-0002', 'ID-0003']
```

### When to use / not use

```text
┌───────────────────────────────────┬────────────────────────────────────┐
│ Use a generator when…             │ Use a list when…                   │
├───────────────────────────────────┼────────────────────────────────────┤
│ Data is large or infinite         │ Data is small                      │
├───────────────────────────────────┼────────────────────────────────────┤
│ You only need one pass            │ You need multiple passes           │
├───────────────────────────────────┼────────────────────────────────────┤
│ You want to start processing      │ You need len(), indexing or        │
│ before all data is ready          │ slicing                            │
├───────────────────────────────────┼────────────────────────────────────┤
│ You're building a streaming       │ You need to sort or reuse results  │
│ pipeline                          │                                    │
└───────────────────────────────────┴────────────────────────────────────┘
```

### Type hints for generators
- Simple case: `Iterator[int]` (from `collections.abc`).
- Full form: `Generator[YieldType, SendType, ReturnType]`, e.g. `Generator[int, None, None]`.

🟨 JS: `function* gen() { yield 1; }` ≈ Python `def gen(): yield 1`. Python has no `*` marker — any function containing `yield` is a generator.

---

## 3.13 yield

### What it is
`yield value` sends `value` to the caller and **pauses** the function. The next `next()` call resumes right after the `yield`.

### `yield` vs `return`

```text
┌───────────────────────┬───────────┬─────────────────────────┐
│                       │ return    │ yield                   │
├───────────────────────┼───────────┼─────────────────────────┤
│ Ends the function?    │ Yes       │ No — pauses it          │
├───────────────────────┼───────────┼─────────────────────────┤
│ How many values       │ One       │ Many, one at a time     │
├───────────────────────┼───────────┼─────────────────────────┤
│ Function call returns │ The value │ A generator object      │
├───────────────────────┼───────────┼─────────────────────────┤
│ Local state           │ Discarded │ Preserved between calls │
└───────────────────────┴───────────┴─────────────────────────┘
```

```python
def with_return():
    return [1, 2, 3]         # builds the whole list, then exits

def with_yield():
    yield 1
    yield 2
    yield 3

print(with_return())
print(list(with_yield()))
```

```text
[1, 2, 3]
[1, 2, 3]
```

### Execution order — seeing the pauses

```python
def steps():
    print("  start")
    yield "A"
    print("  after A")
    yield "B"
    print("  end")


for value in steps():
    print("got", value)
```

```text
  start
got A
  after A
got B
  end
```

### `yield from`
Delegates to another iterable — yields each of its items. Cleaner than a nested `for ... yield`.

```python
def flatten(nested: list[list[int]]):
    for sub in nested:
        yield from sub


print(list(flatten([[1, 2], [3], [4, 5]])))
```

```text
[1, 2, 3, 4, 5]
```

### `return` inside a generator
`return` (with or without a value) ends the generator, raising `StopIteration`. A returned value is rarely used directly; it becomes the result of a `yield from` expression.

### Advanced (preview of Part 9)
Generators can also **receive** values with `gen.send(value)` and be stopped with `gen.close()`. This two-way communication was the foundation of Python's coroutines before `async`/`await`. It's covered in Part 9.

⚠️ Common mistake: calling a generator function and expecting it to run.

```python
def notify():
    print("Sending...")
    yield

notify()           # prints NOTHING — only creates a generator object
list(notify())     # now the body runs
```

```text
Sending...
```

---

## 3.14 match / case (3.10+)

### What it is
`match` is **structural pattern matching**: it compares a value against a series of **patterns** and runs the first matching `case`. It can match literal values (like `switch`) and also the **shape** of data — sequences, dicts and objects — while extracting parts into variables.

### Why it exists
Replaces long `if/elif` chains that inspect the structure of data, e.g. parsing commands, JSON messages or AST nodes.

### Literal matching (switch-like)

```python
def http_method_info(method: str) -> str:
    match method.upper():
        case "GET":
            return "read"
        case "POST" | "PUT" | "PATCH":       # OR pattern
            return "write"
        case "DELETE":
            return "remove"
        case _:                              # wildcard: matches anything (default)
            return "unknown"


for m in ("get", "patch", "trace"):
    print(m, "->", http_method_info(m))
```

```text
get -> read
patch -> write
trace -> unknown
```

Differences from JS `switch`:
- **No fall-through** and no `break` needed — only one case runs.
- `case _:` is the default.

### Sequence patterns and capture

```python
def handle(command: str) -> str:
    match command.split():
        case ["quit"]:
            return "Bye"
        case ["go", direction]:                       # captures 2nd word
            return f"Going {direction}"
        case ["take", *items] if items:               # capture rest + guard
            return f"Taking {', '.join(items)}"
        case []:
            return "Empty command"
        case _:
            return f"Unknown: {command!r}"


for c in ["go north", "take key lamp", "take", "quit", "", "dance"]:
    print(handle(c))
```

```text
Going north
Taking key, lamp
Unknown: 'take'
Bye
Empty command
Unknown: 'dance'
```

- A bare name in a pattern (`direction`) **captures** the value.
- `*items` captures the remaining elements as a list.
- `if items` is a **guard** — an extra condition the case must also satisfy.
- `{command!r}` in the f-string uses `repr()`, so the string shows with quotes.

### Mapping (dict) patterns — handling JSON events

```python
def process(event: dict) -> str:
    match event:
        case {"type": "login", "user": str(user)}:
            return f"{user} logged in"
        case {"type": "purchase", "amount": int(amount) | float(amount)} if amount > 0:
            return f"Purchase of {amount}"
        case {"type": "purchase"}:
            return "Invalid purchase"
        case {"type": other}:
            return f"Unhandled event type: {other}"
        case _:
            return "Malformed event"


events = [
    {"type": "login", "user": "ana"},
    {"type": "purchase", "amount": 19.99, "currency": "USD"},
    {"type": "purchase", "amount": -5},
    {"type": "logout"},
    {"oops": True},
]
for e in events:
    print(process(e))
```

```text
ana logged in
Purchase of 19.99
Invalid purchase
Unhandled event type: logout
Malformed event
```

- Mapping patterns match if the listed keys exist; **extra keys are ignored**.
- `str(user)` is a **class pattern**: matches if the value is a `str`, and binds it to `user`.

### Class patterns

```python
from dataclasses import dataclass


@dataclass
class Point:
    x: int
    y: int


def where(p: Point) -> str:
    match p:
        case Point(x=0, y=0):
            return "origin"
        case Point(x=0, y=y):
            return f"on the y-axis at {y}"
        case Point(x=x, y=0):
            return f"on the x-axis at {x}"
        case Point(x=x, y=y) if x == y:
            return "on the diagonal"
        case _:
            return "somewhere else"


for p in [Point(0, 0), Point(0, 5), Point(3, 0), Point(2, 2), Point(1, 9)]:
    print(where(p))
```

```text
origin
on the y-axis at 5
on the x-axis at 3
on the diagonal
somewhere else
```

(`@dataclass` auto-generates `__init__` and other methods — Part 5.)

### ⚠️ The biggest gotcha: bare names capture, they don't compare

```python
RED = "red"
color = "blue"

match color:
    case RED:          # ⚠️ This CAPTURES color into a new variable RED!
        print("matched?!", RED)
```

```text
matched?! blue
```

Python actually refuses this when a capture pattern is followed by more cases (`SyntaxError: name capture 'RED' makes remaining patterns unreachable`). To compare against a constant, use a **dotted name** (e.g. an `Enum` member) or a literal:

```python
from enum import Enum


class Color(Enum):
    RED = "red"
    BLUE = "blue"


def describe(c: Color) -> str:
    match c:
        case Color.RED:            # dotted name → compared by value
            return "stop"
        case Color.BLUE:
            return "calm"
    return "unknown"


print(describe(Color.BLUE))
```

```text
calm
```

### When to use `match` vs alternatives

```text
┌─────────────────────────────────────────────────────────┬──────────────┐
│ Situation                                               │ Best choice  │
├─────────────────────────────────────────────────────────┼──────────────┤
│ 2–3 simple conditions                                   │ if / elif    │
├─────────────────────────────────────────────────────────┼──────────────┤
│ Map a key to a value or function                        │ dict lookup  │
├─────────────────────────────────────────────────────────┼──────────────┤
│ Branch on the structure/shape of data (lists, dicts,    │ match / case │
│ objects)                                                │              │
├─────────────────────────────────────────────────────────┼──────────────┤
│ Many literal values with OR groups                      │ match / case │
└─────────────────────────────────────────────────────────┴──────────────┘
```

Dictionary dispatch alternative:

```python
handlers = {
    "add": lambda a, b: a + b,
    "sub": lambda a, b: a - b,
}
op = "sub"
print(handlers.get(op, lambda a, b: None)(10, 3))
```

```text
7
```

---

## Chapter review

### Key takeaways
- Blocks are defined by a trailing `:` and indentation; use `elif`, not `else if`.
- Python's `for` is a **for-each** loop; use `range()` for counting and `enumerate()` for indexes.
- Iterating a dict gives **keys**; use `.items()` for pairs.
- Loop variables and variables in `if` blocks **are visible after the block** (no block scope).
- `break` exits the innermost loop; `continue` skips to the next iteration; loop `else` runs only if there was **no break**.
- `pass` (or `...`) is the empty-block placeholder.
- `zip()` stops at the shortest input; use `strict=True` to catch mismatched lengths.
- Comprehensions replace map/filter loops; generator expressions do the same lazily.
- Iterables produce iterators; iterators are **single-use**.
- A function containing `yield` is a generator: calling it returns a lazy iterator.
- `match`/`case` matches data **shapes**; bare names capture, dotted names compare.

### Important syntax

```python
# Conditions
if x > 0:
    ...
elif x == 0:
    ...
else:
    ...
label = "pos" if x > 0 else "non-pos"

# Loops
for item in items: ...
for i, item in enumerate(items, start=1): ...
for k, v in d.items(): ...
for a, b in zip(xs, ys, strict=True): ...
for i in range(start, stop, step): ...
while cond: ...
for x in items:
    if found(x):
        break
else:
    ...  # no break

# Comprehensions
[f(x) for x in xs if cond(x)]
{k: v for k, v in pairs}
{x for x in xs}
sum(x * x for x in xs)          # generator expression

# Iterators & generators
it = iter(xs); next(it, default)
def gen():
    yield 1
    yield from other

# Pattern matching (3.10+)
match value:
    case "a" | "b": ...
    case [first, *rest]: ...
    case {"type": t}: ...
    case Point(x=0, y=y): ...
    case _: ...
```

### Common mistakes

```text
┌───────────────────────────────────┬────────────────────────────────────┐
│ Mistake                           │ Fix                                │
├───────────────────────────────────┼────────────────────────────────────┤
│ else if                           │ elif                               │
├───────────────────────────────────┼────────────────────────────────────┤
│ Missing : after if/for/while/def  │ Always end the header line with :  │
├───────────────────────────────────┼────────────────────────────────────┤
│ if role == "a" or "b":            │ if role in ("a", "b"):             │
├───────────────────────────────────┼────────────────────────────────────┤
│ for i in range(len(xs)): xs[i]    │ for x in xs: or enumerate(xs)      │
├───────────────────────────────────┼────────────────────────────────────┤
│ Removing items from a list while  │ Build a new list with a            │
│ looping over it                   │ comprehension                      │
├───────────────────────────────────┼────────────────────────────────────┤
│ Expecting for k in d to give      │ It gives keys; use .values() /     │
│ values                            │ .items()                           │
├───────────────────────────────────┼────────────────────────────────────┤
│ Looping twice over a              │ Convert to a list first if you     │
│ map/zip/generator                 │ need multiple passes               │
├───────────────────────────────────┼────────────────────────────────────┤
│ range(1, 10) to get 1..10         │ range(1, 11)                       │
├───────────────────────────────────┼────────────────────────────────────┤
│ Silent data loss in zip with      │ zip(..., strict=True)              │
│ unequal lengths                   │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ Comprehension used only for side  │ Use a plain for loop               │
│ effects                           │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ case SOME_CONSTANT: in match      │ Use Enum.MEMBER or a literal       │
├───────────────────────────────────┼────────────────────────────────────┤
│ Calling a generator function and  │ Iterate over it                    │
│ expecting it to run               │                                    │
└───────────────────────────────────┴────────────────────────────────────┘
```

### Practice questions

1. What does this print?

    ```python
    for i in range(10, 0, -3):
        print(i, end=" ")
    ```

2. Rewrite using `enumerate`:

    ```python
    i = 0
    for name in names:
        print(i, name)
        i += 1
    ```

3. Write a list comprehension that returns the lengths of all words longer than 3 characters in `["hi", "hello", "hey", "python"]`.
4. Write a dict comprehension that maps each number 1–5 to its square, only for odd numbers.
5. What does this print, and why?

    ```python
    for n in [3, 5, 7]:
        if n % 2 == 0:
            print("found even")
            break
    else:
        print("no even numbers")
    ```

6. Why does the second `print` show `[]`?

    ```python
    z = zip([1, 2], ["a", "b"])
    print(list(z))
    print(list(z))
    ```

7. Write a generator `chunks(items, size)` that yields consecutive lists of length `size` (the last chunk may be shorter). `list(chunks([1,2,3,4,5], 2))` → `[[1, 2], [3, 4], [5]]`.
8. What is the difference between `[x * 2 for x in data]` and `(x * 2 for x in data)`?
9. Write a `match` statement that takes a tuple `(x, y)` and prints `"origin"` for `(0, 0)`, `"x-axis"` when `y == 0`, `"y-axis"` when `x == 0`, otherwise `"plane"`.
10. FizzBuzz: for 1 to 15, print `Fizz` for multiples of 3, `Buzz` for multiples of 5, `FizzBuzz` for both, otherwise the number.
11. Using `zip`, compute the dot product of `[1, 2, 3]` and `[4, 5, 6]` in one expression.
12. What does `print(x)` output after this code, and what does it tell you about scope?

    ```python
    if True:
        x = 10
    print(x)
    ```

### Answers with explanations

1. `10 7 4 1` — starts at 10, steps by −3, stops before reaching 0.
2. ```python
   for i, name in enumerate(names):
       print(i, name)
   ```
3. `[len(w) for w in ["hi", "hello", "hey", "python"] if len(w) > 3]` → `[5, 6]`.
4. `{n: n * n for n in range(1, 6) if n % 2 == 1}` → `{1: 1, 3: 9, 5: 25}`.
5. `no even numbers` — the loop finished without hitting `break`, so the loop `else` block runs.
6. `zip` returns an **iterator**. The first `list(z)` consumes all of it, so the second call finds nothing left.
7. ```python
   from collections.abc import Iterator


   def chunks(items: list[int], size: int) -> Iterator[list[int]]:
       for start in range(0, len(items), size):
           yield items[start:start + size]


   print(list(chunks([1, 2, 3, 4, 5], 2)))   # [[1, 2], [3, 4], [5]]
   ```
   `range(0, len, size)` gives chunk start positions 0, 2, 4; slicing past the end is safe in Python. (Python 3.12+ also offers `itertools.batched(items, size)`, which yields tuples.)
8. Square brackets build the **whole list** immediately in memory. Parentheses create a **generator** that computes values lazily, one at a time, and can be consumed only once.
9. ```python
   def classify(point: tuple[int, int]) -> None:
       match point:
           case (0, 0):
               print("origin")
           case (_, 0):
               print("x-axis")
           case (0, _):
               print("y-axis")
           case _:
               print("plane")


   classify((0, 0)); classify((4, 0)); classify((0, 2)); classify((1, 1))
   ```
   Output: `origin`, `x-axis`, `y-axis`, `plane` (one per line). Order matters — `(0, 0)` must be checked first.
10. ```python
    for n in range(1, 16):
        if n % 15 == 0:
            print("FizzBuzz")
        elif n % 3 == 0:
            print("Fizz")
        elif n % 5 == 0:
            print("Buzz")
        else:
            print(n)
    ```
    Check 15 (both) first, otherwise the `% 3` branch would catch it.
11. `sum(a * b for a, b in zip([1, 2, 3], [4, 5, 6]))` → `32` (4 + 10 + 18).
12. `10`. Python has no block scope: names assigned inside `if`/`for`/`while` belong to the enclosing function or module. Only functions, classes, modules and comprehensions create new scopes.

### Revision checklist

- [ ] I can write `if/elif/else` with guard clauses and chained comparisons.
- [ ] I can loop over lists, strings and dicts (`.items()`, `.values()`).
- [ ] I can use `range()` with start, stop and negative steps, and avoid off-by-one errors.
- [ ] I know what loop `else` does and when to use it.
- [ ] I use `enumerate()` and `zip()` instead of index juggling.
- [ ] I can write list, dict and set comprehensions, and know when a plain loop is clearer.
- [ ] I can explain iterable vs iterator, and why iterators are single-use.
- [ ] I can write a generator with `yield` and `yield from`, and know why generators save memory.
- [ ] I can use `match`/`case` with literal, sequence, mapping and class patterns, and avoid the capture-name gotcha.

---

**Previous:** [Part 2 — Data Structures](02-data-structures.md) · **Next:** [Part 4 — Functions](04-functions.md)
