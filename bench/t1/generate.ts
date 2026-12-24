/**
 * Plants one change in a small package, gives the package the form of one module system or
 * bundler, and writes a consumer for it. The expected result follows from the construction.
 */
import { readManifest } from '../../src/acquire/manifest.ts';
import type { ImportMode, PackageFiles, SourceFile } from '../../src/core/model.ts';
import type { ChangeKind, ResultKind } from '../../src/core/result.ts';
import {
  addedBranch,
  defaultArgument,
  formatOnly,
  literal,
  moduleConstant,
  renameLocals,
  renamePrivate,
} from './bodies.ts';
import { type BundleFormat, esbuildBundle, rollupBundle } from './bundles.ts';
import { baseMethod, classMethod, getter } from './classes.ts';
import { type Context, contextOf } from './frame.ts';
import { changedCallee, freeName, movedFile, reexportTarget } from './links.ts';
import {
  type ConsumerKind,
  finalName,
  type Line,
  ownerOf,
  type Plant,
  type Program,
} from './program.ts';
import { commonJs, esm, type Files, umd } from './shapes.ts';
import { typeScript } from './tsc.ts';

interface Change {
  readonly name: string;
  readonly variants: number;
  readonly plant: (context: Context) => Plant;
}

const CHANGES: readonly Change[] = [
  { name: 'literal', variants: 2, plant: literal },
  { name: 'added branch', variants: 2, plant: addedBranch },
  { name: 'default argument', variants: 2, plant: defaultArgument },
  { name: 'changed callee', variants: 2, plant: changedCallee },
  { name: 'module constant', variants: 2, plant: moduleConstant },
  { name: 'free name resolution', variants: 2, plant: freeName },
  { name: 'getter', variants: 3, plant: getter },
  { name: 'class method', variants: 2, plant: classMethod },
  { name: 'base class method', variants: 2, plant: baseMethod },
  { name: 're-export target', variants: 2, plant: reexportTarget },
  { name: 'moved file', variants: 2, plant: movedFile },
  {
    name: 'rename only',
    variants: 2,
    plant: (context) => (context.variant === 0 ? renameLocals(context) : renamePrivate(context)),
  },
  { name: 'format only', variants: 2, plant: formatOnly },
];

interface Shape {
  readonly name: string;
  readonly single: boolean;
  /** The module system of the published package for one variant. */
  readonly mode: (variant: number) => ImportMode;
  readonly render: (program: Program, variant: number) => Promise<Files> | Files;
}

const always = (mode: ImportMode) => (): ImportMode => mode;
/** Bundlers publish both forms, so the variants take turns. */
const inTurn = (variant: number): ImportMode => (variant % 2 === 0 ? 'require' : 'import');
const formatOf = (variant: number): BundleFormat => (inTurn(variant) === 'require' ? 'cjs' : 'esm');
const form = (variant: number): { readonly star: boolean } => ({ star: variant % 2 === 1 });

const SHAPES: readonly Shape[] = [
  {
    name: 'ESM',
    single: false,
    mode: always('import'),
    render: (program, variant) => esm(program, form(variant)),
  },
  {
    name: 'CommonJS',
    single: false,
    mode: always('require'),
    render: (program, variant) => commonJs(program, form(variant)),
  },
  {
    name: 'TypeScript output',
    single: false,
    mode: always('require'),
    render: (program, variant) => typeScript(program, form(variant)),
  },
  {
    name: 'esbuild bundle',
    single: true,
    mode: inTurn,
    render: (program, variant) => esbuildBundle(esm(program, form(0)), formatOf(variant)),
  },
  {
    name: 'Rollup bundle',
    single: true,
    mode: inTurn,
    render: (program, variant) => rollupBundle(esm(program, form(0)), formatOf(variant)),
  },
  {
    name: 'UMD',
    single: true,
    mode: always('require'),
    render: (program, variant) =>
      variant % 2 === 0 ? umd(program) : rollupBundle(esm(program, form(0)), 'umd'),
  },
];

export interface ExpectedSite {
  readonly line: number;
  readonly reach: Line['reach'];
}

