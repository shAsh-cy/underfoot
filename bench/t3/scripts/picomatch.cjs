const picomatch = require('picomatch');
console.log(picomatch('test(/utils/**)')('test/utils'));
