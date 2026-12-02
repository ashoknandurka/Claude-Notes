// file: src/modules/orders/shipping.js
// The strategy pattern: one interface (cost), interchangeable implementations chosen at run time by name.
// A new method is a new entry here; the code that prices an order does not change.
export const shippingStrategies = {
  standard: { label: 'Standard (3-5 days)', cost: ({ subtotalCents }) => (subtotalCents >= 5_000 ? 0 : 499) },
  express: { label: 'Express (next day)', cost: ({ weightGrams }) => 999 + 200 * Math.ceil(weightGrams / 1_000) },
  pickup: { label: 'Store pickup', cost: () => 0 },
};
