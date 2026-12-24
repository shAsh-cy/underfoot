import MagicString, { Bundle } from 'magic-string';

const s = new MagicString('problems = 99');
s.update(0, 8, 'answer').overwrite(11, 13, '42');
s.prepend('var ').append(';').indent('  ');
console.log(s.toString(), s.hasChanged());
console.log(s.generateMap({ source: 'source.js', includeContent: true }).toString().length);
const bundle = new Bundle();
bundle.addSource({ filename: 'a.js', content: s });
console.log(bundle.toString());
