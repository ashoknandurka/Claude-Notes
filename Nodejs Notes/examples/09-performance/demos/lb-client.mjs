// file: demos/lb-client.mjs
// Sends requests through the load balancer for a few seconds; counts which instance answered, and failures.
const url = process.argv[2] ?? 'http://localhost:8080/products/1';
const seconds = Number(process.argv[3] ?? 6);
const byInstance = {}, failures = {};
const end = performance.now() + seconds * 1000;
await Promise.all(Array.from({ length: 10 }, async () => {
  while (performance.now() < end) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      await res.arrayBuffer();
      if (res.ok) { const who = res.headers.get('x-instance'); byInstance[who] = (byInstance[who] ?? 0) + 1; }
      else failures[res.status] = (failures[res.status] ?? 0) + 1;
    } catch (e) { failures[e.name] = (failures[e.name] ?? 0) + 1; }
  }
}));
console.log('answered by:', JSON.stringify(byInstance), '| failures:', JSON.stringify(failures));
