const parser = require('postcss-selector-parser');

const transform = (selectors) => {
  selectors.walkClasses((node) => node.replaceWith(parser.id({ value: node.value })));
};
console.log(parser(transform).processSync('h1, h2 > .title:not([data-x="1"]), ::before'));
const root = parser().astSync('a.b #c + d ~ *|e:nth-child(2n + 1)');
root.walk((node) => node.type);
console.log(String(root.first), root.first.nodes.length);
