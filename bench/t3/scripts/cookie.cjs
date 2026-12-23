const cookie = require('cookie');
console.log(cookie.serialize('a', 'b', { name: 'evil', value: 'x' }));
