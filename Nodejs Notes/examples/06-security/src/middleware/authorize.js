// file: src/middleware/authorize.js
import { forbidden } from '#lib/errors';

// Authorization by role: what may this user do? Runs after authenticate.
export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) throw forbidden();
  next();
};
