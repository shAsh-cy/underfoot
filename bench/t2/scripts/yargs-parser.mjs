import parser from 'yargs-parser';

const options = { array: ['list'], alias: { foo: ['f'] }, default: { size: 3 }, count: ['v'] };
console.log(parser('--foo=99 --bar 9.5 -abc --no-color --list a b -vv', options));
console.log(parser(['--when', 'now', '--', 'rest'], { configuration: { 'populate--': true } }));
const detailed = parser.detailed(['--camel-case', '1', '--dot.key', 'x'], { string: ['camel-case'] });
console.log(detailed.argv, detailed.aliases, detailed.error);
console.log(parser.camelCase('one-two'), parser.decamelize('oneTwo'), parser.looksLikeNumber('1e3'));
