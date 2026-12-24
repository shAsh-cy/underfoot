const { compile, match, parse, pathToRegexp, stringify } = require('path-to-regexp');

const fn = match('/users{/:id}/delete');
console.log(fn('/users/123/delete'), fn('/users/delete'), match('/files/*path')('/files/a/b'));
const toPath = compile('/user/:id');
console.log(toPath({ id: 'a b' }));
console.log(pathToRegexp('/foo/:bar').keys, stringify(parse('/a/:b{/c}')));
