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
