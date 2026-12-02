// file: src/shared/pipeline.js
// The middleware pattern, outside Express: each step receives the context and a next() that runs the rest.
// Steps run in order on the way in and in reverse order on the way out (the "onion").
export function pipeline(steps, handler) {
  return function run(input) {
    const ctx = { input, meta: {} };
    const dispatch = (i) => (i === steps.length ? handler(ctx.input, ctx) : steps[i](ctx, () => dispatch(i + 1)));
    return Promise.try(dispatch, 0);
  };
}

// Reusable steps for any command.
export const validate = (schema) => async (ctx, next) => {
  ctx.input = schema.parse(ctx.input);            // throws ZodError: mapped to 400 by the controller
  return next();
};

export const timed = (name, record) => async (ctx, next) => {
  const start = performance.now();
  try { return await next(); } finally { record(name, performance.now() - start); }
};

export const logged = (name, log) => async (ctx, next) => {
  log(`${name}: start`);
  try {
    const result = await next();
    log(`${name}: ok`);
    return result;
  } catch (err) {
    log(`${name}: failed (${err.code ?? err.name})`);
    throw err;
  }
};
