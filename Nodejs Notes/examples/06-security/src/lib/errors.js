// file: src/lib/errors.js
export class AppError extends Error {
  constructor(status, code, message, { details, headers } = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}
// 401: we do not know who you are. 403: we know, and the answer is no.
export const unauthenticated = (message = 'Authentication required') =>
  new AppError(401, 'UNAUTHENTICATED', message, { headers: { 'WWW-Authenticate': 'Bearer' } });
export const forbidden = (message = 'You are not allowed to do this') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (what) => new AppError(404, 'NOT_FOUND', `${what} was not found`);
export const validationError = (details) => new AppError(422, 'VALIDATION_FAILED', 'The request is not valid', { details });
