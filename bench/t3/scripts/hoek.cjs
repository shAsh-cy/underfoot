const Hoek = require('@hapi/hoek');
const source = JSON.parse('{ "__proto__": { "polluted": { "yes": true } } }');
Hoek.applyToDefaults({ a: 1 }, source, { shallow: ['__proto__.polluted'] });
console.log(JSON.stringify({}.polluted));
