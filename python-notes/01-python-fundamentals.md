# Part 1 — Python Fundamentals

> **Prerequisites:** none. **Assumed background:** you know programming via JavaScript/TypeScript.
> **Python version:** examples work on Python 3.10+ unless labelled otherwise.

## Contents

- [1.1 What is Python?](#11-what-is-python)
- [1.2 What Python is used for](#12-what-python-is-used-for)
- [1.3 Installation and setup](#13-installation-and-setup)
- [1.4 The Python interpreter](#14-the-python-interpreter)
- [1.5 Running Python programs](#15-running-python-programs)
- [1.6 Python files and modules](#16-python-files-and-modules)
- [1.7 Comments](#17-comments)
- [1.8 Variables and naming conventions](#18-variables-and-naming-conventions)
- [1.9 Dynamic typing](#19-dynamic-typing)
- [1.10 Data types](#110-data-types)
- [1.11 Type conversion](#111-type-conversion)
- [1.12 Operators](#112-operators)
- [1.13 Input and output](#113-input-and-output)
- [1.14 String formatting](#114-string-formatting)
- [1.15 Basic debugging](#115-basic-debugging)
- [Chapter review](#chapter-review)

---

## 1.1 What is Python?

### What it is
Python is a **general-purpose, high-level, interpreted, dynamically typed** programming language. It was created by Guido van Rossum and first released in 1991. Its design philosophy is code **readability**: it uses indentation (whitespace) instead of curly braces to define blocks.

Terms defined:

```text
┌───────────────────┬────────────────────────────────────────────────────┐
│ Term              │ Meaning                                            │
├───────────────────┼────────────────────────────────────────────────────┤
│ General-purpose   │ Not tied to one domain; used for web, scripts,     │
│                   │ data, AI, tooling, etc.                            │
├───────────────────┼────────────────────────────────────────────────────┤
│ High-level        │ You don't manage memory or CPU registers yourself. │
├───────────────────┼────────────────────────────────────────────────────┤
│ Interpreted       │ You run source code directly with the python       │
│                   │ program; there is no separate manual compile step  │
│                   │ (like tsc).                                        │
├───────────────────┼────────────────────────────────────────────────────┤
│ Dynamically typed │ Types belong to *values*, not variables, and are   │
│                   │ checked at runtime (like JavaScript).              │
├───────────────────┼────────────────────────────────────────────────────┤
│ Strongly typed    │ Python does *not* silently convert between         │
│                   │ unrelated types (unlike JavaScript). "1" + 1 is an │
│                   │ error.                                             │
└───────────────────┴────────────────────────────────────────────────────┘
```

### Why it exists
Python was designed to be easy to read and write, so that programs are short, clear and maintainable. The guiding principles are summarised in "The Zen of Python" — run `import this` in Python to read it. Two key lines:

> Readability counts.
> There should be one — and preferably only one — obvious way to do it.

### How it works internally
The standard implementation is **CPython** (written in C). When you run a `.py` file:

```mermaid
flowchart LR
    A[source.py] --> B[Compiler: parse to AST]
    B --> C[Bytecode .pyc]
    C --> D[Python Virtual Machine executes bytecode]
```

1. The source is parsed and compiled into **bytecode** — a low-level, platform-independent instruction set.
2. Bytecode for imported modules is cached in `__pycache__/*.pyc` files so later runs start faster.
3. The **Python Virtual Machine (PVM)** executes the bytecode one instruction at a time.

This is similar to Node.js, where V8 parses JavaScript to bytecode. The difference: V8 uses an aggressive JIT (just-in-time) compiler, so JS is usually faster for CPU-heavy work. CPython 3.13+ includes an experimental JIT, but it's off by default. Python makes up for raw speed by calling C/C++/Rust libraries (NumPy, Pydantic-core, etc.).

Other implementations exist (PyPy, Jython, MicroPython), but "Python" in this handbook means CPython.

### Python 2 vs Python 3
Python 2 reached end of life on 1 January 2020. **Always use Python 3.** If you see `print "hello"` (no parentheses) in old tutorials, that is Python 2 — ignore it.

### 🟨 JS/TS comparison

```text
┌───────────────────────┬───────────────────────┬────────────────────────┐
│ Aspect                │ Python                │ JavaScript /           │
│                       │                       │ TypeScript             │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Blocks                │ Indentation           │ { }                    │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Statement end         │ Newline               │ ; (optional)           │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Typing                │ Dynamic + strong      │ Dynamic + weak (TS     │
│                       │                       │ adds static types)     │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Optional static types │ Type hints + external │ TypeScript compiler    │
│                       │ checker               │                        │
│                       │ (mypy/pyright)        │                        │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Main runtime          │ CPython               │ V8 (Node.js), browsers │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Package manager       │ pip / uv / Poetry     │ npm / yarn / pnpm      │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Concurrency default   │ Synchronous; asyncio  │ Event loop is always   │
│                       │ is opt-in             │ present                │
└───────────────────────┴───────────────────────┴────────────────────────┘
```

---

## 1.2 What Python is used for

```text
┌───────────────────────┬───────────────────────┬────────────────────────┐
│ Domain                │ Typical tools         │ Notes                  │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Backend / APIs        │ FastAPI, Django,      │ Part 12                │
│                       │ Flask                 │                        │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Automation &          │ stdlib (pathlib,      │ Replaces bash/Node     │
│ scripting             │ subprocess, shutil)   │ scripts                │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Data analysis         │ Pandas, NumPy,        │ Part 13                │
│                       │ Polars, Jupyter       │                        │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ AI / ML / LLM         │ PyTorch,              │ Python is the dominant │
│                       │ scikit-learn, LLM     │ AI language            │
│                       │ SDKs, LangChain       │                        │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ DevOps / infra        │ Ansible, AWS CDK,     │                        │
│                       │ boto3                 │                        │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Testing / QA          │ pytest, Playwright    │                        │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ CLI tools             │ argparse, Typer,      │                        │
│                       │ Click                 │                        │
├───────────────────────┼───────────────────────┼────────────────────────┤
│ Scientific computing  │ SciPy, Jupyter        │                        │
└───────────────────────┴───────────────────────┴────────────────────────┘
```

**When Python is not the best choice:** browser front-end code (use JS/TS), mobile apps, very latency-sensitive systems (games engines, high-frequency trading), or CPU-bound work that can't use native libraries.

---

## 1.3 Installation and setup

### Step 1 — Check if Python is installed

```bash
python3 --version
```

Expected output (version will vary):

```text
Python 3.12.3
```

On Windows, the command is usually `python` or `py`. On macOS/Linux, `python` may not exist or may be an old version, so use `python3`.

### Step 2 — Install Python

```text
┌─────────────────────────────┬──────────────────────────────────────────┐
│ OS                          │ Recommended method                       │
├─────────────────────────────┼──────────────────────────────────────────┤
│ Windows                     │ Installer from python.org/downloads. ✅   │
│                             │ Tick "Add python.exe to PATH".           │
├─────────────────────────────┼──────────────────────────────────────────┤
│ macOS                       │ Installer from python.org, or brew       │
│                             │ install python                           │
├─────────────────────────────┼──────────────────────────────────────────┤
│ Linux (Ubuntu/Debian)       │ Usually pre-installed. sudo apt install  │
│                             │ python3 python3-venv python3-pip         │
├─────────────────────────────┼──────────────────────────────────────────┤
│ Any OS (modern alternative) │ uv: uv python install — a fast tool that │
│                             │ manages Python versions, like nvm for    │
│                             │ Node                                     │
└─────────────────────────────┴──────────────────────────────────────────┘
```

✅ Install the **latest stable Python 3 release**. Avoid versions that are past end-of-life (check python.org's "Status of Python versions" page).

⚠️ On Linux/macOS, don't modify or uninstall the **system Python** — the OS depends on it. Install packages inside a **virtual environment** (Part 7) instead of globally.

### Step 3 — Editor setup (VS Code)

1. Install the **Python** extension (by Microsoft). It includes Pylance (autocomplete + type checking).
2. Install the **Ruff** extension (linter + formatter; Part 11).
3. `Ctrl+Shift+P` → **Python: Select Interpreter** to pick which Python (or virtual env) VS Code uses.

### Step 4 — Create a project with a virtual environment (preview of Part 7)

A **virtual environment** is an isolated folder containing its own Python and packages — the equivalent of a project's `node_modules`, but it also pins the interpreter.

```bash
mkdir hello-python && cd hello-python
python3 -m venv .venv            # create the environment
source .venv/bin/activate        # macOS/Linux
# .venv\Scripts\activate         # Windows (PowerShell / cmd)
python --version                 # now refers to the venv's Python
```

---

## 1.4 The Python interpreter

### What it is
The **interpreter** is the `python` program that reads and executes Python code. It can run in two modes:

1. **Script mode** — runs a file: `python app.py`
2. **Interactive mode (REPL)** — Read–Eval–Print Loop. You type a line, it executes immediately and prints the result. Like running `node` with no arguments.

### Using the REPL

```bash
python3
```

```python
>>> 2 + 3
5
>>> name = "Ashok"
>>> name.upper()
'ASHOK'
>>> help(len)          # built-in documentation
>>> exit()             # or Ctrl+D (macOS/Linux), Ctrl+Z then Enter (Windows)
```

- `>>>` is the primary prompt. `...` appears when Python expects more lines (e.g. inside an `if` block).
- In the REPL, the value of an **expression** is printed automatically. In a script it is **not** — you must call `print()`.
- `_` holds the result of the last expression in the REPL.

Useful REPL helpers:

```text
┌───────────┬─────────────────────────────────────────┐
│ Function  │ Purpose                                 │
├───────────┼─────────────────────────────────────────┤
│ help(obj) │ Show documentation                      │
├───────────┼─────────────────────────────────────────┤
│ dir(obj)  │ List an object's attributes and methods │
├───────────┼─────────────────────────────────────────┤
│ type(obj) │ Show the object's type                  │
└───────────┴─────────────────────────────────────────┘
```

Python 3.13+ ships a much improved REPL (colour, multi-line editing). For an even better REPL, `pip install ipython` and run `ipython`. **Jupyter notebooks** (`.ipynb`) are an interactive cell-based environment widely used in data/AI work.

---

## 1.5 Running Python programs

Create `hello.py`:

```python
print("Hello, Python!")
```

Run it:

```bash
python3 hello.py
```

Output:

```text
Hello, Python!
```

### Ways to run Python

```text
┌────────────────────────┬────────────────────────┬────────────────────┐
│ Command                │ What it does           │ Node.js equivalent │
├────────────────────────┼────────────────────────┼────────────────────┤
│ python app.py          │ Run a file             │ node app.js        │
├────────────────────────┼────────────────────────┼────────────────────┤
│ python -m module_name  │ Run a module (by its   │ npx tool (roughly) │
│                        │ import name) as a      │                    │
│                        │ script                 │                    │
├────────────────────────┼────────────────────────┼────────────────────┤
│ python -c "print(1+1)" │ Run a one-line program │ node -e            │
│                        │                        │ "console.log(1+1)" │
├────────────────────────┼────────────────────────┼────────────────────┤
│ python -i app.py       │ Run the file, then     │ node -i +          │
│                        │ open a REPL with its   │ require()          │
│                        │ variables              │                    │
├────────────────────────┼────────────────────────┼────────────────────┤
│ python                 │ Start the interactive  │ node               │
│                        │ REPL                   │                    │
└────────────────────────┴────────────────────────┴────────────────────┘
```

`python -m` is important. Examples:

```bash
python -m venv .venv       # run the venv module
python -m pip install requests
python -m http.server 8000 # instant static file server
python -m json.tool data.json  # pretty-print JSON
```

✅ Prefer `python -m pip` over a bare `pip`: it guarantees pip installs into the same Python you are running.

### Program structure: no `main()` required
Python executes a file **top to bottom**. There is no required entry function. A common convention (explained fully in Part 7) is:

```python
def main() -> None:
    print("Program starts here")


if __name__ == "__main__":
    main()
```

`__name__` equals `"__main__"` only when the file is run directly — not when it is imported. This prevents code from running on import.

### Shebang (macOS/Linux)

```python
#!/usr/bin/env python3
print("Run me as ./script.py")
```

```bash
chmod +x script.py
./script.py
```

---

## 1.6 Python files and modules

### Definitions
- A **module** is a single `.py` file. Its name is the filename without `.py`.
- A **package** is a directory of modules (usually containing `__init__.py`). Covered in Part 7.
- **Importing** loads a module and gives you access to its names (functions, classes, variables).

### Example

```text
project/
├── greetings.py
└── main.py
```

`greetings.py`:

```python
DEFAULT_NAME = "World"


def greet(name: str = DEFAULT_NAME) -> str:
    return f"Hello, {name}!"
```

`main.py`:

```python
import greetings                    # import the whole module
from greetings import greet         # import a specific name

print(greetings.greet("Ashok"))
print(greet())
print(greetings.DEFAULT_NAME)
```

Run `python main.py` from inside `project/`:

```text
Hello, Ashok!
Hello, World!
World
```

Line by line:
1. `import greetings` runs `greetings.py` once and binds the module object to the name `greetings`.
2. `from greetings import greet` binds just the function `greet` into the current module.
3. `greetings.greet("Ashok")` — access via the module name (dot notation).

### 🟨 JS/TS comparison

```text
┌───────────────────────────────────┬────────────────────────────────────┐
│ Python                            │ JavaScript (ESM)                   │
├───────────────────────────────────┼────────────────────────────────────┤
│ import greetings                  │ import * as greetings from         │
│                                   │ "./greetings.js"                   │
├───────────────────────────────────┼────────────────────────────────────┤
│ from greetings import greet       │ import { greet } from              │
│                                   │ "./greetings.js"                   │
├───────────────────────────────────┼────────────────────────────────────┤
│ from greetings import greet as hi │ import { greet as hi } from        │
│                                   │ "./greetings.js"                   │
├───────────────────────────────────┼────────────────────────────────────┤
│ Everything at module top level is │ Only things marked export          │
│ importable                        │                                    │
├───────────────────────────────────┼────────────────────────────────────┤
│ Names starting with _ are         │ Not exported = private             │
│ "private by convention"           │                                    │
└───────────────────────────────────┴────────────────────────────────────┘
```

⚠️ **Never name your file the same as a standard-library or installed module** (e.g. `random.py`, `json.py`, `requests.py`). Your file will shadow the real module and imports will break in confusing ways.

---

## 1.7 Comments

### Syntax

```python
# A single-line comment starts with a hash.

x = 10  # An inline comment: at least two spaces before the #.

# Python has no multi-line comment syntax.
# Use several single-line comments,
# like this.


def area(radius: float) -> float:
    """Return the area of a circle with the given radius.

    This triple-quoted string is a *docstring*, not a comment.
    Python stores it as the function's documentation (area.__doc__).
    """
    return 3.14159 * radius ** 2
```

- `#` → comment, ignored by the interpreter.
- `"""…"""` → a string literal. When it is the first statement in a module, function or class, it becomes a **docstring** (documentation, readable via `help()`). Docstrings are covered in Part 4.

⚠️ Don't use triple-quoted strings as general "block comments" in the middle of code. It works (the string is evaluated and discarded) but it's misleading; use `#`.

✅ Comments should explain **why**, not **what**. Good code explains *what* through clear names.

```python
# Bad: increments i
i += 1

# Good: skip the CSV header row
i += 1
```

🟨 JS: `//` → `#`. `/* */` → several `#` lines. JSDoc `/** */` → docstring `""" """`.

---

## 1.8 Variables and naming conventions

### What a variable is in Python
A **variable** is a **name that refers to an object**. Python variables are labels/references, not boxes that contain values. Assignment binds a name to an object.

```python
age = 30
```

This creates an `int` object `30` and binds the name `age` to it. There is **no `let`, `const` or `var`** — the first assignment creates the variable.

```mermaid
flowchart LR
    age((age)) --> obj["int object: 30"]
```

### Assignment patterns

```python
# Basic
name = "Ashok"
count = 0

# Multiple assignment (tuple unpacking)
x, y = 10, 20
print(x, y)            # 10 20

# Swap without a temp variable
x, y = y, x
print(x, y)            # 20 10

# Same value to several names
a = b = c = 0

# Augmented assignment
count += 1             # count = count + 1
count *= 3

# Unpacking with *
first, *rest = [1, 2, 3, 4]
print(first, rest)     # 1 [2, 3, 4]
```

Output:

```text
10 20
20 10
1 [2, 3, 4]
```

⚠️ Python has **no `++` or `--`**. `count++` is a `SyntaxError`. Use `count += 1`.

### Constants
Python has no `const` keyword. By convention, a name in `UPPER_SNAKE_CASE` means "don't reassign this":

```python
MAX_RETRIES = 3
API_BASE_URL = "https://api.example.com"
```

Nothing enforces this at runtime. Type checkers can enforce it with `typing.Final`:

```python
from typing import Final

MAX_RETRIES: Final = 3
```

### Naming rules (enforced by the language)
- Can contain letters, digits and `_`. Cannot start with a digit.
- Case-sensitive: `name` and `Name` are different.
- Cannot be a **keyword**. See the list with:

```python
import keyword
print(keyword.kwlist)
```

Common keywords: `False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield`.

### Naming conventions (PEP 8 — the official style guide)

```text
┌────────────────┬──────────────────┬─────────────────┬──────────────────┐
│ Kind           │ Convention       │ Example         │ JS equivalent    │
├────────────────┼──────────────────┼─────────────────┼──────────────────┤
│ Variable,      │ snake_case       │ user_count,     │ camelCase        │
│ function,      │                  │ get_user()      │                  │
│ method         │                  │                 │                  │
├────────────────┼──────────────────┼─────────────────┼──────────────────┤
│ Class          │ PascalCase       │ UserProfile     │ PascalCase       │
├────────────────┼──────────────────┼─────────────────┼──────────────────┤
│ Constant       │ UPPER_SNAKE_CASE │ MAX_SIZE        │ UPPER_SNAKE_CASE │
├────────────────┼──────────────────┼─────────────────┼──────────────────┤
│ Module (file)  │ short snake_case │ user_service.py │ userService.js   │
├────────────────┼──────────────────┼─────────────────┼──────────────────┤
│ "Internal"     │ leading _        │ _cache          │ #private / no    │
│ name           │                  │                 │ export           │
├────────────────┼──────────────────┼─────────────────┼──────────────────┤
│ Avoid keyword  │ trailing _       │ class_, type_   │ —                │
│ clash          │                  │                 │                  │
├────────────────┼──────────────────┼─────────────────┼──────────────────┤
│ Special        │ __name__         │ __init__        │ —                │
│ ("dunder")     │                  │                 │                  │
└────────────────┴──────────────────┴─────────────────┴──────────────────┘
```

⚠️ Don't use built-in names as variables: `list`, `dict`, `str`, `id`, `type`, `input`, `sum`, `max`. It **shadows** the built-in:

```python
list = [1, 2, 3]
list("abc")   # TypeError: 'list' object is not callable
```

✅ Use descriptive names: `user_emails`, not `ue` or `data2`.

---

## 1.9 Dynamic typing

### What it is
In Python, **values have types; variable names do not**. A name can be rebound to a value of any type.

```python
value = 42
print(type(value))     # <class 'int'>

value = "forty-two"
print(type(value))     # <class 'str'>
```

```text
<class 'int'>
<class 'str'>
```

### Dynamic but STRONG typing
This is the most important difference from JavaScript. Python **does not implicitly convert** between unrelated types:

```python
print("Age: " + 30)
```

```text
TypeError: can only concatenate str (not "int") to str
```

Fix — convert explicitly:

```python
print("Age: " + str(30))   # Age: 30
print(f"Age: {30}")         # Age: 30  (preferred: f-string)
```

```text
┌───────────────────┬───────────────────┬──────────────────────────┐
│ Expression        │ JavaScript        │ Python                   │
├───────────────────┼───────────────────┼──────────────────────────┤
│ "5" + 1           │ "51"              │ TypeError                │
├───────────────────┼───────────────────┼──────────────────────────┤
│ "5" * 2           │ 10                │ "55" (string repetition) │
├───────────────────┼───────────────────┼──────────────────────────┤
│ [] + {}           │ "[object Object]" │ TypeError                │
├───────────────────┼───────────────────┼──────────────────────────┤
│ 1 == "1"          │ true              │ False                    │
├───────────────────┼───────────────────┼──────────────────────────┤
│ null == undefined │ true              │ Python has only None     │
└───────────────────┴───────────────────┴──────────────────────────┘
```

### Checking types at runtime

```python
x = 3.5
print(type(x))                    # <class 'float'>
print(type(x) is float)           # True
print(isinstance(x, float))       # True
print(isinstance(x, (int, float)))# True — any of several types
```

✅ Prefer `isinstance()` over `type(x) == …` because `isinstance` respects inheritance (e.g. `isinstance(True, int)` is `True` since `bool` is a subclass of `int`).

### Type hints (preview of Part 4)
You can **annotate** types, similar to TypeScript. Python itself **does not enforce them at runtime**; tools like **mypy**, **pyright** (used by VS Code's Pylance) check them statically.

```python
name: str = "Ashok"
age: int = 30
scores: list[int] = [90, 85]


def greet(name: str) -> str:
    return f"Hi {name}"


age = "thirty"   # Runs fine! But the type checker reports an error.
```

✅ Use type hints in all non-trivial code. It gives you a TypeScript-like editor experience.

---

## 1.10 Data types

### Overview of built-in types

```text
┌──────────┬────────────────┬────────────────┬──────────┬────────────────┐
│ Category │ Type           │ Example        │ Mutable? │ JS equivalent  │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Numeric  │ int            │ 42, -7,        │ No       │ number /       │
│          │                │ 1_000_000      │          │ bigint         │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Numeric  │ float          │ 3.14, 1e-3     │ No       │ number         │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Numeric  │ complex        │ 2+3j           │ No       │ —              │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Boolean  │ bool           │ True, False    │ No       │ boolean        │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Text     │ str            │ "hello", 'hi'  │ No       │ string         │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Null     │ NoneType       │ None           │ No       │ null /         │
│          │                │                │          │ undefined      │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Sequence │ list           │ [1, 2, 3]      │ Yes      │ Array          │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Sequence │ tuple          │ (1, 2, 3)      │ No       │ (readonly      │
│          │                │                │          │ tuple in TS)   │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Sequence │ range          │ range(5)       │ No       │ —              │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Mapping  │ dict           │ {"a": 1}       │ Yes      │ Object / Map   │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Set      │ set            │ {1, 2, 3}      │ Yes      │ Set            │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Set      │ frozenset      │ frozenset({1,  │ No       │ —              │
│          │                │ 2})            │          │                │
├──────────┼────────────────┼────────────────┼──────────┼────────────────┤
│ Binary   │ bytes,         │ b"abc"         │ No / Yes │ Uint8Array,    │
│          │ bytearray      │                │          │ Buffer         │
└──────────┴────────────────┴────────────────┴──────────┴────────────────┘
```

**Mutable** = the object can be changed in place after creation. **Immutable** = it cannot; "changing" it creates a new object. This matters a lot (Part 9).

Collections (`list`, `tuple`, `dict`, `set`, `str` in depth) are covered in Part 2. This section covers the scalar types.

### `int` — integers

```python
a = 42
big = 10 ** 30              # arbitrary precision — no overflow
readable = 1_000_000        # underscores for readability
hex_val = 0xFF              # 255
bin_val = 0b1010            # 10
oct_val = 0o17              # 15

print(big)
print(readable, hex_val, bin_val, oct_val)
```

```text
1000000000000000000000000000000
1000000 255 10 15
```

🟨 Python `int` has **unlimited precision** — like JS `BigInt` but used by default. No `Number.MAX_SAFE_INTEGER` problem.

### `float` — floating-point numbers
A 64-bit IEEE 754 double — **identical to JS `number`**, including the same rounding quirks.

```python
print(0.1 + 0.2)                  # 0.30000000000000004
print(0.1 + 0.2 == 0.3)           # False

import math
print(math.isclose(0.1 + 0.2, 0.3))  # True — compare floats this way

print(float("inf"), float("nan"))  # inf nan
```

✅ For money, use `decimal.Decimal` (exact decimal arithmetic), not `float`:

```python
from decimal import Decimal
print(Decimal("0.1") + Decimal("0.2"))   # 0.3
```

⚠️ Pass a **string** to `Decimal`. `Decimal(0.1)` captures the float's inexact binary value.

### `bool` — booleans
Values are `True` and `False` — **capitalised**. `true` is a `NameError`.

`bool` is a subclass of `int`: `True == 1`, `False == 0`.

```python
print(True + True)        # 2
print(sum([True, False, True]))  # 2 — handy for counting matches
```

#### Truthiness
Every object is either "truthy" or "falsy" in a boolean context (`if`, `while`, `and`, `or`, `not`).

**Falsy values in Python:**
`False`, `None`, `0`, `0.0`, `0j`, `""` (empty string), `[]`, `()`, `{}`, `set()`, `range(0)`.

Everything else is truthy.

```text
┌──────────────────────┬────────────┬────────┐
│ Value                │ JavaScript │ Python │
├──────────────────────┼────────────┼────────┤
│ Empty array/list []  │ truthy     │ falsy  │
├──────────────────────┼────────────┼────────┤
│ Empty object/dict {} │ truthy     │ falsy  │
├──────────────────────┼────────────┼────────┤
│ "0"                  │ truthy     │ truthy │
├──────────────────────┼────────────┼────────┤
│ NaN                  │ falsy      │ truthy │
└──────────────────────┴────────────┴────────┘
```

```python
items = []
if not items:
    print("No items")      # idiomatic emptiness check
```

```text
No items
```

✅ Use `if items:` / `if not items:` for emptiness instead of `if len(items) == 0:`.

### `str` — strings (intro; full coverage in Part 2)

```python
single = 'hello'
double = "hello"                 # same thing; pick one style and be consistent
multi = """Line 1
Line 2"""
raw = r"C:\new\folder"           # raw string: backslashes not treated as escapes
escaped = "Tab:\tNewline:\nEnd"

print(len("hello"))               # 5
print("hello"[0], "hello"[-1])    # h o
```

Strings are **immutable** sequences of Unicode characters. There is no separate `char` type — a single character is a string of length 1.

### `None`
`None` is Python's single "no value" object (type `NoneType`). It replaces both JS `null` and `undefined`. Functions with no `return` return `None`.

```python
result = None

if result is None:          # ✅ always use `is` / `is not` with None
    print("No result yet")
```

```text
No result yet
```

⚠️ Don't write `if result == None:` — use `is None`. (`==` can be overridden by classes; `is` checks identity and `None` is a singleton.)

---

## 1.11 Type conversion

### What it is
Converting a value of one type into another. Python does very little **implicit** conversion (only between numeric types, e.g. `int + float → float`). Everything else is **explicit**, by calling the type as a function.

### Implicit (numeric only)

```python
print(3 + 2.0)       # 5.0  (int promoted to float)
print(True + 1)      # 2    (bool is an int)
```

### Explicit conversion functions

```text
┌──────────────┬──────────────────┬──────────────────┬───────────────────┐
│ Function     │ Converts to      │ Example          │ Result            │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ int(x)       │ integer          │ int("42"),       │ 42, 3 (truncates  │
│              │                  │ int(3.9)         │ toward 0)         │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ int(s, base) │ integer from     │ int("ff", 16),   │ 255, 5            │
│              │ base             │ int("101", 2)    │                   │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ float(x)     │ float            │ float("3.14"),   │ 3.14, 2.0         │
│              │                  │ float(2)         │                   │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ str(x)       │ string           │ str(42),         │ "42", "None"      │
│              │                  │ str(None)        │                   │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ bool(x)      │ boolean          │ bool(0),         │ False, True       │
│              │ (truthiness)     │ bool("hi")       │                   │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ list(x)      │ list             │ list("abc")      │ ['a', 'b', 'c']   │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ tuple(x)     │ tuple            │ tuple([1, 2])    │ (1, 2)            │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ set(x)       │ set              │ set([1, 1, 2])   │ {1, 2}            │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ dict(x)      │ dict             │ dict([("a", 1)]) │ {'a': 1}          │
├──────────────┼──────────────────┼──────────────────┼───────────────────┤
│ round(x, n)  │ rounded number   │ round(3.14159,   │ 3.14              │
│              │                  │ 2)               │                   │
└──────────────┴──────────────────┴──────────────────┴───────────────────┘
```

### Practical example: parsing user input safely

```python
def parse_age(raw: str) -> int | None:
    """Convert raw text to an age, or return None if invalid."""
    try:
        age = int(raw.strip())
    except ValueError:
        return None
    if age < 0 or age > 150:
        return None
    return age


print(parse_age(" 42 "))
print(parse_age("forty"))
print(parse_age("-5"))
```

```text
42
None
None
```

Line by line:
1. `int | None` — return type hint: an int or None *(the `X | Y` syntax needs 3.10+)*.
2. `raw.strip()` removes leading/trailing whitespace.
3. `int(...)` raises `ValueError` if the text isn't a valid integer; `try/except` catches it (Part 6).
4. Range check, then return.

### Common mistakes

```python
int("3.5")        # ⚠️ ValueError — int() won't parse a float string
int(float("3.5")) # ✅ 3

bool("False")     # ⚠️ True! Any non-empty string is truthy
"false".lower() in ("true", "1", "yes")  # ✅ parse booleans explicitly → False

round(2.5)        # ⚠️ 2, not 3 — Python uses "banker's rounding" (round half to even)
round(3.5)        # 4
```

🟨 JS comparison: `parseInt("42px")` returns `42`; Python's `int("42px")` raises `ValueError`. Python fails loudly instead of guessing — usually a good thing.

---

## 1.12 Operators

### Arithmetic

```text
┌──────────┬──────────────────────────────┬─────────────────┬──────────┐
│ Operator │ Meaning                      │ Example         │ Result   │
├──────────┼──────────────────────────────┼─────────────────┼──────────┤
│ +        │ add                          │ 7 + 2           │ 9        │
├──────────┼──────────────────────────────┼─────────────────┼──────────┤
│ -        │ subtract                     │ 7 - 2           │ 5        │
├──────────┼──────────────────────────────┼─────────────────┼──────────┤
│ *        │ multiply                     │ 7 * 2           │ 14       │
├──────────┼──────────────────────────────┼─────────────────┼──────────┤
│ /        │ true division (always float) │ 7 / 2, 6 / 2    │ 3.5, 3.0 │
├──────────┼──────────────────────────────┼─────────────────┼──────────┤
│ //       │ floor division               │ 7 // 2, -7 // 2 │ 3, -4    │
├──────────┼──────────────────────────────┼─────────────────┼──────────┤
│ %        │ modulo (remainder)           │ 7 % 2, -7 % 2   │ 1, 1     │
├──────────┼──────────────────────────────┼─────────────────┼──────────┤
│          │ power                        │ 2  10           │ 1024     │
├──────────┼──────────────────────────────┼─────────────────┼──────────┤
│ -x       │ negation                     │ -5              │ -5       │
└──────────┴──────────────────────────────┴─────────────────┴──────────┘
```

⚠️ `//` rounds **down** (towards negative infinity), not towards zero. `-7 // 2` is `-4`. JS `Math.trunc(-7/2)` is `-3`.

⚠️ `%` result takes the sign of the **divisor** in Python: `-7 % 2 == 1`, but in JS `-7 % 2 === -1`.

`divmod(a, b)` returns both: `divmod(17, 5)` → `(3, 2)`.

### Comparison

```text
┌─────────────┬────────────────────────────────────┐
│ Operator    │ Meaning                            │
├─────────────┼────────────────────────────────────┤
│ == / !=     │ equal / not equal (value equality) │
├─────────────┼────────────────────────────────────┤
│ < > <= >=   │ ordering                           │
├─────────────┼────────────────────────────────────┤
│ is / is not │ identity — same object in memory   │
└─────────────┴────────────────────────────────────┘
```

Python has **no `===`**. `==` never does type coercion, so it behaves like JS `===`.

```python
print(1 == 1.0)          # True  (numeric values are equal)
print(1 == "1")          # False (no coercion)
print([1, 2] == [1, 2])  # True  (compares contents! JS would give false)

a = [1, 2]
b = [1, 2]
print(a == b)            # True  — same value
print(a is b)            # False — different objects
```

**Chained comparisons** — a Python feature:

```python
age = 25
print(18 <= age < 65)    # True — same as (18 <= age) and (age < 65)
```

### Logical

```text
┌────────┬────────────┐
│ Python │ JavaScript │
├────────┼────────────┤
│ and    │ &&         │
├────────┼────────────┤
│ or     │ ||         │
├────────┼────────────┤
│ not    │ !          │
└────────┴────────────┘
```

Like JS, `and`/`or` **short-circuit** and **return one of the operands**, not necessarily a bool:

```python
name = "" or "Anonymous"
print(name)                 # Anonymous

user = None
print(user and user.name)   # None — right side never evaluated
```

⚠️ `x or default` replaces **any** falsy value (`0`, `""`, `[]`). Python has no `??` operator. If `0` is a valid value, be explicit:

```python
timeout = 0
value = timeout if timeout is not None else 30   # keeps 0
```

### Assignment

`=  +=  -=  *=  /=  //=  %=  **=` and bitwise forms (`&=  |=  ^=  >>=  <<=`).

**Walrus operator `:=`** *(3.8+)* — assigns inside an expression:

```python
data = [1, 2, 3, 4, 5]
if (n := len(data)) > 3:
    print(f"List is long ({n} elements)")
```

```text
List is long (5 elements)
```

### Membership and identity

```python
print("a" in "apple")            # True  (substring)
print(3 in [1, 2, 3])            # True  (list element)
print("key" in {"key": 1})       # True  (dict KEY, not value)
print(5 not in [1, 2])           # True
```

🟨 JS: `arr.includes(x)`, `str.includes(s)`, `key in obj` → all just `in` in Python.

### Bitwise
`&` (and), `|` (or), `^` (xor), `~` (not), `<<`, `>>` — same as JS but on arbitrary-precision ints. Also `|` is reused for set union, dict merge *(3.9+)* and type unions *(3.10+)*.

### Precedence (high → low, simplified)

1. `()` parentheses
2. `**` (right-associative: `2 ** 3 ** 2 == 2 ** 9 == 512`)
3. unary `-x`, `+x`, `~x`
4. `*  /  //  %`
5. `+  -`
6. `<<  >>`, then `&`, then `^`, then `|`
7. comparisons, `in`, `not in`, `is`, `is not`
8. `not`
9. `and`
10. `or`
11. conditional expression `x if c else y`
12. `:=`

⚠️ `-2 ** 2` is `-4` (power binds tighter than unary minus). Write `(-2) ** 2` for `4`.

✅ When in doubt, add parentheses for readability.

---

## 1.13 Input and output

### `print()`

Signature (simplified): `print(*objects, sep=" ", end="\n", file=sys.stdout, flush=False)`

```python
print("Hello")
print("a", "b", "c")                 # multiple values separated by spaces
print("a", "b", "c", sep="-")        # custom separator
print("No newline", end="")          # custom line ending
print(" ← continued")
print()                               # empty line
print("Total:", 42, True, None)      # any types; str() is applied automatically
```

```text
Hello
a b c
a-b-c
No newline ← continued

Total: 42 True None
```

Printing to standard error:

```python
import sys
print("Something went wrong", file=sys.stderr)
```

🟨 JS: `console.log(a, b)` ≈ `print(a, b)`. `console.error` ≈ `print(..., file=sys.stderr)`. For real applications use the `logging` module (Part 6), not `print`.

### `input()`

`input(prompt)` displays `prompt`, waits for the user to press Enter and **always returns a `str`** (without the trailing newline).

```python
name = input("What is your name? ")
age_text = input("How old are you? ")
age = int(age_text)                  # convert explicitly

print(f"Hello {name}, next year you'll be {age + 1}.")
```

Sample session:

```text
What is your name? Ashok
How old are you? 30
Hello Ashok, next year you'll be 31.
```

⚠️ `input("Age: ") + 1` → `TypeError`. Input is always a string.

### Practical example: simple CLI calculator

```python
def main() -> None:
    raw_a = input("First number: ")
    raw_b = input("Second number: ")
    try:
        a = float(raw_a)
        b = float(raw_b)
    except ValueError:
        print("Please enter valid numbers.")
        return

    print(f"{a} + {b} = {a + b}")
    print(f"{a} / {b} = {a / b:.2f}" if b != 0 else "Cannot divide by zero")


if __name__ == "__main__":
    main()
```

Sample run:

```text
First number: 10
Second number: 3
10.0 + 3.0 = 13.0
10.0 / 3.0 = 3.33
```

For real command-line tools, prefer command-line arguments (`sys.argv`, `argparse` — Part 10) over interactive `input()`.

---

## 1.14 String formatting

### f-strings (recommended)
An **f-string** (formatted string literal, *3.6+*) is a string prefixed with `f`. Expressions inside `{}` are evaluated and inserted. It's the equivalent of JS template literals `` `Hello ${name}` ``.

```python
name = "Ashok"
items = 3
price = 49.5

print(f"Hello, {name}!")
print(f"{items} items cost {items * price}")
print(f"Upper: {name.upper()}")
```

```text
Hello, Ashok!
3 items cost 148.5
Upper: ASHOK
```

### Format specifiers
Syntax: `{expression:format_spec}`.

```python
pi = 3.14159265
n = 1234567.891
ratio = 0.256

print(f"{pi:.2f}")        # 2 decimal places
print(f"{n:,.2f}")        # thousands separator
print(f"{ratio:.1%}")     # percentage
print(f"{42:05d}")        # zero-padded width 5
print(f"[{'left':<10}]")  # left-align in 10 chars
print(f"[{'right':>10}]") # right-align
print(f"[{'mid':^10}]")   # centre
print(f"{255:x} {255:b}") # hex, binary
```

```text
3.14
1,234,567.89
25.6%
00042
[left      ]
[     right]
[   mid    ]
ff 11111111
```

### Debugging with `=` *(3.8+)*

```python
user_id = 7
status = "active"
print(f"{user_id=}, {status=}")
```

```text
user_id=7, status='active'
```

### Multi-line f-strings

```python
name, total = "Ashok", 99.0
message = (
    f"Customer: {name}\n"
    f"Total:    {total:.2f}"
)
print(message)
```

```text
Customer: Ashok
Total:    99.00
```

Adjacent string literals inside parentheses are joined automatically.

### Older styles (you will see them in existing code)

```python
name, age = "Ashok", 30
print("Name: {}, Age: {}".format(name, age))   # str.format()
print("Name: %s, Age: %d" % (name, age))       # %-formatting (oldest)
```

✅ Use **f-strings** in new code. Exception: **logging** calls use `%`-style lazy arguments — `logger.info("User %s logged in", user)` (explained in Part 6).

⚠️ Before Python 3.12, you couldn't reuse the same quote type inside an f-string expression: `f"{d["key"]}"` is a `SyntaxError` on 3.11 and earlier. Use the other quote: `f"{d['key']}"`.

⚠️ Literal braces need doubling: `f"{{not a placeholder}}"` → `{not a placeholder}`.

---

## 1.15 Basic debugging

### 1. Read the traceback
A **traceback** is Python's error report (like a JS stack trace). **Read it from the bottom up**: the last line is the error type and message; the lines above show where it happened.

```python
def divide(a: float, b: float) -> float:
    return a / b


print(divide(10, 0))
```

```text
Traceback (most recent call last):
  File "app.py", line 5, in <module>
    print(divide(10, 0))
          ^^^^^^^^^^^^^
  File "app.py", line 2, in divide
    return a / b
           ~~^~~
ZeroDivisionError: division by zero
```

- Last line: **what** went wrong (`ZeroDivisionError`).
- Frame just above: **where** (`app.py`, line 2, in `divide`).
- `<module>` means top-level code of the file.

### Common beginner errors

```text
┌─────────────────────┬──────────────────────────────────────────────────┐
│ Error               │ Typical cause                                    │
├─────────────────────┼──────────────────────────────────────────────────┤
│ SyntaxError         │ Missing : after if/def, unmatched brackets,      │
│                     │ count++                                          │
├─────────────────────┼──────────────────────────────────────────────────┤
│ IndentationError    │ Mixed tabs/spaces, wrong indent level            │
├─────────────────────┼──────────────────────────────────────────────────┤
│ NameError           │ Typo in a name, using a variable before          │
│                     │ assigning it, true instead of True               │
├─────────────────────┼──────────────────────────────────────────────────┤
│ TypeError           │ Wrong type for an operation ("a" + 1), wrong     │
│                     │ number of arguments                              │
├─────────────────────┼──────────────────────────────────────────────────┤
│ ValueError          │ Right type, wrong value (int("abc"))             │
├─────────────────────┼──────────────────────────────────────────────────┤
│ IndexError          │ List index out of range                          │
├─────────────────────┼──────────────────────────────────────────────────┤
│ KeyError            │ Missing dict key                                 │
├─────────────────────┼──────────────────────────────────────────────────┤
│ AttributeError      │ Method/attribute doesn't exist (None.upper())    │
├─────────────────────┼──────────────────────────────────────────────────┤
│ ModuleNotFoundError │ Package not installed, or wrong virtual env      │
│                     │ selected                                         │
└─────────────────────┴──────────────────────────────────────────────────┘
```

### 2. Print debugging

```python
def total_price(prices: list[float], tax: float) -> float:
    subtotal = sum(prices)
    print(f"DEBUG {subtotal=} {tax=}")   # temporary
    return subtotal * (1 + tax)


print(total_price([10.0, 20.0], 0.1))
```

```text
DEBUG subtotal=30.0 tax=0.1
33.0
```

✅ Remove debug prints before committing, or use `logging` (Part 6).

### 3. The built-in debugger: `breakpoint()`
`breakpoint()` *(3.7+)* pauses execution and opens **pdb**, Python's command-line debugger (like `debugger;` in JS).

```python
def process(items: list[int]) -> int:
    total = 0
    for item in items:
        breakpoint()          # execution pauses here
        total += item
    return total


process([1, 2, 3])
```

Common pdb commands:

```text
┌─────────┬──────────────────────────────────────────────────┐
│ Command │ Meaning                                          │
├─────────┼──────────────────────────────────────────────────┤
│ p expr  │ print an expression's value                      │
├─────────┼──────────────────────────────────────────────────┤
│ pp expr │ pretty-print                                     │
├─────────┼──────────────────────────────────────────────────┤
│ n       │ next line (step over)                            │
├─────────┼──────────────────────────────────────────────────┤
│ s       │ step into a function call                        │
├─────────┼──────────────────────────────────────────────────┤
│ c       │ continue until next breakpoint                   │
├─────────┼──────────────────────────────────────────────────┤
│ l / ll  │ list source around current line / whole function │
├─────────┼──────────────────────────────────────────────────┤
│ w       │ show the call stack                              │
├─────────┼──────────────────────────────────────────────────┤
│ q       │ quit                                             │
└─────────┴──────────────────────────────────────────────────┘
```

### 4. VS Code debugger
Click in the gutter to set a breakpoint, then **Run → Start Debugging (F5)** → "Python File". You get variables, watch expressions and the call stack, just like debugging Node.js.

### 5. Inspect objects in the REPL
`type(x)`, `dir(x)`, `help(x)`, `repr(x)` — `repr` shows an unambiguous representation (e.g. reveals hidden whitespace: `repr("hi\n")` → `'hi\n'`).

---

## Chapter review

### Key takeaways
- Python is **dynamically** but **strongly** typed: no implicit `"5" + 1`.
- **Indentation is syntax.** Use 4 spaces per level.
- Variables are **names bound to objects**; there is no `let`/`const`/`var`.
- Use `snake_case` for variables/functions, `PascalCase` for classes, `UPPER_CASE` for constants.
- `None` replaces both `null` and `undefined`. Compare with `is None`.
- Empty collections (`[]`, `{}`, `""`) are **falsy** — unlike JS.
- `/` always returns a float; `//` is floor division.
- `==` compares values (no coercion, like `===`); `is` compares identity.
- `input()` always returns a `str`.
- Use **f-strings** for formatting.
- Read tracebacks **bottom-up**; use `breakpoint()` or the VS Code debugger.

### Important syntax

```python
# Variables & types
name: str = "Ashok"
count = 0
count += 1
x, y = y, x
MAX_SIZE = 100

# Checks
isinstance(value, int)
value is None

# Conversion
int("42"); float("3.5"); str(10); bool([])

# Operators
7 / 2    # 3.5
7 // 2   # 3
7 % 2    # 1
2 ** 8   # 256
18 <= age < 65
a and b; a or b; not a
item in collection
(n := len(data))

# I/O & formatting
print(a, b, sep=", ", end="\n")
text = input("Prompt: ")
f"{value:.2f} {value=} {n:,} {ratio:.0%}"

# Entry point
if __name__ == "__main__":
    main()

# Debugging
breakpoint()
```

### Common mistakes

```text
┌──────────────────────────────────────┬─────────────────────────────────┐
│ Mistake                              │ Fix                             │
├──────────────────────────────────────┼─────────────────────────────────┤
│ count++                              │ count += 1                      │
├──────────────────────────────────────┼─────────────────────────────────┤
│ true / null                          │ True / None                     │
├──────────────────────────────────────┼─────────────────────────────────┤
│ "Age: " + 30                         │ f"Age: {30}"                    │
├──────────────────────────────────────┼─────────────────────────────────┤
│ if x == None:                        │ if x is None:                   │
├──────────────────────────────────────┼─────────────────────────────────┤
│ if len(items) == 0:                  │ if not items:                   │
├──────────────────────────────────────┼─────────────────────────────────┤
│ Assuming [] is truthy                │ [], {}, "", 0 are falsy         │
├──────────────────────────────────────┼─────────────────────────────────┤
│ input() treated as a number          │ Convert with int()/float()      │
├──────────────────────────────────────┼─────────────────────────────────┤
│ bool("False") expecting False        │ Parse strings explicitly        │
├──────────────────────────────────────┼─────────────────────────────────┤
│ x or default when 0 is valid         │ x if x is not None else default │
├──────────────────────────────────────┼─────────────────────────────────┤
│ Naming a file json.py / variable     │ Avoid stdlib / built-in names   │
│ list                                 │                                 │
├──────────────────────────────────────┼─────────────────────────────────┤
│ Mixing tabs and spaces               │ Configure editor: 4 spaces      │
├──────────────────────────────────────┼─────────────────────────────────┤
│ 0.1 + 0.2 == 0.3                     │ math.isclose() or Decimal       │
└──────────────────────────────────────┴─────────────────────────────────┘
```

### Practice questions

1. What is the output of `print(type(7 / 7))`?
2. What does `-9 // 4` evaluate to, and why?
3. Which of these are falsy: `0`, `"0"`, `[]`, `[0]`, `None`, `" "`?
4. Why does `"Total: " + 10` fail, and how do you fix it?
5. What is the difference between `a == b` and `a is b`? Give an example where they differ.
6. What does `print("x", "y", "z", sep="|", end="!\n")` output?
7. Write an f-string that prints the variable `price = 1234.5` as `$1,234.50`.
8. What is printed by `name = "" ; print(name or "Guest")`?
9. Why is `round(2.5)` equal to `2`?
10. Write a program that asks for the user's birth year and prints their approximate age, handling invalid input.
11. What is the purpose of `if __name__ == "__main__":`?
12. You see `ModuleNotFoundError: No module named 'requests'` even though you installed it. What are two likely causes?

### Answers with explanations

1. `<class 'float'>` — `/` is true division and always returns a float, even for exact results (`1.0`).
2. `-3`. `-9 / 4` is `-2.25`; floor division rounds **down** to the next lower integer, which is `-3` (not `-2`).
3. Falsy: `0`, `[]`, `None`. Truthy: `"0"` (non-empty string), `[0]` (non-empty list), `" "` (a space is a character).
4. Python won't implicitly convert `int` to `str` (strong typing). Fix: `"Total: " + str(10)` or `f"Total: {10}"`.
5. `==` compares values; `is` checks if both names refer to the same object. `a = [1]; b = [1]` → `a == b` is `True`, `a is b` is `False`.
6. `x|y|z!`
7. `f"${price:,.2f}"` → `$1,234.50`. The first `$` is a literal character; `,` adds separators; `.2f` gives two decimals.
8. `Guest` — `""` is falsy, so `or` returns the right operand.
9. Python 3 uses **round-half-to-even** ("banker's rounding") to reduce bias in repeated rounding: halves go to the nearest even number (`2.5 → 2`, `3.5 → 4`).
10. Example solution:

    ```python
    from datetime import date


    def main() -> None:
        raw = input("Birth year: ")
        try:
            year = int(raw)
        except ValueError:
            print("Please enter a whole number, e.g. 1995")
            return

        current_year = date.today().year
        if not 1900 <= year <= current_year:
            print("That year doesn't look right.")
            return

        print(f"You are about {current_year - year} years old.")


    if __name__ == "__main__":
        main()
    ```

    Sample run (in 2026): input `1995` → `You are about 31 years old.`

11. Code inside it runs only when the file is executed directly (`python file.py`), not when the file is imported as a module. This lets a file be both a reusable module and a runnable script.
12. (a) It was installed into a different Python/virtual environment than the one running the code — use `python -m pip install requests` with the venv activated, and check VS Code's selected interpreter. (b) A local file named `requests.py` shadows the package — though that usually gives `ImportError`/`AttributeError` instead; also check for typos in the module name.

### Revision checklist

- [ ] I can install Python, create and activate a virtual environment, and select it in VS Code.
- [ ] I can run code with `python file.py`, `python -m module`, and the REPL.
- [ ] I know the difference between a module and a package.
- [ ] I can explain dynamic vs strong typing with an example.
- [ ] I know all of Python's falsy values.
- [ ] I can use `int`, `float`, `str`, `bool` conversions and know their pitfalls.
- [ ] I know `/` vs `//` vs `%` and their behaviour with negative numbers.
- [ ] I know when to use `is` vs `==`.
- [ ] I can format numbers with f-strings (`.2f`, `,`, `%`, alignment, `=`).
- [ ] I can read a traceback bottom-up and use `breakpoint()`.

---

**Next:** [Part 2 — Python Data Structures](02-data-structures.md)
