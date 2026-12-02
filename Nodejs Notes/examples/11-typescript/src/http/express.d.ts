// file: src/http/express.d.ts
// Declaration merging: add our own property to Express's Request type, for every file in the project.
import 'express-serve-static-core';

declare module 'express-serve-static-core' {
  interface Request {
    user?: { id: string; role: 'customer' | 'admin' };
  }
}
