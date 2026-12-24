const EventEmitter = require('eventemitter3');

const emitter = new EventEmitter();
const context = { foo: 'bar' };
function onFoo(value) {
  console.log(this === context, value);
}
emitter.on('foo', onFoo, context).once('foo', () => console.log('once'));
emitter.emit('foo', 1);
console.log(emitter.emit('foo', 2), emitter.listenerCount('foo'), emitter.eventNames());
emitter.removeListener('foo', onFoo, context).removeAllListeners();
