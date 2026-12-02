// file: stream/batch-writable.mjs
import { Writable } from 'node:stream';

// Collects rows and saves them in batches: fewer database round trips.
export class BatchWriter extends Writable {
  #batch = []; #save; #size;
  constructor(save, { batchSize = 500, ...options } = {}) {
    super({ objectMode: true, ...options });
    this.#save = save;
    this.#size = batchSize;
  }
  _write(row, _enc, cb) {
    this.#batch.push(row);
    if (this.#batch.length < this.#size) return cb();
    this.#flush().then(() => cb(), cb);
  }
  _final(cb) {                                              // the input ended: save the rest
    this.#flush().then(() => cb(), cb);
  }
  async #flush() {
    if (this.#batch.length === 0) return;
    const batch = this.#batch;
    this.#batch = [];
    await this.#save(batch);
  }
}
