// file: memory/weakmap.mjs      run: node --expose-gc memory/weakmap.mjs
const mb = () => { globalThis.gc(); return Math.round(process.memoryUsage().heapUsed / 2 ** 20); };
for (const Type of [Map, WeakMap]) {
  const meta = new Type();
  for (let i = 0; i < 300_000; i++) meta.set({ id: i }, { seenAt: i });
  await new Promise((r) => setImmediate(r));
  console.log(Type.name.padEnd(8), mb(), 'MB', meta.has({}));
}
