/** Towers above an uncertain link. They are placed by calculation and take no part in the physics. */
import type { Block, Structure } from './contract.ts';
import { boxOf, type Geometry, type Pose } from './geometry.ts';

/** Blocks under a leaning tower sink by at most this share of a row. */
const SINK = 0.34;
const MOST_LEAN = 0.075;

const childrenOf = (structure: Structure): ReadonlyMap<string, readonly string[]> =>
  new Map(
    [...Map.groupBy(structure.rests, ([, lower]) => lower)].map(([lower, pairs]) => [
      lower,
      pairs.map(([upper]) => upper),
    ]),
  );

function treeAbove(key: string, above: ReadonlyMap<string, readonly string[]>): readonly string[] {
  return [key, ...(above.get(key) ?? []).flatMap((one) => treeAbove(one, above))];
}

function groupPoses(group: readonly Block[], geometry: Geometry): readonly [string, Pose][] {
  const lowest = Math.min(...group.map(({ row }) => row));
  const bottom = group.filter(({ row }) => row === lowest).map((block) => boxOf(block, geometry));
  const from = Math.min(...bottom.map(({ x, width }) => x - width / 2));
  const to = Math.max(...bottom.map(({ x, width }) => x + width / 2));
  const turn = Math.min(MOST_LEAN, (geometry.row * SINK) / Math.max(to - from, 1));
  const pivotY = geometry.ground - lowest * geometry.row;
  return group.map((block) => {
    const { x, y } = boxOf(block, geometry);
    const [dx, dy] = [x - from, y - pivotY];
    return [
      block.key,
      {
        x: from + dx * Math.cos(turn) - dy * Math.sin(turn),
        y: pivotY + dx * Math.sin(turn) + dy * Math.cos(turn),
        angle: turn,
      },
    ];
  });
}

/**
 * Poses of the blocks that stand above an uncertain link once the change is out. They tilt as
 * one piece over the empty place and stay there.
 */
export function leaningPoses(structure: Structure, geometry: Geometry): ReadonlyMap<string, Pose> {
  const above = childrenOf(structure);
  const blocks = new Map(structure.blocks.map((block) => [block.key, block]));
  const poses = structure.blocks
    .filter(({ kind }) => kind === 'changed')
    .flatMap(({ key }) => {
      const trees = (above.get(key) ?? []).map((upper) => treeAbove(upper, above));
      const leaning = trees.filter((tree) => tree.some((one) => blocks.get(one)?.leans === true));
      const group = leaning.flat().flatMap((one) => blocks.get(one) ?? []);
      return group.length === 0 ? [] : groupPoses(group, geometry);
    });
  return new Map(poses);
}
