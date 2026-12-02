// file: src/realtime/sse.js
// Server-Sent Events: a long-lived HTTP response that the server keeps writing events to.
// Events come from Redis pub/sub, so an event published by any instance reaches clients on every instance.
// One subscriber connection serves all streams of this instance; channels are counted, and
// unsubscribed when their last stream closes.
export function sseHandler(subscriber, { heartbeatMs = 15_000, historyFor } = {}) {
  const watchers = new Map();                          // channel -> number of open streams

  return async (req, res) => {
    const channel = `order:${req.params.id}`;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',                      // tell nginx not to buffer the stream
    });
    res.write('retry: 2000\n\n');                      // reconnect after 2 s if the connection drops

    const send = ({ id, type, data }) => res.write(`id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`);

    // Resume: the browser sends Last-Event-ID after a reconnect; replay what was missed.
    const lastId = Number(req.get('last-event-id') ?? 0);
    for (const event of (await historyFor?.(req.params.id)) ?? []) if (event.id > lastId) send(event);

    const onMessage = (ch, message) => { if (ch === channel) send(JSON.parse(message)); };
    subscriber.on('message', onMessage);
    watchers.set(channel, (watchers.get(channel) ?? 0) + 1);
    if (watchers.get(channel) === 1) await subscriber.subscribe(channel);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), heartbeatMs);   // comments keep proxies from closing idle streams

    res.on('close', () => {                            // the client went away: clean up everything
      clearInterval(heartbeat);
      subscriber.off('message', onMessage);
      const left = watchers.get(channel) - 1;
      if (left > 0) return watchers.set(channel, left);
      watchers.delete(channel);
      subscriber.unsubscribe(channel).catch(() => {});
    });
  };
}
