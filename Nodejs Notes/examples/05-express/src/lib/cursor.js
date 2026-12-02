// file: src/lib/cursor.js
// An opaque cursor: clients pass it back, but must not build or parse it.
export function encodeCursor(data) {
  return Buffer.from(JSON.stringify(data)).toString('base64url');
}

export function decodeCursor(cursor) {
  try {
    const data = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (data && typeof data === 'object' && Number.isInteger(data.id)) return data;
  } catch { /* fall through */ }
  return null;
}
