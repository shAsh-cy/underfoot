import type { Found } from './found.ts';

/** Constructors and methods that only one version has, and that code which is already there runs. */
export const FOUND_MAKERS: readonly Found[] = [
  {
    title: 'an error class that gets a constructor',
    files: {
      'index.js': `class Invalid extends Error {}
class Form {
  check(value) {
    if (!value) throw new Invalid('empty');
    return value;
  }
}
exports.Form = Form;`,
    },
    after: {
      'index.js': `class Invalid extends Error {
  constructor(message) { super('Validation failed: ' + message); }
}
class Form {
  check(value) {
    if (!value) throw new Invalid('empty');
    return value;
  }
}
exports.Form = Form;`,
    },
    user: `const sample = require('sample');
const form = new sample.Form();
try { form.check(''); } catch (error) { console.log(error.message); }`,
  },
  {
    title: 'a class without a base that gets a constructor',
    files: {
      'index.js': `class Client {}
exports.Client = Client;`,
    },
    after: {
      'index.js': `class Client {
  constructor() { this.retries = 3; }
}
exports.Client = Client;`,
    },
    user: `const sample = require('sample');
console.log(new sample.Client().retries);`,
  },
  {
    title: 'a constructor that is removed',
    files: {
      'index.js': `class Client {
  constructor() { this.retries = 3; }
}
exports.Client = Client;`,
    },
    after: {
      'index.js': `class Client {}
exports.Client = Client;`,
    },
    user: `const sample = require('sample');
console.log(new sample.Client().retries);`,
  },
  {
    title: 'a constructor that gives the base class another argument',
    files: {
      'index.js': `class Base {
  constructor(size) { this.size = size; }
}
class Pool extends Base {}
exports.Pool = Pool;`,
    },
    after: {
      'index.js': `class Base {
  constructor(size) { this.size = size; }
}
class Pool extends Base {
  constructor(size) { super(size || 5); }
}
exports.Pool = Pool;`,
    },
    user: `const sample = require('sample');
console.log(new sample.Pool().size);`,
  },
  {
    title: 'a constructor of a class that a function of the package makes',
    files: {
      'index.js': `class Client {}
exports.create = () => new Client();`,
    },
    after: {
      'index.js': `class Client {
  constructor() { this.retries = 3; }
}
exports.create = () => new Client();`,
    },
    user: `const sample = require('sample');
console.log(sample.create().retries);`,
  },
  {
    title: 'a constructor of a class that the user extends',
    files: {
      'index.js': `class Base {}
exports.Base = Base;`,
    },
    after: {
      'index.js': `class Base {
  constructor() { this.ready = true; }
}
exports.Base = Base;`,
    },
    user: `const sample = require('sample');
class Own extends sample.Base {}
console.log(new Own().ready);`,
  },
  {
    title: 'a constructor of an emitter that sets its limit',
    files: {
      'index.js': `const Emitter = require('events');
class Bus extends Emitter {}
exports.Bus = Bus;`,
    },
    after: {
      'index.js': `const Emitter = require('events');
class Bus extends Emitter {
  constructor() {
    super();
    this.setMaxListeners(0);
  }
}
exports.Bus = Bus;`,
    },
    user: `const sample = require('sample');
console.log(new sample.Bus().getMaxListeners());`,
  },
  {
    title: 'a constructor that gives options to a stream',
    files: {
      'index.js': `const { Transform } = require('stream');
class Lines extends Transform {
  _transform(chunk, encoding, done) { done(null, chunk); }
}
exports.Lines = Lines;`,
    },
    after: {
      'index.js': `const { Transform } = require('stream');
class Lines extends Transform {
  constructor() { super({ objectMode: true }); }
  _transform(chunk, encoding, done) { done(null, chunk); }
}
exports.Lines = Lines;`,
    },
    user: `const sample = require('sample');
console.log(new sample.Lines().readableObjectMode);`,
  },
  {
    title: 'a stream that gets a method for its end',
    files: {
      'index.js': `const { Writable } = require('stream');
class Sink extends Writable {
  _write(chunk, encoding, done) { done(); }
}
exports.Sink = Sink;`,
    },
    after: {
      'index.js': `const { Writable } = require('stream');
class Sink extends Writable {
  _write(chunk, encoding, done) { done(); }
  _final(done) { console.log('end'); done(); }
}
exports.Sink = Sink;`,
    },
    user: `const sample = require('sample');
const sink = new sample.Sink();
sink.end('a');`,
  },
  {
    title: 'a stream that gets a method for when it is destroyed',
    files: {
      'index.js': `const { Readable } = require('stream');
class Source extends Readable {
  _read() { this.push(null); }
}
exports.open = () => new Source();`,
    },
    after: {
      'index.js': `const { Readable } = require('stream');
class Source extends Readable {
  _read() { this.push(null); }
  _destroy(error, done) { console.log('closed'); done(error); }
}
exports.open = () => new Source();`,
    },
    user: `const sample = require('sample');
const source = sample.open();
source.destroy();`,
  },
  {
    title: 'a set that gets its own way to add',
    files: {
      'index.js': `class Names extends Set {}
exports.Names = Names;`,
    },
    after: {
      'index.js': `class Names extends Set {
  add(name) { return super.add(name.toLowerCase()); }
}
exports.Names = Names;`,
    },
    user: `const sample = require('sample');
console.log([...new sample.Names(['Ada'])]);`,
  },
  {
    title: 'an emitter that gets its own way to listen',
    files: {
      'index.js': `const Emitter = require('events');
class Bus extends Emitter {}
exports.Bus = Bus;`,
    },
    after: {
      'index.js': `const Emitter = require('events');
class Bus extends Emitter {
  on(name, run) { console.log('on ' + name); return super.on(name, run); }
}
exports.Bus = Bus;`,
    },
    user: `const sample = require('sample');
const bus = new sample.Bus();
bus.once('a', () => {});`,
  },
];
