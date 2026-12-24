import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DependencyPair, SurfaceInput, Use } from '../../src/core/model.ts';
import type { SurfaceFinding } from '../../src/core/result.ts';
import { recorded } from './packages.ts';
import { changedIds, compareFor, imported, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const surface = vi.hoisted(() => ({ findings: [] as readonly SurfaceFinding[] }));
vi.mock('../../src/core/surface.ts', () => ({
  compareSurface: ({ before, after, scan, exportNames }: SurfaceInput) => {
    const specifier = scan.uses[0]?.specifier ?? '';
    const gone = [before, after].map((one) => exportNames(one, specifier, 'import'));
    return gone[0]?.has('default') === true && gone[1]?.has('default') === false
      ? surface.findings
      : [];
  },
}));

interface Case {
  readonly id: string;
  readonly package: string;
  readonly from: string;
  readonly to: string;
  readonly pins: readonly { readonly name: string; readonly from: string; readonly to: string }[];
  readonly expect: {
    readonly kind: string;
    readonly callSites: readonly { readonly reach: string; readonly changed: string | null }[];
    readonly changed: readonly string[];
  };
}

const CASES: readonly Case[] = JSON.parse(
  readFileSync(new URL('../../bench/t3/cases.json', import.meta.url), 'utf8'),
);

const at = (specifier: string, name: string, ...members: string[]): Use => ({
  ...use(name),
  specifier,
  members,
});

/** What the code of each case uses, written by hand in the order of its lines. */
const USES: Readonly<Record<string, readonly Use[]>> = {
  'picomatch-parens': [use('picomatch'), use('picomatch.scan')],
  'lodash-from-pairs': [at('lodash/fromPairs', 'fromPairs'), at('lodash/debounce', 'debounce')],
  'lodash-template': [at('lodash/template', 'template')],
  'lodash-untouched': [at('lodash/debounce', 'debounce'), at('lodash/groupBy', 'groupBy')],
  'jsonwebtoken-jws': [use('jsonwebtoken.sign'), use('jsonwebtoken.decode')],
  'semver-satisfies': [use('semver.satisfies'), use('semver.valid')],
  'bytes-nan': [use('bytes'), use('bytes.format')],
  'jsonpointer-null': [use('jsonpointer.get'), use('jsonpointer.set')],
  'cookie-serialize': [use('cookie.serialize'), use('cookie.parse')],
  'postcss-value-parser-stringify': [
    use('postcss-value-parser.stringify'),
    use('postcss-value-parser.unit'),
  ],
  'ini-parse': [use('ini.parse'), use('ini.stringify')],
  'query-string-fragment': [
    imported('query-string.default.stringifyUrl'),
    imported('query-string.default.parse'),
  ],
  'ms-format-only': [use('ms')],
  'yup-new-export': [imported('yup.string')],
  'lru-cache-default': [imported('lru-cache.default')],
  'dotenv-minified': [use('dotenv.config')],
};

/** No copy of these is kept here. `make releases` checks all cases on the published files. */
const NOT_RECORDED = [
  'lodash-main',
  'immer-map-nan',
  'mime-all-extensions',
  'commander-negative-number',
  'micromatch-braces',
  'set-value-unsafe-key',
  'url-parse-control-characters',
  'hoek-shallow-defaults',
];

describe('published releases', () => {
  beforeEach(() => {
    surface.findings = [
      {
        change: 'removed_export',
        specifier: 'lru-cache',
        name: 'default',
        before: null,
        after: null,
        uses: [],
      },
    ];
  });

  it('covers every case', () => {
    const known = [...Object.keys(USES), ...NOT_RECORDED].sort();
    expect(known).toEqual(CASES.map(({ id }) => id).sort());
  });

  it.each(CASES.filter(({ id }) => !NOT_RECORDED.includes(id)))('$id', (one) => {
    const dependencies: readonly DependencyPair[] = one.pins.map(({ name, from, to }) => ({
      before: recorded(name, from),
      after: recorded(name, to),
    }));
    const [before, after] = [recorded(one.package, one.from), recorded(one.package, one.to)];
    const result = compareFor(USES[one.id] ?? [], before, after, { dependencies });
    expect(result.kind).toBe(one.expect.kind);
    expect(changedIds(result)).toEqual(one.expect.changed);
    if (one.expect.callSites.length === 0) return;
    const sites = result.callSites.map(({ reach, changed }) => ({
      reach,
      changed: changed === null ? null : (result.changed[changed]?.id ?? 'unknown'),
    }));
    expect(sites).toEqual(one.expect.callSites.map(({ reach, changed }) => ({ reach, changed })));
  });

  it('names the reason and the file when a package cannot be read', () => {
    const pair = [recorded('dotenv', '18.0.8'), recorded('dotenv', '18.0.9')] as const;
    const { reason, detail } = compareFor([use('dotenv.config')], ...pair);
    expect([reason, detail]).toEqual(['minified', 'dist/index.cjs']);
  });

  it('says which name resolves now', () => {
    const pair = [recorded('lodash', '4.18.0'), recorded('lodash', '4.18.1')] as const;
    const { changed } = compareFor([at('lodash/fromPairs', 'fromPairs')], ...pair);
    expect(changed[0]).toMatchObject({ changes: ['now_resolves'], names: ['baseAssignValue'] });
  });

  it('points at the first line that differs', () => {
    const pair = [recorded('picomatch', '4.0.6'), recorded('picomatch', '4.0.7')] as const;
    const { changed } = compareFor([use('picomatch')], ...pair);
    expect([changed[0]?.before.line, changed[0]?.after.line]).toEqual([1178, 1181]);
  });
});
