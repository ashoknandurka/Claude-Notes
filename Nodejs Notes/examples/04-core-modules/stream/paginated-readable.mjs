// file: stream/paginated-readable.mjs
import { Readable } from 'node:stream';

// A Readable that fetches pages from a data source only when the consumer wants more.
export class PagedReader extends Readable {
  #fetchPage; #page = 0;
  constructor(fetchPage, options) {
    super({ objectMode: true, highWaterMark: 2, ...options });
    this.#fetchPage = fetchPage;
  }
  async _read() {
    try {
      const rows = await this.#fetchPage(this.#page++);
      if (rows.length === 0) return this.push(null);        // end of data
      for (const row of rows) this.push(row);
    } catch (err) {
      this.destroy(err);
    }
  }
}
if (import.meta.main) {
  const fetched = [];
  const fetchPage = async (page) => {
    fetched.push(page);
    return page < 100 ? [{ id: page * 2 }, { id: page * 2 + 1 }] : [];
  };
  const reader = new PagedReader(fetchPage);
  for await (const row of reader) {
    if (row.id === 5) break;
  }
  console.log('pages fetched for 6 rows:', fetched);
}
