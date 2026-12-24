import { camelCase, isEqual, orderBy, pick, uniqBy } from 'lodash-es';

console.log(camelCase('Foo Bar'), isEqual({ a: [1, 2] }, { a: [1, 2] }));
console.log(pick({ a: 1, b: '2', c: 3 }, ['a', 'c']));
console.log(uniqBy([{ x: 1 }, { x: 2 }, { x: 1 }], 'x'));
const users = [
  { user: 'fred', age: 48 },
  { user: 'barney', age: 34 },
];
console.log(orderBy(users, ['user', 'age'], ['asc', 'desc']));
