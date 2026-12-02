// file: src/middleware/errors.js
import { AppError } from '#lib/errors';
import multer from 'multer';

export function notFoundHandler(req, res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
}

// Turns any error into a consistent JSON response. Must have four parameters.
export function errorHandler({ log = console.error } = {}) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    const { status, body } = toResponse(err);
    if (status >= 500) log({ requestId: req.id, err });
    if (res.headersSent) return res.destroy();     // too late to send a status: cut the connection
    if (status === 413 || status === 400 && err.type === 'entity.parse.failed') res.set('connection', 'close');
    res.status(status).json({ error: { ...body, requestId: req.id } });
  };
}

function toResponse(err) {
  if (err instanceof AppError) {
    return { status: err.status, body: { code: err.code, message: err.message, details: err.details } };
  }
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return { status, body: { code: err.code, message: err.message } };
  }
  // Errors from body parsing (http-errors) carry a status and say whether the message is safe to show.
  if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500 && err.expose) {
    const code = { 'entity.parse.failed': 'INVALID_JSON', 'entity.too.large': 'PAYLOAD_TOO_LARGE' }[err.type] ?? 'BAD_REQUEST';
    return { status: err.status, body: { code, message: err.message } };
  }
  return { status: 500, body: { code: 'INTERNAL', message: 'Something went wrong' } };
}
