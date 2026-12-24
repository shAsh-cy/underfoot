const qs = require('qs');

console.log(qs.parse('foo[bar][baz]=foobarbaz&a[]=b&a[]=c'));
console.log(qs.parse('?a=b;c=d', { delimiter: ';', ignoreQueryPrefix: true }));
console.log(qs.stringify({ a: { b: 'c' }, d: [1, 2], e: new Date(0) }, { arrayFormat: 'brackets' }));
console.log(qs.stringify({ a: 'b', c: undefined }, { filter: ['a', 'c'], addQueryPrefix: true }));
