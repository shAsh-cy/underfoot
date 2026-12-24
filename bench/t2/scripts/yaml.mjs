import { parse, parseDocument, stringify } from 'yaml';

console.log(parse('a: 1\nb: &x [1, 2]\nc: *x\nd: |\n  text\n  more'));
console.log(stringify({ number: 3, plain: 'string', block: 'two\nlines\n', list: [{ a: null }] }));
const document = parseDocument('# note\nkey: value # trailing\n');
document.set('other', [1, 2]);
console.log(String(document), document.errors.length);
