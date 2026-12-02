// file: src/pricing/cart.js
// Pure functions: the easiest code to test. Money is integer cents throughout.

export class PricingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PricingError';
    this.code = code;
  }
}

export function subtotal(items) {
  if (!Array.isArray(items) || items.length === 0) throw new PricingError('EMPTY_CART', 'The cart is empty');
  return items.reduce((sum, { priceInCents, quantity }) => {
    if (!Number.isInteger(priceInCents) || priceInCents < 0) throw new PricingError('INVALID_PRICE', 'Invalid price');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
      throw new PricingError('INVALID_QUANTITY', 'Quantity must be 1 to 99');
    return sum + priceInCents * quantity;
  }, 0);
}

// A coupon: { code, type: 'percent' | 'fixed', value, minSubtotal?, expiresAt? }
export function discountFor(coupon, amount, now) {
  if (!coupon) return 0;
  if (coupon.expiresAt && now >= new Date(coupon.expiresAt))
    throw new PricingError('COUPON_EXPIRED', `Coupon ${coupon.code} has expired`);
  if (coupon.minSubtotal && amount < coupon.minSubtotal) return 0;
  const raw = coupon.type === 'percent' ? Math.round((amount * coupon.value) / 100) : coupon.value;
  return Math.min(raw, amount); // a discount never makes the total negative
}

// Tax is charged on the discounted amount, rounded half up to the cent.
export function calculateTotals(items, { coupon, taxRatePercent = 18, now = new Date() } = {}) {
  const sub = subtotal(items);
  const discount = discountFor(coupon, sub, now);
  const taxable = sub - discount;
  const tax = Math.round((taxable * taxRatePercent) / 100);
  return { subtotal: sub, discount, tax, total: taxable + tax };
}
