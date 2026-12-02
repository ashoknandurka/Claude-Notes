// file: src/http/typed-route.ts
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { ValidationError } from '../errors.ts';

// The response envelope, typed: handlers cannot return a body of the wrong shape.
export type ApiResponse<T> = { data: T };

type Schemas = { params?: z.ZodType; query?: z.ZodType; body?: z.ZodType };
type Infer<S> = S extends z.ZodType ? z.output<S> : undefined;
export type Input<S extends Schemas> = { params: Infer<S['params']>; query: Infer<S['query']>; body: Infer<S['body']> };

// A route whose handler receives validated, typed input and must return { status, body: ApiResponse<T> }.
export function route<S extends Schemas, T>(
  schemas: S,
  handler: (input: Input<S>, req: Request) => Promise<{ status?: number; body: ApiResponse<T> }>,
): RequestHandler {
  return async (req: Request, res: Response, _next: NextFunction) => {
    const issues: { path: string; message: string }[] = [];
    const parse = (schema: z.ZodType | undefined, value: unknown, where: string): unknown => {
      if (!schema) return undefined;
      const result = schema.safeParse(value ?? {});
      if (!result.success) issues.push(...result.error.issues.map((i) => ({ path: `${where}.${i.path.join('.')}`, message: i.message })));
      return result.success ? result.data : undefined;
    };
    const input = {
      params: parse(schemas.params, req.params, 'params'),
      query: parse(schemas.query, req.query, 'query'),
      body: parse(schemas.body, req.body, 'body'),
    } as Input<S>;                                   // safe: every present schema succeeded when issues is empty
    if (issues.length > 0) throw new ValidationError(issues);
    const { status = 200, body } = await handler(input, req);
    res.status(status).json(body);
  };
}
