import { describe, expect, it } from 'vitest';
import { usesIn } from './consumer-show.ts';

/** Title, code, expected uses without the import lines. */
type Row = readonly [string, string, readonly string[]];

const MADE: readonly Row[] = [
  [
    'result of a call',
    `const app = require('p')();\napp.get('/');\napp.locals.x = 1;`,
    [
      `1:12 call require('p') r[]`,
      '2:4 member app.get r[] > get',
      '3:4 member app.locals r[] > locals',
    ],
  ],
  [
    'instance',
    `import { Range } from 'p';\nnew Range('1').test('1');`,
    ['2:4 call Range i[Range]', '2:15 member Range().test i[Range] > test'],
  ],
  [
    'awaited result',
    `import { open } from 'p';\nconst file = await open();\nfile.close();`,
    ['2:19 call open i[open]', '3:5 member file.close i[open] > close'],
  ],
  [
    'chain over several lines',
    `import { z } from 'p';\nz.string()\n  .min(1)\n  .max(2);`,
    [
      '2:0 call z.string i[z.string]',
      '3:3 member z.string().min i[z.string] > min',
      '4:3 member z.string().min().max i[z.string] > max',
    ],
  ],
  [
    'destructured result',
    `import { get } from 'p';\nconst { data: { id }, ok } = await get();`,
    ['2:8 member data i[get] > data', '2:22 member ok i[get] > ok', '2:35 call get i[get]'],
  ],
  [
    'variable that is assigned again',
    `import { q } from 'p';\nlet query = q();\nquery = query.where(1);\nquery.limit(2);`,
    [
      '2:12 call q i[q]',
      '3:14 member query.where i[q] > where',
      '4:6 member query.limit i[q] > limit',
    ],
  ],
  [
    'calls below a property, but not reads of data',
    `import { get } from 'p';\nconst r = get();\nr.a.b;\nlog(r.a.b, r[0].c);\nr.a.b.run();`,
    [
      '2:10 call get i[get]',
      '3:2 member r.a i[get] > a',
      '3:4 member r.a.b i[get] > b',
      '4:6 member r.a i[get] > a',
      '5:2 member r.a i[get] > a',
      '5:6 member r.a.b.run i[get] > run',
    ],
  ],
  [
    'elements of a result',
    `import { list } from 'p';\nfor (const one of list()) one.run();`,
    ['2:18 call list i[list]', '2:30 member one.run i[list] > run'],
  ],
  [
    'promise methods are not uses',
    `import { a } from 'p';\na().then(f).catch(g);`,
    ['2:0 call a i[a]'],
  ],
  [
    'value of a promise callback',
    `import { a } from 'p';\na().then((r) => r.json());`,
    ['2:0 call a i[a]', '2:18 member r.json i[a] > json'],
  ],
  [
    'member of a tagged template',
    `import { t } from 'p';\nt\`x\`.run();`,
    ['2:0 call t i[t]', '2:5 member t``.run i[t] > run'],
  ],
];

const HANDED: readonly Row[] = [
  [
    'calls on parameters, but not reads',
    `const app = require('p')();\napp.get('/', (req, res) => { res.send(req.body); });`,
    [
      `1:12 call require('p') r[]`,
      '2:4 member app.get r[] > get',
      '2:33 member res.send r[] > send',
    ],
  ],
  [
    'handler declared elsewhere in the file',
    `import p from 'p';\nfunction handle(ctx) { ctx.reply(1); }\np.on('x', handle);`,
    ['2:27 member ctx.reply i[default.on] > reply', '3:0 call p.on i[default.on]'],
  ],
  [
    'parameter with a type of the package',
    `import type { Response } from 'p';\nexport function h(res: Response | null) { res.send(res.x); }`,
    ['2:46 member res.send i[Response] > send'],
  ],
  [
    'injected service',
    `import { Db } from 'p';\nclass S { constructor(private db: Db) {} run() { this.db.find(); } }`,
    ['2:57 member this.db.find i[Db] > find'],
  ],
  [
    'argument of a local function',
    `import { make } from 'p';\nfunction setup(app) { app.use(1); }\nsetup(make());`,
    ['2:26 member app.use i[make] > use', '3:6 call make i[make]'],
  ],
  ['callback of an unknown function', `import { a } from 'p';\nother((x) => x.run());`, []],
];

const KEPT: readonly Row[] = [
  [
    'field of a class',
    `import { LRU } from 'p';\nclass S { cache = new LRU(); #own = new LRU(); get(k) { return this.cache.get(k) ?? this.#own.peek(k); } }`,
    [
      '2:22 call LRU i[LRU]',
      '2:40 call LRU i[LRU]',
      '2:74 member this.cache.get i[LRU] > get',
      '2:94 member this.#own.peek i[LRU] > peek',
    ],
  ],
  [
    'field set in the constructor',
    `import { LRU } from 'p';\nclass S { constructor() { this.c = new LRU(); } run() { [1].map(() => this.c.get()); } }`,
    ['2:39 call LRU i[LRU]', '2:77 member this.c.get i[LRU] > get'],
  ],
  [
    'inherited methods',
    `import { Base } from 'p';\nclass A extends Base { own() {} run() { this.own(); this.emit(1); super.run(); } }\nnew A().on();\nnew A().own();`,
    [
      '2:16 read Base i[Base]',
      '2:57 member this.emit i[Base] > emit',
      '2:72 member super.run i[Base] > run',
      '3:8 member A().on i[Base] > on',
    ],
  ],
  [
    'property of an object',
    `import { a } from 'p';\nconst lib = { a, make: () => a.b() };\nlib.a();\nlib.make().c();`,
    [
      '2:14 read a i[a]',
      '2:29 call a.b i[a.b]',
      '3:0 call lib.a i[a]',
      '4:11 member lib.make().c i[a.b] > c',
    ],
  ],
  [
    'property set later',
    `const lib = {};\nlib.p = require('p');\nlib.p.x();`,
    [`2:8 read require('p') r[]`, '3:0 call lib.p.x r[x]'],
  ],
  [
    'result of a local function',
    `import { make } from 'p';\nfunction build() { return make(); }\nbuild().run();`,
    ['2:26 call make i[make]', '3:8 member build().run i[make] > run'],
  ],
  [
    'frozen object',
    `import { a } from 'p';\nconst o = Object.freeze({ x: a() });\no.x.y();`,
    ['2:29 call a i[a]', '3:4 member o.x.y i[a] > y'],
  ],
  [
    'a cycle ends',
    `import { a } from 'p';\nlet x = a.b;\nx = x.next;\nconst o = { ...o, o };\no.o.z;\nclass C extends C {}\nnew C().q();`,
    [],
  ],
];

describe('values that came out of the package', () => {
  it.each([...MADE, ...HANDED, ...KEPT])('%s', (_, code, expected) => {
    expect(usesIn(code)).toEqual(expected);
  });

  it('shortens a long chain in the middle', () => {
    const names = usesIn(`import { z } from 'p';\nz.a()${'.lengthen()'.repeat(20)}.last();`);
    const last = names.at(-1)?.split(' ')[2] ?? '';
    expect(last).toMatch(/^z\.a\(\)\.lengthen.*\.\.\..*\.last$/);
    expect(last.length).toBeLessThanOrEqual(80);
  });

  it('survives long chains and refuses nesting without end', () => {
    const chain = (count: number) => `require('p')${'.a()'.repeat(count)};`;
    expect(usesIn(chain(500))).toHaveLength(500);
    expect(usesIn(chain(100_000))).toEqual([]);
  });
});
