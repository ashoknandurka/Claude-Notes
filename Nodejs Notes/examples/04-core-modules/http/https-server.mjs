// file: http/https-server.mjs
// Needs a certificate: run   sh http/make-dev-cert.sh   first (requires openssl).
import https from 'node:https';
import { readFile } from 'node:fs/promises';
const dir = process.env.CERT_DIR ?? '/tmp/dev-cert';
const [key, cert] = await Promise.all([readFile(`${dir}/key.pem`), readFile(`${dir}/cert.pem`)]);

const server = https.createServer({ key, cert, minVersion: 'TLSv1.2' }, (req, res) => {
  res.end(`hello over ${req.socket.getProtocol()}`);
});
await new Promise((r) => server.listen(0, r));
const url = `https://localhost:${server.address().port}`;

await fetch(url).catch((e) => console.log('untrusted certificate:', e.cause?.code));

const agent = new https.Agent({ ca: cert });                    // trust this one certificate
https.get(url, { agent }, (res) => {
  res.on('data', (d) => console.log('trusted via ca option:', d.toString()));
  res.on('end', () => server.close());
});