export interface PlantedCase {
  readonly id: string;
  readonly change: string;
  readonly shape: string;
  readonly consumer: ConsumerKind;
  readonly mode: ImportMode;
  readonly before: PackageFiles;
  readonly after: PackageFiles;
  readonly app: SourceFile;
  /** Name that each line of the user's file binds, for the check by running it. */
  readonly binds: readonly string[];
  readonly expect: {
    readonly kind: ResultKind;
    readonly sites: readonly ExpectedSite[];
    /** Null when the specification does not say which unit stands for the change. */
    readonly changed: readonly string[] | null;
    readonly change: ChangeKind | null;
  };
}

export const PACKAGE = 'planted';

function packOf(files: Files, version: string, single: boolean, mode: ImportMode): PackageFiles {
  const manifest = JSON.stringify({
    name: PACKAGE,
    version,
    main: single ? 'dist/index.js' : 'index.js',
    type: mode === 'import' ? 'module' : 'commonjs',
  });
  return {
    name: PACKAGE,
    version,
    manifest: readManifest(manifest, PACKAGE, version),
    files: new Map(Object.entries({ 'package.json': manifest, ...files })),
    assets: [],
    refused: [],
  };
}

/** Writes the user's file. Even variants import names, odd ones the whole package. */
function appOf(lines: readonly Line[], mode: ImportMode, variant: number): SourceFile {
  const names = new Set<string>();
  const whole = variant % 2 === 1;
  const body = lines.map(({ bind, text }) => {
    const right = text((name) => {
      names.add(name);
      return whole ? `kit.${name}` : name;
    });
    return `const ${bind} = ${right};`;
  });
  const list = whole ? 'kit' : `{ ${[...names].join(', ')} }`;
  const head =
    mode === 'import'
      ? `import ${whole ? '* as kit' : list} from '${PACKAGE}';`
      : `const ${list} = require('${PACKAGE}');`;
  const path = mode === 'import' ? 'app.mjs' : 'app.cjs';
  return { path, text: `${[head, ...body].join('\n')}\n` };
}

function kindOf(lines: readonly Line[], changed: Plant['changed']): ResultKind {
  if (lines.some((one) => one.reach === 'exact')) return 'reaches';
  if (lines.some((one) => one.reach === 'name')) return 'may_reach';
  return changed === null || changed.length > 0 ? 'no_path' : 'unchanged';
}

/** `Type.member` in the file that declares `Type`, or in the bundle. */
function idIn(program: Program, single: string | null, qualified: string): string {
  const owner = qualified.split('.')[0] ?? qualified;
  const file = single ?? ownerOf(program.modules, owner)?.file ?? '';
  const rest = qualified.slice(owner.length);
  return `${file}#${finalName(program.modules, owner)}${rest}`;
}

const singleFile = (files: Files): string | null => {
  const names = Object.keys(files);
  return names.length === 1 ? (names[0] ?? null) : null;
};

async function casesOf(
  change: Change,
  shape: Shape,
  variant: number,
  seed: number,
): Promise<readonly PlantedCase[]> {
  const plant = change.plant(contextOf(seed, variant));
  const mode = shape.mode(variant);
  const [before, after] = await Promise.all([
    shape.render(plant.before, variant),
    shape.render(plant.after, variant),
  ]);
  const changed =
    plant.changed?.map((name) => idIn(plant.after, singleFile(after), name)).sort() ?? null;
  return Object.entries(plant.consumers).map(([kind, lines]) => ({
    id: `${change.name} ${variant}, ${shape.name}, ${kind}`,
    change: change.name,
    shape: shape.name,
    consumer: kind as ConsumerKind,
    mode,
    before: packOf(before, '1.0.0', shape.single, mode),
    after: packOf(after, '1.0.1', shape.single, mode),
    app: appOf(lines, mode, variant),
    binds: lines.map((one) => one.bind),
    expect: {
      kind: kindOf(lines, plant.changed),
      sites: lines.map((one, index) => ({ line: index + 2, reach: one.reach })),
      changed,
      // A bundler resolves names itself, so there only a missing name is still a missing name.
      change: shape.single && plant.change !== 'now_resolves' ? null : plant.change,
    },
  }));
}

/** Every change in every shape. The seed picks the names and the style of the functions. */
export async function generateCases(seed = 1): Promise<readonly PlantedCase[]> {
  const jobs = CHANGES.flatMap((change, row) =>
    SHAPES.flatMap((shape, column) =>
      Array.from({ length: change.variants }, (_, variant) =>
        casesOf(change, shape, variant, seed * 1000 + row * 50 + column * 5 + variant),
      ),
    ),
  );
  return (await Promise.all(jobs)).flat();
}
