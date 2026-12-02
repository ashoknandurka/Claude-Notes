// file: child/fork-parent.mjs
import { fork } from 'node:child_process';
import { once } from 'node:events';
const child = fork(new URL('./fork-child.mjs', import.meta.url));
child.send({ orderId: 42 });
const [msg] = await once(child, 'message');
console.log('parent', process.pid !== msg.pid, msg.text);
child.disconnect();                                   // lets the child exit
console.log('exit', (await once(child, 'exit'))[0]);
