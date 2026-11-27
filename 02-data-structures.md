# Part 2 — Python Data Structures (Concise Notes)

> **Prerequisites:** [Part 1 — Fundamentals](01-python-fundamentals.md).
> **Python version:** 3.10+. Concise format: key facts, syntax and examples; less narrative than Parts 1 and 3.

## Contents

- [2.0 Overview](#20-overview)
- [2.1 Strings](#21-strings)
- [2.2 Lists](#22-lists)
- [2.3 Tuples](#23-tuples)
- [2.4 Sets](#24-sets)
- [2.5 Dictionaries](#25-dictionaries)
- [2.6 Nested data structures](#26-nested-data-structures)
- [2.7 Time-complexity summary](#27-time-complexity-summary)
- [2.8 Comparison with JavaScript](#28-comparison-with-javascript)
- [Chapter review](#chapter-review)

---

## 2.0 Overview

```text
┌───────┬──────────┬──────────────┬─────────┬────────────┬───────────────┐
│ Type  │ Literal  │ Ordered      │ Mutable │ Duplicates │ Use for       │
├───────┼──────────┼──────────────┼─────────┼────────────┼───────────────┤
│ str   │ "abc"    │ Yes          │ No      │ Yes        │ Text          │
├───────┼──────────┼──────────────┼─────────┼────────────┼───────────────┤
│ list  │ [1, 2]   │ Yes          │ Yes     │ Yes        │ Ordered       │
│       │          │              │         │            │ collection    │
│       │          │              │         │            │ that changes  │
├───────┼──────────┼──────────────┼─────────┼────────────┼───────────────┤
│ tuple │ (1, 2)   │ Yes          │ No      │ Yes        │ Fixed         │
│       │          │              │         │            │ records, dict │
│       │          │              │         │            │ keys,         │
│       │          │              │         │            │ multiple      │
│       │          │              │         │            │ return values │
├───────┼──────────┼──────────────┼─────────┼────────────┼───────────────┤
│ set   │ {1, 2}   │ No           │ Yes     │ No         │ Uniqueness,   │
│       │          │              │         │            │ fast          │
│       │          │              │         │            │ membership,   │
│       │          │              │         │            │ set maths     │
├───────┼──────────┼──────────────┼─────────┼────────────┼───────────────┤
│ dict  │ {"a": 1} │ Yes          │ Yes     │ Keys: no   │ Key → value   │
│       │          │ (insertion)  │         │            │ lookup        │
└───────┴──────────┴──────────────┴─────────┴────────────┴───────────────┘
```

Terms:
- **Sequence** — ordered, indexable by integer position (`str`, `list`, `tuple`, `range`).
- **Mutable** — can change in place. **Immutable** — any "change" creates a new object.
- **Hashable** — has a fixed hash value, so it can be a dict key or set element. Immutable built-ins (`int`, `str`, `tuple` of hashables) are hashable; `list`, `dict`, `set` are not.
- **Big-O** — how an operation's cost grows with size `n`. O(1) = constant, O(n) = linear.

### Indexing and slicing (all sequences)

```python
s = "python"
print(s[0], s[-1])     # first, last
print(s[1:4])          # index 1 up to (not including) 4
print(s[:2], s[3:])    # start / end defaults
print(s[::2])          # every 2nd item
print(s[::-1])         # reversed copy
```

```text
p n
yth
py hon
pto
nohtyp
```

Slice syntax: `seq[start:stop:step]` — `stop` excluded; negative indexes count from the end. Slicing **never raises IndexError** (out-of-range just gives fewer items); indexing does.

---

## 2.1 Strings

Immutable sequence of Unicode characters. No `char` type.

### Creation

```python
a = 'single'
b = "double"
c = """multi
line"""
d = r"C:\raw\path"        # raw: backslashes kept literally
e = f"{a}-{b}"            # f-string
print(len(c), e)
```

```text
10 single-double
```

### Immutability

```python
name = "ana"
# name[0] = "A"           # TypeError: 'str' object does not support item assignment
name = name.capitalize()  # create a new string instead
print(name)
```

```text
Ana
```

### Key methods

```text
┌─────────────────────┬────────────────────────────┬─────────────────────┐
│ Method              │ Example                    │ Result              │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ lower() / upper()   │ "Hi".lower()               │ 'hi'                │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ title() /           │ "hello world".title()      │ 'Hello World'       │
│ capitalize()        │                            │                     │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ strip() / lstrip()  │ "  hi \n".strip()          │ 'hi'                │
│ / rstrip()          │                            │                     │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ split(sep)          │ "a,b,c".split(",")         │ ['a', 'b', 'c']     │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ split() (no arg)    │ "a  b\tc".split()          │ ['a', 'b', 'c']     │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ join(iterable)      │ "-".join(["a", "b"])       │ 'a-b'               │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ replace(old, new)   │ "aaa".replace("a", "b", 2) │ 'bba'               │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ find(sub) /         │ "hello".find("l")          │ 2 (find → -1 if     │
│ index(sub)          │                            │ missing; index      │
│                     │                            │ raises)             │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ count(sub)          │ "banana".count("a")        │ 3                   │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ startswith /        │ "file.py".endswith((".py", │ True                │
│ endswith            │ ".txt"))                   │                     │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ isdigit / isalpha / │ "123".isdigit()            │ True                │
│ isalnum / isspace   │                            │                     │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ zfill / center /    │ "7".zfill(3)               │ '007'               │
│ ljust / rjust       │                            │                     │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ removeprefix /      │ "v1.2".removeprefix("v")   │ '1.2'               │
│ removesuffix (3.9+) │                            │                     │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ partition(sep)      │ "k=v=w".partition("=")     │ ('k', '=', 'v=w')   │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ splitlines()        │ "a\nb".splitlines()        │ ['a', 'b']          │
├─────────────────────┼────────────────────────────┼─────────────────────┤
│ encode()            │ "hé".encode()              │ b'h\xc3\xa9'        │
└─────────────────────┴────────────────────────────┴─────────────────────┘
```

### Common operations

```python
print("py" + "thon", "ab" * 3)     # concatenate, repeat
print("th" in "python")            # substring check
words = ["fast", "api"]
print(" ".join(words).upper())     # join is a method on the SEPARATOR
```

```text
python ababab
True
FAST API
```

✅ Build strings from many pieces with `"".join(parts)`, not `+=` in a loop (each `+=` copies the whole string → O(n²)).

⚠️ `strip("abc")` removes any of those *characters* from both ends — not the substring. Use `removeprefix`/`removesuffix` for substrings.

---

## 2.2 Lists

Ordered, mutable, allows duplicates and mixed types. Python's equivalent of a JS array. Internally a **dynamic array** of references.

### Creation

```python
empty: list[int] = []
nums = [3, 1, 2]
from_iter = list("abc")          # ['a', 'b', 'c']
zeros = [0] * 3                  # [0, 0, 0]
squares = [n * n for n in range(4)]
print(from_iter, zeros, squares)
```

```text
['a', 'b', 'c'] [0, 0, 0] [0, 1, 4, 9]
```

### Access and update

```python
nums = [10, 20, 30, 40]
print(nums[0], nums[-1], nums[1:3])
nums[0] = 99                     # update by index
nums[1:3] = [21, 31]             # replace a slice
print(nums)
```

```text
10 40 [20, 30]
[99, 21, 31, 40]
```

### Add and remove

```text
┌─────────────────┬──────────────────────────┬───────────────────────────┐
│ Operation       │ Code                     │ Notes                     │
├─────────────────┼──────────────────────────┼───────────────────────────┤
│ Add to end      │ xs.append(x)             │ O(1)                      │
├─────────────────┼──────────────────────────┼───────────────────────────┤
│ Add many        │ xs.extend(iterable) or   │                           │
│                 │ xs += other              │                           │
├─────────────────┼──────────────────────────┼───────────────────────────┤
│ Insert at index │ xs.insert(i, x)          │ O(n)                      │
├─────────────────┼──────────────────────────┼───────────────────────────┤
│ Remove by value │ xs.remove(x)             │ First match; ValueError   │
│                 │                          │ if missing                │
├─────────────────┼──────────────────────────┼───────────────────────────┤
│ Remove by index │ xs.pop(i) / del xs[i]    │ pop returns the item      │
├─────────────────┼──────────────────────────┼───────────────────────────┤
│ Remove last     │ xs.pop()                 │ O(1)                      │
├─────────────────┼──────────────────────────┼───────────────────────────┤
│ Clear           │ xs.clear()               │                           │
└─────────────────┴──────────────────────────┴───────────────────────────┘
```

```python
xs = [1, 2, 3]
xs.append(4)
xs.extend([5, 6])
xs.insert(0, 0)
xs.remove(3)
last = xs.pop()
del xs[0]
print(xs, last)
```

```text
[1, 2, 4, 5] 6
```

⚠️ `xs.append([5, 6])` adds **one** element (a nested list). Use `extend` to add each item.

### Searching, sorting, other methods

```python
xs = [3, 1, 4, 1, 5]
print(xs.index(4), xs.count(1), 5 in xs)
print(sorted(xs))               # returns a NEW list
xs.sort(reverse=True)           # sorts IN PLACE, returns None
print(xs)

users = [{"name": "bo", "age": 31}, {"name": "ana", "age": 25}]
print(sorted(users, key=lambda u: u["age"]))
print(min(xs), max(xs), sum(xs), len(xs))
xs.reverse()
print(xs)
```

```text
2 2 True
[1, 1, 3, 4, 5]
[5, 4, 3, 1, 1]
[{'name': 'ana', 'age': 25}, {'name': 'bo', 'age': 31}]
1 5 14 5
[1, 1, 3, 4, 5]
```

⚠️ `xs = xs.sort()` sets `xs` to `None`. In-place methods (`sort`, `reverse`, `append`, …) return `None`.

✅ `sort()` is **stable** and needs no comparator for numbers — unlike JS `arr.sort()`, which sorts numbers as strings by default.

### Copying

```python
a = [1, [2, 3]]
b = a              # same list (alias)
c = a.copy()       # shallow copy (also a[:] or list(a))
c[0] = 99
c[1].append(4)     # inner list is shared!
print(a, c)
```

```text
[1, [2, 3, 4]] [99, [2, 3, 4]]
```

Use `copy.deepcopy(a)` for a fully independent copy (Part 9).

⚠️ `[[0] * 3] * 3` creates 3 references to the **same** inner list. Use `[[0] * 3 for _ in range(3)]`.

### Use cases
Ordered collections, stacks (`append`/`pop`). For queues (pop from the front), use `collections.deque` — `list.pop(0)` is O(n).

---

## 2.3 Tuples

Ordered, **immutable** sequence. Use for fixed-size records and values that shouldn't change.

### Creation and access

```python
point = (3, 4)
single = (5,)          # trailing comma required for one element
not_tuple = (5)        # just the int 5
no_parens = 1, 2, 3    # the comma makes a tuple, not the parentheses
empty = ()
print(type(single).__name__, type(not_tuple).__name__, no_parens, point[0])
```

```text
tuple int (1, 2, 3) 3
```

### Unpacking (the main use)

```python
point = (3, 4)
x, y = point
name, *rest = ("ana", 25, "admin")

def min_max(nums: list[int]) -> tuple[int, int]:
    return min(nums), max(nums)          # returns a tuple

lo, hi = min_max([4, 9, 1])
print(x, y, name, rest, lo, hi)
```

```text
3 4 ana [25, 'admin'] 1 9
```

### Operations
Only two methods: `t.count(x)`, `t.index(x)`. Also `len`, `in`, slicing, `+`, `*`, iteration.

```python
t = (1, 2, 2, 3)
print(t.count(2), t.index(3), t + (4,), t[1:])
```

```text
2 3 (1, 2, 2, 3, 4) (2, 2, 3)
```

### Immutability caveat
A tuple holding a mutable object can still have that object changed: `t = ([1],); t[0].append(2)` works. The tuple's *references* are fixed, not the objects.

### Named tuples — readable records

```python
from typing import NamedTuple


class User(NamedTuple):
    name: str
    age: int


u = User("ana", 25)
print(u.name, u[1], u)
```

```text
ana 25 User(name='ana', age=25)
```

✅ For records with many fields or behaviour, prefer `@dataclass` (Part 5).

---

## 2.4 Sets

Unordered collection of **unique, hashable** items. Backed by a **hash table**, so membership checks are O(1) on average.

### Creation

```python
tags = {"python", "api", "python"}
empty = set()              # ⚠️ {} is an empty DICT, not a set
from_list = set([1, 2, 2, 3])
print(len(tags), from_list, type({}).__name__)
```

```text
2 {1, 2, 3} dict
```

### Add, remove, membership

```python
s = {1, 2}
s.add(3)
s.update([4, 5])
s.remove(5)          # KeyError if missing
s.discard(99)        # no error if missing
x = s.pop()          # removes an arbitrary element
print(3 in s, len(s))
```

```text
True 3
```

No indexing: `s[0]` → `TypeError`. Iteration order is not guaranteed.

### Set operations

```text
┌──────────────────────┬────────────────┬────────────────────────────────┐
│ Operation            │ Operator       │ Method                         │
├──────────────────────┼────────────────┼────────────────────────────────┤
│ Union                │ a | b          │ a.union(b)                     │
├──────────────────────┼────────────────┼────────────────────────────────┤
│ Intersection         │ a & b          │ a.intersection(b)              │
├──────────────────────┼────────────────┼────────────────────────────────┤
│ Difference           │ a - b          │ a.difference(b)                │
├──────────────────────┼────────────────┼────────────────────────────────┤
│ Symmetric difference │ a ^ b          │ a.symmetric_difference(b)      │
├──────────────────────┼────────────────┼────────────────────────────────┤
│ Subset / superset    │ a <= b, a >= b │ a.issubset(b), a.issuperset(b) │
├──────────────────────┼────────────────┼────────────────────────────────┤
│ No common items      │ —              │ a.isdisjoint(b)                │
└──────────────────────┴────────────────┴────────────────────────────────┘
```

```python
backend = {"python", "sql", "docker"}
frontend = {"js", "css", "docker"}
print(sorted(backend & frontend))
print(sorted(backend - frontend))
print(sorted(backend | frontend))
```

```text
['docker']
['python', 'sql']
['css', 'docker', 'js', 'python', 'sql']
```

### Common uses

```python
emails = ["a@x.com", "b@x.com", "a@x.com"]
print(len(set(emails)))                    # count unique
print(list(dict.fromkeys(emails)))         # dedupe KEEPING order
```

```text
2
['a@x.com', 'b@x.com']
```

`frozenset` is the immutable, hashable version — usable as a dict key or inside another set.

⚠️ Elements must be hashable: `{[1, 2]}` → `TypeError: unhashable type: 'list'`. Use a tuple.

---

## 2.5 Dictionaries

Mutable mapping of **unique hashable keys** → values. Hash table; preserves **insertion order** (guaranteed since 3.7). Equivalent to a JS object or `Map`.

### Creation

```python
user = {"name": "ana", "age": 25}
also = dict(name="ana", age=25)              # keyword form (string keys only)
from_pairs = dict([("a", 1), ("b", 2)])
from_keys = dict.fromkeys(["x", "y"], 0)
squares = {n: n * n for n in range(3)}
print(also == user, from_pairs, from_keys, squares)
```

```text
True {'a': 1, 'b': 2} {'x': 0, 'y': 0} {0: 0, 1: 1, 2: 4}
```

Keys can be any hashable: `str`, `int`, `tuple`, … e.g. `{(0, 0): "origin"}`.

### Access

```python
user = {"name": "ana", "age": 25}
print(user["name"])                   # KeyError if missing
print(user.get("email"))              # None if missing
print(user.get("email", "n/a"))       # default value
print("age" in user)                  # checks KEYS
```

```text
ana
None
n/a
True
```

⚠️ No dot access: `user.name` → `AttributeError`. Use `user["name"]`.

### Add, update, remove

```python
user = {"name": "ana", "age": 25}
user["email"] = "ana@x.com"           # add or overwrite
user.update({"age": 26, "role": "admin"})
user.setdefault("tags", []).append("new")  # create if missing, then use
age = user.pop("age")                 # remove and return (KeyError if missing)
user.pop("missing", None)             # safe pop with default
del user["role"]
print(user, age)
```

```text
{'name': 'ana', 'email': 'ana@x.com', 'tags': ['new']} 26
```

### Merging (3.9+)

```python
defaults = {"theme": "light", "lang": "en"}
prefs = {"theme": "dark"}
print(defaults | prefs)               # new dict; right side wins
print({**defaults, **prefs})          # older equivalent (like JS spread)
defaults |= prefs                     # in-place
```

```text
{'theme': 'dark', 'lang': 'en'}
{'theme': 'dark', 'lang': 'en'}
```

### Iteration

```python
prices = {"apple": 1.2, "kiwi": 0.4}
for key in prices: print(key)
for value in prices.values(): print(value)
for key, value in prices.items(): print(key, value)
```

```text
apple
kiwi
1.2
0.4
apple 1.2
kiwi 0.4
```

`.keys()`, `.values()`, `.items()` return live **views** that reflect later changes.

⚠️ Adding or removing keys while iterating raises `RuntimeError`. Iterate over `list(d)` if you need to delete.

### Useful helpers (`collections`)

```python
from collections import Counter, defaultdict

words = "the cat and the hat".split()
print(Counter(words).most_common(1))

groups: defaultdict[int, list[str]] = defaultdict(list)
for w in words:
    groups[len(w)].append(w)          # no need to check if key exists
print(dict(groups))
```

```text
[('the', 2)]
{3: ['the', 'cat', 'and', 'the', 'hat']}
```

### Sorting a dict

```python
scores = {"bo": 78, "ana": 91, "cy": 85}
print(dict(sorted(scores.items(), key=lambda kv: kv[1], reverse=True)))
print(max(scores, key=scores.get))
```

```text
{'ana': 91, 'cy': 85, 'bo': 78}
ana
```

---

## 2.6 Nested data structures

Real data (JSON, API responses) is nested lists and dicts.

```python
order = {
    "id": 1001,
    "customer": {"name": "ana", "address": {"city": "Pune"}},
    "items": [
        {"sku": "KB-1", "qty": 1, "price": 49.99},
        {"sku": "MS-2", "qty": 2, "price": 19.50},
    ],
}

print(order["customer"]["address"]["city"])
print(order["items"][1]["sku"])

total = sum(i["qty"] * i["price"] for i in order["items"])
print(f"{total:.2f}")

order["items"].append({"sku": "CB-3", "qty": 1, "price": 5.0})
print(len(order["items"]))

# Safe access when keys may be missing (like JS ?.)
zip_code = order.get("customer", {}).get("address", {}).get("zip", "unknown")
print(zip_code)
```

```text
Pune
MS-2
88.99
3
unknown
```

Grouping records:

```python
from collections import defaultdict

employees = [("eng", "ana"), ("ops", "bo"), ("eng", "cy")]
by_team: defaultdict[str, list[str]] = defaultdict(list)
for team, name in employees:
    by_team[team].append(name)
print(dict(by_team))
```

```text
{'eng': ['ana', 'cy'], 'ops': ['bo']}
```

Pretty-printing nested data:

```python
import json
print(json.dumps({"a": [1, 2], "b": {"c": True}}, indent=2))
```

```text
{
  "a": [
    1,
    2
  ],
  "b": {
    "c": true
  }
}
```

✅ For deeply nested data with a known shape, define a `dataclass` or Pydantic model (Parts 5, 12) instead of chains of `["key"]`.

---

## 2.7 Time-complexity summary

Average case. `n` = size of the collection.

```text
┌──────────────────────┬────────────┬──────┬──────┬──────────────────────┐
│ Operation            │ list       │ dict │ set  │ Notes                │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Index / key lookup   │ O(1)       │ O(1) │ —    │ xs[i], d[k]          │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Membership x in c    │ O(n)       │ O(1) │ O(1) │ Use set/dict for     │
│                      │            │      │      │ frequent lookups     │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Append / add         │ O(1)       │ O(1) │ O(1) │ amortised            │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Insert / delete at   │ O(n)       │ —    │ —    │ use deque for queues │
│ start                │            │      │      │                      │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Pop from end         │ O(1)       │ —    │ —    │                      │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Delete by key /      │ O(n)       │ O(1) │ O(1) │                      │
│ value                │            │      │      │                      │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Iterate              │ O(n)       │ O(n) │ O(n) │                      │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Sort                 │ O(n log n) │ —    │ —    │                      │
├──────────────────────┼────────────┼──────┼──────┼──────────────────────┤
│ Copy                 │ O(n)       │ O(n) │ O(n) │                      │
└──────────────────────┴────────────┴──────┴──────┴──────────────────────┘
```

Strings and tuples behave like lists for reads; any "modification" creates a new object (O(n)).

```python
import time

data_list = list(range(1_000_000))
data_set = set(data_list)

t = time.perf_counter(); 999_999 in data_list; t_list = time.perf_counter() - t
t = time.perf_counter(); 999_999 in data_set;  t_set = time.perf_counter() - t
print(t_list > t_set)
```

```text
True
```

---

## 2.8 Comparison with JavaScript

```text
┌────────┬─────────────────────┬─────────────────────────────────────────┐
│ Python │ JavaScript          │ Key differences                         │
├────────┼─────────────────────┼─────────────────────────────────────────┤
│ list   │ Array               │ append vs push; len(xs) vs .length;     │
│        │                     │ sort() sorts numbers correctly;         │
│        │                     │ negative indexes work                   │
├────────┼─────────────────────┼─────────────────────────────────────────┤
│ tuple  │ (TS readonly tuple) │ Truly immutable at runtime; hashable    │
├────────┼─────────────────────┼─────────────────────────────────────────┤
│ set    │ Set                 │ Python has set operators (| & - ^); set │
│        │                     │ literal {1, 2}                          │
├────────┼─────────────────────┼─────────────────────────────────────────┤
│ dict   │ Object / Map        │ Any hashable key (like Map); d["k"] not │
│        │                     │ d.k; missing key raises KeyError        │
├────────┼─────────────────────┼─────────────────────────────────────────┤
│ str    │ string              │ Both immutable; Python has no implicit  │
│        │                     │ + conversion                            │
├────────┼─────────────────────┼─────────────────────────────────────────┤
│ None   │ null / undefined    │ Single "no value"                       │
└────────┴─────────────────────┴─────────────────────────────────────────┘
```

```text
┌───────────────────────────────────┬────────────────────────────────────┐
│ JavaScript                        │ Python                             │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.length                        │ len(xs)                            │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.push(x) / arr.pop()           │ xs.append(x) / xs.pop()            │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.unshift(x) / arr.shift()      │ xs.insert(0, x) / xs.pop(0) (or    │
│                                   │ deque)                             │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.includes(x)                   │ x in xs                            │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.indexOf(x)                    │ xs.index(x) (raises if missing)    │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.slice(1, 3)                   │ xs[1:3]                            │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.at(-1)                        │ xs[-1]                             │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.concat(b) / [...a, ...b]      │ a + b / [*a, *b]                   │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.map(f) / arr.filter(f)        │ comprehension                      │
├───────────────────────────────────┼────────────────────────────────────┤
│ arr.join(",")                     │ ",".join(xs)                       │
├───────────────────────────────────┼────────────────────────────────────┤
│ Object.keys(o) / Object.values(o) │ d.keys() / d.values() / d.items()  │
│ / Object.entries(o)               │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ "k" in obj /                      │ "k" in d                           │
│ obj.hasOwnProperty("k")           │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ obj.k ?? "default"                │ d.get("k", "default")              │
├───────────────────────────────────┼────────────────────────────────────┤
│ {...a, ...b}                      │ a | b or {a, b}                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ delete obj.k                      │ del d["k"] / d.pop("k")            │
├───────────────────────────────────┼────────────────────────────────────┤
│ structuredClone(o)                │ copy.deepcopy(o)                   │
├───────────────────────────────────┼────────────────────────────────────┤
│ new Set(arr).size                 │ len(set(xs))                       │
├───────────────────────────────────┼────────────────────────────────────┤
│ JSON.stringify(o) / JSON.parse(s) │ json.dumps(o) / json.loads(s)      │
└───────────────────────────────────┴────────────────────────────────────┘
```

---

## Chapter review

### Key takeaways
- **list** = mutable ordered; **tuple** = immutable ordered; **set** = unique unordered; **dict** = key → value, insertion-ordered.
- Slicing `seq[start:stop:step]` works on all sequences; `stop` is excluded.
- Strings are immutable — methods return new strings; build with `"".join()`.
- In-place list methods return `None`; `sorted()` returns a new list.
- `b = a` aliases; `.copy()` is shallow; `copy.deepcopy()` is deep.
- Sets and dicts give O(1) membership; lists are O(n).
- Dict and set keys/elements must be hashable.
- `{}` is an empty dict; `set()` is an empty set; `(x,)` is a one-element tuple.
- Use `d.get(k, default)`, `setdefault`, `defaultdict`, `Counter` to avoid KeyError boilerplate.

### Important syntax

```python
s[1:4]; s[::-1]; ",".join(parts); text.split(","); text.strip()
xs.append(x); xs.extend(ys); xs.pop(); xs.remove(v); xs.sort(key=f); sorted(xs)
t = (1,); a, *rest = t
s = set(); s.add(x); a | b; a & b; a - b
d.get(k, default); d.items(); d | other; d.setdefault(k, []).append(v)
from collections import Counter, defaultdict, deque
```

### Common mistakes

```text
┌──────────────────────────────────────┬──────────────────────────────┐
│ Mistake                              │ Fix                          │
├──────────────────────────────────────┼──────────────────────────────┤
│ xs = xs.sort()                       │ xs.sort() or xs = sorted(xs) │
├──────────────────────────────────────┼──────────────────────────────┤
│ empty = {} for a set                 │ set()                        │
├──────────────────────────────────────┼──────────────────────────────┤
│ (5) for a one-item tuple             │ (5,)                         │
├──────────────────────────────────────┼──────────────────────────────┤
│ xs.append([1, 2]) to add two items   │ xs.extend([1, 2])            │
├──────────────────────────────────────┼──────────────────────────────┤
│ [[0] * 3] * 3 grid                   │ [[0] * 3 for _ in range(3)]  │
├──────────────────────────────────────┼──────────────────────────────┤
│ b = a to copy                        │ a.copy() / copy.deepcopy(a)  │
├──────────────────────────────────────┼──────────────────────────────┤
│ d.key                                │ d["key"] or d.get("key")     │
├──────────────────────────────────────┼──────────────────────────────┤
│ x in big_list in a loop              │ Convert to a set first       │
├──────────────────────────────────────┼──────────────────────────────┤
│ Changing dict size while iterating   │ Iterate over list(d)         │
├──────────────────────────────────────┼──────────────────────────────┤
│ String += in a loop                  │ "".join(parts)               │
├──────────────────────────────────────┼──────────────────────────────┤
│ "x.py".strip(".py") to remove suffix │ removesuffix(".py")          │
└──────────────────────────────────────┴──────────────────────────────┘
```

### Practice questions

1. What is `"hello world"[::-1][:5]`?
2. Given `xs = [5, 2, 8]`, what do `print(xs.sort())` and then `print(xs)` print?
3. Remove duplicates from `[3, 1, 3, 2, 1]` while keeping the original order.
4. Count how many times each character appears in `"mississippi"` and print the most common one.
5. Why does `{["a"]: 1}` fail, and what can you use instead?
6. Merge `{"a": 1, "b": 2}` and `{"b": 3, "c": 4}` so the second wins. What is the result?
7. What does this print?

    ```python
    a = [1, 2]
    b = a
    b.append(3)
    print(a)
    ```

8. Invert `{"x": 1, "y": 2}` to `{1: "x", 2: "y"}`.
9. From `orders = [{"user": "ana", "total": 10}, {"user": "bo", "total": 5}, {"user": "ana", "total": 7}]`, compute the total per user.
10. Which is faster for checking membership 10,000 times in 1 million items — a list or a set — and why?

### Answers

1. `'dlrow'` — reverse to `"dlrow olleh"`, then take the first 5 characters.
2. `None` then `[2, 5, 8]` — `sort()` sorts in place and returns `None`.
3. `list(dict.fromkeys([3, 1, 3, 2, 1]))` → `[3, 1, 2]` (dict keys are unique and keep insertion order).
4. ```python
   from collections import Counter
   c = Counter("mississippi")
   print(c)                  # Counter({'i': 4, 's': 4, 'p': 2, 'm': 1})
   print(c.most_common(1))   # [('i', 4)]
   ```
   `i` and `s` tie at 4; `most_common` keeps first-seen order for ties, so `i` comes first.
5. Lists are mutable and therefore unhashable, so they can't be dict keys. Use a tuple: `{("a",): 1}`.
6. `{"a": 1, "b": 2} | {"b": 3, "c": 4}` → `{'a': 1, 'b': 3, 'c': 4}`.
7. `[1, 2, 3]` — `b = a` doesn't copy; both names refer to the same list.
8. `{v: k for k, v in {"x": 1, "y": 2}.items()}`.
9. ```python
   from collections import defaultdict
   totals: defaultdict[str, int] = defaultdict(int)
   for o in orders:
       totals[o["user"]] += o["total"]
   print(dict(totals))       # {'ana': 17, 'bo': 5}
   ```
10. A set. Set membership is a hash lookup — O(1) on average — while a list must scan items one by one — O(n).

### Revision checklist

- [ ] I can pick the right structure (list / tuple / set / dict) for a task.
- [ ] I can index and slice any sequence, including negative indexes and steps.
- [ ] I know the main string, list, set and dict methods without looking them up.
- [ ] I know which methods modify in place and return `None`.
- [ ] I understand aliasing vs shallow vs deep copies.
- [ ] I know what "hashable" means and why lists can't be dict keys.
- [ ] I can safely read nested data with `.get()` and group data with `defaultdict`.
- [ ] I know the Big-O of membership, append and insert for lists, sets and dicts.

---

**Previous:** [Part 1 — Fundamentals](01-python-fundamentals.md) · **Next:** [Part 3 — Control Flow and Iteration](03-control-flow-and-iteration.md)
