// file: src/modules/notifications/index.js
// Reacts to events from other modules. The orders module does not know this module exists.
const dollars = (cents) => (cents / 100).toFixed(2);

export function registerNotifications({ events, mailer }) {
  const unsubscribe = [
    events.subscribe('order.placed', (e) => mailer.send(e.customerId, `Order ${e.orderId} confirmed, total ${dollars(e.totalCents)} USD`)),
    events.subscribe('order.payment_failed', (e) => mailer.send(e.customerId, `Payment for order ${e.orderId} failed`)),
  ];
  return () => unsubscribe.forEach((off) => off());
}
