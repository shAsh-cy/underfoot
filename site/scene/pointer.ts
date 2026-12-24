/** Pointer input on blocks: a short press picks a block, a longer way drags it. */

const DRAG_DISTANCE = 5;

interface PointerHooks {
  /** Key of the block that an event target belongs to. */
  readonly keyOf: (target: EventTarget | null) => string | null;
  /** Called when a drag starts. False when this block cannot move now. */
  readonly grab: (key: string) => boolean;
  readonly drag: (key: string, x: number, y: number) => void;
  readonly drop: () => void;
  readonly pick: (key: string) => void;
  readonly rest: (key: string) => void;
}

interface Press {
  readonly key: string;
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  dragging: boolean;
}

type PointerEvents = Pick<
  HTMLElementEventMap,
  'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'pointerover'
>;
type Handler = (event: PointerEvent) => void;

/** Handlers for one layer. They share the press that is going on. */
function handlers(
  layer: HTMLElement,
  hooks: PointerHooks,
): Readonly<Record<keyof PointerEvents, Handler>> {
  let press: Press | null = null;
  /** True once the block follows the pointer. */
  const drags = (held: Press, { pointerId, clientX, clientY }: PointerEvent): boolean => {
    if (held.dragging) return true;
    if (Math.hypot(clientX - held.x, clientY - held.y) < DRAG_DISTANCE) return false;
    if (!hooks.grab(held.key)) {
      press = null;
      return false;
    }
    held.dragging = true;
    layer.setPointerCapture(pointerId);
    layer.classList.add('is-dragging');
    layer.ownerDocument.getSelection()?.removeAllRanges();
    return true;
  };
  const end: Handler = ({ pointerId, type }) => {
    if (press?.pointer !== pointerId) return;
    const { key, dragging } = press;
    press = null;
    layer.classList.remove('is-dragging');
    if (dragging) hooks.drop();
    else if (type === 'pointerup') hooks.pick(key);
  };
  return {
    pointerdown: ({ target, button, pointerId, clientX, clientY }) => {
      const key = hooks.keyOf(target);
      if (key === null || button !== 0 || press !== null) return;
      press = { key, pointer: pointerId, x: clientX, y: clientY, dragging: false };
    },
    pointermove: (event) => {
      if (press?.pointer !== event.pointerId || !drags(press, event)) return;
      const { left, top } = layer.getBoundingClientRect();
      hooks.drag(press.key, event.clientX - left, event.clientY - top);
    },
    pointerup: end,
    pointercancel: end,
    pointerover: ({ target, pointerType }) => {
      const key = hooks.keyOf(target);
      if (key !== null && press === null && pointerType === 'mouse') hooks.rest(key);
    },
  };
}

export function listen(layer: HTMLElement, hooks: PointerHooks): () => void {
  const all = Object.entries(handlers(layer, hooks)) as [keyof PointerEvents, Handler][];
  for (const [name, handler] of all) layer.addEventListener(name, handler);
  return () => {
    for (const [name, handler] of all) layer.removeEventListener(name, handler);
  };
}
