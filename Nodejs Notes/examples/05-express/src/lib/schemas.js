// file: src/lib/schemas.js
import { z } from 'zod';

// A whole number written as text (query strings, environment variables).
// z.coerce.number() would turn '' and ' ' into 0, so a blank value would pass silently.
export const wholeNumber = () =>
  z.string().trim().regex(/^\d+$/, 'Expected a whole number').transform(Number).pipe(z.number().int());
