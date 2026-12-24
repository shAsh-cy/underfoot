const Mustache = require('mustache');

const view = { title: 'Joe', calc: () => 2 + 4, stooges: [{ name: 'Moe' }, { name: 'Larry' }] };
console.log(Mustache.render('{{title}} spends {{calc}} {{! comment }}', view));
console.log(Mustache.render('{{#stooges}}<b>{{name}}</b>{{/stooges}}{{^none}}empty{{/none}}', view));
console.log(Mustache.render('Hi {{> user}}', { name: 'a & b' }, { user: '<i>{{{name}}}</i>' }));
