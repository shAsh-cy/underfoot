/** The call sites as buttons. Up and down move between them, Enter opens one. */
import type { PackageResult } from '../../src/core/result.ts';
import { fill, need } from '../dom.ts';
import { panelViews, reviewItems } from '../views/review.ts';
import type { ReportState } from './state.ts';

const MOVES: ReadonlyMap<string, (index: number, count: number) => number> = new Map([
  ['ArrowDown', (index: number, count: number) => Math.min(index + 1, count - 1)],
  ['ArrowUp', (index: number) => Math.max(index - 1, 0)],
  ['Home', () => 0],
  ['End', (_: number, count: number) => count - 1],
]);

export class SiteList {
  readonly #list: HTMLElement;
  #buttons: readonly HTMLButtonElement[] = [];

  constructor(list: HTMLElement, onToggle: (site: number) => void) {
    this.#list = list;
    list.addEventListener('click', (event) => {
      const site = this.#siteAt(event.target);
      if (site !== null) onToggle(site);
    });
    list.addEventListener('keydown', (event) => this.#move(event));
  }

  show(result: PackageResult): void {
    fill(this.#list, ...reviewItems(result));
    this.#buttons = [...this.#list.querySelectorAll('button')];
  }

  update({ shown, open, seen, codes }: ReportState): void {
    if (shown === null) return;
    for (const button of this.#buttons) {
      const site = Number(button.dataset.site);
      const isOpen = site === open;
      button.setAttribute('aria-expanded', String(isOpen));
      button.dataset.seen = String(seen.has(site));
      const panel = need(this.#list, `#${button.getAttribute('aria-controls')}`, HTMLElement);
      panel.hidden = !isOpen;
      const call = shown.result.callSites[site];
      if (isOpen && call !== undefined) fill(panel, ...panelViews(shown.result, call, codes));
      else panel.replaceChildren();
    }
  }

  focus(site: number): void {
    this.#buttons.find((button) => Number(button.dataset.site) === site)?.focus();
  }

  #siteAt(target: EventTarget | null): number | null {
    const button = target instanceof Element ? target.closest('button') : null;
    return button === null ? null : Number(button.dataset.site);
  }

  #move(event: KeyboardEvent): void {
    const index = this.#buttons.findIndex((button) => button.contains(event.target as Node));
    const next = MOVES.get(event.key)?.(index, this.#buttons.length);
    if (index === -1 || next === undefined) return;
    event.preventDefault();
    this.#buttons[next]?.focus();
  }
}
