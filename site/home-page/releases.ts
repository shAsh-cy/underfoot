/** The selector with the three releases. The browser moves between radio buttons by itself. */
import { lessMotion, need } from '../dom.ts';

const SQUASH = [
  { scale: '1 1' },
  { scale: '1.12 0.84', offset: 0.3 },
  { scale: '0.98 1.04', offset: 0.65 },
  { scale: '1 1' },
];

export class ReleasePicker {
  readonly #options: readonly HTMLInputElement[];

  constructor(root: ParentNode, onPick: (index: number) => void) {
    const box = need(root, '#releases', HTMLFieldSetElement);
    const glide = need(box, '.glide', HTMLElement);
    this.#options = [...box.querySelectorAll<HTMLInputElement>('input')];
    for (const [index, option] of this.#options.entries()) {
      option.addEventListener('change', () => {
        if (!lessMotion()) glide.animate(SQUASH, { duration: 520 });
        onPick(index);
      });
    }
  }

  /** The report links that the build has packed for the three results. */
  get fragments(): readonly string[] {
    return this.#options.map((option) => option.dataset.fragment ?? '');
  }

  /** After a check of the reader's own package, none of the three is shown any more. */
  clear(): void {
    for (const option of this.#options) option.checked = false;
  }
}
