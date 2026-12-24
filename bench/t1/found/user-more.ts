import type { Found } from './found.ts';

export const THING = `exports.Thing = class { go() { return 'OLD'; } };`;
export const SPEAKS = (member: string): string => `exports.Thing = class { ${member} };`;

const TEXT = SPEAKS(`toString() { return 'OLD'; }`);
const HANDS = SPEAKS(`go() { return 'OLD'; } each(callback) { callback.call(this, this); }`);
const LEVEL = `set level(to) { this.kept = to + 'OLD'; }`;

/** A user who has the class `Thing`, or whatever else the code of the package exports. */
const having = (title: string, code: string, use: string, name = 'Thing'): Found => ({
  title,
  files: { 'index.js': code },
  user: `const { ${name} } = require('sample');\n${use}`,
});

/** The causes in `user.ts`, in other ways that code is written. */
export const FOUND_USER_MORE: readonly Found[] = [
  having(
    'an instance that a function of the user gets',
    THING,
    `const show = (thing) => thing['g' + 'o']();
    console.log(show(new Thing()));`,
  ),
  having(
    'an instance that a generator of the user yields',
    THING,
    `function* all() { yield new Thing(); }
    for (const thing of all()) console.log(thing.go());`,
  ),
  having(
    'an instance that a private field holds and a getter gives away',
    THING,
    `class Service { #thing = new Thing(); get thing() { return this.#thing; } }
    console.log([new Service()][0].thing.go());`,
  ),
  having(
    'an instance that a container makes later',
    THING,
    `const makers = new Map([['thing', () => new Thing()]]);
    console.log(makers.get('thing')().go());`,
  ),
  having(
    'an instance that is the prototype of a class of the user',
    THING,
    `function Mine() {}
    Mine.prototype = new Thing();
    console.log(new Mine().go());`,
  ),
  having(
    'an instance that the user throws',
    THING,
    `try { throw new Thing(); } catch (thing) { console.log(thing.go()); }`,
  ),
  having(
    'a method that a pattern takes by a computed name',
    THING,
    `const name = 'go';
    const { [name]: run } = new Thing();
    console.log(run());`,
  ),
  having(
    'a getter on a part of an instance',
    `class Part { get size() { return 'OLD'; } }
    exports.Thing = class { constructor() { this.part = new Part(); } };`,
    `const thing = new Thing();
    console.log(thing.part.size);`,
  ),
  having(
    'this in a method that the user adds to the prototype',
    THING,
    `Object.assign(Thing.prototype, { mine() { return this.go(); } });
    console.log(new Thing().mine());`,
  ),
  having(
    'toString of an instance that is the key of an object',
    TEXT,
    `const thing = new Thing();
    console.log(Object.keys({ [thing]: 1 }));`,
  ),
  having(
    'toString of an instance in a template',
    TEXT,
    `const thing = new Thing();
    console.log(\`got \${thing}\`);`,
  ),
  having(
    'the iterator of an instance that a pattern takes apart',
    SPEAKS(`*[Symbol.iterator]() { yield 'OLD'; }`),
    `const [first] = new Thing();
    console.log(first);`,
  ),
  having(
    'then of an instance that an async function returns',
    SPEAKS(`then(give) { give('OLD'); }`),
    `(async () => new Thing())().then(console.log);`,
  ),
  having(
    'a setter of an exported object that Object.assign runs',
    `exports.config = { ${LEVEL} };`,
    `Object.assign(config, { level: 1 });
    console.log(config.kept);`,
    'config',
  ),
  having(
    'a getter of an exported object that a condition reads',
    `exports.config = { get ready() { return 'OLD' === 'NEW'; } };`,
    `if (config.ready) console.log('ready'); else console.log('not ready');`,
    'config',
  ),
  having(
    'the check for instances of a class that is read from the module',
    `exports.errors = {
      Failure: class { static [Symbol.hasInstance]() { return 'OLD' === 'NEW'; } },
    };`,
    `console.log({} instanceof errors.Failure);`,
    'errors',
  ),
  having(
    'a prototype that the package gives to a member of an object of the user',
    `const request = { go() { return 'OLD'; } };
    exports.extend = (app) => { Object.setPrototypeOf(app.request, request); };`,
    `const app = { request: {} };
    extend(app);
    console.log(app.request.go());`,
    'extend',
  ),
  having(
    'a function of the package that fills an object of the user',
    `function mix() { this.go = function () { return 'OLD'; }; }
    exports.mix = mix;`,
    `const own = {};
    mix.call(own);
    console.log(own.go());`,
    'mix',
  ),
  having(
    'an instance that a callback made elsewhere gets',
    HANDS,
    `const make = () => (thing) => console.log(thing.go());
    new Thing().each(make());`,
  ),
  having(
    'this in a callback made elsewhere',
    HANDS,
    `const make = () => function () { console.log(this.go()); };
    new Thing().each(make());`,
  ),
  having(
    'an instance that a callback finds in its arguments',
    HANDS,
    `new Thing().each(function () { console.log(arguments[0].go()); });`,
  ),
  having(
    'an instance that a method in the options gets',
    `exports.Thing = class {
      constructor(options) { this.options = options; }
      go() { return 'OLD'; }
      run() { this.options.done(this); }
    };`,
    `const options = { done(thing) { console.log(thing.go()); } };
    new Thing(options).run();`,
  ),
  having(
    'an instance whose methods an exported function writes on this',
    `exports.Thing = function () { this.go = function () { return 'OLD'; }; };`,
    `const thing = new Thing();
    console.log(thing.go());`,
  ),
  having(
    'an instance that the package gives back as it is',
    `exports.wrap = (value) => value;
    ${TEXT}`,
    `const wrapped = wrap(new Thing());
    console.log(String(wrapped));`,
    'Thing, wrap',
  ),
  having(
    'an instance that the package gets and prints',
    `exports.show = (value) => console.log(value);
    exports.Thing = class { get [Symbol.toStringTag]() { return 'OLD'; } };`,
    `show(new Thing());`,
    'Thing, show',
  ),
  {
    title: 'a package whose name stands in a variable',
    files: { 'index.js': THING },
    user: `const name = 'sample';
      const { Thing } = require(name);
      console.log(new Thing().go());`,
  },
];
