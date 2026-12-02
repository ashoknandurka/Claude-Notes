// file: demos/sessions.mjs
// Session-based authentication with express-session. The server keeps the state; the cookie holds only an id.
import express from 'express';
import session from 'express-session';

const app = express();
app.use(express.json());
app.use(session({
  name: 'sid',                              // not the default "connect.sid", which names the library
  secret: 'replace-with-32-random-bytes-from-a-secret-store',
  resave: false,
  saveUninitialized: false,                 // no session (and no cookie) until something is stored
  cookie: { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 30 * 60_000 },   // secure: true in production
  // store: new RedisStore(...)  -- the default MemoryStore leaks and is per process
}));

app.post('/login', (req, res, next) => {
  if (req.body.password !== 'right password') return res.status(401).end();
  // New session id at login: an id planted before login (session fixation) becomes useless.
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.userId = 7;
    res.json({ ok: true });
  });
});
app.get('/me', (req, res) => (req.session.userId ? res.json({ userId: req.session.userId }) : res.status(401).end()));
app.post('/logout', (req, res, next) => req.session.destroy((err) => (err ? next(err) : res.clearCookie('sid').status(204).end())));

const server = app.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  const sid = (res) => res.headers.getSetCookie().find((c) => c.startsWith('sid='))?.split(';')[0];

  console.log('anonymous GET sets a cookie?', sid(await fetch(`${base}/me`)) !== undefined);
  const before = await fetch(`${base}/me`);                        // pretend an attacker planted a session id
  const login = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"right password"}' });
  const cookie = sid(login);
  console.log('Set-Cookie:', login.headers.getSetCookie()[0].replace(/sid=[^;]+/, 'sid=<signed id>'));
  console.log('me with cookie:', await (await fetch(`${base}/me`, { headers: { cookie } })).text());
  await fetch(`${base}/logout`, { method: 'POST', headers: { cookie } });
  console.log('me after logout:', (await fetch(`${base}/me`, { headers: { cookie } })).status);
  console.log('cookie value is signed, not data:', decodeURIComponent(cookie).startsWith('sid=s:'), sid(before) === undefined);
  server.close();
});
