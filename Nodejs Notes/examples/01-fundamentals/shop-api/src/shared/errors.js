// file: src/shared/errors.js
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}
export const notFound = (message) => new HttpError(404, 'NOT_FOUND', message);
export const badRequest = (message) => new HttpError(400, 'BAD_REQUEST', message);
