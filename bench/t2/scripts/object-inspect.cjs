const inspect = require('object-inspect');

const circular = { a: 1, b: [3, 4] };
circular.c = circular;
console.log(inspect(circular));
console.log(inspect({ map: new Map([[{ a: 1 }, new Set([2])]]), date: new Date(0), re: /x/g }));
console.log(inspect({ s: "it's", n: -0, f: function named() {}, y: Symbol('q') }, { indent: 2 }));
