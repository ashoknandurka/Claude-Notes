// file: workers/pool.mjs
import { Worker } from 'node:worker_threads';

export class WorkerPool {
  #file; #maxQueue; #idle = []; #queue = []; #workers = new Set(); #closed = null;

  constructor(file, { size, maxQueue = 1000 }) {
    this.#file = file;
    this.#maxQueue = maxQueue;
    for (let i = 0; i < size; i++) this.#add();
  }

  run(data) {
    return new Promise((resolve, reject) => {
      if (this.#closed) return reject(this.#closed);
      if (this.#idle.length === 0 && this.#queue.length >= this.#maxQueue) {
        return reject(Object.assign(new Error('pool queue is full'), { code: 'POOL_BUSY' }));
      }
      this.#queue.push({ data, resolve, reject });
      this.#next();
    });
  }

  #add() {
    const worker = new Worker(this.#file);
    let task = null, ready = false, lastError = null;
    const slot = {
      start(next) {
        task = next;
        worker.postMessage(next.data);                 // throws if data cannot be cloned
      },
      release() { task = null; },
    };
    const free = () => { this.#idle.push(slot); this.#next(); };

    worker.on('message', (msg) => {
      if (msg === 'ready') { ready = true; return free(); }
      const done = task;
      task = null;
      if ('error' in msg) done.reject(new Error(msg.error));
      else done.resolve(msg.result);
      free();
    });
    worker.on('error', (err) => { lastError = err; });  // uncaught error; 'exit' follows
    worker.on('exit', (code) => {
      this.#workers.delete(worker);
      this.#idle = this.#idle.filter((s) => s !== slot);
      const err = lastError ?? new Error(`worker exited with code ${code}`);
      task?.reject(this.#closed ?? err);
      if (this.#closed) return;
      if (!ready) this.#shutDown(err);                  // cannot even start: do not retry forever
      else this.#add();                                 // replace it
    });
    this.#workers.add(worker);
  }

  #next() {
    while (this.#queue.length > 0 && this.#idle.length > 0) {
      const slot = this.#idle.pop();
      const task = this.#queue.shift();
      try { slot.start(task); } catch (err) {
        slot.release();
        this.#idle.push(slot);
        task.reject(err);
      }
    }
  }

  #shutDown(reason) {
    this.#closed ??= reason;
    for (const { reject } of this.#queue.splice(0)) reject(this.#closed);
    return Promise.all([...this.#workers].map((w) => w.terminate()));
  }

  close() { return this.#shutDown(new Error('pool is closed')); }
}
