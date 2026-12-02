// file: src/middleware/validate.js
import { validationError } from '#lib/errors';

// validate({ params, query, body }) checks each part with a Zod schema.
// The parsed, typed values go to req.valid. req.query is read-only in Express 5.
export function validate(schemas) {
  return (req, res, next) => {
    const valid = {};
    const details = [];
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (result.success) valid[part] = result.data;
      else details.push(...result.error.issues.map((i) => ({ in: part, path: i.path.join('.'), message: i.message })));
    }
    if (details.length > 0) return next(validationError(details));
    req.valid = valid;
    next();
  };
}
