/** The zero of the 404 can be carried back to its place. A click or Enter does the same. */
import { COMMON } from './copy.ts';
import { lessMotion, need } from './dom.ts';

const digits = need(document, '#digits', HTMLElement);
const zero = need(document, '#zero', HTMLElement);
const slot = need(document, '#slot', HTMLElement);
const settled = need(document, '#settled', HTMLElement);

/** How far a press may move and still be a click. */
const STILL = 6;

const LANDED = [
  { transform: 'none' },
  { transform: 'scale(1.05, 0.9)', offset: 0.35 },
  { transform: 'scale(0.99, 1.03)', offset: 0.7 },
  { transform: 'none' },
];

let held: { readonly id: number; readonly x: number; readonly y: number } | null = null;
let hasMoved = false;

const moveTo = (x: number, y: number): void =>
  zero.style.setProperty('translate', `${x.toFixed(1)}px ${y.toFixed(1)}px`);

/** What moves the zero from where it lies, or is held or falls, to the gap between the fours. */
function wayHome(): readonly [number, number] {
  const [x = 0, y = 0] = getComputedStyle(zero).translate.split(' ').map(Number.parseFloat);
  const [from, to] = [zero.getBoundingClientRect(), slot.getBoundingClientRect()];
  return [
    (x || 0) + to.x + to.width / 2 - from.x - from.width / 2,
    (y || 0) + to.y + to.height / 2 - from.y - from.height / 2,
  ];
}

function setBack(): void {
  const [x, y] = wayHome();
  moveTo(x, y);
  digits.dataset.whole = 'true';
  settled.textContent = COMMON.settled;
  if (lessMotion()) return;
  for (const [index, digit] of digits.querySelectorAll('.digit').entries()) {
    digit.firstElementChild?.animate(LANDED, { duration: 520, delay: 160 + index * 40 });
  }
}

function isNearSlot(): boolean {
  const [one, other] = [zero.getBoundingClientRect(), slot.getBoundingClientRect()];
  const across = Math.abs(one.x + one.width / 2 - other.x - other.width / 2);
  const down = Math.abs(one.y + one.height / 2 - other.y - other.height / 2);
  return across < other.width * 0.6 && down < other.height * 0.6;
}

zero.addEventListener('pointerdown', (event) => {
  if (digits.dataset.whole === 'true') return;
  held = { id: event.pointerId, x: event.clientX, y: event.clientY };
  hasMoved = false;
  zero.setPointerCapture(event.pointerId);
});
zero.addEventListener('pointermove', ({ pointerId, clientX, clientY }) => {
  if (held?.id !== pointerId) return;
  const [x, y] = [clientX - held.x, clientY - held.y];
  hasMoved ||= Math.hypot(x, y) > STILL;
  if (!hasMoved) return;
  digits.dataset.held = 'true';
  moveTo(x, y);
});
function letGo(): void {
  if (held === null) return;
  held = null;
  delete digits.dataset.held;
  if (!hasMoved) return;
  if (isNearSlot()) setBack();
  else zero.style.removeProperty('translate');
}
zero.addEventListener('pointerup', letGo);
zero.addEventListener('pointercancel', letGo);
zero.addEventListener('click', () => {
  if (hasMoved) hasMoved = false;
  else if (digits.dataset.whole !== 'true') setBack();
});
