// file: src/shared/events.js
// The observer pattern: publishers do not know their subscribers. Section 4.5 explains the safety details.
import { EventEmitter } from 'node:events';

export function createEventBus({ log = console.error } = {}) {
  const emitter = new EventEmitter();
  return {
    subscribe(event, handler) {
      const wrapped = (payload) => {
        // A failing subscriber is logged; it cannot break the publisher or the other subscribers.
        Promise.try(handler, payload).catch((err) => log(`subscriber of ${event} failed: ${err.message}`));
      };
      emitter.on(event, wrapped);
      return () => emitter.off(event, wrapped);
    },
    publish(event, payload) {
      emitter.emit(event, Object.freeze(structuredClone(payload)));
    },
  };
}
