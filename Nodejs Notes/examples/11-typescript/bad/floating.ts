// file: bad/floating.ts
// Bugs that only type-aware linting finds: tsc accepts all of this.
declare function sendReceipt(orderId: string): Promise<void>;
declare const orders: string[];

export function afterCheckout(orderId: string): void {
  sendReceipt(orderId);                                   // not awaited, errors are lost: an unhandled rejection
}

export async function notifyAll(): Promise<void> {
  orders.forEach(async (id) => { await sendReceipt(id); });   // forEach ignores the promises (2.7)
  if (sendReceipt('x')) console.log('sent');              // a promise is always truthy
}
