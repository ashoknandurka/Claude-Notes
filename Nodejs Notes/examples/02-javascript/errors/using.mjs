// file: errors/using.mjs
function acquire(name) {
  console.log('acquire', name);
  return { name, async [Symbol.asyncDispose]() { console.log('release', name); } };
}
async function transfer() {
  await using conn = acquire('connection');
  await using lock = acquire('lock');
  throw new Error('insufficient funds');
}
await transfer().catch((e) => console.log('caught', e.message));
