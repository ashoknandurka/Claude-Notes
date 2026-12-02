// file: scripts/place-order.js
// The same use case from a command line instead of HTTP: no controller, same service, same validation, same events.
// Usage: node scripts/place-order.js <customerId> <productId>:<quantity>... --shipping express [--token tok_visa]
import { parseArgs } from 'node:util';
import { createContainer } from '../src/composition-root.js';
import { seed } from '../src/seed.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { shipping: { type: 'string', default: 'standard' }, token: { type: 'string', default: 'tok_visa' } },
});
const [customerId, ...items] = positionals;
const lines = items.map((item) => { const [productId, q] = item.split(':'); return { productId, quantity: Number(q ?? 1) }; });

const container = createContainer({ storage: 'sqlite', sqlitePath: ':memory:', payments: { provider: 'fake' } });
await seed(container.catalog);
try {
  const order = await container.placeOrder({ customerId, lines, shippingMethod: values.shipping, paymentToken: values.token });
  console.log(`${order.status}: ${order.id.slice(0, 8)}  subtotal ${order.subtotalCents}  shipping ${order.shippingCents}  total ${order.totalCents}`);
} catch (err) {
  console.log(`failed: ${err.code ?? err.name}`);
  process.exitCode = 1;
}
await new Promise((r) => setImmediate(r));          // let event subscribers finish before exiting
