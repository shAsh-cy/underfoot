import { array, assert, create, defaulted, is, number, object, optional, size, string } from 'superstruct';

const Article = object({ id: number(), title: size(string(), 1, 20), tags: array(string()), note: optional(string()) });
assert({ id: 34, title: 'Hello', tags: ['news'] }, Article);
console.log(is({ id: '1' }, Article));
console.log(create({}, object({ name: defaulted(string(), 'anonymous') })));
try {
  assert({ id: 1, title: '', tags: [] }, Article);
} catch (error) {
  console.log(error.message, error.failures().length);
}
