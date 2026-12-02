// file: child/fork-child.mjs
process.on('message', ({ orderId }) => {
  process.send({ pid: process.pid, text: `invoice for order ${orderId}` });
});
