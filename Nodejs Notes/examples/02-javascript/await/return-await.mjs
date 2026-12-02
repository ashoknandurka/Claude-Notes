// file: await/return-await.mjs
const fail = async () => { throw new Error('db down'); };
async function without() { try { return fail(); } catch { return 'handled'; } }
async function withAwait() { try { return await fail(); } catch { return 'handled'; } }
await without().then(console.log, (e) => console.log('without await: escaped,', e.message));
await withAwait().then((v) => console.log('with await   :', v));
