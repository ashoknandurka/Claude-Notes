import pg from 'pg';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) { super(message); }
}
const CONSTRAINTS: Record<string, [number, string]> = {
  inventory_reserved_ok: [409, 'Not enough stock.'],
  inventory_on_hand_ok: [409, 'Not enough stock.'],
  coupons_not_overused: [409, 'Coupon is used up.'],
  coupon_once_per_customer: [409, 'You already used this coupon.'],
  orders_status_transition: [409, 'The order cannot change to that status.'],
  cart_items_customer_id_fkey: [401, 'Unknown customer.'],
  cart_items_variant_id_fkey: [404, 'Product not found.'],
};
export function toHttpError(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  if (e instanceof ZodError) return new HttpError(400, 'Invalid request.', e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  if (e instanceof pg.DatabaseError) {
    const k = e.constraint ? CONSTRAINTS[e.constraint] : undefined;
    if (k) return new HttpError(k[0], k[1]);
    if (e.code === '22021' || e.code === '22P05') return new HttpError(400, 'Invalid characters in the request.');
    if (e.code === '57014') return new HttpError(503, 'The database took too long to respond.');
  }
  const h = e as { status?: number; expose?: boolean; message?: string };
  if (h?.expose && h.status && h.status >= 400 && h.status < 500) return new HttpError(h.status, 'Invalid request body.');
  return new HttpError(500, 'Internal server error.');
}
