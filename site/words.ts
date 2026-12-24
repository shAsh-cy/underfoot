/** Changes what a page says. The same text again is left alone, so that nobody hears it twice. */
import { fill, need } from './dom.ts';
import type { Said } from './views/sentences.ts';
import { linesOf } from './views/words.ts';

function saying(box: HTMLElement): (now: Said) => void {
  let last: Said | null = null;
  return (now) => {
    const isSame = now.sentence === last?.sentence && now.detail === last.detail;
    if (isSame && now.caveat === last?.caveat) return;
    fill(box, ...linesOf(now));
    last = now;
  };
}

export class Words {
  readonly box: HTMLElement;
  readonly #see: (now: Said) => void;
  readonly #keepRoom: (now: Said) => void;

  constructor(root: ParentNode) {
    this.box = need(root, '#said', HTMLElement);
    this.#see = saying(this.box);
    this.#keepRoom = saying(need(root, '#unseen', HTMLElement));
  }

  /** `other` is the text that comes next or was there before. Its room is kept. */
  say(now: Said, other: Said): void {
    this.#see(now);
    this.#keepRoom(other);
  }
}
