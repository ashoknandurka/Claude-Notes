// file: src/middleware/require-body-type.js
import { AppError } from '#lib/errors';

// Without this, a body with another Content-Type is silently ignored: req.body stays undefined.
// The API accepts JSON, and multipart only for uploads (checked again by multer).
export function requireBodyType(...types) {
  return (req, res, next) => {
    const hasBody = Number(req.get('content-length') ?? 0) > 0 || req.get('transfer-encoding') !== undefined;
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody && !req.is(types)) {
      return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', `Send the body as ${types.join(' or ')}`));
    }
    next();
  };
}
