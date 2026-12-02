// file: hello-server.mjs
import http from 'node:http';

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ method: req.method, url: req.url, pid: process.pid }));
});

server.listen(3000, () => {
  console.log('listening on http://localhost:3000');
});
