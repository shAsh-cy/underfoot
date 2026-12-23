import { enableMapSet, produce } from 'immer';
enableMapSet();
const base = new Map([['a', Number.NaN]]);
console.log(produce(base, (draft) => { draft.set('a', Number.NaN); }) === base);
