// file: await/stream-loop.mjs
async function* pages() {                      // an async generator: one page at a time
  for (let page = 1; page <= 3; page++) {
    await new Promise((r) => setTimeout(r, 5));
    yield [page * 10, page * 10 + 1];
  }
}
for await (const rows of pages()) {
  console.log('page', rows);
  if (rows[0] === 20) break;                   // later pages are never fetched
}
