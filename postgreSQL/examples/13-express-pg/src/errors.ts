// Translate database errors into HTTP responses in one place.
import pg from 'pg';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

// Named constraints (chapter 5) give precise, user-friendly messages.
const CONSTRAINTS: Record<string, { status: number; message: string; field?: string }> = {
  products_sku_key:            { status: 409, message: 'A product with this SKU already exists.', field: 'sku' },
  products_price_non_negative: { status: 422, message: 'Price cannot be negative.', field: 'price' },
  products_stock_non_negative: { status: 409, message: 'Not enough stock.', field: 'stock' },
  customers_email_key:         { status: 409, message: 'This email is already registered.', field: 'email' },
  orders_customer_fkey:        { status: 422, message: 'Customer does not exist.', field: 'customerId' },
};

export function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;

  // Errors thrown by express.json(): malformed JSON (400), body too large (413).
  // They carry an HTTP status and expose = true (they come from the http-errors package).
  if (isClientHttpError(err)) {
    return new HttpError(err.status, err.type === 'entity.parse.failed' ? 'Malformed JSON body.' : err.message);
  }

  if (err instanceof ZodError) {
    return new HttpError(400, 'Invalid request.', err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }

  if (err instanceof pg.DatabaseError) {
    const known = err.constraint ? CONSTRAINTS[err.constraint] : undefined;
    if (known) return new HttpError(known.status, known.message, known.field ? { field: known.field } : undefined);

    switch (err.code) {
      case '23505': return new HttpError(409, 'Duplicate value.');
      case '23503': return new HttpError(409, 'Related record missing or still in use.');
      case '23514': return new HttpError(422, 'Invalid value.');
      case '23502': return new HttpError(422, `Missing required field: ${err.column}`);
      case '22P02': return new HttpError(400, 'Invalid input syntax.');
      case '57014': return new HttpError(503, 'The database took too long to respond.');
    }
  }

  // Pool exhausted (connectionTimeoutMillis) and anything unexpected
  if (err instanceof Error && err.message.includes('timeout exceeded when trying to connect')) {
    return new HttpError(503, 'Service temporarily overloaded.');
  }
  return new HttpError(500, 'Internal server error.');
}

function isClientHttpError(err: unknown): err is Error & { status: number; type?: string } {
  const e = err as { status?: unknown; expose?: unknown };
  return err instanceof Error && typeof e.status === 'number' && e.status >= 400 && e.status < 500 && e.expose === true;
}
