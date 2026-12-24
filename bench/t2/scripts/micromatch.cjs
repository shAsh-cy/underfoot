const micromatch = require('micromatch');

console.log(micromatch(['foo', 'bar', 'baz', 'qux'], ['f*', 'b*', '!bar']));
console.log(micromatch.isMatch('a.a', ['b.*', '*.a']), micromatch.not(['a.a', 'b.b'], '*.a'));
console.log(micromatch.braces('foo/{a,b,c}/bar', { expand: true }));
console.log(micromatch.capture('test/*.js', 'test/foo.js'), micromatch.matchKeys({ aa: 1 }, 'a*'));
