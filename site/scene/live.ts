/** The scene in the page: which phase it is in, and what moves when. */
import type { Scene, SceneOptions, ScenePhase, Structure } from './contract.ts';
import { isPulled } from './contract.ts';
import type { Hit } from './fall.ts';
import type { FrameSummary, Savings } from './frames.ts';
import { lowestCorner, type Pose } from './geometry.ts';
import {
  crossfade,
  fadeIn,
  flyHome,
  hop,
  land,
  type Playing,
  puff,
  shake,
  squash,
  tilt,
} from './motion.ts';
import { Performer } from './performer.ts';
import { listen } from './pointer.ts';
import { prepare, type Rehearsed, type Run, refit, unitOf } from './rehearse.ts';
import { type Stage, stagedStructure } from './staged.ts';
import type { Surroundings } from './surroundings.ts';
import { type BlockElement, BlockView } from './view.ts';

/** A file changes colour a moment after it starts to fall, so that the eye goes to it. */
const FALLEN_AFTER_MS = 620;
/** A broken import stands just long enough to be seen before it falls. */
const BREAK_AFTER_MS = 700;
const DUST_SPEED = 5;

export class LiveScene implements Scene {
  readonly #options: SceneOptions;
  readonly #page: Surroundings;
  readonly #view: BlockView;
  readonly #performer: Performer;
  readonly #forget: () => void;
  #phase: ScenePhase | null = null;
  #run: Run | null = null;
  #playing: Playing | null = null;
  #cancelLater: () => void = () => undefined;
  #gravity = true;
  #hopped = false;
  #savings: Savings = 0;
  /** Counts the structures that were laid out, so that work for an older one stops. */
  #layout = 0;
  /** Changes whenever something new starts, so that older waits know that they are over. */
  #turn = 0;

