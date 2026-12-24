import { dump, load } from 'js-yaml';

const text = ['name: demo', 'list:', '  - 1', '  - two', 'when: 2001-12-14', 'deep: {a: [1, 2]}'].join('\n');
const value = load(text);
console.log(value);
console.log(dump({ greeting: 'hello', list: [1, 2.5, null], text: 'line\nline' }, { indent: 2 }));
try {
  load('a: [1,');
} catch (error) {
  console.log(error.name, error.message.length > 0);
}
