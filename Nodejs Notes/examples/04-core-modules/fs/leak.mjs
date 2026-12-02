// file: fs/leak.mjs
import { open } from 'node:fs/promises';
// Opening without closing: file descriptors run out.
const handles = [];
try {
  for (let i = 0; i < 100_000; i++) handles.push(await open(import.meta.filename));
} catch (e) {
  console.log(e.code, 'after', handles.length, 'open files');
}
await Promise.all(handles.map((h) => h.close()));
