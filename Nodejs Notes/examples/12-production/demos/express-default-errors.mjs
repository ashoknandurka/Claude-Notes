// file: demos/express-default-errors.mjs
// Express's built-in error handler, with no custom handler installed. Does NODE_ENV change what a client sees?
import express from 'express';

const app = express();
app.get('/boom', () => { throw new Error('connect ECONNREFUSED 10.0.3.7:5432'); });
const server = app.listen(0);
await new Promise((r) => server.once('listening', r));
const res = await fetch(`http://127.0.0.1:${server.address().port}/boom`);
const body = await res.text();
console.log(`NODE_ENV=${process.env.NODE_ENV ?? '(unset)'}  status=${res.status}  bytes=${body.length}`);
console.log('  ' + body.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150));
server.close();
