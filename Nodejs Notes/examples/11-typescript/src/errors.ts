// file: src/errors.ts
// Errors as a small class hierarchy. Classes are erasable as long as they do not use parameter properties.
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, options?: { details?: unknown; cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = options?.details;
  }
}

export class NotFoundError extends AppError {
  constructor(what: string) { super(404, 'NOT_FOUND', `${what} was not found`); }
}

export class ValidationError extends AppError {
  constructor(details: { path: string; message: string }[]) { super(422, 'VALIDATION_FAILED', 'The request is not valid', { details }); }
}

// `catch (err)` gives `unknown`: anything can be thrown. Narrow it before using it.
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (isHttpError(err)) return new AppError(err.status, err.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST', err.message);
  return new AppError(500, 'INTERNAL', 'Something went wrong', { cause: err });
}

// A type guard: a function whose return type tells TypeScript what `value` is when it returns true.
function isHttpError(value: unknown): value is { status: number; message: string; expose: true } {
  return typeof value === 'object' && value !== null
    && 'status' in value && typeof value.status === 'number' && value.status >= 400 && value.status < 500
    && 'expose' in value && value.expose === true && 'message' in value && typeof value.message === 'string';
}
