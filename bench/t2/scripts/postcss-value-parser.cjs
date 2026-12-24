const valueParser = require('postcss-value-parser');

const parsed = valueParser('url(foo/bar.png) fade(#fff, 50%) calc(1px + 2em)');
parsed.walk((node) => {
  if (node.type === 'function' && node.value === 'fade') node.value = 'rgba';
});
console.log(parsed.toString(), valueParser.unit('.5rem'));
console.log(valueParser.stringify(parsed.nodes[0]));
