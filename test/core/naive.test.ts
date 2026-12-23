import { describe, expect, it } from 'vitest';
import { chainByName, changedFunctions, namedFunctions } from '../../src/core/naive.ts';
import { pack } from '../fixtures-pack.ts';

const SOURCE = `
const arrow = () => low();
exports.assigned = function () { return arrow(); };
later = () => 1;
class Box { open() { return 1; } }
const table = { key: () => 2 };
function low() { return 3; }
[() => 4];
`;

describe('namedFunctions', () => {
  it('names functions by declaration, assignment and key', () => {
    const names = namedFunctions(pack({ 'index.js': SOURCE })).map((one) => one.name);
    expect(names).toEqual(['arrow', 'assigned', 'later', 'open', 'key', 'low', 'anonymous:8']);
  });

  it('skips minified files, other files and files that do not parse', () => {
    const files = { 'a.min.js': 'function a() {}', 'a.json': '{}', 'b.js': 'const = ;' };
    expect(namedFunctions(pack(files))).toEqual([]);
  });
});

describe('chainByName', () => {
  const all = namedFunctions(pack({ 'index.js': SOURCE }));
  const only = (name: string) => new Set(all.filter((one) => one.name === name));

  it('finds the shortest chain of names', () => {
    const chain = chainByName(all, 'assigned', only('low'));
    expect(chain?.map((one) => one.name)).toEqual(['assigned', 'arrow', 'low']);
  });

  it('gives null when no chain exists or the start is unknown', () => {
    expect(chainByName(all, 'low', only('assigned'))).toBeNull();
    expect(chainByName(all, 'missing', only('low'))).toBeNull();
  });
});

describe('changedFunctions', () => {
  it('ignores white space and functions that are new', () => {
    const before = namedFunctions(pack({ 'index.js': 'function a() { return 1; }' }));
    const after = namedFunctions(
      pack({ 'index.js': 'function a() {\n  return 1;\n}\nfunction b() {}' }),
    );
    expect(changedFunctions(before, after)).toEqual([]);
  });
});
