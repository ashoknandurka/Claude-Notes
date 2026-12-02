// file: src/load-shedding.js
import { AppError } from './errors.js';

// Rejects new work quickly when the process is already overloaded, so that accepted requests still finish in time.
// Two signals: too many requests in progress, or the event loop running late.
// Lateness is measured as the drift of our own timer: if a 100 ms interval fires 400 ms late, the loop was blocked.
// (An earlier version read monitorEventLoopDelay's histogram and reset it on each tick. The tick could run before the
// histogram recorded the late sample, and the reset then threw that sample away: a 300 ms block went unnoticed.)
export function loadShedding({ maxInFlight = 200, maxEventLoopDelayMs = 200, sampleMs = 100 } = {}) {
  let inFlight = 0, overloaded = false, expected = performance.now() + sampleMs;
  const timer = setInterval(() => {
    const now = performance.now();
    overloaded = now - expected > maxEventLoopDelayMs;
    expected = now + sampleMs;
  }, sampleMs).unref();

  const middleware = (req, res, next) => {
    if (inFlight >= maxInFlight || overloaded) {
      res.set('retry-after', '1');
      throw new AppError(503, 'OVERLOADED', 'Server is busy, retry shortly');
    }
    inFlight++;
    res.once('close', () => { inFlight--; });
    next();
  };
  middleware.stop = () => clearInterval(timer);
  middleware.status = () => ({ inFlight, overloaded });
  return middleware;
}
