// file: timers/handles.mjs
// Timer objects: unref, refresh, and closing with using.
let fired = 0;
const idle = setTimeout(() => { fired++; console.log('idle timeout fired once'); }, 50);
const keepAlive = setInterval(() => idle.refresh(), 20);     // restart the countdown, like activity
setTimeout(() => clearInterval(keepAlive), 100);

{
  using t = setTimeout(() => console.log('never: disposed at the end of the block'), 10);
}
setTimeout(() => console.log('fired', fired, 'time(s), after activity stopped'), 200);
