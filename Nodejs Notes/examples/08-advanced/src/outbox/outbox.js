// file: src/outbox/outbox.js
// Transactional outbox: the event is written in the SAME transaction as the data change.
// A separate relay publishes it later. Nothing is lost if the process dies at any point.
export async function placeOrder(pool, { email, total }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [order] } = await client.query('INSERT INTO shop_orders (email, total) VALUES ($1, $2) RETURNING id, email', [email, total]);
    await client.query('INSERT INTO outbox (topic, payload) VALUES ($1, $2)', ['order.placed', { orderId: Number(order.id), email }]);
    await client.query('COMMIT');
    return { id: Number(order.id), email };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Moves unpublished events to the queue. Several relays can run: SKIP LOCKED gives each different rows.
// If the relay crashes after publishing but before marking, the event is published again on the next run,
// so publishing must be idempotent: here, the outbox id is the job id.
export async function relayOutbox(pool, publish, { batchSize = 100, crashAfterPublish = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT id, topic, payload FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED`, [batchSize]);
    for (const row of rows) await publish({ id: `outbox-${row.id}`, topic: row.topic, payload: row.payload });
    if (crashAfterPublish) throw new Error('simulated crash before marking as published');
    if (rows.length) await client.query('UPDATE outbox SET published_at = now() WHERE id = ANY($1)', [rows.map((r) => r.id)]);
    await client.query('COMMIT');
    return rows.length;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
