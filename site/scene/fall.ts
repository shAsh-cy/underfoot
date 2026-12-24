/**
 * Plans a fall and judges it. The structure decides which blocks move, and physics only performs.
 * All sizes here are in world units: one grid unit is always `WORLD_UNIT` long, so a fall looks
 * the same on every screen.
 */
import type { Block, Structure } from './contract.ts';
import {
  type Box,
  boxOf,
  cornersOf,
  type Geometry,
  lowestCorner,
  overlap,
  type Pose,
} from './geometry.ts';
import { leaningPoses } from './lean.ts';

export const WORLD_UNIT = 60;
/** Where blocks that were pulled out come to rest, above the lower edge of the host. */
const FRONT_FLOOR = 8;
const STEP_LIMIT = 420;
const QUIET_STEPS = 24;
const SEEDS = 12;
/** No name may turn further than this, so that it can always be read. */
export const MOST_TURN = 1.45;

/**
 * `front` is a changed unit that drops to the front of the turf. `loose` has a certain path to
 * it. `still` never moves, or leans and then stays.
 */
export type Role = 'front' | 'loose' | 'still';

export interface Actor {
  readonly key: string;
  readonly role: Role;
  readonly isFile: boolean;
  readonly box: Box;
  /** Rows above the turf, for the push at the start. */
  readonly height: number;
}

export interface FallPlan {
  readonly actors: readonly Actor[];
  readonly gaps: readonly Box[];
  readonly width: number;
  readonly height: number;
  readonly ground: number;
  readonly floor: number;
  /** Height of one row. */
  readonly row: number;
  /** Pixels per world unit. */
  readonly scale: number;
  /** The side with room, or 0 when the seed may choose. */
  readonly side: -1 | 0 | 1;
}

export interface Hit {
  readonly key: string;
  readonly speed: number;
  readonly onTurf: boolean;
}

export interface World {
  readonly step: () => readonly Hit[];
  /** Current pose of every block that can move. */
  readonly poses: () => ReadonlyMap<string, Pose>;
  /** Fastest movement of any block. Near zero when everything rests. */
  readonly motion: () => number;
  readonly setGravity: (on: boolean) => void;
  /** Pulls a block toward a point. Null lets go of it. */
  readonly hold: (key: string | null, x: number, y: number) => void;
}

export type CreateWorld = (plan: FallPlan, seed: number, held: string | null) => World;

const QUIET = 0.35;
const SLOW_COST = 4;
const SIDE_ZONE = 12;
/** Rows that a file on a high tower should fall. */
const MOST_DROP = 2;

/** The side of the loose towers where nothing stands. */
function freeSide(actors: readonly Actor[]): -1 | 0 | 1 {
  const xs = (role: Role): readonly number[] =>
    actors.filter((actor) => actor.role === role && actor.height > 0).map(({ box }) => box.x);
  const [loose, still] = [xs('loose'), xs('still')];
  if (loose.length === 0 || still.length === 0) return 0;
  const middle = loose.reduce((sum, x) => sum + x, 0) / loose.length;
  if (still.every((x) => x > middle)) return -1;
  return still.every((x) => x < middle) ? 1 : 0;
}

const scaled = (box: Box, scale: number): Box => ({
  x: box.x / scale,
  y: box.y / scale,
  width: box.width / scale,
  height: box.height / scale,
  angle: box.angle,
});

function roleOf(block: Block, leaning: ReadonlyMap<string, Pose>): Role {
  if (block.kind === 'changed') return 'front';
  return block.loose && !leaning.has(block.key) ? 'loose' : 'still';
}

export function planFall(structure: Structure, geometry: Geometry): FallPlan {
  const scale = geometry.unit / WORLD_UNIT;
  const leaning = leaningPoses(structure, geometry);
  const solid = structure.blocks.filter(({ kind }) => kind !== 'gap');
  const actors = solid.map((block): Actor => {
    const box = { ...boxOf(block, geometry), ...leaning.get(block.key) };
    const role = roleOf(block, leaning);
    const isFile = block.kind === 'file';
    return { key: block.key, role, isFile, box: scaled(box, scale), height: block.row };
  });
  return {
    actors,
    gaps: structure.blocks
      .filter(({ kind }) => kind === 'gap')
      .map((block) => scaled(boxOf(block, geometry), scale)),
    width: geometry.width / scale,
    height: geometry.height / scale,
    ground: geometry.ground / scale,
    floor: (geometry.height - FRONT_FLOOR) / scale,
    row: geometry.row / scale,
    scale,
    side: freeSide(actors),
  };
}

/** Angle between a name and the horizontal. */
export const turnOf = (angle: number): number =>
  Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));

const inside = (box: Box, plan: FallPlan): boolean =>
  box.x > 0 && box.x < plan.width && box.y > 0 && box.y < plan.height;

