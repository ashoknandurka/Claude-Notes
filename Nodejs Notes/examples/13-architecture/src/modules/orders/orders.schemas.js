// file: src/modules/orders/orders.schemas.js
// Input validation for the placeOrder use case. It runs in the command pipeline, so HTTP, the CLI and queue
// workers all get the same checks.
import { z } from 'zod';
import { MAX_QUANTITY } from './order.js';
import { shippingStrategies } from './shipping.js';

export const placeOrderSchema = z.object({
  customerId: z.string().min(1),
  lines: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.number().int().min(1).max(MAX_QUANTITY),
  })).min(1).max(50),
  shippingMethod: z.enum(Object.keys(shippingStrategies)),
  paymentToken: z.string().min(1),
});
