// file: src/lib/errors.js
// Errors that the error handler turns into HTTP responses.
export class AppError extends Error {
  constructor(status, code, message, { details, cause } = {}) {
    super(message, { cause });
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const notFound = (what) => new AppError(404, 'NOT_FOUND', `${what} was not found`);
export const conflict = (message) => new AppError(409, 'CONFLICT', message);
export const validationError = (details) =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is not valid', { details });
