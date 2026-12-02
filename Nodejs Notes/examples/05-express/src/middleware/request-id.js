// file: src/middleware/request-id.js
import { randomUUID } from 'node:crypto';
import { requestContext } from '#lib/context';

const VALID_ID = /^[\w-]{1,64}$/;

export function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  // Accept an id from the caller only if it is safe to put in logs and headers.
  const id = incoming && VALID_ID.test(incoming) ? incoming : randomUUID();
  req.id = id;
  res.set('x-request-id', id);
  requestContext.run({ requestId: id }, next);
}
