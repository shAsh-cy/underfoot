const chunk = require('lodash/chunk');
const debounce = require('lodash/debounce');
const get = require('lodash/get');
const groupBy = require('lodash/groupBy');
const merge = require('lodash/merge');
const template = require('lodash/template');

console.log(chunk(['a', 'b', 'c', 'd'], 3));
console.log(get({ a: [{ b: { c: 3 } }] }, 'a[0].b.c'), groupBy([6.1, 4.2, 6.3], Math.floor));
console.log(merge({ a: [{ b: 2 }, { d: 4 }] }, { a: [{ c: 3 }, { e: 5 }] }));
console.log(template('hello <%= user %>!')({ user: 'fred' }));
const later = debounce(() => {}, 10);
later();
later.cancel();
