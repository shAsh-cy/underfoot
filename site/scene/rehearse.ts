/** Prepares a structure for one host size, and runs its fall unseen before anyone pulls. */
import type { Structure } from './contract.ts';
import {
  type CreateWorld,
  chooseFall,
  type FallPlan,
  inSlices,
  planFall,
  WORLD_UNIT,
} from './fall.ts';
import { boxOf, type Geometry, geometryOf, type HostSize, overlap, type Pose } from './geometry.ts';
import { leaningPoses } from './lean.ts';

type Poses = ReadonlyMap<string, Pose>;

/** Half of the 8 ms that a slice may take, because the first steps run before the code is warm. */
const SLICE_MS = 4;
const SINKS = 0.03;

export interface Rehearsed {
  /** Null when the physics could not be loaded. Then the end is drawn and not performed. */
  readonly create: CreateWorld | null;
  readonly seed: number;
  /** Where every block ends, in pixels. */
  readonly end: Poses;
  /** Gaps that a file ends in front of. Their text goes, and the block below still has it. */
  readonly covered: readonly string[];
}

type Fallen = Omit<Rehearsed, 'covered'>;

export interface Run {
  readonly structure: Structure;
  readonly geometry: Geometry;
  readonly plan: FallPlan;
  readonly leaning: Poses;
  readonly moves: boolean;
  readonly rehearsed: Promise<Rehearsed>;
}

export interface Backstage {
  readonly now: () => number;
  /** Waits until the page has time. */
  readonly idle: () => Promise<void>;
  readonly pause: () => Promise<void>;
  readonly load: () => Promise<{ readonly createWorld: CreateWorld }>;
  /** True when another structure or size has replaced this one. */
  readonly isStale: () => boolean;
}

const toPixels = (poses: Poses, scale: number): Poses =>
  new Map([...poses].map(([key, { x, y, angle }]) => [key, { x: x * scale, y: y * scale, angle }]));

/** The end of a fall without physics: the change lies in front, the rest has sunk by one row. */
function drawnEnd(plan: FallPlan): Poses {
  const moving = plan.actors.filter(({ role }) => role !== 'still');
  return new Map(
    moving.map(({ key, role, box, height }) => {
      const y = role === 'front' ? plan.floor - box.height / 2 : box.y + plan.row;
      const angle = role === 'front' ? 0 : height % 2 === 0 ? SINKS : -SINKS;
      return [key, { x: box.x, y, angle }];
    }),
  );
}

function coveredGaps(structure: Structure, geometry: Geometry, end: Poses): readonly string[] {
  const files = structure.blocks.flatMap((block) => {
    const pose = end.get(block.key);
    return pose === undefined ? [] : [{ ...boxOf(block, geometry), ...pose }];
  });
  return structure.blocks
    .filter(({ kind }) => kind === 'gap')
    .filter((gap) => files.some((file) => overlap(boxOf(gap, geometry), file, 0)))
    .map(({ key }) => key);
}

async function rehearse(plan: FallPlan, leaning: Poses, backstage: Backstage): Promise<Fallen> {
  const { idle, pause, load } = backstage;
  const drawn = (): Fallen => ({
    create: null,
    seed: 0,
    end: new Map([...toPixels(drawnEnd(plan), plan.scale), ...leaning]),
  });
  try {
    await idle();
    const { createWorld } = await load();
    await pause();
    const fall = await inSlices(chooseFall(plan, createWorld), {
      ...backstage,
      budgetMs: SLICE_MS,
    });
    if (fall === null) return drawn();
    const end = new Map([...toPixels(fall.poses, plan.scale), ...leaning]);
    return { create: createWorld, seed: fall.seed, end };
  } catch {
    return drawn();
  }
}

export function prepare(structure: Structure, size: HostSize, backstage: Backstage): Run {
  const geometry = geometryOf(structure, size);
  const plan = planFall(structure, geometry);
  const leaning = leaningPoses(structure, geometry);
  const moves = plan.actors.some(({ role }) => role !== 'still');
  const nothing: Fallen = { create: null, seed: 0, end: new Map() };
  const fallen = moves ? rehearse(plan, leaning, backstage) : Promise.resolve(nothing);
  const rehearsed = fallen.then((one) => ({
    ...one,
    covered: coveredGaps(structure, geometry, one.end),
  }));
  return { structure, geometry, plan, leaning, moves, rehearsed };
}

export const unitOf = ({ plan }: Run): number => plan.scale * WORLD_UNIT;

/** The same picture in another size: every block is as far from its place as it was. */
export function refit(poses: Poses, from: Run, to: Run): Poses {
  const grow = to.plan.scale / from.plan.scale;
  const moved = to.structure.blocks.flatMap((block): readonly [string, Pose][] => {
    const pose = poses.get(block.key);
    if (pose === undefined) return [];
    const [old, home] = [boxOf(block, from.geometry), boxOf(block, to.geometry)];
    const x = home.x + (pose.x - old.x) * grow;
    return [[block.key, { x, y: home.y + (pose.y - old.y) * grow, angle: pose.angle }]];
  });
  return new Map(moved);
}
