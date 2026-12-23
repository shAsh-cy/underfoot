const ini = require('ini');
console.log(JSON.stringify(ini.parse('a=1\na=2', { bracketedArray: false })));
