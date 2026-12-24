/** Turns a result into a structure of blocks. The graph decides which blocks can fall. */
import type { PackageResult, PathStep } from '../../src/core/result.ts';
import { isOpenEnded, withoutCaller } from '../../src/render/open.ts';
import type { BuildStructure, LayoutOptions, Structure } from './contract.ts';
import { sentenceFor } from './describe.ts';
import { clean, isCut, roomIn } from './labels.ts';
import { type Column, type Ground, letter, type Placed, place, type Space } from './layout.ts';
import { changedPiece, cratePiece, sharedChanges, threadsOf, unitKey } from './threads.ts';
import { choose, type Stone, stonesOf, type Tower, towersOf } from './towers.ts';
import { WORDS } from './words.ts';

const MOST_BLOCKS = 24;

interface Scope {
  /** Widest structure and highest structure, in grid units. */
  readonly columns: number;
  readonly rows: number;
  readonly space: Omit<Space, 'label'>;
  /** Red blocks that nothing stands on, beside the towers. */
  readonly beside: number;
  /** Pieces under a file and length of a label, from generous to tight. */
  readonly sizes: readonly (readonly [steps: number, label: number])[];
}

const WIDE: Scope = {
  columns: 17.5,
  rows: 7,
  space: { fall: 13, most: 70, gap: 5, tower: 16, calm: 50 },
  beside: 2,
  sizes: [
    [5, 26],
    [5, 20],
    [4, 20],
    [5, 16],
    [4, 16],
    [3, 16],
    [4, 13],
    [3, 13],
    [3, 10],
  ],
};

const NARROW: Scope = {
  columns: 9,
  rows: 6,
  space: { fall: 3, most: 36, gap: 3, tower: 12, calm: 30 },
  beside: 1,
  sizes: [
    [4, 18],
    [4, 15],
    [4, 13],
    [3, 13],
    [4, 11],
    [3, 11],
    [4, 10],
    [4, 9],
    [3, 9],
  ],
};

const scopeOf = ({ maxTowers }: LayoutOptions): Scope => (maxTowers < 3 ? NARROW : WIDE);

/** The shared unit at the bottom: one that a drawn path ends on, or else the first. */
function baseUnit(result: PackageResult): PathStep | null {
  const ends = new Set(
    result.callSites.flatMap(({ path }) => {
      const end = path.at(-1);
      return end === undefined || path.length < 2 ? [] : [unitKey(end)];
    }),
  );
  return result.foundation.find((unit) => ends.has(unitKey(unit))) ?? result.foundation[0] ?? null;
}

function baseStone(result: PackageResult, unit: PathStep | null): Stone | null {
  if (unit === null) return null;
  const more = result.foundation.length - 1;
  return {
    id: `base/${unitKey(unit)}`,
    kind: 'base',
    name: clean(unit.label),
    title: result.foundation.map(({ label }) => clean(label)).join(', '),
    note: more === 0 ? null : WORDS.more(more),
    rows: 1,
    loose: false,
    leans: false,
    sites: [],
    above: [],
  };
}

/**
 * Changed units that no call reaches. A call names only one of the units it reaches, so with
 * more than one the others are not known, and none is shown.
 */
function untouched(result: PackageResult): readonly Stone[] {
  if (result.callSites.some(({ reached }) => reached > 1)) return [];
  const touched = new Set(
    result.callSites.map((site) => (isOpenEnded(result, site) ? 0 : site.changed)),
  );
  const lonely = new Set(withoutCaller(result).map(unitKey));
  return result.changed.flatMap((unit, index) => {
    if (touched.has(index)) return [];
    const piece = changedPiece(unit, result.package);
    const note = lonely.has(unitKey(unit)) ? WORDS.noCaller : piece.note;
    return [{ ...piece, note, sites: [], above: [] }];
  });
}

/** Shows up to `most` red blocks. The last one stands for all that do not fit. */
function gather(stones: readonly Stone[], most: number): readonly Stone[] {
  const [first] = stones;
  if (stones.length <= most || first === undefined || most === 0) return stones.slice(0, most);
  const rest = stones.length - most;
  const last = stones[most - 1] ?? first;
  const title = stones
    .slice(most - 1)
    .map(({ name }) => name)
    .join(', ');
  return [...stones.slice(0, most - 1), { ...last, title, note: WORDS.more(rest) }];
}

