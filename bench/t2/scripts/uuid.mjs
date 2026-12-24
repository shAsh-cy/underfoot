import { parse, stringify, v1, v4, v5, validate, version } from 'uuid';

const id = v4();
console.log(validate(id), version(v1()), stringify(parse(id)) === id);
console.log(v5('https://www.w3.org/', v5.URL));
console.log(v1().length, v4({}, new Uint8Array(16)).length);
