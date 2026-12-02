// file: demos/events-in-transaction.mjs
// Publishing an event inside a transaction that later rolls back: the customer gets an email for an order that
// does not exist. The second line of the order is out of stock, so the transaction fails after the publish.
import { createContainer } from '../src/composition-root.js';
import { seed } from '../src/seed.js';

const lines = [{ productId: 'kb-1', quantity: 1 }, { productId: 'dock-1', quantity: 6 }];   // only 5 docks in stock

// 1. The naive version: publish as soon as the order row is written.
{
  const sent = [];
  const c = createContainer({ storage: 'sqlite', payments: { provider: 'fake' } },
    { log: () => {}, mailer: { send: async (to, text) => sent.push(text) } });
  await seed(c.catalog);
  try {
    await c.db.transaction(async () => {
      c.db.db.prepare("INSERT INTO orders VALUES ('o-1', 'alice', 'pending_payment', '{}')").run();
      c.events.publish('order.placed', { orderId: 'o-1', customerId: 'alice', totalCents: 8999 });
      await c.catalog.reserve(lines);                 // throws out_of_stock: everything above is rolled back
    });
  } catch (err) { console.log(`naive:  transaction failed (${err.code})`); }
  await new Promise((r) => setImmediate(r));
  const rows = c.db.db.prepare('SELECT count(*) AS n FROM orders').get().n;
  console.log(`        orders in database: ${rows} | emails sent: ${sent.length} -> "${sent[0]}"`);
}

// 2. The service: publishes only after the commit.
{
  const sent = [];
  const c = createContainer({ storage: 'sqlite', payments: { provider: 'fake' } },
    { log: () => {}, mailer: { send: async (to, text) => sent.push(text) } });
  await seed(c.catalog);
  try {
    await c.placeOrder({ customerId: 'alice', lines, shippingMethod: 'standard', paymentToken: 'tok_visa' });
  } catch (err) { console.log(`service: placeOrder failed (${err.code})`); }
  await new Promise((r) => setImmediate(r));
  const rows = c.db.db.prepare('SELECT count(*) AS n FROM orders').get().n;
  const stock = (await c.catalog.getProducts(['kb-1'])).get('kb-1').stock;
  console.log(`        orders in database: ${rows} | emails sent: ${sent.length} | keyboard stock still ${stock}`);
}
