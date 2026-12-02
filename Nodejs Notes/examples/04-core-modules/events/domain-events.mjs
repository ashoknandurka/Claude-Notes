// file: events/domain-events.mjs
import { EventEmitter } from 'node:events';

// One place where business events are published.
// A failing subscriber must not break checkout or the other subscribers.
export function createEventBus({ log = console.error } = {}) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(50);
  return {
    subscribe(event, handler) {
      const wrapped = (payload) => {
        Promise.try(handler, payload).catch((err) => log({ event, err: err.message }));
      };
      emitter.on(event, wrapped);
      return () => emitter.off(event, wrapped);   // call to unsubscribe
    },
    publish(event, payload) {
      emitter.emit(event, Object.freeze(structuredClone(payload)));
    },
  };
}
