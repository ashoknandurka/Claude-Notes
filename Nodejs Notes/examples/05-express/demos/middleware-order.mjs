// file: demos/middleware-order.mjs
import express from 'express';
const app = express();
const step = (name) => (req, res, next) => { console.log('->', name); next(); };

app.use(step('1 app.use: every request'));
app.use('/api', step('2 app.use("/api"): paths starting with /api'));
app.get('/api/items', step('3 route middleware'), (req, res) => { console.log('-> 4 handler'); res.json({ ok: true }); });
app.get('/api/items', step('never: the response was already sent'));
app.get('/api/fail', async () => { throw new Error('boom'); });
app.use(step('5 runs only if nothing answered'));
app.use((req, res) => res.status(404).json({ error: 'not found' }));
app.use((err, req, res, next) => { console.log('-> error handler:', err.message); res.status(500).json({ error: 'internal' }); });

const server = app.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  for (const url of ['/api/items', '/other', '/api/fail']) {
    console.log(`GET ${url}`);
    console.log('  status', (await fetch(base + url)).status);
  }
  server.close();
});