/** A file should end well below where it stood, and more so the higher it was. */
function shortfall(actor: Actor, box: Box, row: number): number {
  if (!actor.isFile) return 0;
  const enough = Math.min(MOST_DROP, Math.max(1, actor.height * 0.45));
  return Math.max(0, enough - (box.y - actor.box.y) / row);
}

/** Nothing is drawn at the sides of the host, so a block that hangs there seems to float. */
function propped(box: Box, plan: FallPlan): boolean {
  const xs = cornersOf(box).map(([x]) => x);
  const touches = Math.min(...xs) < SIDE_ZONE || Math.max(...xs) > plan.width - SIDE_ZONE;
  return touches && lowestCorner(box)[1] < plan.ground - plan.row * 0.6;
}

/** A name should be easy to read, and a block that lies flat on another one looks as if it stood. */
function strain(box: Box, plan: FallPlan): number {
  const turn = turnOf(box.angle);
  if (turn > MOST_TURN) return 50;
  if (turn > 1.05) return 2;
  if (turn >= 0.07) return 0;
  return lowestCorner(box)[1] < plan.ground - 6 ? 2 : 0.6;
}

function judgeOne(actor: Actor, box: Box, others: readonly Box[], plan: FallPlan): number {
  let score = shortfall(actor, box, plan.row) * 6 + strain(box, plan);
  if (!inside(box, plan)) score += 50;
  if (propped(box, plan)) score += 4;
  for (const gap of plan.gaps) if (overlap(box, gap, 6)) score += 12;
  for (const other of others) if (other !== box && overlap(box, other, 5)) score += 15;
  return score;
}

/** A tower that lies down in one piece looks stiff, so blocks with the same turn cost a little. */
function sameness(plan: FallPlan, boxes: readonly Box[]): number {
  const turns = boxes
    .filter((_, index) => plan.actors[index]?.role === 'loose')
    .map(({ angle }) => angle)
    .toSorted((left, right) => left - right);
  return turns.filter((turn, index) => turn - (turns[index - 1] ?? -9) < 0.03).length * 0.3;
}

/** The reader waits for the end, so every second after the first two and a half costs a little. */
const delay = (steps: number): number => (Math.max(0, steps - 150) / 60) * SLOW_COST;

/** Low is good. A fall is bad when a name is hard to read or a file ends as high as it stood. */
function judge(plan: FallPlan, poses: ReadonlyMap<string, Pose>): number {
  const boxes = plan.actors.map((actor) => ({ ...actor.box, ...poses.get(actor.key) }));
  const standing = boxes.filter((_, index) => plan.actors[index]?.role !== 'front');
  const loose = plan.actors.map((actor, index) => {
    const box = boxes[index];
    return actor.role !== 'loose' || box === undefined ? 0 : judgeOne(actor, box, standing, plan);
  });
  return loose.reduce((sum, one) => sum + one, sameness(plan, boxes));
}

interface Fall {
  readonly seed: number;
  readonly score: number;
  readonly poses: ReadonlyMap<string, Pose>;
}

/** Runs one fall to its end without showing it. Yields often, so that it can be spread out. */
function* rehearse(plan: FallPlan, create: CreateWorld, seed: number): Generator<void, Fall> {
  const world = create(plan, seed, null);
  yield;
  let step = 0;
  for (let quiet = 0; step < STEP_LIMIT && quiet < QUIET_STEPS; step += 1) {
    world.step();
    quiet = isQuiet(world) ? quiet + 1 : 0;
    yield;
  }
  const poses = world.poses();
  return { seed, score: judge(plan, poses) + delay(step), poses };
}

export const isQuiet = (world: World): boolean => world.motion() < QUIET;

/**
 * Tries falls with fixed seeds and keeps the best. The seeds do not depend on time, so the same
 * structure at the same size always falls in the same way.
 */
export function* chooseFall(plan: FallPlan, create: CreateWorld): Generator<void, Fall> {
  let best = yield* rehearse(plan, create, 1);
  const moves = plan.actors.some(({ role }) => role === 'loose');
  for (let seed = 2; moves && seed <= SEEDS && best.score > 0; seed += 1) {
    const next = yield* rehearse(plan, create, seed);
    if (next.score < best.score) best = next;
  }
  return best;
}

export interface Slices {
  readonly now: () => number;
  readonly pause: () => Promise<void>;
  readonly budgetMs: number;
  /** True when nobody needs the outcome any more. */
  readonly isStale: () => boolean;
}

/** Runs a generator in short slices, so that input is never blocked. Null when it was stopped. */
export async function inSlices<Result>(
  work: Generator<void, Result>,
  { now, pause, budgetMs, isStale }: Slices,
): Promise<Result | null> {
  let end = now() + budgetMs;
  while (!isStale()) {
    const { done, value } = work.next();
    if (done === true) return value;
    if (now() < end) continue;
    await pause();
    end = now() + budgetMs;
  }
  return null;
}
