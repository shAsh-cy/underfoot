const parser = require('postcss-value-parser');
const upper = (node) => (node.type === 'word' ? node.value.toUpperCase() : undefined);
console.log(parser.stringify(parser('a(b,c)').nodes, upper));
