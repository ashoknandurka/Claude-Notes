// file: nonblocking/readiness.mjs
import net from 'node:net';
const log = [];
const server = net.createServer((socket) => {
  socket.on('data', (d) => log.push(`${socket.name ??= 'client ' + d[0]} sent ${d.length} byte(s)`));
});
await new Promise((r) => server.listen(0, r));
const clients = await Promise.all([1, 2, 3].map((id) => new Promise((resolve) => {
  const c = net.connect(server.address().port, () => resolve({ id, c }));
})));
for (const [i, ms] of [[2, 30], [0, 60], [1, 90], [0, 120]]) {
  setTimeout(() => clients[i].c.write(Buffer.from([clients[i].id])), ms);
}
setTimeout(() => { console.log(log.join('\n')); clients.forEach(({ c }) => c.destroy()); server.close(); }, 200);
