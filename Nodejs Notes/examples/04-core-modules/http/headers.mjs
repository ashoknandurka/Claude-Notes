// file: http/headers.mjs
import http from 'node:http';
const server = http.createServer((req, res) => {
  console.log('header names arrive in lower case:', Object.keys(req.headers).filter((h) => h.startsWith('x-')));
  console.log('rawHeaders keep the original     :', req.rawHeaders.filter((h) => h.startsWith('X-')));
  res.setHeader('Set-Cookie', ['session=abc; HttpOnly; Secure; SameSite=Lax', 'theme=dark']);
  res.statusCode = 200;
  res.end('ok');
  try { res.setHeader('x-late', '1'); } catch (e) { console.log('after the response started:', e.code); }
});
await new Promise((r) => server.listen(0, r));
const res = await fetch(`http://localhost:${server.address().port}`, { headers: { 'X-Request-Id': 'r-1' } });
console.log('cookies the client got:', res.headers.getSetCookie());
try { await fetch(`http://localhost:${server.address().port}`, { headers: { 'x-bad': 'a\r\nInjected: 1' } }); }
catch (e) { console.log('header injection blocked:', e.cause?.code ?? e.name); }
server.close();
