// file: src/realtime/ws-server.js
import { WebSocketServer } from 'ws';

// A WebSocket server for a chat-like "store support" room.
//  - authenticates during the HTTP upgrade, before a socket exists
//  - removes dead connections with ping/pong
//  - fans out through Redis pub/sub, so clients on different instances see each other's messages
//  - drops slow consumers instead of buffering without limit
export function attachWebSocketServer(server, { publisher, subscriber, authenticate, heartbeatMs = 30_000, maxBufferedBytes = 1 << 20 }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', async (req, socket, head) => {
    const user = await authenticate(req).catch(() => null);
    if (!user) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => { ws.user = user; wss.emit('connection', ws); });
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (raw, isBinary) => {
      if (isBinary) return ws.close(1003, 'text only');
      let msg;
      try { msg = JSON.parse(raw); } catch { return ws.close(1007, 'invalid JSON'); }
      if (typeof msg.text !== 'string' || msg.text.length > 500) return;
      publisher.publish('room:support', JSON.stringify({ from: ws.user.name, text: msg.text, at: Date.now() }));
    });
  });

  subscriber.subscribe('room:support');
  subscriber.on('message', (channel, message) => {
    if (channel !== 'room:support') return;
    for (const ws of wss.clients) {
      if (ws.readyState !== ws.OPEN) continue;
      if (ws.bufferedAmount > maxBufferedBytes) { ws.terminate(); continue; }   // too slow: protect the server
      ws.send(message);
    }
  });

  const interval = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }       // no pong since the last ping: the connection is dead
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatMs);
  wss.on('close', () => clearInterval(interval));
  return wss;
}
