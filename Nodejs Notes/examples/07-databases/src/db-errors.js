// file: src/db-errors.js
// Turns database errors into HTTP-friendly errors. Unknown errors pass through unchanged (they become 500s).
export class AppError extends Error {
  constructor(status, code, message, { cause } = {}) {
    super(message, { cause });
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

const PG = {
  '23505': [409, 'ALREADY_EXISTS', 'A record with this value already exists'],
  '23503': [409, 'REFERENCE_MISSING', 'A referenced record does not exist or is still in use'],
  '23514': [422, 'CHECK_FAILED', 'A value is outside its allowed range'],
  '23502': [422, 'VALUE_REQUIRED', 'A required value is missing'],
  '22P02': [422, 'INVALID_VALUE', 'A value has the wrong format'],
  '40001': [503, 'RETRY', 'Conflict with another request, please retry'],
  '40P01': [503, 'RETRY', 'Conflict with another request, please retry'],
  '57014': [503, 'TIMEOUT', 'The database took too long'],
  '53300': [503, 'DB_BUSY', 'Too many database connections'],
};
const NETWORK = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN']);

export function mapDbError(err) {
  if (err instanceof AppError) return err;
  if (typeof err?.code === 'string' && PG[err.code]) {
    const [status, code, message] = PG[err.code];
    // err.constraint names what failed (for logs and for choosing a specific message), never err.detail for the client:
    // detail contains the actual values, for example someone else's email.
    return Object.assign(new AppError(status, code, message, { cause: err }), { constraint: err.constraint });
  }
  if (err?.code === 11000) {                              // MongoDB duplicate key
    return Object.assign(new AppError(409, 'ALREADY_EXISTS', 'A record with this value already exists', { cause: err }),
      { constraint: Object.keys(err.keyPattern ?? {}).join(',') });
  }
  if (err?.name === 'CastError') {                       // a value of the wrong type, such as { $ne: null } for a string
    return new AppError(422, 'INVALID_VALUE', `Invalid value for ${err.path}`, { cause: err });
  }
  if (err?.name === 'ValidationError' && err.errors) {      // Mongoose schema validation
    return new AppError(422, 'VALIDATION_FAILED', Object.values(err.errors).map((e) => e.message).join('; '), { cause: err });
  }
  if (err?.name === 'MongoServerSelectionError' || NETWORK.has(err?.code) || err?.message === 'timeout exceeded when trying to connect') {
    return new AppError(503, 'DB_UNAVAILABLE', 'The database is unavailable', { cause: err });
  }
  return err;
}
