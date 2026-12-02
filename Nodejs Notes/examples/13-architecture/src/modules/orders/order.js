// file: src/modules/orders/order.js
// The domain model: pure business rules. No database, no HTTP, no clock, no randomness: everything comes in as arguments.
import { DomainError } from '../../shared/errors.js';

export const MAX_QUANTITY = 20;

export function priceOrder({ lines, products, shippingMethod, strategies }) {
  const strategy = strategies[shippingMethod];
  if (!strategy) throw new DomainError('unknown_shipping_method', `Unknown shipping method: ${shippingMethod}`);
  if (lines.length === 0) throw new DomainError('empty_order', 'An order needs at least one line');

  const priced = lines.map(({ productId, quantity }) => {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      throw new DomainError('invalid_quantity', `Quantity must be 1 to ${MAX_QUANTITY}`, { productId });
    }
    const p = products.get(productId);
    return { productId, name: p.name, quantity, unitPriceCents: p.priceCents, weightGrams: p.weightGrams * quantity };
  });
  const subtotalCents = priced.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
  const weightGrams = priced.reduce((sum, l) => sum + l.weightGrams, 0);
  const shippingCents = strategy.cost({ subtotalCents, weightGrams });
  return {
    lines: priced.map(({ weightGrams: _w, ...line }) => line),
    shippingMethod,
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
  };
}

// Which status changes are allowed. Everything else is a bug or an attack.
const transitions = { pending_payment: ['paid', 'payment_failed'], paid: [], payment_failed: [] };

export function changeStatus(order, to) {
  if (!transitions[order.status].includes(to)) {
    throw new DomainError('invalid_transition', `Cannot change an order from ${order.status} to ${to}`);
  }
  return { ...order, status: to };
}
