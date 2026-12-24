/** Gives every block a place. Works in whole quarters of a grid unit, so it is exact. */
import type { Block, BlockKind } from './contract.ts';
import { measure, roomIn, shorten, shortenAll, widthFor } from './labels.ts';
import type { Fate } from './threads.ts';
import type { Stone } from './towers.ts';
import { WORDS } from './words.ts';

const QUARTERS = 4;

const LEAST: Readonly<Record<BlockKind, number>> = {
  file: 9,
  import: 9,
  inside: 9,
  base: 12,
  changed: 9,
  crate: 18,
  gap: 11,
};

export interface Column {
  readonly fate: Fate;
  readonly stones: readonly Stone[];
}

/** Everything that stands, from left to right. */
export interface Ground {
  readonly left: readonly Stone[];
  readonly columns: readonly Column[];
  readonly right: readonly Stone[];
  readonly base: Stone | null;
}

export interface Space {
  /** Longest label, in characters, before it is shortened. */
  readonly label: number;
  /** Least quarters kept free on the side where blocks fall. More when `most` leaves room. */
  readonly fall: number;
  /** Widest structure that still has a readable size, in quarters. */
  readonly most: number;
  /** Quarters between a loose tower and one that stands. */
  readonly gap: number;
  /** Towers are widened up to this many quarters while the whole stays under `calm`. */
  readonly tower: number;
  readonly calm: number;
}

/** Blocks with their full names. `letter` shortens them once the layout is chosen. */
export interface Placed {
  readonly blocks: readonly Block[];
  readonly rests: readonly (readonly [string, string])[];
  readonly columns: number;
  readonly rows: number;
}

/** A small stable number for a key, so that blocks differ a little and always the same way. */
function shade(key: string, sides: number): number {
  let hash = 7;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) % 65_521;
  }
  return hash % sides;
}

/** `and 14 more`, on a block that stands for several. A package name can follow. */
const COUNT = /^and \d+ more(?=$| in )/;

function ownWidth(stone: Stone, label: number): number {
  /** On a phone a note has the least size that can be read, and is as wide as a label. */
  const note = stone.note === null ? 0 : measure(stone.note);
  const name = measure(stone.name);
  /** A count is short, and cutting it would hide the number. */
  const count = measure(COUNT.exec(stone.note ?? '')?.[0] ?? '');
  const least = stone.id.startsWith('steps/') ? name : count;
  const cells = Math.max(least, Math.min(Math.max(name, note), label));
  return Math.max(LEAST[stone.kind], Math.ceil(widthFor(cells) * QUARTERS));
}

/** The width that a block needs so that everything above it stands on it. */
function need(stone: Stone, label: number): number {
  const above = stone.above.reduce((total, one) => total + need(one, label), 0);
  return Math.max(ownWidth(stone, label), above);
}

interface Span {
  readonly x: number;
  readonly width: number;
}

/** The part of a span that a block fills. Blocks in a tower are not all the same width. */
function inset(stone: Stone, span: Span, own: number, isRoot: boolean): Span {
  const spare = span.width - own;
  if (isRoot || spare <= 0) return span;
  const side = shade(stone.id, 2);
  const isSlim = (stone.kind === 'file' || stone.kind === 'gap') && stone.above.length < 2;
  if (!isSlim) {
    const cut = Math.min(spare, 1);
    return { x: span.x + side * cut, width: span.width - cut };
  }
  const width = Math.min(span.width, Math.max(own, Math.ceil(span.width * 0.62)));
  const free = span.width - width;
  return { x: span.x + Math.min(free, Math.floor(free / 2) + side * (free % 2)), width };
}

function shares(stones: readonly Stone[], width: number, label: number): readonly number[] {
  const needs = stones.map((stone) => need(stone, label));
  const spare = width - needs.reduce((total, one) => total + one, 0);
  const each = Math.floor(spare / needs.length);
  return needs.map((one, index) => one + each + (index < spare - each * needs.length ? 1 : 0));
}

class Mason {
  readonly blocks: Block[] = [];
  readonly rests: (readonly [string, string])[] = [];
  readonly #used = new Map<string, number>();
  readonly #label: number;

  constructor(label: number) {
    this.#label = label;
  }

  #key(id: string): string {
    const times = (this.#used.get(id) ?? 0) + 1;
    this.#used.set(id, times);
    return times === 1 ? id : `${id}~${times}`;
  }

  lay(stone: Stone, span: Span, row: number): string {
    const key = this.#key(stone.id);
    this.blocks.push({
      key,
      kind: stone.kind,
      label: stone.name,
      title: stone.title,
      note: stone.note,
      x: span.x / QUARTERS,
      width: span.width / QUARTERS,
      row,
      rows: stone.rows,
      loose: stone.loose,
      leans: stone.leans,
      sites: stone.sites,
    });
    return key;
  }

  /** Lays a block and everything on it. Returns its key. */
  build(stone: Stone, span: Span, row: number, isRoot: boolean): string {
    const own = ownWidth(stone, this.#label);
    const key = this.lay(stone, inset(stone, span, own, isRoot), row);
    let x = span.x;
    shares(stone.above, span.width, this.#label).forEach((width, index) => {
      const upper = stone.above[index];
      if (upper !== undefined) {
        this.rests.push([this.build(upper, { x, width }, row + stone.rows, false), key]);
      }
      x += width;
    });
    return key;
  }
}

