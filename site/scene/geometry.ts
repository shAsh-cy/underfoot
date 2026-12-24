/** Pixels for a structure in a host of a given size. `scene.css` has the same sums for the poster. */
import type { Block, Structure } from './contract.ts';

/** Height of a block of one row and one unit wide, before the host limits it. */
const ROW = 1.36;
const SIDE = 10;
const TOP = 14;
const WIDEST_UNIT = 92;
/** A label with a note under it fits into a row at this size. */
const FONT_IN_ROW = 0.36;
const LEAST_FONT = 13;
const MOST_FONT = 26;
/** Free turf above and below a block that lies in front of the structure. */
const FRONT = 16;

export interface Geometry {
  readonly width: number;
  readonly height: number;
  /** Pixels per grid unit and per row. */
  readonly unit: number;
  readonly row: number;
  /** Left end of the structure, and the line where the turf starts. */
  readonly left: number;
  readonly ground: number;
  readonly font: number;
}

export interface HostSize {
  readonly width: number;
  readonly height: number;
  /** Height of the strip of turf at the bottom. */
  readonly turf: number;
}

/** Centre and size in pixels. `angle` is in radians. */
export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

export interface Box extends Pose {
  readonly width: number;
  readonly height: number;
}

const clamp = (least: number, value: number, most: number): number =>
  Math.min(most, Math.max(least, value));

export function geometryOf(structure: Structure, size: HostSize): Geometry {
  const { width, height, turf } = size;
  const unit = Math.min(WIDEST_UNIT, Math.max(1, width - 2 * SIDE) / structure.columns);
  const ground = height - turf;
  const row = Math.max(
    1,
    Math.min(unit * ROW, (ground - TOP) / structure.rows, Math.max(turf - FRONT, 1)),
  );
  return {
    width,
    height,
    unit,
    row,
    left: (width - structure.columns * unit) / 2,
    ground,
    font: clamp(LEAST_FONT, Math.min(unit * 0.3, row * FONT_IN_ROW), MOST_FONT),
  };
}

/** Where a block stands. Blocks keep a hair of air between them. */
export function boxOf(block: Block, geometry: Geometry): Box {
  const { unit, row, left, ground } = geometry;
  return {
    x: left + (block.x + block.width / 2) * unit,
    y: ground - (block.row + block.rows / 2) * row,
    width: block.width * unit - 3,
    height: block.rows * row - 2,
    angle: 0,
  };
}

/** Characters of the code font that fit on a block at this size. */
export const roomAt = (box: Box, geometry: Geometry): number =>
  Math.floor((box.width - Math.min(geometry.unit * 0.25, 14)) / (geometry.font * 0.6) + 1e-6);

/** The four corners of a box, clockwise from the top left. */
export function cornersOf(box: Box): readonly (readonly [number, number])[] {
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  const [halfX, halfY] = [box.width / 2, box.height / 2];
  return (
    [
      [-halfX, -halfY],
      [halfX, -halfY],
      [halfX, halfY],
      [-halfX, halfY],
    ] as const
  ).map(([x, y]) => [box.x + x * cos - y * sin, box.y + x * sin + y * cos]);
}

/** The corner that touches the ground first. */
export const lowestCorner = (box: Box): readonly [number, number] =>
  cornersOf(box).reduce((lowest, corner) => (corner[1] > lowest[1] ? corner : lowest));

function separated(left: Box, right: Box, slack: number): boolean {
  const [ours, theirs] = [cornersOf(left), cornersOf(right)];
  for (const angle of [left.angle, left.angle + Math.PI / 2]) {
    const along = ([x, y]: readonly [number, number]): number =>
      x * Math.cos(angle) + y * Math.sin(angle);
    const [a, b] = [ours.map(along), theirs.map(along)];
    if (Math.max(...a) - slack <= Math.min(...b) || Math.max(...b) - slack <= Math.min(...a)) {
      return true;
    }
  }
  return false;
}

/** True when two boxes share more than `slack` pixels in every direction. */
export const overlap = (left: Box, right: Box, slack: number): boolean =>
  !separated(left, right, slack) && !separated(right, left, slack);
