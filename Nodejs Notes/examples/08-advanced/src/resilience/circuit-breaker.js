// file: src/resilience/circuit-breaker.js
export class CircuitOpenError extends Error {
  constructor(name) { super(`Circuit "${name}" is open`); this.name = 'CircuitOpenError'; }
}

// CLOSED: calls go through; failures are counted in a rolling window.
// OPEN: calls fail immediately, without touching the failing dependency, for `openMs`.
// HALF_OPEN: one trial call; success closes the circuit, failure opens it again.
export function createCircuitBreaker({
  name = 'dependency', failureThreshold = 0.5, minimumCalls = 10, windowMs = 10_000, openMs = 5_000,
  isFailure = () => true, now = Date.now, onStateChange = () => {},
} = {}) {
  let state = 'CLOSED', openedAt = 0, trialInFlight = false;
  let calls = [];                                       // { at, failed }

  const setState = (next) => { if (next !== state) { onStateChange({ name, from: state, to: next }); state = next; } };
  const record = (failed) => {
    calls.push({ at: now(), failed });
    calls = calls.filter((c) => c.at > now() - windowMs);
    const failures = calls.filter((c) => c.failed).length;
    if (calls.length >= minimumCalls && failures / calls.length >= failureThreshold) { setState('OPEN'); openedAt = now(); }
  };

  return {
    get state() {
      if (state === 'OPEN' && now() - openedAt >= openMs) setState('HALF_OPEN');
      return state;
    },
    async call(fn) {
      const current = this.state;
      if (current === 'OPEN' || (current === 'HALF_OPEN' && trialInFlight)) throw new CircuitOpenError(name);
      const trial = current === 'HALF_OPEN';
      if (trial) trialInFlight = true;
      try {
        const result = await fn();
        if (trial) { calls = []; setState('CLOSED'); } else record(false);
        return result;
      } catch (err) {
        const failed = isFailure(err);
        if (trial) { if (failed) { setState('OPEN'); openedAt = now(); } else { calls = []; setState('CLOSED'); } }
        else record(failed);
        throw err;
      } finally {
        if (trial) trialInFlight = false;
      }
    },
  };
}
