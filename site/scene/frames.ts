/** Time for the scene: fixed steps for physics, and a meter that decides what to leave out. */

export const STEP_MS = 1000 / 60;
/** After a pause, catch up by at most this much, so that a slow frame does not cause a jump. */
const MOST_ELAPSED = 50;
const MOST_STEPS = 3;

interface Advance {
  readonly steps: number;
  /** How far the screen is between the last two steps, from 0 to 1. */
  readonly share: number;
}

/** Turns irregular frames into steps of one length. */
export class Stepper {
  #left = 0;

  advance(elapsed: number): Advance {
    this.#left += Math.min(MOST_ELAPSED, Math.max(0, elapsed));
    const steps = Math.min(MOST_STEPS, Math.floor(this.#left / STEP_MS + 1e-6));
    this.#left = Math.max(0, this.#left - steps * STEP_MS);
    return { steps, share: Math.min(1, this.#left / STEP_MS) };
  }
}

const SLOW_FRAME = 20;
const SLOW_FRAMES = 10;
const WINDOW = 120;

/** 0 shows everything, 1 leaves out the dust, 2 also leaves out shadows while blocks move. */
export type Savings = 0 | 1 | 2;

const MORE: Readonly<Record<Savings, Savings>> = { 0: 1, 1: 2, 2: 2 };

export interface FrameSummary {
  readonly median: number;
  readonly high: number;
  readonly script: number;
}

function at(sorted: readonly number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
}

/** Watches real frame times. Ten slow frames in a row switch off the next effect. */
export class Meter {
  #slow = 0;
  #frames: number[] = [];
  #scripts: number[] = [];
  savings: Savings = 0;

  record(frame: number, script: number): void {
    this.#frames = [...this.#frames.slice(1 - WINDOW), frame];
    this.#scripts = [...this.#scripts.slice(1 - WINDOW), script];
    this.#slow = frame > SLOW_FRAME ? this.#slow + 1 : 0;
    if (this.#slow < SLOW_FRAMES) return;
    this.#slow = 0;
    this.savings = MORE[this.savings];
  }

  summary(): FrameSummary {
    const sorted = this.#frames.toSorted((left, right) => left - right);
    const scripts = this.#scripts.toSorted((left, right) => left - right);
    return { median: at(sorted, 0.5), high: at(sorted, 0.95), script: at(scripts, 0.95) };
  }
}
