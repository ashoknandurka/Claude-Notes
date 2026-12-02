// file: requests/keepalive.mjs
import http from 'node:http';
let connections = 0;
const server = http.createServer((_req, res) => res.end('ok'));
server.on('connection', () => connections++);
await new Promise((r) => server.listen(0, r));
const get = (agent) => new Promise((resolve, reject) => {
  http.get({ port: server.address().port, agent }, (res) => res.resume().on('end', resolve)).on('error', reject);
});
for (const [label, agent] of [['keepAlive: false', new http.Agent({ keepAlive: false })],
  ['keepAlive: true ', new http.Agent({ keepAlive: true })]]) {
  connections = 0;
  for (let i = 0; i < 20; i++) { await get(agent); await new Promise((r) => setImmediate(r)); }
  console.log(label, '20 requests used', connections, 'connections');
  agent.destroy();
}
server.close();
console.log({ requestTimeout: server.requestTimeout, headersTimeout: server.headersTimeout,
  keepAliveTimeout: server.keepAliveTimeout, maxRequestsPerSocket: server.maxRequestsPerSocket });
