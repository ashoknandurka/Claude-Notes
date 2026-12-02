// file: buffers/basics.mjs
const b = Buffer.from('₹50', 'utf8');
console.log(b, '| characters', '₹50'.length, '| bytes', b.length);
console.log(b.toString('hex'), b.toString('base64'), b.toString('base64url'));

console.log('cut in the middle:', JSON.stringify(b.subarray(0, 2).toString()));
const decoder = new TextDecoder();
console.log('TextDecoder      :', JSON.stringify(decoder.decode(b.subarray(0, 2), { stream: true }) + decoder.decode(b.subarray(2))));

const view = b.subarray(3);                              // a view, not a copy
view[0] = '9'.charCodeAt(0);
console.log('changed via view :', b.toString());
console.log('emoji: length', '👍'.length, 'code points', [...'👍'].length, 'bytes', Buffer.byteLength('👍'));
