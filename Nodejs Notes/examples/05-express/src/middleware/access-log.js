// file: src/middleware/access-log.js
// One structured line per request, written when the response is finished or aborted.
export function accessLog({ write = (line) => console.log(JSON.stringify(line)) } = {}) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.once('close', () => {
      write({
        requestId: req.id,
        method: req.method,
        path: req.originalUrl.split('?', 1)[0],          // no query string: it may contain tokens
        status: res.statusCode,
        ms: Number((process.hrtime.bigint() - start) / 1_000_000n),
        aborted: !res.writableFinished,
      });
    });
    next();
  };
}
