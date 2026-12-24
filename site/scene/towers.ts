/** Chooses which threads are drawn and joins them into towers of blocks. */
import type { LayoutOptions } from './contract.ts';
import type { Fate, Piece, Thread } from './threads.ts';
import { WORDS } from './words.ts';

/** A block before it has a place, with the blocks that stand on it. */
export interface Stone extends Piece {
  readonly sites: readonly number[];
  readonly above: readonly Stone[];
}

export interface Tower {
  readonly foot: string;
  readonly fate: Fate;
  readonly threads: readonly Thread[];
}

const RANK: Readonly<Record<Fate, number>> = { falls: 0, leans: 1, stays: 2 };

const compare = (left: number, right: number): number => left - right;

/** All towers, the most affected first. The order of the call sites breaks a tie. */
export function towersOf(threads: readonly Thread[]): readonly Tower[] {
  const towers = [...Map.groupBy(threads, ({ foot }) => foot)].map(([foot, members]) => {
    const sorted = members.toSorted((left, right) => RANK[left.fate] - RANK[right.fate]);
    return { foot, fate: sorted[0]?.fate ?? 'stays', threads: sorted };
  });
  const order = (left: Tower, right: Tower): number =>
    RANK[left.fate] - RANK[right.fate] || right.threads.length - left.threads.length;
  return towers.toSorted(order);
}

/**
 * The most affected towers, and one that stands when there is one. More that stand are drawn only
 * when every affected call has its file, or else the picture would look calmer than the result.
 */
function chooseTowers(towers: readonly Tower[], most: number, files: number): readonly Tower[] {
  const standing = towers.filter(({ fate }) => fate === 'stays');
  const affected = towers.filter(({ fate }) => fate !== 'stays');
  const kept = affected.slice(0, standing.length > 0 && most > 1 ? most - 1 : most);
  const fallen = affected.reduce((total, { threads }) => total + threads.length, 0);
  const calm = affected.length === 0 ? most : Math.max(1, files - fallen);
  return [...kept, ...standing.slice(0, Math.min(calm, most - kept.length))];
}

/** Every tower keeps one file. The rest of the places go to the affected towers first. */
function shareFiles(towers: readonly Tower[], most: number): readonly Tower[] {
  const counts = towers.map(() => 1);
  const used = (): number => counts.reduce((total, count) => total + count, 0);
  const give = (from: readonly Tower[], cap: number): void => {
    for (let turn = 2; turn <= cap; turn += 1) {
      for (const tower of from) {
        const index = towers.indexOf(tower);
        const has = counts[index] ?? 1;
        if (used() < most && has < turn && has < tower.threads.length) counts[index] = has + 1;
      }
    }
  };
  give(
    towers.filter(({ fate }) => fate !== 'stays'),
    most,
  );
  give(towers, 2);
  return towers.map((tower, index) => ({ ...tower, threads: pick(tower, counts[index] ?? 1) }));
}

/** Prefers threads from files that are not shown yet, so that the picture is not one file. */
function pick(tower: Tower, count: number): readonly Thread[] {
  const seen = new Set<string>();
  const first: Thread[] = [];
  const later: Thread[] = [];
  for (const thread of tower.threads) {
    const name = `${thread.fate}/${thread.file.id.replace(/:\d+$/, '')}`;
    (seen.has(name) ? later : first).push(thread);
    seen.add(name);
  }
  const chosen = new Set([...first, ...later].slice(0, count));
  return tower.threads.filter((thread) => chosen.has(thread));
}

export function choose(
  towers: readonly Tower[],
  { maxFiles, maxTowers }: LayoutOptions,
): readonly Tower[] {
  const most = Math.max(1, Math.min(maxTowers, maxFiles));
  const files = Math.max(1, maxFiles);
  return shareFiles(chooseTowers(towers, most, files), files);
}

/** Collapses a long middle into one block, so that a path has at most `limit` pieces. */
function compress(pieces: readonly Piece[], limit: number): readonly Piece[] {
  if (pieces.length <= limit) return pieces;
  const below = pieces.slice(0, limit - 2);
  const hidden = pieces.slice(limit - 2, -1);
  const [first] = hidden;
  if (first === undefined) return pieces;
  const steps: Piece = {
    ...first,
    id: `steps/${hidden.map(({ id }) => id).join('/')}`,
    kind: 'inside',
    name: WORDS.steps(hidden.length),
    title: hidden.map(({ name }) => name).join(', then '),
    note: null,
    leans: hidden.some(({ leans }) => leans),
  };
  return [...below, steps, ...pieces.slice(-1)];
}

interface Column {
  readonly pieces: readonly Piece[];
  readonly sites: readonly number[];
}

/** Joins columns that share pieces from the bottom up into one tree of blocks. */
function join(columns: readonly Column[], depth: number): readonly Stone[] {
  const at = Map.groupBy(columns, ({ pieces }) => pieces[depth]?.id);
  return [...at.values()].flatMap((members) => {
    const piece = members[0]?.pieces[depth];
    if (piece === undefined) return [];
    const sites = members.flatMap((member) => member.sites).toSorted(compare);
    return [{ ...piece, sites, above: join(members, depth + 1) }];
  });
}

/** Two steps with one name, such as an entry file that passes a function on, are one tall block. */
function fold(stone: Stone): Stone {
  const above = stone.above.map(fold);
  const [only] = above;
  const same =
    above.length === 1 &&
    only !== undefined &&
    stone.kind === 'inside' &&
    only.kind !== 'file' &&
    only.name === stone.name &&
    only.leans === stone.leans;
  if (!same) return { ...stone, above };
  const title = `${only.title}, then ${stone.title}`;
  return { ...only, title, rows: only.rows + stone.rows, note: only.note ?? stone.note };
}

/** The blocks of one tower, with a path of at most `steps` pieces under each file. */
export function stonesOf(tower: Tower, steps: number): readonly Stone[] {
  const columns = tower.threads.map(({ pieces, file, sites }) => ({
    pieces: [...compress(pieces, steps), file],
    sites,
  }));
  return join(columns, 0).map(fold);
}
