import queryString from 'query-string';

console.log(queryString.parse('?foo=bar&n=1&list[]=a&list[]=b', { arrayFormat: 'bracket', parseNumbers: true }));
console.log(queryString.stringify({ foo: 'unicorn', ilike: ['pizza', 'x y'], none: null }));
console.log(queryString.parseUrl('https://foo.bar?foo=bar#xyz', { parseFragmentIdentifier: true }));
console.log(queryString.stringifyUrl({ url: 'https://foo.bar', query: { b: 2, a: 1 } }));
