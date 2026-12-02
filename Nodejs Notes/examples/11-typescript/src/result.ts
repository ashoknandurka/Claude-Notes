// file: src/result.ts
// A generic Result type: success or failure as a value, checked by the compiler.
export type Result<T, E = Error> = { ok: true; value: T } | { ok: false; error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

// Generic functions keep the relationship between input and output types.
export function mapResult<T, U, E>(result: Result<T, E>, fn: (value: T) => U): Result<U, E> {
  return result.ok ? ok(fn(result.value)) : result;
}

// A generic constraint: any T that has an id of type K.
export function indexBy<T extends { id: K }, K extends PropertyKey>(items: readonly T[]): Map<K, T> {
  return new Map(items.map((item) => [item.id, item]));
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}
