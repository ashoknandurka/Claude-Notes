# Part 4 — Functions (Concise Notes)

> **Prerequisites:** Parts 1–3. **Python version:** 3.10+ (newer features labelled).
> Concise format: key facts, syntax and examples.

## Contents

- [4.1 Defining and calling functions](#41-defining-and-calling-functions)
- [4.2 Parameters and arguments](#42-parameters-and-arguments)
- [4.3 Positional and keyword arguments](#43-positional-and-keyword-arguments)
- [4.4 Default arguments](#44-default-arguments)
- [4.5 \*args and \*\*kwargs](#45-args-and-kwargs)
- [4.6 Return values](#46-return-values)
- [4.7 Scope (LEGB)](#47-scope-legb)
- [4.8 Local and global variables](#48-local-and-global-variables)
- [4.9 Lambda functions](#49-lambda-functions)
- [4.10 First-class functions](#410-first-class-functions)
- [4.11 Higher-order functions](#411-higher-order-functions)
- [4.12 Closures](#412-closures)
- [4.13 Recursion](#413-recursion)
- [4.14 Decorators](#414-decorators)
- [4.15 Type hints](#415-type-hints)
- [4.16 Docstrings](#416-docstrings)
- [Chapter review](#chapter-review)

---

## 4.1 Defining and calling functions

A **function** is a named, reusable block of code. Defined with `def`; the body is indented.

```python
def greet(name: str) -> str:
    return f"Hello, {name}!"


message = greet("Ana")
print(message)
```

```text
Hello, Ana!
```

- `def name(params):` — header ends with `:`.
- `-> str` and `: str` are optional **type hints** (4.15).
- A function must be defined **before it is called** at runtime (no hoisting like JS `function` declarations).
- A function without `return` returns `None`.

🟨 JS: `function greet(name) { return ... }` / `const greet = (name) => ...` → Python `def`. Arrow-style one-liners → `lambda` (4.9), but `def` is preferred.

---

## 4.2 Parameters and arguments

- **Parameter** — the name in the definition (`name` in `def greet(name)`).
- **Argument** — the value passed in a call (`"Ana"` in `greet("Ana")`).

Python passes arguments by **object reference** ("pass by assignment"): the parameter is bound to the same object. Mutating a mutable argument affects the caller; rebinding the parameter doesn't.

```python
def add_item(cart: list[str], item: str) -> None:
    cart.append(item)        # mutates the caller's list


def reset(cart: list[str]) -> None:
    cart = []                # rebinds local name only


my_cart = ["apple"]
add_item(my_cart, "kiwi")
reset(my_cart)
print(my_cart)
```

```text
['apple', 'kiwi']
```

Same behaviour as passing objects/arrays in JS.

Calling with the wrong number of arguments raises `TypeError` — Python doesn't silently fill missing ones with `undefined`.

---

## 4.3 Positional and keyword arguments

```python
def create_user(name: str, age: int, role: str) -> str:
    return f"{name} ({age}) - {role}"


print(create_user("ana", 25, "admin"))               # positional
print(create_user(role="admin", name="ana", age=25)) # keyword: any order
print(create_user("ana", role="admin", age=25))      # mixed: positional first
```

```text
ana (25) - admin
ana (25) - admin
ana (25) - admin
```

⚠️ Positional arguments must come **before** keyword arguments: `create_user(name="ana", 25, "admin")` → `SyntaxError`.

### Forcing positional-only `/` and keyword-only `*`

```python
def connect(host: str, port: int, /, *, timeout: float = 5.0, ssl: bool = True) -> str:
    return f"{host}:{port} timeout={timeout} ssl={ssl}"


print(connect("db.local", 5432, timeout=2))
# connect(host="db.local", port=5432)   # TypeError: positional-only
# connect("db.local", 5432, 2)          # TypeError: timeout is keyword-only
```

```text
db.local:5432 timeout=2 ssl=True
```

- Parameters before `/` → positional-only.
- Parameters after `*` → keyword-only.

✅ Make boolean/flag parameters keyword-only: `send(msg, *, retry=True)` reads better than `send(msg, True)`.

🟨 JS has no keyword arguments; the equivalent pattern is passing an options object `fn({ timeout: 2 })`.

---

## 4.4 Default arguments

```python
def power(base: float, exponent: float = 2) -> float:
    return base ** exponent


print(power(3), power(3, 3), power(2, exponent=10))
```

```text
9 27 1024
```

Parameters with defaults must come after those without.

### ⚠️ The mutable default trap
Default values are evaluated **once**, when the function is defined — not on each call (JS evaluates them on every call).

```python
def add_tag_bad(tag: str, tags: list[str] = []) -> list[str]:
    tags.append(tag)
    return tags


print(add_tag_bad("a"))
print(add_tag_bad("b"))      # same list reused!


def add_tag(tag: str, tags: list[str] | None = None) -> list[str]:
    if tags is None:
        tags = []            # fresh list each call
    tags.append(tag)
    return tags


print(add_tag("a"))
print(add_tag("b"))
```

```text
['a']
['a', 'b']
['a']
['b']
```

✅ Use `None` as the default for lists, dicts, sets and other mutable objects.

---

## 4.5 \*args and \*\*kwargs

- `*args` collects extra **positional** arguments into a **tuple**.
- `**kwargs` collects extra **keyword** arguments into a **dict**.
- The names are conventions; the `*` / `**` are what matter.

```python
def log(level: str, *args: object, **kwargs: object) -> None:
    print(level, args, kwargs)


log("INFO", "started", 42, user="ana", ip="1.2.3.4")
log("DEBUG")
```

```text
INFO ('started', 42) {'user': 'ana', 'ip': '1.2.3.4'}
DEBUG () {}
```

### Unpacking at call site

```python
def area(width: float, height: float) -> float:
    return width * height


dims = (3, 4)
opts = {"width": 5, "height": 2}
print(area(*dims), area(**opts))
```

```text
12 10
```

### Parameter order

```python
def f(pos_only, /, normal, *args, kw_only, **kwargs): ...
```

### Practical: forwarding arguments in a wrapper

```python
def fetch(url: str, timeout: int = 10, retries: int = 0) -> str:
    return f"GET {url} timeout={timeout} retries={retries}"


def fetch_with_logging(*args, **kwargs) -> str:
    print("calling fetch with", args, kwargs)
    return fetch(*args, **kwargs)


print(fetch_with_logging("https://api.example.com", retries=3))
```

```text
calling fetch with ('https://api.example.com',) {'retries': 3}
GET https://api.example.com timeout=10 retries=3
```

🟨 JS: `...args` (rest) ≈ `*args`; there's no `**kwargs` equivalent — JS uses an options object.

---

## 4.6 Return values

```python
def divide(a: int, b: int) -> tuple[int, int]:
    return a // b, a % b             # returns a tuple


q, r = divide(17, 5)                 # unpack
print(q, r)


def find(items: list[str], target: str) -> int | None:
    for i, item in enumerate(items):
        if item == target:
            return i                 # early exit
    return None                      # explicit "not found"


print(find(["a", "b"], "b"), find(["a"], "z"))


def no_return() -> None:
    x = 1


print(no_return())
```

```text
3 2
1 None
None
```

✅ Be consistent: if a function returns a value on some paths, make the "nothing" path return `None` explicitly.

✅ For many return values, return a `dataclass` or `NamedTuple` instead of a long tuple.

---

## 4.7 Scope (LEGB)

**Scope** = where a name is visible. Python looks up names in this order — **LEGB**:

```text
┌───────────────┬─────────────────────────────────────────────┐
│ Level         │ Meaning                                     │
├───────────────┼─────────────────────────────────────────────┤
│ L — Local     │ Names assigned inside the current function  │
├───────────────┼─────────────────────────────────────────────┤
│ E — Enclosing │ Local names of enclosing (outer) functions  │
├───────────────┼─────────────────────────────────────────────┤
│ G — Global    │ Names at the top level of the module (file) │
├───────────────┼─────────────────────────────────────────────┤
│ B — Built-in  │ Names Python provides: len, print, str, …   │
└───────────────┴─────────────────────────────────────────────┘
```

```python
x = "global"


def outer() -> None:
    x = "enclosing"

    def inner() -> None:
        x = "local"
        print("inner:", x)

    inner()
    print("outer:", x)


outer()
print("module:", x)
```

```text
inner: local
outer: enclosing
module: global
```

Only **functions, classes, modules and comprehensions** create scopes. `if`/`for`/`while`/`with` blocks do **not** (unlike JS `let`/`const`).

---

## 4.8 Local and global variables

**Rule:** if a function **assigns** to a name anywhere in its body, that name is **local** for the whole function.

```python
counter = 0


def increment_bad() -> None:
    counter += 1             # UnboundLocalError: counter is local but not yet assigned


def increment() -> None:
    global counter           # opt in to modifying the module-level name
    counter += 1


increment()
increment()
print(counter)
```

```text
2
```

`nonlocal` does the same for an **enclosing function's** variable:

```python
def make_counter():
    count = 0

    def step() -> int:
        nonlocal count
        count += 1
        return count

    return step


c = make_counter()
print(c(), c(), c())
```

```text
1 2 3
```

- Reading a global without assigning needs no keyword.
- Mutating a global object (`items.append(x)`) needs no keyword — only rebinding does.

✅ Avoid `global`. Pass values in and return results, or use a class for shared state. Module-level **constants** are fine.

---

## 4.9 Lambda functions

A **lambda** is a small anonymous function limited to **one expression** (no statements, no `return` keyword).

```python
square = lambda x: x * x                     # works, but use def for named functions
print(square(5))

users = [{"name": "bo", "age": 31}, {"name": "ana", "age": 25}]
print(sorted(users, key=lambda u: u["age"])[0]["name"])
print(max(["kiwi", "banana", "fig"], key=lambda w: len(w)))
```

```text
25
ana
banana
```

✅ Use lambdas for short inline callbacks (`key=`, `map`, `filter`).
⚠️ Don't assign lambdas to names — PEP 8 recommends `def` (better tracebacks, docstrings, type hints).
⚠️ Lambdas can't contain `if` statements, loops or assignments; a conditional expression is fine: `lambda x: "even" if x % 2 == 0 else "odd"`.

🟨 JS: `(x) => x * x` ≈ `lambda x: x * x`, but JS arrows can have full bodies; Python lambdas can't.

---

## 4.10 First-class functions

Functions are **objects**: they can be stored in variables, data structures, passed as arguments and returned.

```python
def shout(text: str) -> str:
    return text.upper() + "!"


def whisper(text: str) -> str:
    return text.lower() + "..."


speak = shout                     # no parentheses: reference, not call
print(speak("hi"))

styles = {"loud": shout, "quiet": whisper}
print(styles["quiet"]("HELLO"))

print(shout.__name__, callable(shout))
```

```text
HI!
hello...
shout True
```

⚠️ `button_handler = handle_click()` calls the function and stores its result. Use `handle_click` (no parentheses) to store the function itself.

---

## 4.11 Higher-order functions

A **higher-order function** takes a function as an argument and/or returns a function.

```python
from collections.abc import Callable


def apply_twice(func: Callable[[int], int], value: int) -> int:
    return func(func(value))


print(apply_twice(lambda x: x + 3, 10))

nums = [1, 2, 3, 4]
print(list(map(lambda n: n * 10, nums)))
print(list(filter(lambda n: n % 2 == 0, nums)))

from functools import reduce
print(reduce(lambda acc, n: acc * n, nums, 1))
```

```text
16
[10, 20, 30, 40]
[2, 4]
24
```

- `map` and `filter` return **lazy iterators** — wrap in `list()` to see values.
- `reduce` lives in `functools` (not a built-in).
- `Callable[[ArgTypes], ReturnType]` is the type hint for a function.

✅ In Python, prefer comprehensions over `map`/`filter` with lambdas, and built-ins (`sum`, `max`, `any`, `all`, `sorted`) over `reduce`.

```python
nums = [1, 2, 3, 4]
print([n * 10 for n in nums if n % 2 == 0])
```

```text
[20, 40]
```

---

## 4.12 Closures

A **closure** is an inner function that **remembers variables from the enclosing scope**, even after the outer function has returned.

```python
from collections.abc import Callable


def make_multiplier(factor: int) -> Callable[[int], int]:
    def multiply(x: int) -> int:
        return x * factor          # `factor` captured from enclosing scope

    return multiply


double = make_multiplier(2)
triple = make_multiplier(3)
print(double(5), triple(5))
print(double.__closure__[0].cell_contents)   # where the captured value lives
```

```text
10 15
2
```

Use cases: function factories, callbacks with configuration, decorators, simple private state (with `nonlocal`, see 4.8).

### ⚠️ Late binding in loops
Closures capture **variables**, not values. The value is looked up when the function **runs**.

```python
funcs = [lambda: i for i in range(3)]
print([f() for f in funcs])          # all see the final i

funcs = [lambda i=i: i for i in range(3)]   # default arg captures current value
print([f() for f in funcs])
```

```text
[2, 2, 2]
[0, 1, 2]
```

🟨 Same concept as JS closures. JS `let` in loops creates a new binding per iteration, which avoids this trap; Python does not.

---

## 4.13 Recursion

A **recursive** function calls itself. It needs a **base case** that stops the recursion.

```python
def factorial(n: int) -> int:
    if n <= 1:                    # base case
        return 1
    return n * factorial(n - 1)   # recursive case


print(factorial(5))


def total_size(node: dict) -> int:
    """Sum 'size' over a nested folder tree."""
    return node.get("size", 0) + sum(total_size(c) for c in node.get("children", []))


tree = {"size": 1, "children": [{"size": 2}, {"size": 3, "children": [{"size": 4}]}]}
print(total_size(tree))
```

```text
120
10
```

Limits:
- Default recursion limit ≈ 1000 frames (`sys.getrecursionlimit()`); exceeding it raises `RecursionError`.
- Python does **not** optimise tail calls.

✅ Use recursion for naturally recursive data (trees, nested JSON, divide-and-conquer). Use loops for simple repetition.

Memoisation speeds up repeated sub-problems:

```python
from functools import cache


@cache
def fib(n: int) -> int:
    return n if n < 2 else fib(n - 1) + fib(n - 2)


print(fib(80))
```

```text
23416728348467685
```

---

## 4.14 Decorators

A **decorator** is a function that takes a function and returns a new (usually wrapped) function, adding behaviour without changing the original code. `@decorator` above a `def` is shorthand for `func = decorator(func)`.

### Basic pattern

```python
import functools
import time
from collections.abc import Callable
from typing import Any


def timer(func: Callable[..., Any]) -> Callable[..., Any]:
    @functools.wraps(func)                 # keep the original name/docstring
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        start = time.perf_counter()
        result = func(*args, **kwargs)     # call the original
        elapsed = time.perf_counter() - start
        print(f"{func.__name__} took {elapsed:.3f}s")
        return result

    return wrapper


@timer
def slow_add(a: int, b: int) -> int:
    time.sleep(0.1)
    return a + b


print(slow_add(2, 3))
print(slow_add.__name__)
```

```text
slow_add took 0.100s
5
slow_add
```

(The exact time varies slightly.)

How it works:
1. `@timer` runs `slow_add = timer(slow_add)` when the module loads.
2. `slow_add` now refers to `wrapper`, which closes over the original `func`.
3. `*args, **kwargs` forward any arguments.
4. `functools.wraps` copies `__name__`, `__doc__`, etc. — ✅ always use it.

### Decorator with arguments (three levels)

```python
import functools
from collections.abc import Callable
from typing import Any


def retry(times: int) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
    def decorator(func: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(func)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            for attempt in range(1, times + 1):
                try:
                    return func(*args, **kwargs)
                except ValueError as e:
                    print(f"attempt {attempt} failed: {e}")
            raise RuntimeError(f"{func.__name__} failed after {times} attempts")

        return wrapper

    return decorator


calls = {"n": 0}


@retry(times=3)
def flaky() -> str:
    calls["n"] += 1
    if calls["n"] < 3:
        raise ValueError("not yet")
    return "ok"


print(flaky())
```

```text
attempt 1 failed: not yet
attempt 2 failed: not yet
ok
```

`@retry(times=3)` first calls `retry(3)`, which returns the real decorator.

### Common decorators you'll meet

```text
┌───────────────────────────────────┬────────────────────────────────────┐
│ Decorator                         │ Purpose                            │
├───────────────────────────────────┼────────────────────────────────────┤
│ @functools.cache / @lru_cache     │ Memoise results                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ @property, @staticmethod,         │ Class features (Part 5)            │
│ @classmethod                      │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ @dataclass                        │ Generate class boilerplate (Part   │
│                                   │ 5)                                 │
├───────────────────────────────────┼────────────────────────────────────┤
│ @app.get("/path")                 │ FastAPI route registration (Part   │
│                                   │ 12)                                │
├───────────────────────────────────┼────────────────────────────────────┤
│ @pytest.fixture                   │ Test fixtures (Part 11)            │
└───────────────────────────────────┴────────────────────────────────────┘
```

Stacking: decorators apply **bottom-up** — `@a @b def f` means `f = a(b(f))`.

🟨 Similar to TS decorators / Express middleware wrapping a handler. Python decorators work on any function, with no compiler flag.

More depth (class decorators, decorators on methods, typing with `ParamSpec`) in Part 9.

---

## 4.15 Type hints

**Type hints** (annotations) describe expected types. Python **doesn't enforce them at runtime**; tools (mypy, pyright/Pylance) check them, and libraries like FastAPI/Pydantic read them to validate data.

```python
from collections.abc import Callable, Iterable


def average(values: Iterable[float]) -> float:
    items = list(values)
    return sum(items) / len(items) if items else 0.0


def find_user(user_id: int) -> dict[str, str] | None: ...


def apply(f: Callable[[int], str], x: int) -> str:
    return f(x)


print(average([1, 2, 3.5]))
print(average.__annotations__)
```

```text
2.1666666666666665
{'values': collections.abc.Iterable[float], 'return': <class 'float'>}
```

### Cheat sheet

```text
┌───────────────────────────────────┬────────────────────────────────────┐
│ Hint                              │ Meaning                            │
├───────────────────────────────────┼────────────────────────────────────┤
│ int, str, float, bool, None       │ Basic types                        │
├───────────────────────────────────┼────────────────────────────────────┤
│ list[int], dict[str, int],        │ Collections (3.9+ built-in         │
│ set[str]                          │ generics)                          │
├───────────────────────────────────┼────────────────────────────────────┤
│ tuple[int, str] / tuple[int, ...] │ Fixed-length / variable-length     │
│                                   │ tuple                              │
├───────────────────────────────────┼────────────────────────────────────┤
│ X | None                          │ Optional value (3.10+; older:      │
│                                   │ Optional[X])                       │
├───────────────────────────────────┼────────────────────────────────────┤
│ int | str                         │ Either type (older: Union[int,     │
│                                   │ str])                              │
├───────────────────────────────────┼────────────────────────────────────┤
│ Any (from typing)                 │ Opt out of checking                │
├───────────────────────────────────┼────────────────────────────────────┤
│ Callable[[int, str], bool]        │ Function type                      │
├───────────────────────────────────┼────────────────────────────────────┤
│ Iterable[T], Iterator[T],         │ Abstract types from                │
│ Sequence[T], Mapping[K, V]        │ collections.abc — accept more      │
│                                   │ inputs                             │
├───────────────────────────────────┼────────────────────────────────────┤
│ Literal["GET", "POST"]            │ Only these values                  │
├───────────────────────────────────┼────────────────────────────────────┤
│ TypeAlias / type X = ... (3.12+)  │ Name a complex type                │
├───────────────────────────────────┼────────────────────────────────────┤
│ def firstT -> T (3.12+)           │ Generic function                   │
└───────────────────────────────────┴────────────────────────────────────┘
```

```python
from typing import Literal

type UserId = int                                      # 3.12+ type alias


def request(method: Literal["GET", "POST"], user: UserId) -> str:
    return f"{method} /users/{user}"


def first[T](items: list[T]) -> T:                     # 3.12+ generic
    return items[0]


print(request("GET", 7), first(["a", "b"]))
```

```text
GET /users/7 a
```

✅ Annotate function signatures; local variables usually don't need hints (inferred).
✅ Accept abstract types (`Iterable`, `Sequence`), return concrete ones (`list`).
🟨 Very close to TypeScript syntax, but checking is a separate tool run, not a compile step.

---

## 4.16 Docstrings

A **docstring** is a string literal as the first statement of a function, class or module. Stored in `__doc__`, shown by `help()` and IDE tooltips.

```python
def calculate_discount(price: float, percent: float) -> float:
    """Return the price after applying a percentage discount.

    Args:
        price: Original price. Must be non-negative.
        percent: Discount between 0 and 100.

    Returns:
        The discounted price, rounded to 2 decimals.

    Raises:
        ValueError: If percent is outside 0-100.

    Example:
        >>> calculate_discount(200, 15)
        170.0
    """
    if not 0 <= percent <= 100:
        raise ValueError("percent must be between 0 and 100")
    return round(price * (1 - percent / 100), 2)


print(calculate_discount(200, 15))
print(calculate_discount.__doc__.splitlines()[0])
```

```text
170.0
Return the price after applying a percentage discount.
```

Conventions (PEP 257):
- Triple double quotes `"""`.
- First line: one-sentence summary in imperative mood ("Return…", not "Returns…").
- Blank line, then details. Common layouts: **Google style** (above), NumPy style, reStructuredText.
- Don't repeat types already in type hints.

`>>>` examples can be run as tests with `python -m doctest file.py`.

🟨 JS: JSDoc `/** ... */` comments. Python docstrings are real runtime objects.

---

## Chapter review

### Key takeaways
- `def` defines functions; no hoisting; missing `return` → `None`.
- Arguments are passed by object reference: mutation is visible to the caller, rebinding isn't.
- Keyword arguments, `/` (positional-only) and `*` (keyword-only) make calls explicit.
- **Never use mutable defaults** — use `None` and create inside.
- `*args` → tuple, `**kwargs` → dict; `*` / `**` also unpack at call sites.
- Scope lookup is **LEGB**; assigning to a name makes it local; `global`/`nonlocal` opt out.
- Functions are objects: store, pass and return them.
- Closures capture variables (late binding).
- Decorators wrap functions: `@d` ≡ `f = d(f)`; always use `functools.wraps`.
- Type hints are not enforced at runtime but power tooling, FastAPI and Pydantic.

### Important syntax

```python
def f(a, b=2, *args, key, **kwargs) -> int: ...
def g(pos, /, normal, *, kw): ...
f(*seq, **mapping)
lambda x: x * 2
global name; nonlocal name

def deco(func):
    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        return func(*args, **kwargs)
    return wrapper

@functools.cache
def expensive(n: int) -> int: ...

def h(x: int | None = None) -> list[str]: ...
```

### Common mistakes

```text
┌───────────────────────────────────┬────────────────────────────────────┐
│ Mistake                           │ Fix                                │
├───────────────────────────────────┼────────────────────────────────────┤
│ def f(items=[])                   │ def f(items=None) + create inside  │
├───────────────────────────────────┼────────────────────────────────────┤
│ Calling a function before its def │ Define first, or call from main()  │
│ runs                              │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ x += 1 on a global inside a       │ Pass and return, or global x       │
│ function                          │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ Storing handler() instead of      │ No parentheses when passing a      │
│ handler                           │ function                           │
├───────────────────────────────────┼────────────────────────────────────┤
│ Lambdas in loops all returning    │ Bind with a default: lambda i=i: i │
│ the last value                    │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ Decorator without functools.wraps │ Add @functools.wraps(func)         │
├───────────────────────────────────┼────────────────────────────────────┤
│ Forgetting wrapper must return    │ return func(*args, kwargs)         │
│ func's result                     │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ Expecting type hints to be        │ Run mypy/pyright; use Pydantic for │
│ enforced                          │ runtime validation                 │
├───────────────────────────────────┼────────────────────────────────────┤
│ Deep recursion on large inputs    │ Use a loop or explicit stack       │
├───────────────────────────────────┼────────────────────────────────────┤
│ Boolean positional flags: send(m, │ Keyword-only params: send(m, *,    │
│ True, False)                      │ retry=True)                        │
└───────────────────────────────────┴────────────────────────────────────┘
```

### Practice questions

1. What does this print?

    ```python
    def f(x, items=[]):
        items.append(x)
        return items
    f(1); print(f(2))
    ```

2. Write `summarize(*nums)` returning `(min, max, average)` of any number of arguments.
3. What error does this raise, and why?

    ```python
    total = 0
    def add(n):
        total += n
    add(5)
    ```

4. Write `make_greeter(greeting)` returning a function that greets a name, e.g. `make_greeter("Hi")("Ana")` → `"Hi, Ana!"`.
5. Write a decorator `log_calls` that prints the function name and arguments before each call.
6. Sort `["banana", "Apple", "cherry"]` case-insensitively.
7. What's the difference between `def f(a, *, b)` and `def f(a, /, b)`?
8. Write a recursive `flatten(nested)` that turns `[1, [2, [3, 4]], 5]` into `[1, 2, 3, 4, 5]`.
9. Add type hints: a function taking a list of user dicts (string keys and values) and an optional role, returning a list of names.
10. What does `@a` `@b` `def f(): ...` translate to?

### Answers

1. `[1, 2]` — the default list is created once and shared across calls.
2. ```python
   def summarize(*nums: float) -> tuple[float, float, float]:
       if not nums:
           raise ValueError("need at least one number")
       return min(nums), max(nums), sum(nums) / len(nums)

   print(summarize(4, 1, 7))   # (1, 7, 4.0)
   ```
3. `UnboundLocalError` — `total += n` assigns to `total`, making it local, but it's read before assignment. Fix: return a new value (`def add(total, n): return total + n`) or declare `global total`.
4. ```python
   def make_greeter(greeting: str):
       def greet(name: str) -> str:
           return f"{greeting}, {name}!"
       return greet

   print(make_greeter("Hi")("Ana"))   # Hi, Ana!
   ```
5. ```python
   import functools

   def log_calls(func):
       @functools.wraps(func)
       def wrapper(*args, **kwargs):
           print(f"calling {func.__name__} args={args} kwargs={kwargs}")
           return func(*args, **kwargs)
       return wrapper

   @log_calls
   def add(a, b):
       return a + b

   print(add(2, b=3))
   # calling add args=(2,) kwargs={'b': 3}
   # 5
   ```
6. `sorted(["banana", "Apple", "cherry"], key=str.lower)` → `['Apple', 'banana', 'cherry']`. (`str.lower` is passed as a function.)
7. In `f(a, *, b)`, `b` must be passed **by keyword** (`f(1, b=2)`). In `f(a, /, b)`, `a` must be passed **positionally** (`f(1, 2)` or `f(1, b=2)`, but not `f(a=1, b=2)`).
8. ```python
   def flatten(nested: list) -> list:
       result = []
       for item in nested:
           if isinstance(item, list):
               result.extend(flatten(item))   # recursive case
           else:
               result.append(item)            # base case
       return result

   print(flatten([1, [2, [3, 4]], 5]))   # [1, 2, 3, 4, 5]
   ```
9. `def names_by_role(users: list[dict[str, str]], role: str | None = None) -> list[str]: ...`
10. `f = a(b(f))` — the decorator closest to the function is applied first.

### Revision checklist

- [ ] I can define functions with positional, keyword, default, `*args`, `**kwargs`, `/` and `*` parameters.
- [ ] I know why mutable defaults are dangerous and how to fix them.
- [ ] I can explain LEGB and when `global`/`nonlocal` are needed.
- [ ] I can pass functions as values and write higher-order functions.
- [ ] I can write a closure and explain late binding.
- [ ] I can write a recursive function with a base case, and know the recursion limit.
- [ ] I can write a decorator (with and without arguments) using `functools.wraps`.
- [ ] I can annotate functions with modern type hints (`X | None`, `list[int]`, `Callable`).
- [ ] I can write a Google-style docstring.

---

**Previous:** [Part 3 — Control Flow and Iteration](03-control-flow-and-iteration.md) · **Next:** [Part 5 — Object-Oriented Programming](05-object-oriented-programming.md)
