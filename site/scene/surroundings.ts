/** The page as the scene sees it: time, input, size and settings. */
import type { FrameSummary } from './frames.ts';
import type { HostSize } from './geometry.ts';
import type { Backstage } from './rehearse.ts';

/** What the scene needs from the page around it. */
export interface Surroundings extends Omit<Backstage, 'isStale'> {
  readonly size: () => HostSize;
  readonly lessMotion: () => boolean;
  readonly spring: () => string;
  readonly later: (action: () => void, ms: number) => () => void;
  readonly request: (callback: (now: number) => void) => number;
  readonly cancel: (id: number) => void;
  /** Calls back on the next key, press or scroll. Returns a way to stop waiting. */
  readonly onInput: (action: () => void) => () => void;
  readonly showPerf: (summary: FrameSummary, moving: number) => void;
}

const DEFAULT_TURF = 112;
const ENDS_BUILDING = ['keydown', 'pointerdown', 'wheel', 'touchmove'] as const;

export type PageWindow = Window & typeof globalThis;

function onInput(window: PageWindow, action: () => void): () => void {
  const forget = (): void => {
    for (const name of ENDS_BUILDING) window.removeEventListener(name, act, true);
  };
  const act = (): void => {
    forget();
    action();
  };
  for (const name of ENDS_BUILDING) {
    window.addEventListener(name, act, { capture: true, passive: true });
  }
  return forget;
}

/** Safari has no idle callback, so a short pause takes its place there. */
const idle = (window: PageWindow): Promise<void> =>
  new Promise((resolve) => {
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(() => resolve(), { timeout: 400 });
    } else setTimeout(resolve, 60);
  });

function perfPanel(host: HTMLElement): Surroundings['showPerf'] {
  const panel = host.ownerDocument.createElement('output');
  panel.className = 'scene-perf';
  const text = ({ median, high, script }: FrameSummary, moving: number): string =>
    `frame ${median.toFixed(1)} ms, 95th ${high.toFixed(1)} ms, script ${script.toFixed(1)} ms, ${moving} moving`;
  return (summary, moving) => {
    if (panel.parentNode === null) host.append(panel);
    panel.textContent = text(summary, moving);
  };
}

export function surroundingsOf(host: HTMLElement, window: PageWindow): Surroundings {
  const style = window.getComputedStyle(host);
  const less = window.matchMedia('(prefers-reduced-motion: reduce)');
  return {
    now: () => window.performance.now(),
    request: (callback) => window.requestAnimationFrame(callback),
    cancel: (id) => window.cancelAnimationFrame(id),
    idle: () => idle(window),
    pause: () => new Promise((resolve) => window.setTimeout(resolve, 0)),
    load: () => import('./physics.ts'),
    size: () => {
      const turf = Number.parseFloat(style.getPropertyValue('--scene-turf'));
      const { clientWidth: width, clientHeight: height } = host;
      return { width, height, turf: Number.isFinite(turf) ? turf : DEFAULT_TURF };
    },
    lessMotion: () => less.matches,
    spring: () => style.getPropertyValue('--spring').trim() || 'ease-out',
    later: (action, ms) => {
      const id = window.setTimeout(action, ms);
      return () => window.clearTimeout(id);
    },
    onInput: (action) => onInput(window, action),
    showPerf: perfPanel(host),
  };
}
