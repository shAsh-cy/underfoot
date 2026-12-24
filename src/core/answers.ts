import type { Check } from './clock.ts';
import { UNKNOWN, type Value } from './holders.ts';

type Values = readonly Value[];

/** Questions that lead to each other further than this get no certain answer. */
const DEEPEST = 150;

/** Loops settle within a few rounds. One that does not gets no certain answer. */
const MOST_ROUNDS = 12;

const NONE: Values = [];
const UNSURE: Values = [UNKNOWN];

/**
 * Remembers what expressions can stand for. Questions can lead back to themselves: two functions
 * return what the other one returns. So a question is asked again, starting from the answers of
 * the round before, until no answer grows. Then all answers of the last round are final.
 */
export class Answers {
  readonly #check: Check;
  readonly #final = new Map<object, Values>();
  readonly #draft = new Map<object, Values>();
  /** Questions of this round, and whether they are answered. */
  readonly #asked = new Map<object, boolean>();
  #depth = 0;
  #isLoop = false;
  #isGrowing = false;

  constructor(check: Check) {
    this.#check = check;
  }

  find(question: object, work: () => Values): Values {
    const known = this.#final.get(question);
    if (known !== undefined) return known;
    if (this.#depth > 0) return this.#ask(question, work);
    for (let round = 1; ; round += 1) {
      this.#isLoop = false;
      this.#isGrowing = false;
      const values = this.#ask(question, work);
      const isSettled = !this.#isLoop || !this.#isGrowing;
      if (isSettled || round === MOST_ROUNDS) {
        this.#keep(isSettled);
        return isSettled ? values : [...values, UNKNOWN];
      }
      this.#asked.clear();
    }
  }

  #ask(question: object, work: () => Values): Values {
    const isAnswered = this.#asked.get(question);
    if (isAnswered !== undefined) {
      if (!isAnswered) this.#isLoop = true;
      return this.#draft.get(question) ?? NONE;
    }
    if (this.#depth > DEEPEST) return UNSURE;
    this.#check();
    this.#asked.set(question, false);
    this.#depth += 1;
    let found: Values;
    try {
      found = work();
    } finally {
      this.#depth -= 1;
    }
    const values = found.length > 1 ? [...new Set(found)] : found;
    if (values.length > (this.#draft.get(question)?.length ?? 0)) this.#isGrowing = true;
    this.#draft.set(question, values);
    this.#asked.set(question, true);
    return values;
  }

  #keep(isSettled: boolean): void {
    for (const question of this.#asked.keys()) {
      const values = this.#draft.get(question) ?? NONE;
      this.#final.set(question, isSettled ? values : [...values, UNKNOWN]);
    }
    this.#asked.clear();
    this.#draft.clear();
  }

  /** Members were added, so every answer can be another one now. */
  forget(): void {
    this.#final.clear();
  }
}
