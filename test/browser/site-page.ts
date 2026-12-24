/** What every browser test of the site needs: an engine that follows a script, and the checks. */
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import type { Problem, Step } from '../../site/worker/protocol.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { layoutProblems } from './site-layout.ts';

export const resultOf = (name: string): PackageResult =>
  JSON.parse(readFileSync(`test/fixtures/results/${name}.json`, 'utf8')) as PackageResult;

/** One answer of the engine. Without an answer and without a problem it stays at the last step. */
export interface Reply {
  readonly steps?: readonly Step[];
  readonly answer?: unknown;
  readonly problem?: Problem;
  /** Between the steps and the answer, so that the page is drawn with the steps first. */
  readonly pauseMs?: number;
}

/** By question, and for a check by the name of the package. */
export type Script = Readonly<Record<string, Reply>>;

const WORKER = `
self.onmessage = ({ data: { id, kind, input } }) => {
  const { steps = [], answer, problem, pauseMs } = SCRIPT[input.name] ?? SCRIPT[kind] ?? {};
  for (const step of steps) self.postMessage({ id, type: 'step', step });
  const end = () => {
    if (problem) self.postMessage({ id, type: 'failed', problem });
    else if (answer !== undefined) self.postMessage({ id, type: 'done', answer });
  };
  if (pauseMs) setTimeout(end, pauseMs);
  else end();
};`;

/** The page loads its real worker by address. Here that address answers with the script. */
export async function followScript(page: Page, script: Script): Promise<void> {
  const body = `const SCRIPT = ${JSON.stringify(script)};${WORKER}`;
  await page.route('**/assets/engine-*.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body }),
  );
}

/**
 * Tests never use the network. A request that leaves the machine fails the test, and so does a
 * broken script or anything that the security policy of the page has refused.
 */
export function stayLocal(): void {
  const wrong: string[] = [];
  test.beforeEach(async ({ page }) => {
    wrong.length = 0;
    page.on('pageerror', ({ message }) => wrong.push(message));
    page.on('console', (message) => {
      if (/Content Security Policy|TrustedHTML|TrustedScript/.test(message.text())) {
        wrong.push(message.text());
      }
    });
    await page.route(/^https?:\/\/(?!localhost)/, (route) => {
      throw new Error(`a test asked for ${route.request().url()}`);
    });
  });
  test.afterEach(() => {
    expect(wrong).toEqual([]);
  });
}

/** Blocks land and fall in real time. It takes seconds, so only a few tests ask for it. */
export const withMotion = (page: Page): Promise<void> =>
  page.emulateMedia({ reducedMotion: 'no-preference' });

/** Any key ends the landing of the blocks. Then it waits until nothing has moved for a while. */
export async function settle(page: Page): Promise<void> {
  await page.keyboard.press('Shift');
  await page.evaluate(async () => {
    const places = (): string =>
      [...document.querySelectorAll('.scene .block, .digit')]
        .map((block) => block.getBoundingClientRect())
        .map(({ x, y, width }) => `${x.toFixed()} ${y.toFixed()} ${width.toFixed()}`)
        .join();
    const isMoving = (): boolean =>
      document.getAnimations().some(({ playState }) => playState === 'running');
    let before = '';
    for (let quiet = 0, look = 0; quiet < 3 && look < 100; look += 1) {
      await new Promise((resolve) => setTimeout(resolve, 45));
      const now = places();
      quiet = now === before && !isMoving() ? quiet + 1 : 0;
      before = now;
    }
  });
}

const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/**
 * No text on other text, nothing wider than the screen, and nothing that axe finds. `parts` are
 * the parts of the page that a state changes. Without them axe reads the whole page.
 */
export async function expectSound(
  page: Page,
  state: string,
  parts: readonly string[] = [],
): Promise<void> {
  await settle(page);
  expect.soft(await page.evaluate(layoutProblems), `layout: ${state}`).toEqual([]);
  // The legacy mode leaves out frames, which these pages do not have, and takes half the time.
  const axe = new AxeBuilder({ page }).withTags(RULES).setLegacyMode(true);
  for (const part of parts) axe.include(part);
  const { violations } = await axe.analyze();
  const found = violations.flatMap(({ id, nodes }) => nodes.map(({ target }) => `${id} ${target}`));
  expect.soft(found, `axe: ${state}`).toEqual([]);
}

/** Writes down every movement of the layout that no key or click has caused. */
export const watchShifts = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { shifts: seen });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const { value, hadRecentInput, sources } = entry as PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources: readonly { node: Node | null }[];
        };
        if (hadRecentInput) continue;
        const nodes = sources.map(({ node }) => (node instanceof Element ? node.className : ''));
        seen.push(`${location.pathname} ${value.toFixed(4)} ${nodes.join(', ')}`);
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

export const shiftsSoFar = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() => (window as unknown as { shifts: string[] }).shifts);
