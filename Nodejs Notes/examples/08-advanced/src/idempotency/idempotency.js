// file: src/idempotency/idempotency.js
import { createHash } from 'node:crypto';

// Express middleware: the same Idempotency-Key gives the same result, and the handler runs at most once.
//   first request      -> reserve the key (SET NX), run the handler, store the response
//   repeat, finished   -> replay the stored response
//   repeat, running    -> 409: still in progress, retry later
//   same key, new body -> 422: keys must not be reused for different requests
export function idempotency(redis, { ttlSec = 24 * 3600, lockSec = 60, prefix = 'idem:' } = {}) {
  return async (req, res, next) => {
    const key = req.get('idempotency-key');
    if (!key) return res.status(400).json({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED' } });
    if (!/^[\w-]{8,128}$/.test(key)) return res.status(400).json({ error: { code: 'INVALID_IDEMPOTENCY_KEY' } });

    // Scope the key to the caller and the route, so two users cannot collide, and keys cannot be replayed elsewhere.
    const redisKey = `${prefix}${req.user?.id ?? 'anon'}:${req.method}:${req.baseUrl}${req.path}:${key}`;
    const fingerprint = createHash('sha256').update(JSON.stringify(req.body ?? null)).digest('hex');

    const reserved = await redis.set(redisKey, JSON.stringify({ state: 'running', fingerprint }), 'EX', lockSec, 'NX');
    if (reserved !== 'OK') {
      const saved = JSON.parse(await redis.get(redisKey) ?? 'null');
      if (!saved) return res.status(409).json({ error: { code: 'RETRY' } });
      if (saved.fingerprint !== fingerprint) return res.status(422).json({ error: { code: 'IDEMPOTENCY_KEY_REUSED' } });
      if (saved.state === 'running') return res.status(409).set('retry-after', '1').json({ error: { code: 'REQUEST_IN_PROGRESS' } });
      return res.status(saved.status).set('idempotent-replayed', 'true').json(saved.body);
    }

    // Store the response when the handler (or the error handler) sends JSON.
    let stored = false;
    const json = res.json.bind(res);
    res.json = (body) => {
      stored = true;
      const save = res.statusCode < 500
        ? redis.set(redisKey, JSON.stringify({ state: 'done', fingerprint, status: res.statusCode, body }), 'EX', ttlSec)
        : redis.del(redisKey);                                 // server errors may be retried with the same key
      save.catch(() => {}).finally(() => json(body));
      return res;
    };
    // If the response ended some other way (connection lost), free the key for a retry.
    res.on('close', () => { if (!stored) redis.del(redisKey).catch(() => {}); });
    next();
  };
}
