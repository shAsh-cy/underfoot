const pm = require('picomatch');

const isMatch = pm('*.js');
console.log(isMatch('abcd'), isMatch('a.js'), isMatch('a/b.js'));
console.log(pm.isMatch('foo/bar/baz.md', ['foo/**/*.md', '!**/qux.md']));
console.log(pm.scan('!./foo/*.js', { tokens: true }).glob);
console.log(pm.makeRe('foo/{01..25}/bar'), pm.parse('**/*.(js|ts)').output);