interface Plan {
  readonly towers: readonly Tower[];
  readonly beside: number;
  readonly steps: number;
  readonly space: Space;
}

function groundOf(result: PackageResult, plan: Plan, base: Stone | null): Ground {
  if (result.kind === 'cannot_read' && plan.towers.length === 0) {
    const crate: Stone = { ...cratePiece(result), sites: [], above: [] };
    return { left: [], columns: [{ fate: 'stays', stones: [crate] }], right: [], base: null };
  }
  const columns: readonly Column[] = plan.towers.map((tower) => ({
    fate: tower.fate,
    stones: stonesOf(tower, plan.steps),
  }));
  const beside = gather(untouched(result), plan.beside);
  const calm = columns.every(({ fate }) => fate === 'stays');
  const left = calm ? beside.slice(0, 1) : [];
  return { left, columns, right: beside.slice(left.length), base };
}

const fits = ({ blocks, columns, rows }: Placed, scope: Scope): boolean =>
  blocks.length <= MOST_BLOCKS && columns <= scope.columns && rows <= scope.rows;

/** Below this many characters a name that is cut says too little. Fewer files are better then. */
const READABLE = 13;

const isReadable = ({ blocks, label: room, files }: Layout): boolean =>
  files === 1 ||
  room >= READABLE ||
  !blocks.some(
    ({ kind, label, width }) =>
      (kind === 'file' || kind === 'import') && isCut(label, roomIn(width)),
  );

interface Layout extends Placed {
  readonly towers: readonly Tower[];
  /** False when red blocks that nothing stands on had no room. */
  readonly beside: boolean;
  readonly label: number;
  readonly files: number;
  readonly hiddenTowers: number;
}

/** Tries generous layouts first. Files go last, because they are what the reader looks for. */
function* layouts(result: PackageResult, options: LayoutOptions): Generator<Layout> {
  const scope = scopeOf(options);
  const least = result.kind === 'no_path' ? 1 : 0;
  const base = result.kind === 'cannot_read' ? null : baseUnit(result);
  const bottom = baseStone(result, base);
  const all = towersOf(threadsOf(result, base === null ? null : unitKey(base)));
  for (let maxFiles = Math.max(1, options.maxFiles); maxFiles > 0; maxFiles -= 1) {
    const towers = choose(all, { ...options, maxFiles });
    const hiddenTowers = all.length - towers.length;
    for (let beside = scope.beside; beside >= least; beside -= 1) {
      for (const [steps, label] of scope.sizes) {
        const plan: Plan = { towers, beside, steps, space: { ...scope.space, label } };
        const placed = place(groundOf(result, plan, bottom), plan.space);
        yield { ...placed, towers, beside: beside > 0, label, files: maxFiles, hiddenTowers };
      }
    }
  }
}

const EMPTY: Layout = {
  blocks: [],
  rests: [],
  columns: 1,
  rows: 1,
  towers: [],
  beside: false,
  label: 0,
  files: 0,
  hiddenTowers: 0,
};

/** Changed units that neither have a block nor are counted on one. */
function hiddenChanges(result: PackageResult, { towers, beside }: Layout): number {
  const roots = towers.filter(({ threads }) => threads[0]?.pieces[0]?.kind === 'changed').length;
  const counted = roots + sharedChanges(result);
  return result.changed.length - counted - (beside ? untouched(result).length : 0);
}

export const buildStructure: BuildStructure = (result, options): Structure => {
  const scope = scopeOf(options);
  let layout = EMPTY;
  for (const next of layouts(result, options)) {
    layout = next;
    if (fits(next, scope) && isReadable(next)) break;
  }
  const shown = new Set(layout.blocks.flatMap(({ kind, sites }) => (kind === 'file' ? sites : [])));
  return {
    result: result.kind,
    blocks: letter(layout.blocks),
    rests: layout.rests,
    columns: layout.columns,
    rows: layout.rows,
    hiddenSites: result.callSites.length - shown.size,
    hiddenTowers: layout.hiddenTowers,
    description: sentenceFor(result, hiddenChanges(result, layout)),
  };
};
