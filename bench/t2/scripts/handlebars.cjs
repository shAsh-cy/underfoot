const Handlebars = require('handlebars');

Handlebars.registerHelper('loud', (text) => text.toUpperCase());
Handlebars.registerPartial('person', '<b>{{name}}</b>');
const source = 'Hello {{loud name}}. {{#if kids}}{{#each kids}}{{> person}}{{/each}}{{else}}none{{/if}}';
const template = Handlebars.compile(source);
console.log(template({ name: 'Alan', kids: [{ name: 'Jimmy' }, { name: 'Sally' }] }));
console.log(Handlebars.escapeExpression('<a href="x">'));
