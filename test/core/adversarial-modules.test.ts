import { describe, expect, it, vi } from 'vitest';
import type { Use } from '../../src/core/model.ts';
import type { Reach } from '../../src/core/result.ts';
import { type Files, imported, sitesFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const LOW = "exports.low = function low() { return 'OLD'; };";
const LOW_ESM = "export function low() { return 'OLD'; }\nexport default low;";

/** Each program runs `low` in another file when `run` is called. */
const PROGRAMS: readonly (readonly [string, Files, Use, Reach])[] = [
  [
    'a destructured require',
    {
      'low.js': LOW,
      'index.js': "const { low: inner } = require('./low');\nexports.run = () => inner();",
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a member of a require call',
    { 'low.js': LOW, 'index.js': "const low = require('./low').low;\nexports.run = () => low();" },
    use('sample.run'),
    'exact',
  ],
  [
    'a require inside a function',
    { 'low.js': LOW, 'index.js': "exports.run = () => require('./low').low();" },
    use('sample.run'),
    'exact',
  ],
  [
    'a re-export of a re-export',
    {
      'low.js': LOW_ESM,
      'middle.js': "export * from './low.js';",
      'index.js': "export { low as run } from './middle.js';",
    },
    imported('sample.run'),
    'exact',
  ],
  [
    'a namespace that is exported again',
    {
      'low.js': LOW_ESM,
      'middle.js': "import * as inner from './low.js';\nexport { inner };",
      'index.js': "import { inner } from './middle.js';\nexport const run = () => inner.low();",
    },
    imported('sample.run'),
    'exact',
  ],
  [
    'a namespace export',
    { 'low.js': LOW_ESM, 'index.js': "export * as inner from './low.js';" },
    imported('sample.inner.low'),
    'exact',
  ],
  [
    'a default export under another name',
    {
      'low.js': LOW_ESM,
      'index.js': "import other from './low.js';\nexport { other as run };",
    },
    imported('sample.run'),
    'exact',
  ],
  [
    'modules that require each other',
    {
      'low.js': `${LOW}\nconst index = require('./index');\nexports.again = () => index.run();`,
      'index.js': "const low = require('./low');\nexports.run = () => low.low();",
    },
    use('sample.run'),
    'exact',
  ],
  [
    'modules that require each other through the exported object',
    {
      'low.js': "const index = require('./index');\nexports.low = () => index.last();",
      'index.js': `exports.run = () => require('./low').low();
        exports.last = () => 'OLD';`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a require that depends on the platform',
    {
      'low.js': LOW,
      'other.js': 'exports.low = () => 1;',
      'index.js': `let system;
        if (process.platform === 'win32') system = require('./low');
        else system = require('./other');
        exports.run = () => system.low();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a require in a try block',
    {
      'low.js': LOW,
      'index.js': `let system;
        try { system = require('missing'); } catch { system = require('./low'); }
        exports.run = () => system.low();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a getter that requires late',
    {
      'low.js': LOW,
      'index.js': `Object.defineProperty(exports, 'inner', {
          enumerable: true, get: function () { return require('./low'); },
        });
        exports.run = () => exports.inner.low();`,
    },
    use('sample.inner.low'),
    'exact',
  ],
  [
    'getters in the exported object that require late',
    {
      'low.js': LOW,
      'index.js': "module.exports = { get inner() { return require('./low'); } };",
    },
    use('sample.inner.low'),
    'exact',
  ],
  [
    'a require that is kept after the first call',
    {
      'low.js': LOW,
      'index.js': `let kept;
        const inner = () => kept || (kept = require('./low'));
        exports.run = () => inner().low();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'all members of another module',
    {
      'low.js': LOW,
      'index.js': "module.exports = { ...require('./low'), other() {} };",
    },
    use('sample.low'),
    'exact',
  ],
  [
    'members that a loop copies from another module',
    {
      'low.js': LOW,
      'index.js': `const inner = require('./low');
        Object.keys(inner).forEach(function (key) { exports[key] = inner[key]; });`,
    },
    use('sample.low'),
    'exact',
  ],
  [
    'a dynamic import with a fixed name',
    {
      'low.js': LOW_ESM,
      'index.js': "export const run = async () => (await import('./low.js')).low();",
    },
    imported('sample.run'),
    'exact',
  ],
  [
    'a module that is a function with members',
    {
      'index.js': `function main() {}
        module.exports = main;
        module.exports.run = main.other = () => 'OLD';`,
    },
    use('sample.other'),
    'exact',
  ],
  [
    'an export that a function adds later',
    {
      'index.js': `function add(name, value) { module.exports[name] = value; }
        add('run', () => 'OLD');`,
    },
    use('sample.run'),
    'name',
  ],
];

describe('modules', () => {
  it.each(PROGRAMS)('follows %s', (_, files, one, reach) => {
    const type = one.mode === 'import' ? 'module' : 'commonjs';
    const [site] = sitesFor(files, [one], { type });
    expect(site?.reach).toBe(reach);
  });
});
