/** Plays a fall on the screen: steps the world, draws between steps, and stops when all rests. */
import { type CreateWorld, type FallPlan, type Hit, isQuiet, type World } from './fall.ts';
import { type FrameSummary, Meter, type Savings, Stepper } from './frames.ts';
import type { Pose } from './geometry.ts';

const QUIET_FRAMES = 24;
/** A block that rocks on an edge must not keep the loop alive for ever. */
const MOST_FRAMES = 900;

type Poses = ReadonlyMap<string, Pose>;

interface PerformerHooks {
  /** Poses in pixels, once per frame. */
  readonly draw: (poses: Poses) => void;
  readonly hit: (hit: Hit, pose: Pose) => void;
  readonly settled: () => void;
  readonly frame: (summary: () => FrameSummary, savings: Savings) => void;
}

interface Clock {
  readonly now: () => number;
  readonly request: (callback: (now: number) => void) => number;
  readonly cancel: (id: number) => void;
}

const between = (from: Pose, to: Pose, share: number, scale: number): Pose => ({
  x: (from.x + (to.x - from.x) * share) * scale,
  y: (from.y + (to.y - from.y) * share) * scale,
  angle: from.angle + (to.angle - from.angle) * share,
});

export class Performer {
  readonly #clock: Clock;
  readonly #hooks: PerformerHooks;
  readonly #meter = new Meter();
  #stepper = new Stepper();
  #world: World | null = null;
  /** What the pointer holds, in pixels. It may hold a block before the world is ready. */
  #grip: { readonly key: string; readonly x: number; readonly y: number } | null = null;
  #scale = 1;
  #before: Poses = new Map();
  #after: Poses = new Map();
  #request = 0;
  #last = 0;
  #quiet = 0;
  #frames = 0;
  #visible = true;

  constructor(clock: Clock, hooks: PerformerHooks) {
    this.#clock = clock;
    this.#hooks = hooks;
  }

  get isPlaying(): boolean {
    return this.#world !== null;
  }

  start(plan: FallPlan, create: CreateWorld, seed: number, held: string | null): void {
    this.stop();
    this.#world = create(plan, seed, held);
    this.#scale = plan.scale;
    this.#after = this.#world.poses();
    this.#before = this.#after;
    this.#grasp();
    this.#wake();
  }

  /** Runs to the end at once, for a scene that was already down. */
  skip(): void {
    const world = this.#world;
    if (world === null) return;
    for (let quiet = 0, step = 0; quiet < QUIET_FRAMES && step < MOST_FRAMES; step += 1) {
      world.step();
      quiet = isQuiet(world) ? quiet + 1 : 0;
    }
    this.#after = world.poses();
    this.#before = this.#after;
    this.#draw(1);
  }

  stop(): void {
    this.#sleep();
    this.#world = null;
  }

  setVisible(visible: boolean): void {
    this.#visible = visible;
    if (!visible) this.#sleep();
    else if (this.#world !== null && this.#quiet < QUIET_FRAMES) this.#wake();
  }

  setGravity(on: boolean): void {
    this.#world?.setGravity(on);
    this.#restart();
  }

  /** Pulls a block to a point in pixels. Null lets go. */
  hold(key: string | null, x: number, y: number): void {
    this.#grip = key === null ? null : { key, x, y };
    this.#grasp();
    this.#restart();
  }

  #grasp(): void {
    const { key, x, y } = this.#grip ?? { key: null, x: 0, y: 0 };
    this.#world?.hold(key, x / this.#scale, y / this.#scale);
  }

  #restart(): void {
    this.#quiet = 0;
    this.#frames = 0;
    this.#wake();
  }

  #wake(): void {
    if (this.#request !== 0 || this.#world === null || !this.#visible) return;
    this.#quiet = 0;
    this.#stepper = new Stepper();
    this.#last = this.#clock.now();
    this.#request = this.#clock.request(this.#frame);
  }

  #sleep(): void {
    if (this.#request !== 0) this.#clock.cancel(this.#request);
    this.#request = 0;
  }

  readonly #frame = (now: number): void => {
    this.#request = 0;
    const world = this.#world;
    if (world === null) return;
    const started = this.#clock.now();
    const elapsed = now - this.#last;
    this.#last = now;
    const { steps, share } = this.#stepper.advance(elapsed);
    for (let step = 0; step < steps; step += 1) this.#step(world);
    this.#draw(share);
    this.#meter.record(elapsed, this.#clock.now() - started);
    this.#hooks.frame(() => this.#meter.summary(), this.#meter.savings);
    this.#frames += 1;
    if (this.#quiet >= QUIET_FRAMES || this.#frames > MOST_FRAMES) this.#rest();
    else this.#request = this.#clock.request(this.#frame);
  };

  #step(world: World): void {
    const hits = world.step();
    this.#before = this.#after;
    this.#after = world.poses();
    this.#quiet = isQuiet(world) ? this.#quiet + 1 : 0;
    for (const hit of hits) {
      const pose = this.#after.get(hit.key);
      if (pose !== undefined) this.#hooks.hit(hit, between(pose, pose, 1, this.#scale));
    }
  }

  #rest(): void {
    this.#quiet = QUIET_FRAMES;
    this.#draw(1);
    this.#hooks.settled();
  }

  #draw(share: number): void {
    const poses = [...this.#after].map(([key, pose]): [string, Pose] => [
      key,
      between(this.#before.get(key) ?? pose, pose, share, this.#scale),
    ]);
    this.#hooks.draw(new Map(poses));
  }
}
