const validator = require('validator');

const address = ['foo', 'example.com'].join('@');
console.log(validator.isEmail(address), validator.isURL('https://a.example/x?y=1'));
console.log(validator.isUUID('110ec58a-a0f2-4ac4-8393-c866d813b8d1'), validator.isIP('::1'));
console.log(validator.escape('<a href="x">'), validator.trim('  x '), validator.toInt('12'));
console.log(validator.isISO8601('2020-02-30', { strict: true }), validator.isCreditCard('4111'));
