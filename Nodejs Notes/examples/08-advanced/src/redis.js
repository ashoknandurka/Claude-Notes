// file: src/redis.js
import { Redis } from 'ioredis';

// One client per process for commands. Subscribers and BullMQ workers need their own connections.
export function createRedis(url = process.env.REDIS_URL, options = {}) {
  const redis = new Redis(url, {
    maxRetriesPerRequest: 2,          // fail a command after 2 reconnect attempts instead of queueing it forever
    connectTimeout: 2_000,
    enableOfflineQueue: true,
    ...options,
  });
  redis.on('error', (err) => {        // without a listener, connection errors crash the process
    if (!redis.loggedError) console.warn('redis:', err.code ?? err.message);
    redis.loggedError = true;
  });
  redis.on('ready', () => { redis.loggedError = false; });
  return redis;
}
