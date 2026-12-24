const Url = require('url-parse');
console.log(JSON.stringify(new Url('\bhttp://example.com').host));
