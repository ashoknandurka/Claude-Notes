// file: loop/phases.cjs
const fs = require('node:fs');
const net = require('node:net');
const server = net.createServer(() => {}).listen(0, () => {
  const socket = net.connect(server.address().port, () => {
    socket.on('close', () => console.log('close  : socket handle closed'));
    fs.readFile(__filename, () => {
      console.log('poll   : I/O callback');
      setTimeout(() => console.log('timers : setTimeout'), 1);
      setImmediate(() => console.log('check  : setImmediate'));
      socket.destroy();
      process.nextTick(() => console.log('-      : nextTick, before the loop continues'));

      const end = Date.now() + 5;              // make sure that the timer is already due
      while (Date.now() < end);
      server.close();
    });
  });
});