/** The package name goes first when a note is too long, because the word before it says more. */
function shortNote(note: string, room: number): string {
  if (measure(note) <= room) return note;
  if (note.startsWith(WORDS.changed)) return WORDS.changed;
  return COUNT.exec(note)?.[0] ?? shorten(note, room);
}

/** Shortens the text on all blocks of a picture to the room they have. */
export function letter(blocks: readonly Block[]): readonly Block[] {
  const roomOn = ({ width }: Block): number => Math.max(roomIn(width), 1);
  const labels = shortenAll(blocks.map((block) => [block.label, roomOn(block)]));
  return blocks.map((block, index) => ({
    ...block,
    label: labels[index] ?? block.label,
    note: block.note === null ? null : shortNote(block.note, roomOn(block)),
  }));
}

/** Loose towers need room to topple, so that they do not lean on one that stands. */
function gapBetween(left: Fate, right: Fate, loose: number): number {
  if (left === 'stays' && right === 'stays') return 1;
  return left === 'falls' && right === 'falls' ? 3 : loose;
}

interface Sides {
  readonly before: number;
  readonly after: number;
}

function freeSides(ground: Ground, fall: number): Sides {
  const falls = ground.columns.some(({ fate }) => fate === 'falls');
  if (!falls) {
    const leansLast = ground.columns.at(-1)?.fate === 'leans';
    return { before: 1, after: leansLast ? 3 : 1 };
  }
  const stands = ground.columns.some(({ fate }) => fate !== 'falls');
  return { before: fall, after: stands || ground.right.length > 0 ? 1 : Math.ceil(fall / 2) };
}

/** Widens narrow towers while there is room, because a slim tower looks like a mistake. */
function widen(needs: readonly number[], fixed: number, space: Space): readonly number[] {
  const widths = [...needs];
  let total = fixed + widths.reduce((sum, one) => sum + one, 0);
  while (total < space.calm) {
    const least = Math.min(...widths);
    const index = widths.indexOf(least);
    if (index === -1 || least >= space.tower) break;
    widths[index] = least + 1;
    total += 1;
  }
  return widths;
}

const FOOT_GAP = 2;
/** A block that falls beside the structure needs about this many quarters to lie down. */
const MOST_FREE = 13;
const total = (numbers: readonly number[]): number => numbers.reduce((sum, one) => sum + one, 0);

interface Widths {
  readonly towers: readonly number[];
  /** Room after each tower. */
  readonly gaps: readonly number[];
  readonly before: number;
  readonly after: number;
}

function widthsOf(ground: Ground, space: Space): Widths {
  const { before, after } = freeSides(ground, space.fall);
  const gaps = ground.columns.map(({ fate }, index) => {
    const next = ground.columns[index + 1];
    return next === undefined ? 0 : gapBetween(fate, next.fate, space.gap);
  });
  const beside = [...ground.left, ...ground.right].map(
    (stone) => ownWidth(stone, space.label) + FOOT_GAP,
  );
  const needs = ground.columns.map(({ stones }) =>
    total(stones.map((stone) => need(stone, space.label))),
  );
  const fixed = before + after + total(beside) + total(gaps);
  const towers = widen(needs, fixed, space);
  const falls = ground.columns.some(({ fate }) => fate === 'falls');
  const spare = falls ? Math.max(0, space.most - fixed - total(towers)) : 0;
  return { towers, gaps, before: before + Math.min(spare, MOST_FREE - before), after };
}

/** Blocks that stand alone at the foot of the structure. Returns where the next one starts. */
function layBeside(mason: Mason, stones: readonly Stone[], from: number, label: number): number {
  let x = from;
  for (const stone of stones) {
    const width = ownWidth(stone, label);
    mason.build(stone, { x, width }, 0, true);
    x += width + FOOT_GAP;
  }
  return x;
}

export function place(ground: Ground, space: Space): Placed {
  const mason = new Mason(space.label);
  const { towers, gaps, before, after } = widthsOf(ground, space);
  const start = layBeside(mason, ground.left, before, space.label);
  const row = ground.base?.rows ?? 0;
  const roots: string[] = [];
  let x = start;
  ground.columns.forEach(({ stones }, index) => {
    const width = towers[index] ?? 0;
    let inner = x;
    shares(stones, width, space.label).forEach((share, position) => {
      const stone = stones[position];
      if (stone !== undefined)
        roots.push(mason.build(stone, { x: inner, width: share }, row, true));
      inner += share;
    });
    x += width + (gaps[index] ?? 0);
  });
  if (ground.base !== null) {
    const key = mason.lay(ground.base, { x: start - 1, width: x - start + 2 }, 0);
    for (const root of roots) mason.rests.push([root, key]);
  }
  const end = layBeside(mason, ground.right, x + FOOT_GAP, space.label) - FOOT_GAP;
  const rows = Math.max(1, ...mason.blocks.map((block) => block.row + block.rows));
  return {
    blocks: mason.blocks,
    rests: mason.rests,
    columns: (end + after) / QUARTERS,
    rows,
  };
}
