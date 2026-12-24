/** Serves the demo page for browser tests, and reads back where every block and name is. */
import { test as base, type Page } from '@playwright/test';
import { createServer } from 'vite';
import type { ScenePhase } from '../../site/scene/contract.ts';
import type { Box } from '../../site/scene/geometry.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { madeResults, type NamedResult, recordedResults } from '../site/scene-results.ts';

const FIRST_PORT = 5281;

export const test = base.extend<{ readonly demo: string }, { readonly origin: string }>({
  origin: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the names from the pattern.
    async ({}, use, { parallelIndex }) => {
      const port = FIRST_PORT + parallelIndex;
      const cacheDir = `node_modules/.vite-scene-${parallelIndex}`;
      const server = await createServer({
        server: { port, strictPort: true },
        cacheDir,
        // An old cache makes Vite reload the page as soon as the scene loads its physics.
        optimizeDeps: { force: true, entries: ['scene/demo/demo.html'] },
        logLevel: 'error',
      });
      await server.listen();
      await use(`http://localhost:${port}/underfoot/scene/demo/demo.html`);
      await server.close();
    },
    { scope: 'worker' },
  ],
  demo: async ({ origin, page }, use) => {
    await page.goto(`${origin}?blank`);
    await page.waitForFunction(() => 'demo' in window);
    // Labels and notes have a font each. Both have to be there before anything is measured.
    await page.evaluate(() =>
      Promise.all([
        document.fonts.load('16px "Commit Mono"'),
        document.fonts.load('640 16px Anybody'),
      ]),
    );
    await use(origin);
  },
});

/** What the demo page puts on its window. */
export interface DemoWindow extends Window {
  readonly demo: {
    readonly phases: ScenePhase[];
    readonly show: (result: PackageResult) => void;
    readonly scene: {
      readonly pull: () => void;
      readonly restore: () => void;
      readonly select: (site: number | null) => void;
      readonly setGravity: (on: boolean) => void;
    };
  };
}

export interface SeenBlock {
  readonly key: string;
  readonly kind: string;
  readonly text: string;
  readonly box: Box;
  /** The name on the block, turned with it. */
  readonly name: Box;
  /** Pixels between the text and the nearer side of the block. Negative when it is cut off. */
  readonly margin: number;
  readonly font: number;
}

export interface Seen {
  readonly width: number;
  readonly height: number;
  readonly blocks: readonly SeenBlock[];
}

/** Reads sizes before any transform and applies the transform here, so that turned names are exact. */
function read(): Seen {
  const host = document.getElementById('scene') as HTMLElement;
  // A gap that a file covers has lost its text on purpose. The block below still has the name.
  const blocks = [...host.querySelectorAll<HTMLElement>('.block:not(.is-covered)')].map(
    (node): SeenBlock => {
      const matrix = new DOMMatrix(getComputedStyle(node).transform);
      const angle = Math.atan2(matrix.b, matrix.a);
      const [width, height] = [node.offsetWidth, node.offsetHeight];
      const centre = { x: matrix.e + width / 2, y: matrix.f + height / 2 };
      const texts = [...node.querySelectorAll<HTMLElement>('.label, .note')];
      const left = Math.min(...texts.map((one) => one.offsetLeft));
      const right = Math.max(...texts.map((one) => one.offsetLeft + one.scrollWidth));
      const top = Math.min(...texts.map((one) => one.offsetTop));
      const bottom = Math.max(...texts.map((one) => one.offsetTop + one.offsetHeight));
      const [dx, dy] = [(left + right - width) / 2, (top + bottom - height) / 2];
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      return {
        key: node.querySelector('.label')?.textContent ?? '',
        kind: node.className.split(' ')[1] ?? '',
        text: node.textContent,
        box: { ...centre, width, height, angle },
        name: {
          x: centre.x + dx * cos - dy * sin,
          y: centre.y + dx * sin + dy * cos,
          width: right - left,
          height: bottom - top,
          angle,
        },
        margin: Math.min(left, width - right, top, height - bottom),
        font: Math.min(...texts.map((one) => Number.parseFloat(getComputedStyle(one).fontSize))),
      };
    },
  );
  return { width: host.clientWidth, height: host.clientHeight, blocks };
}

export const look = (page: Page): Promise<Seen> => page.evaluate(read);

/** Waits for a phase and ends every running animation at once. */
export async function reach(page: Page, phase: ScenePhase): Promise<void> {
  await page.waitForFunction((wanted) => {
    for (const animation of document.getAnimations()) animation.finish();
    return (window as unknown as DemoWindow).demo.phases.at(-1) === wanted;
  }, phase);
}

export const resultsToShow = (): readonly NamedResult[] => [
  ...recordedResults(),
  ...madeResults(200),
];
