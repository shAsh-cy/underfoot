const { fromJS, List, Map: ImmutableMap, Record } = require('immutable');

const map1 = ImmutableMap({ a: 1, b: 2, c: 3 });
const map2 = map1.set('b', 50);
console.log(map1.get('b'), map2.get('b'), map1.equals(map2));
const nested = fromJS({ a: { b: { c: [3, 4, 5] } } });
console.log(nested.updateIn(['a', 'b', 'c'], (list) => list.push(6)).toJS());
console.log(List([3, 1, 2]).sort().map((n) => n * 2).filter((n) => n > 2).toArray());
const Point = Record({ x: 0, y: 0 });
console.log(new Point({ x: 2 }).merge({ y: 5 }).toString());
