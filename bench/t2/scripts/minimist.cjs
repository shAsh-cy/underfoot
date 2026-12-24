const minimist = require('minimist');

const argv = minimist(['-x', '3', '--beep=boop', '--no-color', '-abc', 'foo', '--', 'rest'], {
  alias: { h: 'help', x: 'width' },
  boolean: ['a'],
  default: { port: 8080 },
  '--': true,
});
console.log(argv);
