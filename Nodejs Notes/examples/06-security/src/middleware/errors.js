// file: src/middleware/errors.js
import { AppError } from '#lib/errors';

export function notFoundHandler(req, res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
}

// eslint-disable-next-line no-unused-vars
export const errorHandler = ({ log = console.error } = {}) => (err, req, res, next) => {
  let status = 500, body = { code: 'INTERNAL', message: 'Something went wrong' };
  if (err instanceof AppError) {
    status = err.status;
    body = { code: err.code, message: err.message, details: err.details };
    if (err.headers) res.set(err.headers);
  } else if (Number.isInteger(err.status) && err.status < 500 && err.expose) {
    status = err.status;
    body = { code: 'BAD_REQUEST', message: err.message };
  } else {
    log({ err, path: req.path });
  }
  if (res.headersSent) return res.destroy();
  res.status(status).json({ error: body });
};
