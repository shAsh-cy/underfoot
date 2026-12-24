const ejs = require('ejs');

const people = ['geddy', 'neil', 'alex'];
console.log(ejs.render('<%= people.join(", "); %>', { people }));
const template = ejs.compile('<% if (user) { %><h2><%- user.name %></h2><% } %>', { client: false });
console.log(template({ user: { name: '<b>ada</b>' } }));
console.log(ejs.render('<?= users.length ?>', { users: people }, { delimiter: '?' }));
