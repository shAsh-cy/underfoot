const mime = require('mime-types');

console.log(mime.lookup('folder/file.js'), mime.lookup('.htaccess'));
console.log(mime.contentType('markdown'), mime.contentType('file.json'));
console.log(mime.extension('application/octet-stream'), mime.charset('text/markdown'));
console.log(mime.types.html, mime.extensions['text/html']);
