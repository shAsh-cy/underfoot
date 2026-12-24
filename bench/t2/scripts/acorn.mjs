import { Parser, parse, tokenizer } from 'acorn';

const program = parse('const a = (b, ...c) => `x${b}` ?? /re/g; class D { #p = 1; get q() { return this.#p } }', {
  ecmaVersion: 'latest',
  sourceType: 'module',
});
console.log(program.body.length);
console.log([...tokenizer('for (let i = 0; i < 3; i++) {}', { ecmaVersion: 2020 })].length);
const Strict = Parser.extend((Base) => class extends Base {});
console.log(Strict.parse('var x = 1', { ecmaVersion: 5 }).type);