  constructor(options: SceneOptions, page: Surroundings) {
    this.#options = options;
    this.#page = page;
    this.#view = new BlockView(options.host);
    this.#performer = new Performer(page, {
      draw: (poses) => this.#view.place(poses),
      hit: (hit, pose) => this.#land(hit, pose),
      settled: () => this.#settle(),
      frame: (summary, savings) => this.#measure(summary, savings),
    });
    this.#forget = listen(this.#view.layer, {
      keyOf: (target) => this.#view.keyOf(target),
      grab: (key) => this.#grab(key),
      drag: (key, x, y) => this.#performer.hold(key, x, y),
      drop: () => this.#performer.hold(null, 0, 0),
      pick: (key) => this.#pick(key),
      rest: (key) => this.#rest(key),
    });
  }

  readonly show = (structure: Structure, isDown = false): void => {
    const turn = this.#reset();
    const run = this.#prepare(structure);
    this.#hopped = false;
    this.#options.host.setAttribute('aria-label', structure.description);
    const breaks = structure.blocks.some(({ kind }) => kind === 'gap');
    if (isDown && run.moves) this.#layDown(run, turn);
    else
      void this.#build(turn, this.#view.blocks).then((stands) => {
        if (stands && breaks) this.#cancelLater = this.#page.later(this.pull, BREAK_AFTER_MS);
      });
  };

  readonly stage = (stage: Stage): void => {
    const turn = this.#reset();
    this.#prepare(stagedStructure(stage));
    void this.#build(turn, this.#view.blocks.slice(-1), false);
  };

  readonly pull = (): void => void this.#release(null);

  readonly restore = (): void => {
    const run = this.#run;
    if (run === null || !this.#isDown) return;
    const turn = this.#next();
    this.#performer.stop();
    this.#enter('returning');
    const moved = this.#view.shift(new Map());
    this.#view.clearOutlines();
    this.#view.colour(false);
    this.#view.cover([]);
    const playing = this.#page.lessMotion() ? crossfade(moved) : flyHome(moved, unitOf(run) * 0.9);
    void this.#until(playing, turn).then((ended) => {
      if (ended) this.#enter('standing');
    });
  };

  readonly setGravity = (on: boolean): void => {
    this.#gravity = on;
    if (!this.#page.lessMotion()) this.#performer.setGravity(on);
  };

  readonly select = (site: number | null): void => {
    this.#view.mark(site);
    if (site !== null) this.restore();
  };

  readonly destroy = (): void => {
    this.#reset();
    this.#forget();
    this.#options.host.replaceChildren();
  };

  setVisible(visible: boolean): void {
    this.#performer.setVisible(visible);
  }

  /** Lays the same structure out again. A scene that was down is down again at once. */
  resize(): void {
    const run = this.#run;
    if (run === null) return;
    const wasDown = this.#isDown;
    const turn = this.#next();
    const { poses } = this.#view;
    this.#performer.stop();
    this.#prepare(run.structure);
    if (!wasDown) {
      if (this.#phase !== 'standing') this.#enter('standing');
      return;
    }
    const next = this.#run ?? run;
    this.#view.place(refit(poses, run, next));
    this.#layDown(next, turn);
  }

  /** The end of the fall, as soon as it is known. */
  #layDown(run: Run, turn: number): void {
    this.#view.colour(true);
    void run.rehearsed.then((rehearsed) => {
      if (turn !== this.#turn) return;
      this.#lieDown(run, rehearsed);
      if (this.#phase !== 'fallen') this.#enter('fallen');
    });
  }

  get #isDown(): boolean {
    return isPulled(this.#phase);
  }

  #enter(phase: ScenePhase): void {
    this.#phase = phase;
    this.#options.host.dataset.phase = phase;
    this.#options.onPhase(phase);
  }

  #next(): number {
    this.#cancelLater();
    this.#cancelLater = () => undefined;
    this.#playing?.finish();
    this.#playing = null;
    this.#turn += 1;
    return this.#turn;
  }

  #reset(): number {
    const turn = this.#next();
    this.#performer.stop();
    this.#view.mark(null);
    this.#layout += 1;
    this.#run = null;
    return turn;
  }

  #prepare(structure: Structure): Run {
    this.#layout += 1;
    const own = this.#layout;
    const isStale = (): boolean => own !== this.#layout;
    const run = prepare(structure, this.#page.size(), { ...this.#page, isStale });
    this.#run = run;
    this.#view.draw(structure, run.geometry);
    return run;
  }

  /** Waits for an animation. False when something newer has started since. */
  async #until(playing: Playing, turn: number): Promise<boolean> {
    this.#playing = playing;
    await playing.done;
    if (turn !== this.#turn) return false;
    this.#playing = null;
    return true;
  }

  async #build(turn: number, blocks: readonly BlockElement[], stands = true): Promise<boolean> {
    this.#enter('building');
    const { height } = this.#page.size();
    const playing = this.#page.lessMotion() ? fadeIn(blocks) : land(blocks, height);
    const forget = this.#page.onInput(playing.finish);
    const ended = await this.#until(playing, turn);
    forget();
    if (ended && stands) this.#enter('standing');
    return ended;
  }

  async #release(held: string | null): Promise<void> {
    const run = this.#run;
    if (run?.moves !== true || this.#isDown || this.#phase === 'returning') return;
    const turn = this.#next();
    this.#enter('falling');
    const pulled = this.#view.blocks.filter(({ block }) => block.kind === 'changed');
    const quiet = held !== null || this.#page.lessMotion();
    const [rehearsed] = await Promise.all([run.rehearsed, quiet ? null : shake(pulled).done]);
    if (turn !== this.#turn) return;
    if (this.#page.lessMotion() || rehearsed.create === null) {
      await this.#fadeDown(run, rehearsed, turn);
      return;
    }
    this.#performer.start(run.plan, rehearsed.create, rehearsed.seed, held);
    if (!this.#gravity) this.#performer.setGravity(false);
    this.#lean(run);
    this.#cancelLater = this.#page.later(() => this.#colour(rehearsed), FALLEN_AFTER_MS);
  }

  async #fadeDown(run: Run, rehearsed: Rehearsed, turn: number): Promise<void> {
    const playing = crossfade(this.#view.shift(rehearsed.end));
    this.#colour(rehearsed);
    this.#view.outline(run.structure.rests, run.leaning);
    if (await this.#until(playing, turn)) this.#enter('fallen');
  }

  #colour({ covered }: Rehearsed): void {
    this.#view.colour(true);
    this.#view.cover(covered);
  }

  /** Shows the end of the fall without the way there. */
  #lieDown(run: Run, rehearsed: Rehearsed): void {
    const { create, seed, end } = rehearsed;
    this.#colour(rehearsed);
    this.#view.outline(run.structure.rests, run.leaning);
    this.#view.place(end);
    if (create === null || this.#page.lessMotion()) return;
    this.#performer.start(run.plan, create, seed, null);
    this.#performer.skip();
  }

  #lean({ structure, leaning }: Run): void {
    this.#view.outline(structure.rests, leaning);
    tilt(this.#view.lean(leaning), this.#page.spring());
  }

  #settle(): void {
    if (this.#phase === 'falling') this.#enter('fallen');
  }

  #land({ key, speed, onTurf }: Hit, pose: Pose): void {
    const one = this.#view.get(key);
    const run = this.#run;
    if (one === undefined || run === null) return;
    squash(one, speed);
    if (!onTurf || speed < DUST_SPEED || this.#savings > 0) return;
    puff(this.#view.layer, lowestCorner({ ...one.home, ...pose }), unitOf(run));
  }

  #measure(summary: () => FrameSummary, savings: Savings): void {
    this.#savings = savings;
    this.#view.layer.classList.toggle('is-saving', savings > 1);
    if (this.#options.perf) this.#page.showPerf(summary(), this.#view.poses.size);
  }

  #grab(key: string): boolean {
    if (this.#page.lessMotion()) return false;
    const block = this.#view.get(key)?.block;
    if (this.#isDown) return this.#performer.isPlaying && this.#view.poses.has(key);
    if (block?.kind !== 'changed') return false;
    void this.#release(key);
    return true;
  }

  #pick(key: string): void {
    const one = this.#view.get(key);
    if (one !== undefined) this.#options.onPick(one.block);
  }

  #rest(key: string): void {
    const one = this.#view.get(key);
    if (one?.block.kind !== 'changed' || this.#hopped || this.#phase !== 'standing') return;
    this.#hopped = true;
    if (!this.#page.lessMotion()) hop(one);
  }
}
