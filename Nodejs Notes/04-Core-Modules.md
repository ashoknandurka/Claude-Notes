# Chapter 4 — Core Modules

> **Goal:** use Node's built-in modules confidently for everyday backend work: files, paths, HTTP, events, custom streams,
> binary data, cryptography, system information, CLIs, timers and compression. Each section is organized around the
> problems you meet in production, not around the full API list.
>
> **Prerequisites:** [Chapter 3](03-NodeJS-Internals.md), especially [streams](03-NodeJS-Internals.md#310-streams),
> [buffers](03-NodeJS-Internals.md#39-buffers) and [the thread pool](03-NodeJS-Internals.md#34-the-thread-pool).
>
> **Code:** blocks starting with `// file:` are in [examples/04-core-modules/](examples/04-core-modules/). Run commands
> from that folder, **as a normal user** (some examples show permission errors). Outputs are from Node 26.14; Node 24
> differences are marked.

---

## Table of contents

- [4.1 An overview of the core modules](#41-an-overview-of-the-core-modules)
- [4.2 fs and fs/promises](#42-fs-and-fspromises)
- [4.3 path](#43-path)
- [4.4 http and https](#44-http-and-https)
- [4.5 events and EventEmitter](#45-events-and-eventemitter)
- [4.6 stream: building your own streams](#46-stream-building-your-own-streams)
- [4.7 buffer: working with binary data](#47-buffer-working-with-binary-data)
- [4.8 crypto](#48-crypto)
- [4.9 os](#49-os)
- [4.10 process: building command-line tools](#410-process-building-command-line-tools)
- [4.11 util](#411-util)
- [4.12 timers](#412-timers)
- [4.13 zlib](#413-zlib)
- [4.14 AsyncLocalStorage: request context](#414-asynclocalstorage-request-context)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 4.1 An overview of the core modules

### Introduction

**Core modules** are compiled into the `node` executable. They need no installation, are maintained by the Node.js
project, and receive security fixes with Node itself.

### Why it matters

Every dependency is code you did not write, with its own updates, bugs and supply-chain risk
([section 1.9](01-NodeJS-Fundamentals.md#19-npm-npx-and-packagejson)). Knowing the built-ins lets you skip many of them, and
understand the libraries you do use: Express is built on `http`, Multer on `stream`, `jsonwebtoken` on `crypto`.

### The modules in this chapter

```text
┌─────────────────┬────────────────────────────────────────┬─────────┐
│ Module          │ Main use in a backend                  │ Section │
╞═════════════════╪════════════════════════════════════════╪═════════╡
│ fs, fs/promises │ Uploads, exports, config files, temp   │ 4.2     │
│                 │ files                                  │         │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ path            │ Building file paths safely             │ 4.3     │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ http, https     │ Servers, calling other services        │ 4.4     │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ events          │ Decoupling parts of the code           │ 4.5     │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ stream          │ Custom sources and destinations of     │ 4.6     │
│                 │ data                                   │         │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ buffer          │ Binary formats, file signatures,       │ 4.7     │
│                 │ encodings                              │         │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ crypto          │ Tokens, passwords, signatures,         │ 4.8     │
│                 │ encryption                             │         │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ os              │ CPU and memory information             │ 4.9     │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ process         │ Command-line tools, environment        │ 4.10    │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ util            │ Debugging output, promisify, parsing   │ 4.11    │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ timers,         │ Delays, polling, timeouts              │ 4.12    │
│ timers/promises │                                        │         │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ zlib            │ Compression of responses and files     │ 4.13    │
├─────────────────┼────────────────────────────────────────┼─────────┤
│ async_hooks     │ Request context (AsyncLocalStorage)    │ 4.14    │
└─────────────────┴────────────────────────────────────────┴─────────┘
```

### Three API styles

Most I/O modules offer the same operation three ways:

```js
// file: fs/apis.mjs
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import * as fs from 'node:fs';

const file = import.meta.filename;
console.log('sync    :', readFileSync(file, 'utf8').length);                         // blocks
fs.readFile(file, 'utf8', (err, text) => console.log('callback:', text.length));      // classic
console.log('promise :', (await readFile(file, 'utf8')).length);                     // modern
```

```text
$ node fs/apis.mjs
sync    : 460
callback: 460
promise : 460
```

```text
┌──────────┬────────────────────┬────────────────────────────────────┐
│ Style    │ Example            │ Use in a server                    │
╞══════════╪════════════════════╪════════════════════════════════════╡
│ Promise  │ await readFile()   │ Yes: the default                   │
├──────────┼────────────────────┼────────────────────────────────────┤
│ Callback │ readFile(path, cb) │ Only for older code                │
├──────────┼────────────────────┼────────────────────────────────────┤
│ Sync     │ readFileSync()     │ Only at startup, in scripts and    │
│          │                    │ CLIs                               │
└──────────┴────────────────────┴────────────────────────────────────┘
```

The callback version was started first and finished first here. Both wait on the thread pool, and their order is not
guaranteed in general.

---

## 4.2 fs and fs/promises

### Introduction

`fs` reads and writes files and directories. `fs/promises` is the same API returning promises. Import from
`node:fs/promises` in new code; use `node:fs` for streams (`createReadStream`) and the few sync calls you need.

### Why it matters

File bugs in a server are rarely about reading a file. They are about **concurrency** (two writers), **crashes** (a half
written file), **errors** (missing files), **resources** (descriptors never closed) and **security** (paths from users).

### How it works

Every async `fs` call is a job on the libuv thread pool
([section 3.4](03-NodeJS-Internals.md#34-the-thread-pool)). Every opened file is a **file descriptor**: a number the
operating system uses to identify an open file. A process has a limited number of them.

### Errors are part of the API

Each `fs` error has a `code`. Handle the codes you expect; let the rest through.

```js
// file: fs/errors.mjs
import { readFile, mkdir, open } from 'node:fs/promises';
for (const [label, run] of [
  ['missing file', () => readFile('/nope/settings.json')],
  ['directory   ', () => readFile('/tmp')],
  ['no access   ', () => readFile('/etc/shadow')],         // run as a normal user, not root
  ['exists      ', () => mkdir('/tmp')],
  ['exclusive   ', () => open('/etc/hostname', 'wx')],
]) {
  try { await run(); } catch (e) { console.log(label, '|', e.code, '|', e.syscall, '|', e.message); }
}
```

```text
$ node fs/errors.mjs
missing file | ENOENT | open | ENOENT: no such file or directory, open '/nope/settings.json'
directory    | EISDIR | read | EISDIR: illegal operation on a directory, read
no access    | EACCES | open | EACCES: permission denied, open '/etc/shadow'
exists       | EEXIST | mkdir | EEXIST: file already exists, mkdir '/tmp'
exclusive    | EEXIST | open | EEXIST: file already exists, open '/etc/hostname'
```

```text
┌───────────┬─────────────────────────┬──────────────────────────────┐
│ Code      │ Meaning                 │ Typical response             │
╞═══════════╪═════════════════════════╪══════════════════════════════╡
│ ENOENT    │ Does not exist          │ Default value, 404, create   │
│           │                         │ it                           │
├───────────┼─────────────────────────┼──────────────────────────────┤
│ EEXIST    │ Already exists          │ Fine for mkdir; "taken" for  │
│           │                         │ exclusive create             │
├───────────┼─────────────────────────┼──────────────────────────────┤
│ EACCES,   │ Not allowed             │ Configuration problem: fix   │
│ EPERM     │                         │ permissions                  │
├───────────┼─────────────────────────┼──────────────────────────────┤
│ EISDIR,   │ File where a folder was │ Bug or bad input             │
│ ENOTDIR   │ expected, or the        │                              │
│           │ reverse                 │                              │
├───────────┼─────────────────────────┼──────────────────────────────┤
│ EMFILE    │ Too many open files in  │ Leak: find the missing close │
│           │ this process            │                              │
├───────────┼─────────────────────────┼──────────────────────────────┤
│ ENOSPC    │ Disk full               │ Alert; stop writing          │
├───────────┼─────────────────────────┼──────────────────────────────┤
│ EBUSY     │ In use (common on       │ Retry later                  │
│           │ Windows)                │                              │
└───────────┴─────────────────────────┴──────────────────────────────┘
```

The `EACCES` row only appears for a normal user. As root, the same read **succeeds**: one more reason never to run a
server as root ([section 12.3](12-Production-and-Deployment.md#123-docker-fundamentals-for-nodejs)).

### Check-then-act is a race

```js
// WRONG: the file can be deleted or created between the two calls
if (existsSync(path)) data = await readFile(path);
```

Another process can change the file between the check and the use. This kind of bug is called **TOCTOU** (time of check to time
of use). Do the operation, and handle the error:

```js
// file: fs/exists.mjs
import { readFile } from 'node:fs/promises';

// Do not check first and read later: the file can change in between.
// Read, and handle the error you expect.
export async function readJsonIfExists(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;    // expected: use the default
    throw err;                                     // anything else is a real problem
  }
}
if (import.meta.main) {
  console.log(await readJsonIfExists('/tmp/missing.json', { theme: 'light' }));
  await readJsonIfExists('/etc/hostname', {}).catch((e) => console.log('not JSON:', e.name));
}
```

```text
$ node fs/exists.mjs
{ theme: 'light' }
not JSON: SyntaxError
```

The same idea creates a file only if it does not exist: `open(path, 'wx')`. The `x` flag makes the check and the
creation one atomic step, which is enough for a simple lock file on one machine.

### Atomic writes

`writeFile` truncates the file, then writes. A reader in between, or a crash, sees a partial file. We tested it: one loop
rewrites a 3.3 MB JSON file 20 times while another loop keeps reading and parsing it.

```js
// file: fs/atomic-write.mjs
import { open, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

// Readers see either the old file or the new one, never a half-written one.
export async function writeFileAtomic(target, data) {
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  let handle;
  try {
    handle = await open(temp, 'wx');               // same directory: rename cannot cross disks
    await handle.writeFile(data);
    await handle.sync();                           // flush to disk before the rename
    await handle.close();
    handle = null;
    await rename(temp, target);                    // atomic replace on POSIX systems
  } catch (err) {
    await handle?.close();
    await rm(temp, { force: true });
    throw err;
  }
}
```

```js
// file: fs/atomic-demo.mjs
import { writeFile, readFile, readdir, mkdir, rm } from 'node:fs/promises';
import { writeFileAtomic } from './atomic-write.mjs';
const dir = '/tmp/atomic-demo';
await rm(dir, { recursive: true, force: true });
await mkdir(dir);
const big = JSON.stringify({ items: Array.from({ length: 200_000 }, (_, i) => ({ id: i })) });

for (const [label, write] of [['writeFile      ', writeFile], ['writeFileAtomic', writeFileAtomic]]) {
  const file = `${dir}/catalog.json`;
  await writeFile(file, big);
  let reads = 0, broken = 0, writing = true;
  const reader = (async () => {
    while (writing) {
      reads++;
      try { JSON.parse(await readFile(file, 'utf8')); } catch { broken++; }
    }
  })();
  for (let i = 0; i < 20; i++) await write(file, big);
  writing = false;
  await reader;
  console.log(label, '| reads', reads > 20 ? 'many' : reads, '| saw a broken file', broken > 0);
}
console.log('temp files left:', (await readdir(dir)).filter((f) => f.endsWith('.tmp')).length);
```

```text
$ node fs/atomic-demo.mjs
writeFile       | reads many | saw a broken file true
writeFileAtomic | reads many | saw a broken file false
temp files left: 0
```

Line by line:

- The temporary file is in the **same directory**, because `rename` cannot move across file systems.
- `'wx'` fails if the name exists, so two writers never share a temporary file. `randomUUID` makes a clash unlikely anyway.
- `handle.sync()` forces the data to disk before the rename. Without it, a power cut right after the rename can leave an
  empty file.
- `rename` replaces the target atomically on Linux and macOS: readers see the old file or the new one.
- On any error, the temporary file is removed, so failures do not leave litter.

Use this for configuration, caches and generated files that other processes read. For data that many requests update,
use a database: atomic replacement does not merge concurrent changes.

### Directories

```js
// file: fs/dirs.mjs
import { mkdir, writeFile, readdir, stat, cp, rm, glob } from 'node:fs/promises';
const root = '/tmp/uploads-demo';
await rm(root, { recursive: true, force: true });
await mkdir(`${root}/2026/12/invoices`, { recursive: true });     // no error if it exists
await writeFile(`${root}/2026/12/invoices/inv-1.pdf`, 'pdf');
await writeFile(`${root}/2026/12/photo.jpg`, 'jpg');

const entries = await readdir(root, { recursive: true, withFileTypes: true });
console.log(entries.filter((e) => e.isFile()).map((e) => e.name));

const pdfs = await Array.fromAsync(glob('**/*.pdf', { cwd: root }));
console.log('glob:', pdfs);

const s = await stat(`${root}/2026/12/photo.jpg`);
console.log({ size: s.size, isFile: s.isFile(), modified: s.mtime instanceof Date });

await cp(`${root}/2026`, `${root}-backup`, { recursive: true });
await rm(root, { recursive: true, force: true });
console.log('copy exists:', (await stat(`${root}-backup/12/photo.jpg`)).isFile());
await rm(`${root}-backup`, { recursive: true });
```

```text
$ node fs/dirs.mjs
[ 'photo.jpg', 'inv-1.pdf' ]
glob: [ '2026/12/invoices/inv-1.pdf' ]
{ size: 3, isFile: true, modified: true }
copy exists: true
```

```text
┌─────────────────┬──────────────────────────────────┬───────────────┐
│ Task            │ Call                             │ Replaces      │
╞═════════════════╪══════════════════════════════════╪═══════════════╡
│ Create with     │ mkdir(p, { recursive: true })    │ mkdirp        │
│ parents         │                                  │               │
├─────────────────┼──────────────────────────────────┼───────────────┤
│ Delete a tree   │ rm(p, { recursive: true, force:  │ rimraf        │
│                 │ true })                          │               │
├─────────────────┼──────────────────────────────────┼───────────────┤
│ Copy a tree     │ cp(src, dest, { recursive: true  │ fs-extra copy │
│                 │ })                               │               │
├─────────────────┼──────────────────────────────────┼───────────────┤
│ List with types │ readdir(p, { withFileTypes: true │ readdir +     │
│                 │ })                               │ stat each     │
├─────────────────┼──────────────────────────────────┼───────────────┤
│ List a tree     │ readdir(p, { recursive: true })  │ Recursive     │
│                 │                                  │ walkers       │
├─────────────────┼──────────────────────────────────┼───────────────┤
│ Match patterns  │ glob('**/*.pdf')                 │ glob package  │
├─────────────────┼──────────────────────────────────┼───────────────┤
│ Temporary       │ mkdtemp(path.join(os.tmpdir(),   │ tmp package   │
│ directory       │ 'x-'))                           │               │
└─────────────────┴──────────────────────────────────┴───────────────┘
```

`withFileTypes` returns entries that already know whether they are files, which avoids one `stat` call per entry.

### File handles: random access and automatic closing

```js
// file: fs/filehandle.mjs
import { open, writeFile } from 'node:fs/promises';
await writeFile('/tmp/orders.log', 'order 1\norder 2\norder 3\n');

{
  await using file = await open('/tmp/orders.log');   // closed automatically at the end of the block
  for await (const line of file.readLines()) console.log('line:', line);
}

const log = await open('/tmp/orders.log', 'a');       // append mode
await log.appendFile('order 4\n');
await log.close();

const handle = await open('/tmp/orders.log');
const { bytesRead, buffer } = await handle.read(Buffer.alloc(7), 0, 7, 8);   // 7 bytes at position 8
console.log('random access:', buffer.toString(), bytesRead);
await handle.close();
```

```text
$ node fs/filehandle.mjs
line: order 1
line: order 2
line: order 3
random access: order 2 7
```

- `await using` closes the handle when the block ends, even after an error
  ([section 2.9](02-JavaScript-for-NodeJS.md#29-error-handling)).
- `readLines()` reads line by line with constant memory.
- `read(buffer, offset, length, position)` reads part of a file: for example the header of a large upload.
- Flag `'a'` appends. Each write goes to the end, even with several writers.

A forgotten `close` is a leak with a hard limit:

```text
$ ulimit -n 1024; node fs/leak.mjs
EMFILE after 1004 open files
```

The limit was 1024; Node itself already used about 20. Once it is reached, the process can no longer open files **or accept
connections**, since sockets use descriptors too.

### Real-world usage

- **Uploads:** stream to a temporary file, validate, then `rename` into place, or stream directly to object storage (S3).
  Local disks of containers are usually temporary.
- **Exports:** stream to the response ([section 3.10](03-NodeJS-Internals.md#310-streams)) instead of building a file.
- **Configuration:** read once at startup, with `readFileSync` if you like; it is not serving users yet.
- **`fs.watch`:** behaviour differs between platforms, and events can repeat. Use it for development tools, not business
  logic.

---

## 4.3 path

### Introduction

`path` builds and takes apart file paths. It does no I/O: it only manipulates strings.

### Why it matters

Paths written by hand break on other platforms and, when they include user input, open your server's files to attackers.

### How it works

```js
// file: path/basics.mjs
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

console.log('join    ', path.join('/srv/app', 'uploads', '../config', 'db.json'));
console.log('resolve ', path.resolve('/srv/app', 'uploads', '/etc', 'passwd'));
console.log('resolve ', path.resolve('relative.txt').startsWith(process.cwd()));
console.log('parse   ', path.parse('/srv/app/uploads/photo.tar.gz'));
console.log('ext     ', path.extname('archive.tar.gz'), path.extname('.env'), path.extname('README'));
console.log('relative', path.relative('/srv/app/src', '/srv/app/uploads/a.png'));
console.log('win32   ', path.win32.join('C:\\app', 'uploads', 'a.png'), '| posix', path.posix.sep);
console.log('url     ', fileURLToPath('file:///srv/my%20app/a.js'), pathToFileURL('/srv/my app/a.js').href);
```

```text
$ node path/basics.mjs
join     /srv/app/config/db.json
resolve  /etc/passwd
resolve  true
parse    {
  root: '/',
  dir: '/srv/app/uploads',
  base: 'photo.tar.gz',
  ext: '.gz',
  name: 'photo.tar'
}
ext      .gz
relative ../uploads/a.png
win32    C:\app\uploads\a.png | posix /
url      /srv/my app/a.js file:///srv/my%20app/a.js
```

```text
┌───────────────────┬───────────────────┬────────────────────────────┐
│ Function          │ Does              │ Watch out                  │
╞═══════════════════╪═══════════════════╪════════════════════════════╡
│ join(...parts)    │ Joins and         │ Keeps a relative path      │
│                   │ normalizes        │ relative                   │
├───────────────────┼───────────────────┼────────────────────────────┤
│ resolve(...parts) │ Builds an         │ An absolute part restarts  │
│                   │ absolute path     │ from there                 │
├───────────────────┼───────────────────┼────────────────────────────┤
│ normalize(p)      │ Removes . and ..  │ Not a security check       │
├───────────────────┼───────────────────┼────────────────────────────┤
│ relative(from,    │ Path from one to  │ Starts with .. when        │
│ to)               │ the other         │ outside                    │
├───────────────────┼───────────────────┼────────────────────────────┤
│ parse, basename,  │ Splits a path     │ extname('a.tar.gz') is .gz │
│ extname           │                   │                            │
├───────────────────┼───────────────────┼────────────────────────────┤
│ fileURLToPath,    │ Convert file URLs │ Decodes %20; never slice a │
│ pathToFileURL     │                   │ URL                        │
└───────────────────┴───────────────────┴────────────────────────────┘
```

Two results to remember:

- `resolve('/srv/app', 'uploads', '/etc', 'passwd')` gives `/etc/passwd`. An **absolute** user input replaces your base.
- `resolve('relative.txt')` uses `process.cwd()`, which depends on where the process was started. Build paths from
  `import.meta.dirname` for files that belong to your code.

### Security: path traversal

A download route `GET /files/:name` that does `path.join(UPLOADS, name)` serves `/etc/passwd` when `name` is
`../../etc/passwd` (or `..%2f..%2fetc%2fpasswd`, which routers decode). The fix is to resolve the path, then check that the
result is still inside the base:

```js
// file: path/safe-join.mjs
import path from 'node:path';
import { realpath } from 'node:fs/promises';

// Resolve a user-supplied name inside a base directory, or throw.
export function safeJoin(baseDir, userPath) {
  if (typeof userPath !== 'string' || userPath.includes('\0')) throw new Error('invalid path');
  const base = path.resolve(baseDir);
  const target = path.resolve(base, userPath);
  const rel = path.relative(base, target);
  // isAbsolute matters on Windows, where another drive gives an absolute relative path
  if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error('path escapes the base directory');
  }
  return target;
}

// Also follows symbolic links, which safeJoin alone cannot see.
export async function safeRealPath(baseDir, userPath) {
  const base = await realpath(baseDir);
  const real = await realpath(safeJoin(base, userPath));
  safeJoin(base, path.relative(base, real));
  return real;
}
```

Line by line:

- `\0` (a null byte) is rejected: some native code treats it as the end of the string.
- `path.resolve(base, userPath)` handles absolute input and normalizes `..`.
- `path.relative(base, target)` is `''` for the base itself, and starts with a `..` **segment** when the target is outside.
- `startsWith('..')` alone would be wrong. **The first version of this function used it, and its test caught that a
  legitimate file named `..hidden` was rejected.** The check must be `..` followed by a separator, or exactly `..`.
- A plain `startsWith(base)` check would also be wrong: `/srv/uploads-other` starts with `/srv/uploads`.
- `safeRealPath` also follows **symbolic links**. A link inside the folder can point outside it, and a string check cannot
  see that.

The tests ([safe-join.test.mjs](examples/04-core-modules/path/safe-join.test.mjs)) cover each case. Best of all, avoid using
user input as a path: store uploads under generated names (`randomUUID()`), and keep the original name in the database.

---

## 4.4 http and https

### Introduction

`http` creates servers and makes requests. `https` is the same over TLS. `fetch` is the modern client, built on
**undici**. The request lifecycle and server timeouts are in [section 3.1](03-NodeJS-Internals.md#31-how-nodejs-handles-requests).

### Why it matters

Calling other services is the main source of latency and failures in a backend. Most outages involving another service come down to
missing timeouts, unchecked status codes or unread bodies.

### Calling other services with fetch

```js
// file: http/fetch-client.mjs
import http from 'node:http';
const server = http.createServer((req, res) => {
  if (req.url === '/missing') { res.writeHead(404).end('{"error":"NOT_FOUND"}'); return; }
  if (req.url === '/slow') { setTimeout(() => res.end('late'), 2000); return; }
  if (req.url === '/huge') { res.end('x'.repeat(5 * 2 ** 20)); return; }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ id: 7, name: 'Keyboard' }));
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

const res = await fetch(`${base}/missing`);
console.log('404 does not throw:', res.ok, res.status, await res.text());

await fetch(`${base}/slow`, { signal: AbortSignal.timeout(200) })
  .catch((e) => console.log('timeout:', e.name));

// Read a body with a size limit, instead of res.text() on something unknown.
async function readLimited(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (declared > maxBytes) { await response.body?.cancel(); throw new Error(`too large: ${declared} bytes`); }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) { throw new Error('too large'); }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}
await readLimited(await fetch(`${base}/huge`), 2 ** 20).catch((e) => console.log(e.message));
console.log(JSON.parse(await readLimited(await fetch(`${base}/product`), 2 ** 20)));
server.close();
```

```text
$ node http/fetch-client.mjs
404 does not throw: false 404 {"error":"NOT_FOUND"}
timeout: TimeoutError
too large: 5242880 bytes
{ id: 7, name: 'Keyboard' }
```

Four rules shown here:

1. **A 4xx or 5xx response does not reject.** `fetch` rejects only when there is no response at all. Check `res.ok`.
2. **There is no default timeout.** A hung service hangs your request forever. Always pass a signal.
3. **Consume or cancel every body.** An unread body keeps its connection busy, and the pool runs out.
4. **Limit response size** when the other side is not fully trusted. `res.json()` reads everything into memory.

A small wrapper applies these rules everywhere, so that call sites stay short:

```js
// file: http/client.mjs
// A typed wrapper for calling another service: timeout, error class, JSON.
export class HttpError extends Error {
  constructor(status, body, url) {
    super(`HTTP ${status} from ${new URL(url).host}`);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

export async function requestJson(url, { method = 'GET', body, headers, timeoutMs = 5000, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, {
    method,
    headers: { accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const text = await res.text();                   // always consume the body: frees the connection
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new HttpError(res.status, data, url);
  return data;
}
```

```js
// file: http/client-demo.mjs
import http from 'node:http';
import { requestJson, HttpError } from './client.mjs';
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  if (req.url === '/payments' && req.method === 'POST') {
    const { amount } = JSON.parse(body);
    res.writeHead(amount > 0 ? 201 : 422, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(amount > 0 ? { id: 'pay_1', amount } : { error: 'INVALID_AMOUNT' }));
  }
  res.writeHead(204).end();
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
console.log(await requestJson(`${base}/payments`, { method: 'POST', body: { amount: 500 } }));
console.log(await requestJson(`${base}/ping`));
try { await requestJson(`${base}/payments`, { method: 'POST', body: { amount: -1 } }); }
catch (e) { console.log(e instanceof HttpError, e.message, e.status, e.body); }
server.close();
```

```text
$ node http/client-demo.mjs
{ id: 'pay_1', amount: 500 }
null
true HTTP 422 from localhost:46633 422 { error: 'INVALID_AMOUNT' }
```

- The error message contains the **host**, not the full URL, which may include tokens in its query string.
- `AbortSignal.any` combines the caller's signal (for example, "the client disconnected") with the timeout.
- 204 responses have no body, so an empty text becomes `null` instead of a JSON parse error.
- Retries are deliberately missing. Retrying a payment is dangerous without idempotency (chapter 8).

Its tests are in [core.test.mjs](examples/04-core-modules/core.test.mjs).

### Headers

```js
// file: http/headers.mjs
import http from 'node:http';
const server = http.createServer((req, res) => {
  console.log('header names arrive in lower case:', Object.keys(req.headers).filter((h) => h.startsWith('x-')));
  console.log('rawHeaders keep the original     :', req.rawHeaders.filter((h) => h.startsWith('X-')));
  res.setHeader('Set-Cookie', ['session=abc; HttpOnly; Secure; SameSite=Lax', 'theme=dark']);
  res.statusCode = 200;
  res.end('ok');
  try { res.setHeader('x-late', '1'); } catch (e) { console.log('after the response started:', e.code); }
});
await new Promise((r) => server.listen(0, r));
const res = await fetch(`http://localhost:${server.address().port}`, { headers: { 'X-Request-Id': 'r-1' } });
console.log('cookies the client got:', res.headers.getSetCookie());
try { await fetch(`http://localhost:${server.address().port}`, { headers: { 'x-bad': 'a\r\nInjected: 1' } }); }
catch (e) { console.log('header injection blocked:', e.cause?.code ?? e.name); }
server.close();
```

```text
$ node http/headers.mjs
header names arrive in lower case: [ 'x-request-id' ]
rawHeaders keep the original     : [ 'X-Request-Id' ]
after the response started: ERR_HTTP_HEADERS_SENT
cookies the client got: [ 'session=abc; HttpOnly; Secure; SameSite=Lax', 'theme=dark' ]
header injection blocked: TypeError
```

- `req.headers` keys are always lower case: read `req.headers['x-request-id']`.
- Several `Set-Cookie` headers need an **array**. On the client, `getSetCookie()` returns them separately.
- Headers cannot change after the body starts. In Express this is the familiar "Cannot set headers after they are sent".
- A value containing a line break could add a header of the attacker's choosing. Node rejects it.

### https: TLS in Node

```js
// file: http/https-server.mjs
// Needs a certificate: run   sh http/make-dev-cert.sh   first (requires openssl).
import https from 'node:https';
import { readFile } from 'node:fs/promises';
const dir = process.env.CERT_DIR ?? '/tmp/dev-cert';
const [key, cert] = await Promise.all([readFile(`${dir}/key.pem`), readFile(`${dir}/cert.pem`)]);

const server = https.createServer({ key, cert, minVersion: 'TLSv1.2' }, (req, res) => {
  res.end(`hello over ${req.socket.getProtocol()}`);
});
await new Promise((r) => server.listen(0, r));
const url = `https://localhost:${server.address().port}`;

await fetch(url).catch((e) => console.log('untrusted certificate:', e.cause?.code));

const agent = new https.Agent({ ca: cert });                    // trust this one certificate
https.get(url, { agent }, (res) => {
  res.on('data', (d) => console.log('trusted via ca option:', d.toString()));
  res.on('end', () => server.close());
});
```

```text
$ sh http/make-dev-cert.sh
certificate in /tmp/dev-cert

$ node http/https-server.mjs
untrusted certificate: DEPTH_ZERO_SELF_SIGNED_CERT
trusted via ca option: hello over TLSv1.3
```

- A self-signed certificate is rejected by default, which is correct.
- The safe way to trust a private certificate authority (for example, inside a company) is the `ca` option, or
  `NODE_EXTRA_CA_CERTS=/path/ca.pem` for the whole process.
- **Never** set `rejectUnauthorized: false` or `NODE_TLS_REJECT_UNAUTHORIZED=0` outside a test. It turns off the check
  that you are talking to the right server.

### Real-world usage: where TLS ends

```mermaid
flowchart LR
    u["Browser"] -->|"HTTPS"| lb["Load balancer or proxy<br/>holds the certificate"]
    lb -->|"HTTP inside a private network<br/>or HTTPS again"| n1["Node process"]
    lb --> n2["Node process"]
```

Most deployments **terminate TLS** at the load balancer or a reverse proxy (nginx, a cloud load balancer, Kubernetes
ingress), which renews certificates and handles HTTP/2 and HTTP/3. Node then serves plain HTTP inside the private
network. Two consequences: trust `X-Forwarded-Proto` and `X-Forwarded-For` **only** from your proxy (chapter 5), and use
`https.createServer` mainly for service-to-service TLS or when there is no proxy.

### Comparison: HTTP clients

```text
┌───────────────┬─────────────────────────────┬──────────────────────┐
│ Client        │ Strengths                   │ Weaknesses           │
╞═══════════════╪═════════════════════════════╪══════════════════════╡
│ fetch (built  │ Standard, streams, no       │ No retries; manual   │
│ in)           │ dependency                  │ timeouts             │
├───────────────┼─────────────────────────────┼──────────────────────┤
│ http.request  │ Full control, lowest level  │ Verbose              │
├───────────────┼─────────────────────────────┼──────────────────────┤
│ undici        │ Fastest; pools, mocks,      │ Its own API          │
│ (package)     │ interceptors                │                      │
├───────────────┼─────────────────────────────┼──────────────────────┤
│ axios         │ Interceptors, familiar      │ Extra dependency;    │
│               │                             │ older core           │
├───────────────┼─────────────────────────────┼──────────────────────┤
│ got, ky       │ Retries, hooks              │ Extra dependency     │
└───────────────┴─────────────────────────────┴──────────────────────┘
```

For most services, `fetch` plus a small wrapper like `requestJson` is enough.

---

## 4.5 events and EventEmitter

### Introduction

An **EventEmitter** lets one part of the code announce that something happened (`emit`), and other parts react (`on`)
without the emitter knowing who they are. Streams, servers, sockets and child processes are all EventEmitters.

### Why it matters

It is how Node's own APIs report progress and errors, and a simple way to decouple your modules: checkout should not need to
know that a loyalty-points module exists.

### How it works: emit is synchronous

```js
// file: events/basics.mjs
import { EventEmitter } from 'node:events';
const orders = new EventEmitter();

orders.on('placed', (o) => console.log('1 email for', o.id));
orders.once('placed', (o) => console.log('2 first order bonus for', o.id));
orders.prependListener('placed', () => console.log('0 runs first: prepended'));

console.log('before emit');
const hadListeners = orders.emit('placed', { id: 'A1' });
console.log('after emit (listeners ran synchronously):', hadListeners);
orders.emit('placed', { id: 'A2' });
console.log('nobody listens to "cancelled":', orders.emit('cancelled', {}));
```

```text
$ node events/basics.mjs
before emit
0 runs first: prepended
1 email for A1
2 first order bonus for A1
after emit (listeners ran synchronously): true
0 runs first: prepended
1 email for A2
nobody listens to "cancelled": false
```

1. `emit` looks up the listeners for that name, copies the list, and calls each one **in order, synchronously**.
2. Only after the last listener returns does `emit` return. It returns `true` if there were listeners.
3. `once` removes the listener before calling it.

This is not a queue and not asynchronous. A slow listener delays the code that called `emit`.

### Errors in listeners

```js
// file: events/throwing.mjs
import { EventEmitter } from 'node:events';
const orders = new EventEmitter();
orders.on('placed', () => { throw new Error('email service down'); });
orders.on('placed', () => console.log('stock listener'));          // never runs

try { orders.emit('placed', { id: 'A1' }); }
catch (e) { console.log('the emitter caller got:', e.message); }

process.on('unhandledRejection', (e) => console.log('unhandledRejection:', e.message));
const asyncOrders = new EventEmitter();
asyncOrders.on('placed', async () => { throw new Error('async listener failed'); });
asyncOrders.emit('placed');
console.log('emit returned normally');
await new Promise((r) => setTimeout(r, 10));

const safe = new EventEmitter({ captureRejections: true });
safe.on('placed', async () => { throw new Error('captured'); });
safe.on('error', (e) => console.log('captureRejections sent it to "error":', e.message));
safe.emit('placed');
```

```text
$ node events/throwing.mjs
the emitter caller got: email service down
emit returned normally
unhandledRejection: async listener failed
captureRejections sent it to "error": captured
```

- A **throwing** listener throws out of `emit`, into the code that emitted. The listeners after it **do not run**.
- An **async** listener that rejects is not awaited: `emit` returns normally, and the rejection is unhandled.
- `captureRejections: true` routes those rejections to the `'error'` event.

The special `'error'` event, which crashes the process when nobody listens, is covered in
[section 2.9](02-JavaScript-for-NodeJS.md#29-error-handling).

### The leak warning

```js
// file: events/leak-warning.mjs
import { EventEmitter } from 'node:events';
const bus = new EventEmitter();
process.on('warning', (w) => console.log(w.name, '|', w.message.split('.')[0]));
for (let request = 0; request < 12; request++) bus.on('price-changed', () => {});   // one per request
await new Promise((r) => setTimeout(r, 10));
console.log('listeners now:', bus.listenerCount('price-changed'));
```

```text
$ node events/leak-warning.mjs
(node:133) MaxListenersExceededWarning: Possible EventEmitter memory leak detected. 11 price-changed listeners added to [EventEmitter]. MaxListeners is 10. Use emitter.setMaxListeners() to increase limit
MaxListenersExceededWarning | Possible EventEmitter memory leak detected
listeners now: 12
```

Adding a listener per request to a long-lived emitter is a classic leak. Node warns at 11 listeners for one event, but does not stop
you. **Read the warning before raising the limit.** Raise it only when the number is fixed and known, as in `createEventBus`
below.

### Events as promises and async iterators

```js
// file: events/promises.mjs
import { EventEmitter, once, on } from 'node:events';
const job = new EventEmitter();

setTimeout(() => job.emit('progress', 50), 5);
setTimeout(() => job.emit('progress', 100), 10);
setTimeout(() => job.emit('done', 'report.pdf'), 15);

const [file] = await once(job, 'done');                     // rejects if 'error' is emitted
console.log('once:', file);

// AbortSignal.timeout does not keep the process alive by itself (its timer is unref'd).
const keepAlive = setTimeout(() => {}, 1000);
await once(job, 'done', { signal: AbortSignal.timeout(20) }).catch((e) => console.log('once timed out:', e.name));
clearTimeout(keepAlive);

const ac = new AbortController();
setTimeout(() => { job.emit('progress', 1); job.emit('progress', 2); }, 5);
setTimeout(() => ac.abort(), 20);
try {
  for await (const [pct] of on(job, 'progress', { signal: ac.signal })) console.log('on:', pct);
} catch (e) { console.log('loop ended by', e.name); }

console.log('listeners left after the loop:', job.listenerCount('progress'));
```

```text
$ node events/promises.mjs
once: report.pdf
once timed out: AbortError
on: 1
on: 2
loop ended by AbortError
listeners left after the loop: 0
```

- `once(emitter, name)` returns a promise for the next event. It **rejects** if `'error'` is emitted first, which a
  hand-written `new Promise` usually forgets.
- `on(emitter, name)` gives an async iterator of events. It buffers events that arrive while the loop body runs.
- Both accept a `signal`, and clean up their listeners when they end.
- **Our first version of this example never finished.** The only thing pending was `AbortSignal.timeout`, and its timer does
  not keep the process alive. In a server something else always does, so this only surprises you in scripts and tests.

### EventTarget: the web version

```js
// file: events/event-target.mjs
const target = new EventTarget();
target.addEventListener('stock', (e) => console.log('EventTarget:', e.type, e.detail), { once: true });
target.dispatchEvent(new CustomEvent('stock', { detail: { sku: 'KB-1', left: 3 } }));
target.dispatchEvent(new CustomEvent('stock', { detail: 'ignored, once' }));

process.on('uncaughtException', (e) => console.log('listener error became uncaught:', e.message));
target.addEventListener('stock', () => { throw new Error('oops'); });
target.dispatchEvent(new Event('stock'));
console.log('dispatchEvent returned normally');
```

```text
$ node events/event-target.mjs
EventTarget: stock { sku: 'KB-1', left: 3 }
dispatchEvent returned normally
listener error became uncaught: oops
```

```text
┌──────────────┬─────────────────┬───────────────────────────────────┐
│ Aspect       │ EventEmitter    │ EventTarget                       │
╞══════════════╪═════════════════╪═══════════════════════════════════╡
│ Origin       │ Node            │ Web standard; also in browsers    │
├──────────────┼─────────────────┼───────────────────────────────────┤
│ Methods      │ on, once, off,  │ addEventListener, dispatchEvent   │
│              │ emit            │                                   │
├──────────────┼─────────────────┼───────────────────────────────────┤
│ Payload      │ Any arguments   │ An Event object (detail for       │
│              │                 │ CustomEvent)                      │
├──────────────┼─────────────────┼───────────────────────────────────┤
│ Listener     │ emit throws to  │ Reported as uncaught; dispatch    │
│ throws       │ the caller      │ continues                         │
├──────────────┼─────────────────┼───────────────────────────────────┤
│ Special      │ Yes             │ No                                │
│ 'error'      │                 │                                   │
│ event        │                 │                                   │
├──────────────┼─────────────────┼───────────────────────────────────┤
│ Used by      │ Node APIs,      │ AbortSignal, WebSocket, code      │
│              │ streams         │ shared with browsers              │
└──────────────┴─────────────────┴───────────────────────────────────┘
```

### Real-world usage: an in-process event bus

```js
// file: events/domain-events.mjs
import { EventEmitter } from 'node:events';

// One place where business events are published.
// A failing subscriber must not break checkout or the other subscribers.
export function createEventBus({ log = console.error } = {}) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(50);
  return {
    subscribe(event, handler) {
      const wrapped = (payload) => {
        Promise.try(handler, payload).catch((err) => log({ event, err: err.message }));
      };
      emitter.on(event, wrapped);
      return () => emitter.off(event, wrapped);   // call to unsubscribe
    },
    publish(event, payload) {
      emitter.emit(event, Object.freeze(structuredClone(payload)));
    },
  };
}
```

- `Promise.try(handler, payload)` turns both a synchronous throw and an async rejection into one rejected promise, which
  is logged. One failing subscriber cannot break checkout or the others.
- `structuredClone` + `Object.freeze` gives each publish its own read-only copy, so a subscriber cannot change what the next
  one sees. (Freezing is shallow: nested objects of the copy are still writable.)
- `subscribe` returns its own unsubscribe function, the easiest API to clean up with.

Tests: [domain-events.test.mjs](examples/04-core-modules/events/domain-events.test.mjs).

**Limits of an in-process bus**, and when to use a message queue (chapter 8):

```text
┌──────────────────────┬─────────────────────┬───────────────────────┐
│ Need                 │ In-process          │ Message queue         │
│                      │ EventEmitter        │ (BullMQ, RabbitMQ)    │
╞══════════════════════╪═════════════════════╪═══════════════════════╡
│ Survive a crash or   │ No: events in       │ Yes: persisted        │
│ deploy               │ memory are lost     │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Several processes or │ No                  │ Yes                   │
│ services             │                     │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Retries              │ Write them yourself │ Built in              │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Ordering, delays     │ Basic               │ Configurable          │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Cost                 │ Nothing             │ Infrastructure to run │
└──────────────────────┴─────────────────────┴───────────────────────┘
```

Rule of thumb: if losing the event would be a bug (send the receipt, charge the card), it belongs in a queue or in the
database, not in an EventEmitter.

---

## 4.6 stream: building your own streams

### Introduction

[Section 3.10](03-NodeJS-Internals.md#310-streams) explains how streams work and how to combine them. Here you **build**
them: a source that reads from a paginated API or database, and a destination that writes to one.

### Why it matters

Once your own data sources are streams, they work with `pipeline`, backpressure, `zlib`, HTTP responses and every
stream library.

### How it works: the methods you implement

```text
┌───────────┬───────────────────────────────┬────────────────────────┐
│ Class     │ You implement                 │ You call               │
╞═══════════╪═══════════════════════════════╪════════════════════════╡
│ Readable  │ _read(size): fetch more       │ this.push(chunk),      │
│           │                               │ push(null) at the end  │
├───────────┼───────────────────────────────┼────────────────────────┤
│ Writable  │ _write(chunk, enc, cb),       │ cb() when done,        │
│           │ optional _final(cb)           │ cb(err) on failure     │
├───────────┼───────────────────────────────┼────────────────────────┤
│ Transform │ _transform(chunk, enc, cb),   │ this.push(out), cb()   │
│           │ optional _flush(cb)           │                        │
├───────────┼───────────────────────────────┼────────────────────────┤
│ Any       │ _destroy(err, cb): release    │ this.destroy(err) to   │
│           │ resources                     │ fail                   │
└───────────┴───────────────────────────────┴────────────────────────┘
```

Node calls `_read` only when the consumer wants more data, and calls `_write` only one at a time. You never manage the
buffering yourself.

### A Readable over paginated data

```js
// file: stream/paginated-readable.mjs
import { Readable } from 'node:stream';

// A Readable that fetches pages from a data source only when the consumer wants more.
export class PagedReader extends Readable {
  #fetchPage; #page = 0;
  constructor(fetchPage, options) {
    super({ objectMode: true, highWaterMark: 2, ...options });
    this.#fetchPage = fetchPage;
  }
  async _read() {
    try {
      const rows = await this.#fetchPage(this.#page++);
      if (rows.length === 0) return this.push(null);        // end of data
      for (const row of rows) this.push(row);
    } catch (err) {
      this.destroy(err);
    }
  }
}
if (import.meta.main) {
  const fetched = [];
  const fetchPage = async (page) => {
    fetched.push(page);
    return page < 100 ? [{ id: page * 2 }, { id: page * 2 + 1 }] : [];
  };
  const reader = new PagedReader(fetchPage);
  for await (const row of reader) {
    if (row.id === 5) break;
  }
  console.log('pages fetched for 6 rows:', fetched);
}
```

```text
$ node stream/paginated-readable.mjs
pages fetched for 6 rows: [ 0, 1, 2, 3 ]
```

- `objectMode: true`, so each chunk is a row. `highWaterMark: 2` buffers at most about 2 rows ahead.
- `_read` fetches **one page** and pushes its rows. Node calls it again when the buffer runs low.
- `push(null)` ends the stream. An error goes to `this.destroy(err)`, which emits `'error'` and rejects a `pipeline`.
- The consumer stopped after 6 rows, and only 4 of the 100 pages were fetched. The read-ahead fetched pages 2 and 3
  before the loop ended. A stream reads ahead a little, never everything.

An async generator ([section 2.7](02-JavaScript-for-NodeJS.md#27-asyncawait)) with `Readable.from` does the same with less
code. Write a class when you need custom `_destroy` logic or to integrate with a callback-based driver.

### A Writable that saves in batches

```js
// file: stream/batch-writable.mjs
import { Writable } from 'node:stream';

// Collects rows and saves them in batches: fewer database round trips.
export class BatchWriter extends Writable {
  #batch = []; #save; #size;
  constructor(save, { batchSize = 500, ...options } = {}) {
    super({ objectMode: true, ...options });
    this.#save = save;
    this.#size = batchSize;
  }
  _write(row, _enc, cb) {
    this.#batch.push(row);
    if (this.#batch.length < this.#size) return cb();
    this.#flush().then(() => cb(), cb);
  }
  _final(cb) {                                              // the input ended: save the rest
    this.#flush().then(() => cb(), cb);
  }
  async #flush() {
    if (this.#batch.length === 0) return;
    const batch = this.#batch;
    this.#batch = [];
    await this.#save(batch);
  }
}
```

- `_write` collects rows. When the batch is full it saves, and calls `cb` only **after** the save. Until then, Node gives
  it no more rows: this is backpressure from your database.
- `_final` runs once at the end of the input, to save the last, incomplete batch.
- Passing the error to `cb` fails the stream. **Swallowing it would report success for unsaved data.** A test covers both
  places.

### Using them together

```js
// file: stream/compose-demo.mjs
import { Readable, finished } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PagedReader } from './paginated-readable.mjs';
import { BatchWriter } from './batch-writable.mjs';

const fetchPage = async (page) => (page < 5 ? Array.from({ length: 3 }, (_, i) => ({ id: page * 3 + i })) : []);
const saved = [];
await pipeline(
  new PagedReader(fetchPage),
  async function* (rows) { for await (const row of rows) if (row.id % 2 === 0) yield { ...row, even: true }; },
  new BatchWriter(async (batch) => saved.push(batch.length), { batchSize: 3 }),
);
console.log('batches saved:', saved);

const failing = new BatchWriter(async () => { throw new Error('db down'); }, { batchSize: 2 });
await pipeline(Readable.from([{ id: 1 }, { id: 2 }]), failing).catch((e) => console.log('pipeline failed:', e.message));

const s = Readable.from(['a']);
finished(s, (err) => console.log('finished callback, error:', err ?? null));
s.resume();
```

```text
$ node stream/compose-demo.mjs
batches saved: [ 3, 3, 2 ]
pipeline failed: db down
finished callback, error: null
```

- An async generator function can be a middle step of `pipeline`: it receives the previous stream, and `yield`s output.
  That is usually simpler than writing a Transform class.
- `finished(stream, cb)` tells you when a stream is done or failed, for streams that you do not consume with `pipeline`.

---

## 4.7 buffer: working with binary data

### Introduction

[Section 3.9](03-NodeJS-Internals.md#39-buffers) covers what a Buffer is, encodings, and `alloc` vs `allocUnsafe`. This
section covers reading and writing **binary formats**.

### Why it matters

File type detection, binary protocols, hashes, signatures and image metadata all work at the byte level.

### Real-world usage: detecting the real file type

A file named `avatar.png` with `Content-Type: image/png` can contain anything: both are chosen by the client. The first
bytes of a file, its **magic number**, identify the real format:

```js
// file: buffer/file-type.mjs
import { open } from 'node:fs/promises';

const SIGNATURES = [
  { type: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { type: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },          // %PDF-
];

// Detect the real type from the first bytes, not from the name or the client's header.
export function detectType(head) {
  for (const { type, bytes } of SIGNATURES) {
    if (Buffer.from(bytes).equals(head.subarray(0, bytes.length))) return type;
  }
  return null;
}
export async function detectFileType(path) {
  await using file = await open(path);
  const { buffer, bytesRead } = await file.read(Buffer.alloc(8), 0, 8, 0);
  return detectType(buffer.subarray(0, bytesRead));
}
if (import.meta.main) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile('/tmp/fake.png', '<script>alert(1)</script>');
  await writeFile('/tmp/real.pdf', '%PDF-1.7\n...');
  console.log('fake.png is', await detectFileType('/tmp/fake.png'));
  console.log('real.pdf is', await detectFileType('/tmp/real.pdf'));
}
```

```text
$ node buffer/file-type.mjs
fake.png is null
real.pdf is application/pdf
```

- Only 8 bytes are read, at position 0, whatever the size of the file.
- `subarray` gives a view, and `equals` compares bytes.
- A short or empty input cannot match, because `subarray` returns fewer bytes and `equals` fails.

For production, the `file-type` package knows hundreds of formats. A magic number proves the format, not that the
content is safe: an image can still exploit an image library. Process images with maintained libraries, and re-encode
them when possible.

### Reading and writing binary fields

```js
// file: buffer/binary.mjs
// A tiny binary record: version (1 byte), order id (4 bytes), amount in cents (8 bytes)
const record = Buffer.alloc(13);
record.writeUInt8(1, 0);
record.writeUInt32BE(4_000_000_001, 1);
record.writeBigInt64BE(1_999_00n, 5);
console.log(record.toString('hex'));
console.log({ version: record.readUInt8(0), orderId: record.readUInt32BE(1), cents: record.readBigInt64BE(5) });
try { record.writeUInt8(300, 0); } catch (e) { console.log(e.code); }
try { record.readUInt32BE(12); } catch (e) { console.log(e.code); }

const a = Buffer.from('abc'), b = Buffer.from('abd');
console.log('equals', a.equals(Buffer.from('abc')), '| compare', Buffer.compare(a, b), '| sorted', [b, a].sort(Buffer.compare).map(String));
console.log('concat', Buffer.concat([a, b]).toString(), '| indexOf', b.indexOf('d'));
console.log('base64 round trip', Buffer.from(Buffer.from('₹ ok').toString('base64'), 'base64').toString());
console.log('copy is independent', Buffer.from(a).fill('z').toString(), a.toString());
```

```text
$ node buffer/binary.mjs
01ee6b28010000000000030cdc
{ version: 1, orderId: 4000000001, cents: 199900n }
ERR_OUT_OF_RANGE
ERR_OUT_OF_RANGE
equals true | compare -1 | sorted [ 'abc', 'abd' ]
concat abcabd | indexOf 2
base64 round trip ₹ ok
copy is independent zzz abc
```

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Need          │ Method                                             │
╞═══════════════╪════════════════════════════════════════════════════╡
│ Integers      │ readUInt8, readUInt32BE, readInt16LE, write...     │
│               │ versions                                           │
├───────────────┼────────────────────────────────────────────────────┤
│ 64-bit        │ readBigInt64BE (returns a BigInt)                  │
│ integers      │                                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Floating      │ readDoubleBE, readFloatLE                          │
│ point         │                                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ Compare       │ equals, Buffer.compare (for sorting)               │
├───────────────┼────────────────────────────────────────────────────┤
│ Join          │ Buffer.concat(list)                                │
├───────────────┼────────────────────────────────────────────────────┤
│ Search        │ indexOf, includes                                  │
├───────────────┼────────────────────────────────────────────────────┤
│ Copy          │ Buffer.from(buf): a new, independent buffer        │
└───────────────┴────────────────────────────────────────────────────┘
```

- **BE / LE** is the byte order: big-endian (network protocols, most file formats) or little-endian (most CPUs). Read the
  format's specification; guessing gives wrong numbers without any error.
- Values outside the range, or reads past the end, throw `ERR_OUT_OF_RANGE` rather than corrupting data.
- `Buffer.from(buffer)` copies; `subarray` does not.

---

## 4.8 crypto

### Introduction

`crypto` provides random numbers, hashes, HMACs, password hashing, encryption and digital signatures, using OpenSSL. The
same features are available through the standard **Web Crypto API** (`globalThis.crypto.subtle`).

### Why it matters

Cryptographic mistakes do not cause errors; they silently make data readable or forgeable. Using the right primitive for
each job matters more than any detail.

### Choosing the right tool

```mermaid
flowchart TD
    q["What do you need?"] --> r{"An unguessable value?<br/>token, id, OTP"}
    r -->|yes| rnd["randomBytes, randomUUID, randomInt"]
    q --> p{"To store a password?"}
    p -->|yes| ph["scrypt or argon2id, with a salt"]
    q --> i{"To detect changes?"}
    i -->|"anyone may check"| hash["Hash: SHA-256"]
    i -->|"only key holders may create"| hmac["HMAC with a shared secret"]
    i -->|"others verify, only you create"| sig["Signature: Ed25519"]
    q --> c{"To hide data<br/>and read it back?"}
    c -->|yes| enc["Encryption: AES-256-GCM"]
```

```text
┌─────────────────────┬─────────────────┬────────────────────────────┐
│ Goal                │ Use             │ Never use                  │
╞═════════════════════╪═════════════════╪════════════════════════════╡
│ Session ids, reset  │ randomBytes(32) │ Math.random, Date.now,     │
│ tokens              │                 │ uuid v1                    │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Store passwords     │ scrypt,         │ SHA-256, MD5, encryption   │
│                     │ argon2id,       │                            │
│                     │ bcrypt          │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ File checksum,      │ SHA-256         │ MD5 or SHA-1 for security  │
│ cache key           │                 │                            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Webhook or cookie   │ HMAC-SHA256     │ A plain hash with the      │
│ signature           │                 │ secret appended            │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Tokens others       │ Ed25519 or      │ HMAC: verifiers could also │
│ verify              │ ECDSA signature │ forge                      │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ Encrypt fields at   │ AES-256-GCM     │ AES-ECB, AES-CBC without a │
│ rest                │                 │ MAC                        │
└─────────────────────┴─────────────────┴────────────────────────────┘
```

### Random values

```js
// file: crypto/random.mjs
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
console.log('uuid v4     :', randomUUID());
console.log('reset token :', randomBytes(32).toString('base64url'));
console.log('6-digit OTP :', String(randomInt(0, 1_000_000)).padStart(6, '0'));
console.log('same in browsers:', typeof globalThis.crypto.getRandomValues);
```

```text
$ node crypto/random.mjs
uuid v4     : 4cd501e4-9ef7-4159-ac35-a4463890224c
reset token : pdmWf_eBDuvaf9swosDbBo4eZkOehm-57LK2kN_mMMY
6-digit OTP : 903521
same in browsers: function
```

- 32 random bytes (256 bits) cannot be guessed. `base64url` makes them safe in URLs.
- `randomInt` avoids the bias of `Math.floor(random * n)`.
- `Math.random()` is **predictable** from earlier outputs. Never use it for anything security-related.
- Store a **hash** of reset tokens in the database, not the token: a leaked table then cannot reset passwords.

### Hashes and HMACs: verifying a webhook

```js
// file: crypto/hash-hmac.mjs
import { createHash, createHmac, hash, timingSafeEqual } from 'node:crypto';

console.log('sha256 :', createHash('sha256').update('hello').digest('hex'));
console.log('one-shot:', hash('sha256', 'hello'));                   // same, for small inputs

// Verifying a webhook: the sender signs the raw body with a shared secret.
const secret = 'whsec_test_secret';
const sign = (body) => createHmac('sha256', secret).update(body).digest('hex');

export function verifySignature(rawBody, signatureHex) {
  const expected = Buffer.from(sign(rawBody), 'hex');
  const given = Buffer.from(String(signatureHex), 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
const body = '{"event":"payment.succeeded","amount":500}';
console.log('valid    :', verifySignature(body, sign(body)));
console.log('tampered :', verifySignature(body.replace('500', '50000'), sign(body)));
console.log('garbage  :', verifySignature(body, 'zz'));
console.log('reparsed :', verifySignature(JSON.stringify(JSON.parse(body), null, 1), sign(body)));
```

```text
$ node crypto/hash-hmac.mjs
sha256 : 2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
one-shot: 2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
valid    : true
tampered : false
garbage  : false
reparsed : false
```

Line by line:

- A **hash** is a fingerprint anyone can compute. An **HMAC** needs the secret, so only the sender (Stripe, GitHub) and
  you can produce a valid one.
- `timingSafeEqual` takes the same time whatever the input, so an attacker cannot learn the signature byte by byte from
  response times. `===` stops at the first different character.
- `timingSafeEqual` **throws** on different lengths, so check the length first. The test sends empty and missing signatures.
- **"reparsed: false"** is the most common integration bug: the signature covers the **raw bytes**. If your framework
  parses the JSON first and you re-serialize it, spacing or key order changes, and valid webhooks fail. Keep the raw body
  for that route (chapter 5).
- Real providers also sign a **timestamp**: reject old ones, or an attacker can replay a captured request.

### Passwords

```js
// file: crypto/passwords.mjs
import { scrypt, randomBytes, timingSafeEqual, argon2 } from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(scrypt);
const argon2Async = promisify(argon2);

// scrypt: stable for many years. Parameters are stored with the hash, so they can change later.
const N = 2 ** 17, r = 8, p = 1, KEYLEN = 32;
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFC'), salt, KEYLEN, { N, r, p, maxmem: 256 * N * r });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function verifyPassword(password, stored) {
  const [alg, n, rr, pp, salt, key] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await scryptAsync(password.normalize('NFC'), Buffer.from(salt, 'base64url'), expected.length,
    { N: +n, r: +rr, p: +pp, maxmem: 256 * +n * +rr });
  return timingSafeEqual(actual, expected);
}
if (import.meta.main) {
  let t = performance.now();
  const stored = await hashPassword('correct horse');
  console.log('scrypt hash  :', stored.slice(0, 40) + '...', Math.round(performance.now() - t), 'ms');
  console.log('right password:', await verifyPassword('correct horse', stored));
  console.log('wrong password:', await verifyPassword('correct hors', stored));
  console.log('same password, new salt, different hash:', stored !== await hashPassword('correct horse'));

  t = performance.now();
  const tag = await argon2Async('argon2id', { message: 'correct horse', nonce: randomBytes(16),
    parallelism: 1, tagLength: 32, memory: 19456, passes: 2 });
  console.log('argon2id     :', tag.length, 'bytes', Math.round(performance.now() - t), 'ms');
}
```

```text
$ node crypto/passwords.mjs
scrypt hash  : scrypt$131072$8$1$AmyMZY9gXbq4QCPHUEYBFA... 580 ms
right password: true
wrong password: false
same password, new salt, different hash: true
argon2id     : 32 bytes 65 ms
```

- A password hash must be **slow** and **salted**. SHA-256 computes billions per second on a GPU, so a leaked table is
  quickly cracked. scrypt and Argon2 need lots of memory per guess, which GPUs handle poorly.
- The **salt** (16 random bytes) makes equal passwords produce different hashes, so attackers cannot use precomputed tables.
- The algorithm and parameters are **stored in the string**. You can raise them later, and rehash old passwords when users log in.
- `normalize('NFC')`: "é" can be one character or "e" plus an accent. Users typing on different devices would otherwise fail to log
  in. The test hashes one form and verifies with the other.
- 580 ms is slow on purpose, and runs on the thread pool. With 4 threads, a login rush starves file and DNS work
  ([section 1.5](01-NodeJS-Fundamentals.md#15-libuv-and-its-role)): rate-limit login (chapter 6), and tune the cost.
- `crypto.argon2` is built in since Node 24.7. The parameters above are the OWASP minimum for argon2id (19 MiB, 2
  passes). It returns a raw tag, so you would store the parameters yourself as with scrypt. The `argon2` npm package
  produces the standard encoded string.

The full login design, including bcrypt, is in chapter 6.

### Encryption: AES-256-GCM

```js
// file: crypto/encrypt.mjs
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// AES-256-GCM: encrypts and detects tampering. Key: 32 random bytes from a secret store.
export function encrypt(plaintext, key) {
  const iv = randomBytes(12);                              // never reuse an IV with the same key
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
export function decrypt(token, key) {
  const [iv, tag, data] = token.split('.').map((s) => Buffer.from(s, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');   // final() throws if altered
}
if (import.meta.main) {
  const key = randomBytes(32);
  const token = encrypt('PAN 4111 1111 1111 1111', key);
  console.log('token  :', token);
  console.log('decrypt:', decrypt(token, key));
  const [iv, tag, data] = token.split('.');
  const flipped = Buffer.from(data, 'base64url'); flipped[0] ^= 1;
  try { decrypt([iv, tag, flipped.toString('base64url')].join('.'), key); }
  catch (e) { console.log('tampered:', e.message); }
  try { decrypt(token, randomBytes(32)); } catch (e) { console.log('wrong key:', e.message); }
}
```

```text
$ node crypto/encrypt.mjs
token  : ElBlB--uV0wN7jWa.-refKKGh28fvAc72tciaCg.f4RXVlcBDZy6zmhweccsXjm4IZVTKAA
decrypt: PAN 4111 1111 1111 1111
tampered: Unsupported state or unable to authenticate data
wrong key: Unsupported state or unable to authenticate data
```

- **GCM** both encrypts and authenticates. The **auth tag** proves the data was not modified; `final()` throws otherwise.
  Older modes such as CBC decrypt altered data without complaint.
- The **IV** (12 random bytes) must be new for each encryption with the same key. Reusing it with GCM can reveal the key's
  authentication secret, so never use a counter you might reset, or a fixed value.
- The output stores IV, tag and ciphertext together, since all three are needed to decrypt.
- **The key** is the real problem: keep it in a secret manager or a KMS, not next to the data. Include a key id in the token
  so that you can rotate keys.

Hash what you only need to compare (passwords). Encrypt only what you must read back (an access token of a third-party API).

### Signatures

```js
// file: crypto/sign.mjs
import { generateKeyPairSync, sign, verify, createPublicKey } from 'node:crypto';

// The private key signs (one service); anyone with the public key can verify.
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const license = Buffer.from(JSON.stringify({ customer: 'acme', seats: 50 }));
const signature = sign(null, license, privateKey);
console.log('signature bytes:', signature.length);
console.log('valid   :', verify(null, license, publicKey, signature));
console.log('modified:', verify(null, Buffer.from(license.toString().replace('50', '500')), publicKey, signature));

const pem = publicKey.export({ type: 'spki', format: 'pem' });
console.log(pem.split('\n')[0], '| round trip ok:', verify(null, license, createPublicKey(pem), signature));
const jwk = publicKey.export({ format: 'jwk' });
console.log('as JWK:', jwk.kty, jwk.crv);
```

```text
$ node crypto/sign.mjs
signature bytes: 64
valid   : true
modified: false
-----BEGIN PUBLIC KEY----- | round trip ok: true
as JWK: OKP Ed25519
```

With an HMAC, every verifier holds the secret and could also create valid messages. With a signature, only the holder of
the **private** key can sign, and anyone with the **public** key can verify. This is how JWTs signed with RS256 or EdDSA let
many services verify tokens issued by one auth service (chapter 6). Ed25519 is fast, has small keys, and has fewer ways to be
misused than RSA.

### Web Crypto

```js
// file: crypto/webcrypto.mjs
// The same standard API as in browsers and edge runtimes. All methods are async.
const { subtle } = globalThis.crypto;
const key = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, true, ['sign', 'verify']);
const data = new TextEncoder().encode('order:42');
const sig = await subtle.sign('HMAC', key, data);
console.log('HMAC bytes:', sig.byteLength, '| verify:', await subtle.verify('HMAC', key, sig, data));
const digest = await subtle.digest('SHA-256', data);
console.log('digest:', Buffer.from(digest).toString('hex').slice(0, 16) + '...');
```

```text
$ node crypto/webcrypto.mjs
HMAC bytes: 32 | verify: true
digest: da68380de022bac7...
```

```text
┌──────────────────┬────────────────┬────────────────────────────────┐
│ Aspect           │ node:crypto    │ Web Crypto (crypto.subtle)     │
╞══════════════════╪════════════════╪════════════════════════════════╡
│ Runs in          │ Node           │ Node, browsers, Deno, edge     │
│                  │                │ runtimes                       │
├──────────────────┼────────────────┼────────────────────────────────┤
│ Style            │ Sync and async │ Async only                     │
├──────────────────┼────────────────┼────────────────────────────────┤
│ Streaming hashes │ Yes            │ No                             │
├──────────────────┼────────────────┼────────────────────────────────┤
│ scrypt, argon2   │ Yes            │ No                             │
├──────────────────┼────────────────┼────────────────────────────────┤
│ Choose for       │ Most server    │ Code that must also run at the │
│                  │ code           │ edge                           │
└──────────────────┴────────────────┴────────────────────────────────┘
```

---

## 4.9 os

### Introduction

`os` describes the machine: CPUs, memory, network interfaces, platform and temporary folder.

### Why it matters

Sizing pools and workers needs CPU and memory numbers, and logs and metrics need the host name.

```js
// file: os/info.mjs
import os from 'node:os';
const gb = (n) => (n / 2 ** 30).toFixed(1) + ' GB';
console.log({
  platform: os.platform(), arch: os.arch(), release: os.release().split('-')[0],
  cpus: os.cpus().length, availableParallelism: os.availableParallelism(),
  totalmem: gb(os.totalmem()), freemem: gb(os.freemem()),
  // Returns a huge number when there is no container limit
  constrainedMemory: process.constrainedMemory() < os.totalmem() ? gb(process.constrainedMemory()) : 'no limit',
  loadavg: os.loadavg().map((n) => n.toFixed(2)), uptimeHours: Math.round(os.uptime() / 3600) >= 0,
  hostname: typeof os.hostname(), tmpdir: os.tmpdir(), homedir: os.homedir(), eol: JSON.stringify(os.EOL),
});
console.log('interfaces:', Object.keys(os.networkInterfaces()));
```

```text
$ node os/info.mjs
{
  platform: 'linux',
  arch: 'x64',
  release: '6.8.0',
  cpus: 12,
  availableParallelism: 12,
  totalmem: '7.0 GB',
  freemem: '3.5 GB',
  constrainedMemory: 'no limit',
  loadavg: [ '0.93', '0.67', '0.36' ],
  uptimeHours: true,
  hostname: 'string',
  tmpdir: '/tmp',
  homedir: '/home/node',
  eol: '"\\n"'
}
interfaces: [ 'lo', 'eth0' ]
```

Run in a container with a 512 MB limit (`docker run -m 512m`):

```text
  totalmem: '7.0 GB',
  constrainedMemory: '0.5 GB',
```

### Containers report the host

`os.totalmem()` shows the **host's** 7 GB, not the container's limit. `process.constrainedMemory()` reads the container
limit. Without a limit it returns a huge number, so compare it with `totalmem` as the example does. CPUs behave similarly:
`os.cpus().length` and `availableParallelism()` may show all host cores, while the container is limited to fewer.

```text
┌───────────────────┬─────────────────────────────┬──────────────────┐
│ Question          │ Use                         │ Not              │
╞═══════════════════╪═════════════════════════════╪══════════════════╡
│ How many workers? │ availableParallelism(),     │ os.cpus().length │
│                   │ then the CPU limit          │                  │
├───────────────────┼─────────────────────────────┼──────────────────┤
│ How much memory   │ process.constrainedMemory() │ os.totalmem()    │
│ may I use?        │                             │                  │
├───────────────────┼─────────────────────────────┼──────────────────┤
│ How much memory   │ process.memoryUsage().rss   │ os.freemem()     │
│ do I use?         │                             │                  │
├───────────────────┼─────────────────────────────┼──────────────────┤
│ Is the machine    │ loadavg (Linux, macOS)      │ It is all zeros  │
│ overloaded?       │                             │ on Windows       │
├───────────────────┼─────────────────────────────┼──────────────────┤
│ Line ending for   │ os.EOL                      │ Hard-coded \r    │
│ files             │                             │                  │
└───────────────────┴─────────────────────────────┴──────────────────┘
```

V8's default heap size also depends on available memory; set `--max-old-space-size` explicitly in containers
([section 1.4](01-NodeJS-Fundamentals.md#14-the-v8-javascript-engine)).

---

## 4.10 process: building command-line tools

### Introduction

The `process` object was introduced in [section 3.6](03-NodeJS-Internals.md#36-process-and-child_process). Its other big use
is **CLIs**: migration scripts, data fixes, admin tools and cron jobs. They need arguments, standard input and output, and
correct exit codes.

### Code example: a small report tool

```js
#!/usr/bin/env node
// file: process/cli.mjs
// A small command-line tool: node process/cli.mjs report --month 2026-11 --format csv < orders.txt
import { parseArgs, styleText } from 'node:util';
import { text } from 'node:stream/consumers';

const USAGE = 'usage: cli.mjs report --month YYYY-MM [--format csv|table] [-v] < input';
let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      month: { type: 'string', short: 'm' },
      format: { type: 'string', default: 'table' },
      verbose: { type: 'boolean', short: 'v', default: false },
    },
  });
} catch (err) {                                    // unknown option, missing value
  console.error(styleText('red', err.message.split('.')[0]));
}
const { values, positionals } = args ?? { values: {}, positionals: [] };
if (positionals[0] !== 'report' || !/^\d{4}-\d{2}$/.test(values.month ?? '')) {
  console.error(USAGE);
  process.exitCode = 2;                             // 2 = wrong usage, by convention
} else {
  const input = process.stdin.isTTY ? '' : await text(process.stdin);
  const lines = input.split('\n').filter((l) => l.startsWith(values.month));
  if (values.verbose) console.error(`read ${input.length} bytes`);        // diagnostics go to stderr
  console.log(values.format === 'csv' ? lines.join('\n') : `${lines.length} orders in ${values.month}`);
}
```

```text
$ node process/cli.mjs report --month 2026-11 < process/orders.txt
2 orders in 2026-11

$ node process/cli.mjs report -m 2026-11 --format csv -v < process/orders.txt
read 39 bytes
2026-11-02,2
2026-11-15,3

$ node process/cli.mjs report --month nov ; echo "exit $?"
usage: cli.mjs report --month YYYY-MM [--format csv|table] [-v] < input
exit 2

$ node process/cli.mjs report --mnth 2026-11
Unknown option '--mnth'
usage: cli.mjs report --month YYYY-MM [--format csv|table] [-v] < input
```

Line by line:

- `#!/usr/bin/env node` on the **first line** lets you run the file directly after `chmod +x`. **Our first version had
  the `// file:` comment above it, and it failed with `SyntaxError: Invalid or unexpected token`.**
- `parseArgs` understands long and short options, defaults and booleans. It **throws** on unknown options, which catches
  typos like `--mnth`. Our first version did not catch that, and printed a stack trace.
- `text(process.stdin)` from `node:stream/consumers` reads all of the input. `isTTY` is true when nothing is piped in.
- **stdout is for results, stderr is for messages.** Then `cli ... > out.csv` gives a clean file while messages still appear.
- Exit codes: 0 for success, 2 for wrong usage, 1 for failures. Scripts and cron jobs check them. Use `exitCode`, not
  `exit()` ([section 3.6](03-NodeJS-Internals.md#36-process-and-child_process)).

For larger tools, `commander` adds subcommands and generated help.

---

## 4.11 util

### Introduction

`util` is a collection of helpers: formatting values for logs, converting callbacks to promises, type checks, deprecation
warnings, and parsing.

### Code example

```js
// file: util/tools.mjs
import util from 'node:util';

const order = { id: 1, customer: { name: 'Asha', address: { city: 'Pune', geo: { lat: 18.5 } } }, items: [1, 2, 3] };
console.log(order);                                                       // depth 2 by default
console.log(util.inspect(order, { depth: null, compact: true, breakLength: 120 }));
console.log(util.format('%s ordered %d items: %j', 'Asha', 3, { sku: 'KB-1' }));

class Secret { constructor(v) { this.v = v; } [util.inspect.custom]() { return 'Secret(***)'; } }
console.log({ apiKey: new Secret('sk_live_123') });

console.log('deep equal:', util.isDeepStrictEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
console.log('types:', util.types.isPromise(Promise.resolve()), util.types.isDate(new Date()), util.types.isNativeError(new TypeError()));

const oldApi = util.deprecate(() => 'ok', 'oldApi() is deprecated, use newApi()', 'DEP_SHOP_001');
process.on('warning', (w) => console.log('warning:', w.code, w.message));
oldApi(); oldApi();                                                       // warns once
console.log(new util.MIMEType('text/csv; charset=utf-8').essence);
console.log(util.parseEnv('PORT=4000\n# comment\nNAME="My Shop"'));
await new Promise((r) => setTimeout(r, 5));
```

```text
$ node util/tools.mjs
{
  id: 1,
  customer: { name: 'Asha', address: { city: 'Pune', geo: [Object] } },
  items: [ 1, 2, 3 ]
}
{ id: 1, customer: { name: 'Asha', address: { city: 'Pune', geo: { lat: 18.5 } } }, items: [ 1, 2, 3 ] }
Asha ordered 3 items: {"sku":"KB-1"}
{ apiKey: Secret(***) }
deep equal: true
types: true true true
text/csv
[Object: null prototype] { NAME: 'My Shop', PORT: '4000' }
(node:243) [DEP_SHOP_001] DeprecationWarning: oldApi() is deprecated, use newApi()
warning: DEP_SHOP_001 oldApi() is deprecated, use newApi()
```

(Node 24 prints the `parseEnv` result as a plain object: `{ NAME: 'My Shop', PORT: '4000' }`.)

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Helper                  │ Use                                      │
╞═════════════════════════╪══════════════════════════════════════════╡
│ inspect(v, { depth })   │ Print nested objects; console.log stops  │
│                         │ at depth 2 ([Object])                    │
├─────────────────────────┼──────────────────────────────────────────┤
│ inspect.custom          │ Control how your class prints: hide      │
│                         │ secrets in logs                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ format(fmt, ...args)    │ printf-style strings                     │
├─────────────────────────┼──────────────────────────────────────────┤
│ promisify(fn)           │ Callback API to promise; see 2.5         │
├─────────────────────────┼──────────────────────────────────────────┤
│ isDeepStrictEqual(a, b) │ Compare structures                       │
├─────────────────────────┼──────────────────────────────────────────┤
│ types.isPromise,        │ Reliable type checks, also across        │
│ isDate...               │ workers                                  │
├─────────────────────────┼──────────────────────────────────────────┤
│ deprecate(fn, msg,      │ Warn once when old code is used          │
│ code)                   │                                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ parseArgs               │ Command-line arguments; see 4.10         │
├─────────────────────────┼──────────────────────────────────────────┤
│ parseEnv(text)          │ Parse .env content                       │
├─────────────────────────┼──────────────────────────────────────────┤
│ styleText(color, text)  │ Colored terminal output                  │
├─────────────────────────┼──────────────────────────────────────────┤
│ MIMEType                │ Parse content types                      │
├─────────────────────────┼──────────────────────────────────────────┤
│ debuglog(section)       │ Debug output enabled by NODE_DEBUG       │
└─────────────────────────┴──────────────────────────────────────────┘
```

`inspect.custom` is a cheap safety net: an object holding an API key will print as `Secret(***)` wherever it is logged. A
structured logger with **redaction** (chapter 9) is the full solution.

### Debug output without a library

```js
// file: util/debuglog.mjs
import { debuglog } from 'node:util';
const log = debuglog('shop');                     // silent unless NODE_DEBUG includes "shop"
log('cache miss for %s', 'product:7');
console.log('enabled:', log.enabled);
```

```text
$ node util/debuglog.mjs
enabled: false

$ NODE_DEBUG=shop node util/debuglog.mjs
SHOP 366: cache miss for product:7
enabled: true
```

Node uses the same mechanism for its internals: `NODE_DEBUG=http,net node app.js` shows what the HTTP client and sockets
are doing.

---

## 4.12 timers

### Introduction

Timers schedule code for later. [Chapter 2](02-JavaScript-for-NodeJS.md#23-the-event-loop) covers how they fit the event
loop. Here: the promise versions, and patterns for polling and timeouts.

### timers/promises

```js
// file: timers/promises.mjs
import { setTimeout as sleep, setInterval as every, scheduler } from 'node:timers/promises';

console.log(await sleep(10, 'value after 10 ms'));

let n = 0;
for await (const startedAt of every(20, Date.now())) {       // an async iterator of ticks
  console.log('poll', ++n);
  if (n === 3) break;                                          // break clears the interval
}

const t = performance.now();
await scheduler.wait(15);
await scheduler.yield();                                       // let other work run, like setImmediate
console.log('wait + yield took about', Math.round(performance.now() - t), 'ms');
```

```text
$ node timers/promises.mjs
value after 10 ms
poll 1
poll 2
poll 3
wait + yield took about 16 ms
```

- `setTimeout` from `timers/promises` returns a promise, and accepts `{ signal }` to cancel.
- `setInterval` from `timers/promises` is an async iterator; `break` clears it.
- `scheduler.wait` and `scheduler.yield` follow a proposed web standard. They are marked **experimental** in Node 26. Use
  `setTimeout` and `setImmediate` from `timers/promises` in production code.

### setInterval does not wait for async work

```js
// file: timers/interval-overlap.mjs
import { setTimeout as sleep } from 'node:timers/promises';
let running = 0, maxRunning = 0;
const job = async () => { running++; maxRunning = Math.max(maxRunning, running); await sleep(50); running--; };

const handle = setInterval(job, 10);                         // does not wait for the job
await sleep(200); clearInterval(handle); await sleep(60);
console.log('setInterval: max jobs at once =', maxRunning);

maxRunning = 0;
const ac = new AbortController();
setTimeout(() => ac.abort(), 200);
(async () => {
  while (!ac.signal.aborted) { await job(); await sleep(10, null, { signal: ac.signal }).catch(() => {}); }
})();
await sleep(260);
console.log('loop with sleep: max jobs at once =', maxRunning);
```

```text
$ node timers/interval-overlap.mjs
setInterval: max jobs at once = 5
loop with sleep: max jobs at once = 1
```

A 50 ms job every 10 ms: `setInterval` started a new one each time, and five ran at once. If a sync job against the database
gets slower than its interval, runs pile up, and load grows exactly when the system is already slow. Use a loop that
**awaits the job, then sleeps**. (Node 24 showed 6.)

### Timer objects

```js
// file: timers/handles.mjs
// Timer objects: unref, refresh, and closing with using.
let fired = 0;
const idle = setTimeout(() => { fired++; console.log('idle timeout fired once'); }, 50);
const keepAlive = setInterval(() => idle.refresh(), 20);     // restart the countdown, like activity
setTimeout(() => clearInterval(keepAlive), 100);

{
  using t = setTimeout(() => console.log('never: disposed at the end of the block'), 10);
}
setTimeout(() => console.log('fired', fired, 'time(s), after activity stopped'), 200);
```

```text
$ node timers/handles.mjs
idle timeout fired once
fired 1 time(s), after activity stopped
```

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Method             │ Use                                           │
╞════════════════════╪═══════════════════════════════════════════════╡
│ unref()            │ Do not keep the process alive for this timer  │
├────────────────────┼───────────────────────────────────────────────┤
│ ref()              │ Undo unref                                    │
├────────────────────┼───────────────────────────────────────────────┤
│ refresh()          │ Restart the countdown: idle timeouts,         │
│                    │ debounce                                      │
├────────────────────┼───────────────────────────────────────────────┤
│ hasRef()           │ Check                                         │
├────────────────────┼───────────────────────────────────────────────┤
│ Symbol.dispose     │ Clear automatically at the end of a block     │
│ (using)            │                                               │
└────────────────────┴───────────────────────────────────────────────┘
```

A timer that refreshes on activity is how you implement "close the session after 15 minutes of inactivity" without a new
timer per request.

---

## 4.13 zlib

### Introduction

`zlib` compresses and decompresses data with gzip, deflate, Brotli and, newer, Zstandard (zstd).

### Why it matters

JSON compresses very well. Smaller responses load faster on slow networks, and cost less to transfer.

### Comparison: algorithms

```js
// file: zlib/compare.mjs
import zlib from 'node:zlib';
import { promisify } from 'node:util';
const products = JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({
  id: i, name: `Product ${i}`, price: (i * 37) % 10_000, category: ['books', 'games', 'music'][i % 3], inStock: i % 7 !== 0,
})));
const input = Buffer.from(products);
const algos = {
  'gzip   (level 6) ': [promisify(zlib.gzip), {}],
  'gzip   (level 1) ': [promisify(zlib.gzip), { level: 1 }],
  'brotli (quality 4)': [promisify(zlib.brotliCompress), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }],
  'brotli (default 11)': [promisify(zlib.brotliCompress), {}],
  'zstd   (default) ': [promisify(zlib.zstdCompress), {}],
};
console.log(`input ${(input.length / 1024).toFixed(0)} KB`);
for (const [name, [fn, opts]] of Object.entries(algos)) {
  await fn(input, opts);                                        // warm up
  const t = performance.now();
  const out = await fn(input, opts);
  console.log(name.padEnd(20), `${(out.length / 1024).toFixed(0).padStart(4)} KB  ${(input.length / out.length).toFixed(1).padStart(4)}x  ${(performance.now() - t).toFixed(1).padStart(6)} ms`);
}
```

```text
$ node zlib/compare.mjs
input 393 KB
gzip   (level 6)       45 KB   8.7x     6.8 ms
gzip   (level 1)       50 KB   7.9x     3.5 ms
brotli (quality 4)     34 KB  11.5x     7.3 ms
brotli (default 11)    20 KB  19.3x  1058.9 ms
zstd   (default)       30 KB  13.0x     3.1 ms
```

```text
┌───────────────┬──────────────────────┬─────────────────────────────┐
│ Algorithm     │ Browser support      │ Best for                    │
╞═══════════════╪══════════════════════╪═════════════════════════════╡
│ gzip          │ Universal            │ The safe default            │
├───────────────┼──────────────────────┼─────────────────────────────┤
│ Brotli, low   │ All modern browsers  │ Dynamic API responses       │
│ quality (4-5) │                      │                             │
├───────────────┼──────────────────────┼─────────────────────────────┤
│ Brotli,       │ All modern browsers  │ Static files, compressed    │
│ quality 11    │                      │ once at build time          │
├───────────────┼──────────────────────┼─────────────────────────────┤
│ zstd          │ Newer browsers;      │ Service-to-service, logs,   │
│               │ check yours          │ backups                     │
└───────────────┴──────────────────────┴─────────────────────────────┘
```

The trap is in the Brotli row: its **default** quality is 11, which took about 1 second for 393 KB. Using it for every API response
would block the thread pool. For dynamic responses, set quality to 4 or 5. Zstd was fast and small here, but its options
are still **experimental** in Node 26, and not every client sends it in `Accept-Encoding`.

### Real-world usage: compressing HTTP responses

```js
// file: zlib/http-compress.mjs
import http from 'node:http';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';

const body = JSON.stringify({ products: Array.from({ length: 3000 }, (_, i) => ({ id: i, name: `Item ${i}` })) });

function chooseEncoding(accept = '') {
  if (/\bbr\b/.test(accept)) return ['br', () => zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })];
  if (/\bgzip\b/.test(accept)) return ['gzip', () => zlib.createGzip()];
  return [null, null];
}
const server = http.createServer(async (req, res) => {
  const [encoding, create] = chooseEncoding(req.headers['accept-encoding']);
  res.setHeader('content-type', 'application/json');
  res.setHeader('vary', 'accept-encoding');                    // caches must keep one copy per encoding
  if (!encoding) return res.end(body);
  res.setHeader('content-encoding', encoding);
  await pipeline(Readable.from([body]), create(), res).catch(() => {});
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}`;
for (const accept of ['br, gzip', 'gzip', 'identity']) {
  const res = await new Promise((r) => http.get(url, { headers: { 'accept-encoding': accept } }, r));
  let size = 0; for await (const c of res) size += c.length;
  console.log(`accept ${accept.padEnd(8)} -> ${String(res.headers['content-encoding'] ?? 'none').padEnd(4)} ${size} bytes`);
}
const viaFetch = await fetch(url);
console.log('fetch decompresses automatically:', (await viaFetch.json()).products.length, 'products');
server.close();
```

```text
$ node zlib/http-compress.mjs
accept br, gzip -> br   3861 bytes
accept gzip     -> gzip 15405 bytes
accept identity -> none 90794 bytes
fetch decompresses automatically: 3000 products
```

- The client says what it accepts. The server chooses, and says what it used in `Content-Encoding`.
- `Vary: Accept-Encoding` tells caches to store one copy per encoding.
- In production, compression usually happens in the reverse proxy or CDN, or in the `compression` middleware for Express.
  Do not compress twice. Skip already-compressed content (images, video, zip) and very small responses.

### Security: decompression bombs

```js
// file: zlib/bomb.mjs
import { gzipSync, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
const bomb = gzipSync(Buffer.alloc(200 * 2 ** 20));            // 200 MB of zeros
console.log('compressed size:', Math.round(bomb.length / 1024), 'KB');

const gunzipAsync = promisify(gunzip);
try { await gunzipAsync(bomb, { maxOutputLength: 10 * 2 ** 20 }); }
catch (e) { console.log('with maxOutputLength:', e.code); }
const out = await gunzipAsync(bomb);
console.log('without a limit:', Math.round(out.length / 2 ** 20), 'MB in memory');
```

```text
$ node zlib/bomb.mjs
compressed size: 199 KB
with maxOutputLength: ERR_BUFFER_TOO_LARGE
without a limit: 200 MB in memory
```

A 199 KB upload became 200 MB in memory. Ten such requests would exceed most container limits. Whenever you decompress
something sent by a client (gzip request bodies, uploaded archives), set `maxOutputLength`, or, when streaming, count bytes
like the limit Transform in [chapter 3, exercise 3](03-NodeJS-Internals.md#practical-exercises).

Node 26 also has a ZIP archive API, marked "early development". Use a maintained package (`yauzl`, `archiver`) for ZIP files
for now, and check every entry name with `safeJoin` before extracting: archive entries named `../../x` are an old attack
called **Zip Slip**.

---

## 4.14 AsyncLocalStorage: request context

### Introduction

`AsyncLocalStorage` (from `node:async_hooks`) stores a value that follows one chain of asynchronous work: everything that
happens because of one request sees that request's value, even across `await`, timers and callbacks.

### Why it matters

Chapter 1 warned against storing per-request data in module variables, since all requests share them
([section 1.3](01-NodeJS-Fundamentals.md#13-nodejs-vs-browser-javascript)). Passing a request id through every function is
correct but tedious. AsyncLocalStorage gives each request its own context.

### How it works

```mermaid
sequenceDiagram
    participant A as Request A
    participant B as Request B
    participant S as AsyncLocalStorage
    participant D as findProduct (shared code)
    A->>S: run({ requestId: A })
    A->>D: await findProduct()
    B->>S: run({ requestId: B })
    B->>D: await findProduct()
    D->>S: getStore() inside B's chain
    S-->>D: { requestId: B }
    D->>S: getStore() inside A's chain
    S-->>D: { requestId: A }
```

`run(store, fn)` calls `fn`. Every promise, timer or callback created from inside `fn` remembers that store. Node tracks
this automatically through its async machinery.

```js
// file: als/request-context.mjs
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const context = new AsyncLocalStorage();

// Any function, however deep, can log with the current request id. No parameters needed.
const log = (msg) => console.log(`[${context.getStore()?.requestId ?? 'no-request'}] ${msg}`);

async function findProduct(id) {
  await sleep(Math.random() * 20);                  // database work, with other requests in between
  log(`loaded product ${id}`);
}

const server = http.createServer((req, res) => {
  const requestId = req.headers['x-request-id'] ?? randomUUID().slice(0, 8);
  context.run({ requestId }, async () => {
    log(`start ${req.url}`);
    await findProduct(req.url.slice(1));
    res.end('ok');
    log('done');
  });
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}`;
await Promise.all(['A', 'B', 'C'].map((id) => fetch(`${url}/${id}`, { headers: { 'x-request-id': `req-${id}` } })));
log('outside any request');
server.close();
```

```text
$ node als/request-context.mjs
[req-A] start /A
[req-B] start /B
[req-C] start /C
[req-A] loaded product A
[req-A] done
[req-C] loaded product C
[req-C] done
[req-B] loaded product B
[req-B] done
[no-request] outside any request
```

Three requests were interleaved by random delays, and every log line still has the right id. `findProduct` takes no id
parameter.

### Real-world usage

- **Logging:** pino and other loggers can add the request id from the store to every line (chapter 9).
- **Tracing:** OpenTelemetry uses the same mechanism to connect database spans to their request.
- **Transactions:** some ORMs keep the current transaction in a store.

### Best practices

- Keep the store small and use it for **cross-cutting** data: ids, the user for logging. Business inputs should stay as
  normal parameters, which are easier to read and test.
- Make the store an object you do not replace. `enterWith` changes the context for the rest of the current execution, and
  is easy to misuse; prefer `run`.
- If a library uses a custom callback queue (some older pools), the context can be lost. Test that your logs keep the id
  through your database driver.

---

## Best practices

1. **Prefer the promise APIs** (`fs/promises`, `timers/promises`, `stream/promises`). Use sync APIs only at startup and in
   scripts.
2. **Handle error codes, not existence checks.** Do the operation; handle `ENOENT`.
3. **Write important files atomically**: temporary file, `sync`, `rename`.
4. **Close what you open**, with `await using` or `finally`.
5. **Never use user input as a path.** If you must, resolve and check it, following links.
6. **Every outgoing request**: a timeout, a status check, a consumed body, a size limit.
7. **Do not disable TLS verification.** Add the CA instead.
8. **Do not await in EventEmitter listeners** without handling errors. Durable events belong in a queue.
9. **Choose crypto by goal**: random bytes for tokens, scrypt or argon2id for passwords, HMAC for webhooks, GCM for
   encryption, signatures for tokens others verify.
10. **Compare secrets with `timingSafeEqual`**, checking lengths first.
11. **Read container limits** with `process.constrainedMemory()`, not `os.totalmem()`.
12. **Loop and sleep** instead of `setInterval` for async jobs.
13. **Limit decompressed size** for any input from clients.
14. **Use AsyncLocalStorage for request ids**, not module variables.

---

## Common mistakes

```text
┌─────────────────────────┬────────────────────┬─────────────────────┐
│ Mistake                 │ Result             │ Fix                 │
╞═════════════════════════╪════════════════════╪═════════════════════╡
│ existsSync, then read   │ Race between check │ Read; handle ENOENT │
│                         │ and use            │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ writeFile for shared    │ Readers see half a │ Atomic write        │
│ files                   │ file               │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Forgetting to close     │ EMFILE: no files   │ await using         │
│ handles                 │ or sockets         │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ path.join(base,         │ Path traversal     │ safeJoin, generated │
│ userInput)              │                    │ names               │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ startsWith('..') check  │ Rejects names like │ Check a .. segment  │
│                         │ ..hidden           │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Assuming fetch throws   │ Errors treated as  │ Check res.ok        │
│ on 404                  │ data               │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ fetch without a timeout │ Requests hang      │ AbortSignal.timeout │
│                         │ forever            │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Not reading a response  │ Connection pool    │ Read or cancel it   │
│ body                    │ exhausted          │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ rejectUnauthorized:     │ No protection      │ Configure the CA    │
│ false                   │ against            │                     │
│                         │ interception       │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ async listener that     │ Unhandled          │ captureRejections   │
│ rejects                 │ rejection          │ or catch            │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Raising maxListeners to │ A real leak        │ Find who adds them  │
│ hide the warning        │ continues          │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Math.random for tokens  │ Predictable tokens │ randomBytes         │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ SHA-256 for passwords   │ Fast to crack      │ scrypt, argon2id    │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ === to compare          │ Timing attack      │ timingSafeEqual     │
│ signatures              │                    │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Verifying a             │ Valid webhooks     │ Raw body            │
│ re-serialized body      │ rejected           │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Reusing an IV with GCM  │ Encryption broken  │ Random IV per       │
│                         │                    │ message             │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ os.totalmem() in        │ Wrong pool sizes   │ constrainedMemory   │
│ containers              │                    │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ setInterval with async  │ Overlapping runs   │ Loop with sleep     │
│ jobs                    │                    │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Brotli default quality  │ 1 s of CPU per     │ Quality 4 to 5      │
│ per response            │ response           │                     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Unlimited decompression │ Memory exhaustion  │ maxOutputLength     │
├─────────────────────────┼────────────────────┼─────────────────────┤
│ Shebang not on line 1   │ Syntax error       │ Put it first        │
└─────────────────────────┴────────────────────┴─────────────────────┘
```

---

## Key takeaways

- Core modules need no installation and are patched with Node. Know them before adding a dependency.
- **fs:** errors have codes; atomic writes use `rename`; every open file is a descriptor that must be closed.
- **path:** `resolve` with user input can escape your folder. Check the result with `relative`, and follow links.
- **http:** `fetch` does not throw on HTTP errors and has no timeout. Consume every body.
- **events:** `emit` is synchronous; a throwing listener throws to the emitter; async listeners are not awaited.
- **stream:** implement `_read` or `_write`, and call the callback only when the work is done.
- **buffer:** magic numbers reveal real file types; byte order must match the format.
- **crypto:** random for tokens, slow salted hashes for passwords, HMAC for shared-secret signatures, GCM for encryption,
  Ed25519 for public verification.
- **os and process:** containers hide their limits from `os`. CLIs need stdout for data, stderr for messages and exit codes.
- **timers:** `setInterval` does not wait for async work.
- **zlib:** Brotli at quality 4 for responses; always limit decompression.
- **AsyncLocalStorage** gives each request its own context through `await`.

---

## Practical exercises

**1. Safe download route.** Write a handler for `GET /files/:name` that streams a file from `UPLOADS_DIR`, returns 404 if it
does not exist and 400 for an invalid name. Which errors must it handle?

<details>
<summary>Solution</summary>

```js
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { safeRealPath } from './path/safe-join.mjs';

async function download(req, res, name) {
  let file;
  try {
    file = await safeRealPath(UPLOADS_DIR, name);
  } catch (err) {
    res.writeHead(err.code === 'ENOENT' ? 404 : 400).end();
    return;
  }
  res.setHeader('content-type', 'application/octet-stream');
  res.setHeader('content-disposition', 'attachment');
  await pipeline(createReadStream(file), res).catch(() => {});
}
```

`realpath` fails with `ENOENT` for a missing file, and `safeJoin` throws for an escaping path. Errors after streaming
started can only end the connection. `content-disposition: attachment` stops browsers from rendering an uploaded HTML file
as a page of your site.

</details>

**2. Webhook route.** A provider sends header `x-signature: t=1733130000,v1=<hex>`, where the HMAC-SHA256 covers
`` `${t}.${rawBody}` ``. Write `verifyWebhook(rawBody, header, secret, now)` that rejects signatures older than 5 minutes.

<details>
<summary>Solution</summary>

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyWebhook(rawBody, header, secret, now = Date.now()) {
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=')));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || Math.abs(now / 1000 - t) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  const given = Buffer.from(parts.v1 ?? '', 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
```

Including the timestamp in the signed data stops attackers from changing it. Write tests for: valid, wrong secret, changed body,
old timestamp, missing `v1`, and non-hex `v1`.

</details>

**3. Domain events.** Checkout publishes `order.placed`. The email subscriber fails for 1% of orders. Which of these belong
in `createEventBus`, and which need a queue: (a) update a cache of best-sellers (b) send the receipt (c) increment a metric
(d) reserve stock?

<details>
<summary>Solution</summary>

(a) and (c): the bus is fine; losing one update is acceptable. (b) needs a queue with retries: a lost receipt is a bug. (d)
belongs **in the checkout transaction** itself, not in an event: it must succeed or fail together with the order.

</details>

**4. Measure your own data.** Change `zlib/compare.mjs` to read one of your real API responses (save it from the browser's
network tab). Which Brotli quality gives the best size for under 5 ms?

**5. Context in a timer.** Inside `context.run`, schedule `setTimeout(() => log('later'), 50)`, and start another request in
between. Predict which id is logged, then try it. Then find out what `AsyncLocalStorage.bind(fn)` is for.

<details>
<summary>Solution</summary>

The timer logs the id of the request that **created** it: the context is captured when the timer is scheduled.
`bind(fn)` captures the current context into a function, for code that will call it later from somewhere else, for example a
custom queue.

</details>

**6. Exit codes.** Extend `process/cli.mjs` so that it exits with code 1 and a message on stderr when stdin contains a line
that does not match `YYYY-MM-DD,number`. Check it with `echo "bad" | node process/cli.mjs report -m 2026-11; echo $?`.

---

## Related files

- Previous: [03-NodeJS-Internals.md](03-NodeJS-Internals.md)
- [00-README.md](00-README.md): roadmap
- [examples/04-core-modules/](examples/04-core-modules/): all code; `sh run-all.sh` runs it (as a normal user)
- Next: [05-Express-and-API-Development.md](05-Express-and-API-Development.md): routing, middleware, validation, uploads, pagination

## Sources

- [Node.js 26 API documentation](https://nodejs.org/docs/latest-v26.x/api/): fs, path, http, https, events, stream, buffer,
  crypto, os, process, util, timers, zlib, async_hooks
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP Path Traversal](https://owasp.org/www-community/attacks/Path_Traversal)
- [MDN: Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API)
- [MDN: Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API)
- [Undici documentation](https://undici.nodejs.org/)
