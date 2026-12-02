// file: demos/heap-diff.mjs
// Compares two heap snapshots: which kinds of objects grew, and by how much.
import { readFile } from 'node:fs/promises';

async function countByName(file) {
  const snap = JSON.parse(await readFile(file, 'utf8'));
  const fields = snap.snapshot.meta.node_fields, types = snap.snapshot.meta.node_types[0];
  const step = fields.length, iType = fields.indexOf('type'), iName = fields.indexOf('name'), iSize = fields.indexOf('self_size');
  const counts = new Map();
  for (let i = 0; i < snap.nodes.length; i += step) {
    const type = types[snap.nodes[i + iType]];
    if (type !== 'object' && type !== 'string' && type !== 'array') continue;
    const name = type === 'string' ? '(string)' : type === 'array' ? '(array)' : snap.strings[snap.nodes[i + iName]];
    const c = counts.get(name) ?? { count: 0, bytes: 0 };
    c.count++; c.bytes += snap.nodes[i + iSize];
    counts.set(name, c);
  }
  return counts;
}

export async function diff(before, after, n = 6) {
  const [a, b] = await Promise.all([countByName(before), countByName(after)]);
  return [...b].map(([name, v]) => ({ name, count: v.count - (a.get(name)?.count ?? 0), kb: Math.round((v.bytes - (a.get(name)?.bytes ?? 0)) / 1024) }))
    .sort((x, y) => y.kb - x.kb).slice(0, n);
}
if (import.meta.main) console.table(await diff(process.argv[2], process.argv[3]));
