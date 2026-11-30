import { pool } from './db.js';

export interface Message { id: number; topic: string; payload: any; attempts: number }

/** Claim messages with a lease, deliver OUTSIDE any transaction, then mark them. At-least-once delivery:
 *  a crash after deliver() means a second delivery, so receivers deduplicate on message id. */
export async function processOutbox(deliver: (m: Message) => Promise<void>, limit = 20, leaseSeconds = 30): Promise<number> {
  const { rows } = await pool.query<Message>(
    `UPDATE outbox SET locked_until = now() + make_interval(secs => $2), attempts = attempts + 1
     WHERE id IN (SELECT id FROM outbox WHERE processed_at IS NULL AND locked_until < now()
                  ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING id, topic, payload, attempts`, [limit, leaseSeconds]);
  let done = 0;
  for (const m of rows) {
    try {
      await deliver(m);
      await pool.query('UPDATE outbox SET processed_at = now() WHERE id = $1 AND attempts = $2', [m.id, m.attempts]);
      done++;
    } catch (e) { console.error(`[outbox] message ${m.id} failed, retried after the lease`, (e as Error).message); }
  }
  return done;
}
