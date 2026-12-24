/** The two switches of the scene, on the start page and on the report page. */
import type { PackageResult } from '../src/core/result.ts';
import { SCENE } from './copy.ts';
import { lessMotion, need } from './dom.ts';
import { canPull } from './views/facts.ts';

const MOST_PULL = 8;

/** The main button leans a little towards a mouse. Never on touch and never with less motion. */
function magnetic(button: HTMLElement): void {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const within = (value: number): number => Math.max(-MOST_PULL, Math.min(MOST_PULL, value));
  button.addEventListener('pointermove', ({ clientX, clientY }) => {
    if (lessMotion()) return;
    const box = button.getBoundingClientRect();
    const x = within((clientX - box.x - box.width / 2) * 0.14);
    const y = within((clientY - box.y - box.height / 2) * 0.2);
    button.style.setProperty('translate', `${x.toFixed(1)}px ${y.toFixed(1)}px`);
  });
  button.addEventListener('pointerleave', () => button.style.removeProperty('translate'));
}

export function pullLabel(changed: number, isDown: boolean): string {
  if (isDown) return changed === 1 ? SCENE.restore : SCENE.restoreMany;
  return changed === 1 ? SCENE.pullOne : SCENE.pullMany;
}

export interface ControlEvents {
  readonly onPull: () => void;
  readonly onGravity: (on: boolean) => void;
}

export class Controls {
  readonly #box: HTMLElement;
  readonly #pull: HTMLButtonElement;
  readonly #gravity: HTMLButtonElement;

  constructor(root: ParentNode, { onPull, onGravity }: ControlEvents) {
    this.#box = need(root, '#controls', HTMLElement);
    this.#pull = need(root, '#pull', HTMLButtonElement);
    this.#gravity = need(root, '#gravity', HTMLButtonElement);
    this.#pull.addEventListener('click', onPull);
    this.#gravity.addEventListener('click', () => {
      const on = this.#gravity.getAttribute('aria-pressed') !== 'true';
      this.#gravity.setAttribute('aria-pressed', String(on));
      onGravity(on);
    });
    magnetic(this.#pull);
  }

  /**
   * `result` is null while a check runs. The buttons keep their room, and with a result that has
   * nothing to pull they are not seen at all.
   */
  update(result: PackageResult | null, isDown: boolean): void {
    const isOn = result !== null && canPull(result);
    this.#box.dataset.idle = String(result !== null && !isOn);
    this.#pull.disabled = !isOn;
    this.#gravity.disabled = !isOn;
    if (isOn) this.#pull.textContent = pullLabel(result.changed.length, isDown);
  }
}
