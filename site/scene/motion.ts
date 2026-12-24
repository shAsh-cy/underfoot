/** Short animations around the physics. They move the face of a block or a copy, never its place. */
import { type BlockElement, type Moved, transformOf } from './view.ts';

/** The durations of `tokens.css`, which script cannot use directly. A test compares them. */
export const DURATIONS = { quick: 160, short: 320, medium: 520, long: 900 } as const;

const RETURN_STEP_MS = 70;
const SHAKE_MS = DURATIONS.short;

type Done = Promise<unknown>;

/** Resolves when an animation ends, also when it is cancelled. */
const ended = (animation: Animation): Done => animation.finished.catch(() => undefined);

const all = (animations: readonly Animation[]): Done => Promise.all(animations.map(ended));

export interface Playing {
  readonly done: Done;
  /** Jumps to the end. */
  readonly finish: () => void;
}

const playing = (animations: readonly Animation[]): Playing => ({
  done: all(animations),
  finish: () => {
    for (const animation of animations) animation.finish();
  },
});

/** Blocks fall into place row by row. The whole takes the same time for every height. */
export function land(blocks: readonly BlockElement[], height: number): Playing {
  const rows = Math.max(1, ...blocks.map(({ block }) => block.row));
  const wait = (DURATIONS.long - DURATIONS.medium) / rows;
  // The shadow belongs to the outer element, so that one falls and the face only squashes.
  const fall = [
    { translate: `0 ${-height}px`, easing: 'cubic-bezier(.5, 0, .9, .6)' },
    { translate: '0 0', offset: 0.68 },
    { translate: '0 0' },
  ];
  const squeeze = [
    { transform: 'none' },
    { transform: 'none', offset: 0.67 },
    { transform: 'scale(1.05, .86)', offset: 0.73 },
    { transform: 'scale(.985, 1.04)', offset: 0.87 },
    { transform: 'none' },
  ];
  const animations = blocks.flatMap(({ block, node, face }, index) => {
    const delay = block.row * wait + (index % 3) * 12;
    const timing = { duration: DURATIONS.medium, delay, fill: 'backwards' } as const;
    return [node.animate(fall, timing), face.animate(squeeze, timing)];
  });
  return playing(animations);
}

export function fadeIn(blocks: readonly BlockElement[]): Playing {
  return playing(
    blocks.map(({ node }) =>
      node.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: DURATIONS.short,
        easing: 'ease-out',
      }),
    ),
  );
}

/** A short struggle before the block comes loose. */
export function shake(blocks: readonly BlockElement[]): Playing {
  const frames = [
    { transform: 'none' },
    { transform: 'translateX(5px) scale(1.03, .97)' },
    { transform: 'translateX(-5px)' },
    { transform: 'none' },
  ];
  return playing(blocks.map(({ face }) => face.animate(frames, { duration: SHAKE_MS })));
}

/** Shows that a block can be moved. */
export function hop({ face }: BlockElement): void {
  face.animate(
    [
      { transform: 'none' },
      { transform: 'scale(1.03, .94)', offset: 0.2 },
      { transform: 'translateY(-9%) scale(.985, 1.03)', offset: 0.5 },
      { transform: 'scale(1.02, .96)', offset: 0.8 },
      { transform: 'none' },
    ],
    { duration: DURATIONS.medium, easing: 'ease-out' },
  );
}

/** A hard landing flattens a block for a moment. */
export function squash({ face }: BlockElement, speed: number): void {
  const depth = Math.min(0.12, speed * 0.012);
  face.animate(
    [
      { transform: `scale(${1 + depth / 2}, ${1 - depth})` },
      { transform: 'scale(.99, 1.02)' },
      { transform: 'none' },
    ],
    { duration: DURATIONS.short },
  );
}

/** Blocks go home in order from the bottom, and drop the last bit. */
export function flyHome(moved: readonly Moved[], lift: number): Playing {
  const animations = moved.map(({ one, from, to }) =>
    one.node.animate(
      [
        { transform: transformOf(one.home, from) },
        {
          transform: transformOf(one.home, { ...to, y: to.y - lift }),
          offset: 0.62,
          easing: 'cubic-bezier(.6, 0, .9, .6)',
        },
        { transform: transformOf(one.home, to) },
      ],
      {
        duration: DURATIONS.medium,
        delay: one.block.row * RETURN_STEP_MS,
        easing: 'cubic-bezier(.3, .7, .3, 1)',
        fill: 'backwards',
      },
    ),
  );
  return playing(animations);
}

/** Turns blocks to a new pose with one soft overshoot. */
export function tilt(moved: readonly Moved[], easing: string): Playing {
  const animations = moved.map(({ one, from, to }) =>
    one.node.animate(
      [{ transform: transformOf(one.home, from) }, { transform: transformOf(one.home, to) }],
      { duration: DURATIONS.long, easing },
    ),
  );
  return playing(animations);
}

/** For readers who prefer less motion: the old picture fades while the new one appears. */
export function crossfade(moved: readonly Moved[]): Playing {
  const animations = moved.flatMap(({ one, from }) => {
    const old = one.node.cloneNode(true) as HTMLElement;
    old.style.setProperty('transform', transformOf(one.home, from));
    one.node.before(old);
    const leave = old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DURATIONS.short });
    void ended(leave).then(() => old.remove());
    return [
      leave,
      one.node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DURATIONS.short }),
    ];
  });
  return playing(animations);
}

const PUFFS = 7;

/** A little dust on the turf where a block lands. */
export function puff(layer: HTMLElement, [x, y]: readonly [number, number], unit: number): void {
  for (let index = 0; index < PUFFS; index += 1) {
    const side = (index / (PUFFS - 1) - 0.5) * 2;
    const node = layer.ownerDocument.createElement('i');
    node.className = 'puff';
    node.style.setProperty('left', `${x.toFixed(1)}px`);
    node.style.setProperty('top', `${y.toFixed(1)}px`);
    layer.append(node);
    const animation = node.animate(
      [
        { transform: 'scale(.5)', opacity: 0.95 },
        {
          transform: `translate(${side * unit * 1.2}px, ${-unit * (0.42 - 0.3 * side * side)}px) scale(1.7)`,
          opacity: 0,
        },
      ],
      { duration: DURATIONS.medium, easing: 'cubic-bezier(.1, .7, .3, 1)' },
    );
    void ended(animation).then(() => node.remove());
  }
}
