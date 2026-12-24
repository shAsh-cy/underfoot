const micromatch = require('micromatch');
console.log(JSON.stringify(micromatch.braces('{a,\nb}', { expand: true })));
