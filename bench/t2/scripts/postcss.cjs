const postcss = require('postcss');

const plugin = {
  postcssPlugin: 'double-width',
  Declaration(node) {
    if (node.prop === 'width' && !node.value.endsWith('0px')) node.value = '10px';
  },
};
const css = '@media print { a { width: 5px; color: red } }\n/* note */\nb::after { top: 0 }';
const result = postcss([plugin]).process(css, { from: undefined });
console.log(result.css, result.warnings().length);
const root = postcss.parse('a { color: black }');
root.walkRules((rule) => rule.append({ prop: 'top', value: '1px' }));
console.log(root.toString());
