// file: buffer/binary.mjs
// A tiny binary record: version (1 byte), order id (4 bytes), amount in cents (8 bytes)
const record = Buffer.alloc(13);
record.writeUInt8(1, 0);
record.writeUInt32BE(4_000_000_001, 1);
record.writeBigInt64BE(1_999_00n, 5);
console.log(record.toString('hex'));
console.log({ version: record.readUInt8(0), orderId: record.readUInt32BE(1), cents: record.readBigInt64BE(5) });
try { record.writeUInt8(300, 0); } catch (e) { console.log(e.code); }
try { record.readUInt32BE(12); } catch (e) { console.log(e.code); }

const a = Buffer.from('abc'), b = Buffer.from('abd');
console.log('equals', a.equals(Buffer.from('abc')), '| compare', Buffer.compare(a, b), '| sorted', [b, a].sort(Buffer.compare).map(String));
console.log('concat', Buffer.concat([a, b]).toString(), '| indexOf', b.indexOf('d'));
console.log('base64 round trip', Buffer.from(Buffer.from('₹ ok').toString('base64'), 'base64').toString());
console.log('copy is independent', Buffer.from(a).fill('z').toString(), a.toString());
