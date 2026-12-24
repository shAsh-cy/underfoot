import { type CDPSession, expect, type Page } from '@playwright/test';
import type { ScenePhase, Structure } from '../../site/scene/contract.ts';
import { posterHtml } from '../../site/scene/poster.ts';
import { buildStructure } from '../../site/scene/structure.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { recordedResults } from '../site/scene-results.ts';
import { type DemoWindow, look, reach, type SeenBlock, test } from './scene-page.ts';

const recorded = recordedResults();
const named = (name: string): PackageResult => {
  const found = recorded.find(([file]) => file === `${name}.json`);
  if (found === undefined) throw new Error(`no result ${name}`);
  return found[1];
};

test.use({ viewport: { width: 1366, height: 768 } });
test.describe.configure({ mode: 'parallel' });

const show = (page: Page, result: PackageResult): Promise<void> =>
  page.evaluate((shown) => {
    const { demo } = window as unknown as DemoWindow;
    demo.phases.length = 0;
    demo.show(shown);
  }, result);

type Action = 'pull' | 'restore';
const act = (page: Page, action: Action): Promise<void> =>
  page.evaluate((name) => (window as unknown as DemoWindow).demo.scene[name](), action);

/** Waits in real time, without ending any animation. */
const waitFor = (page: Page, phase: ScenePhase): Promise<unknown> =>
  page.waitForFunction(
    (wanted) => (window as unknown as DemoWindow).demo.phases.at(-1) === wanted,
    phase,
  );

const poses = async (page: Page): Promise<readonly SeenBlock['box'][]> =>
  (await look(page)).blocks.map(({ box }) => box);

/** Farthest that any block is from where it is in the other picture. */
function farthest(left: readonly SeenBlock['box'][], right: readonly SeenBlock['box'][]): number {
  expect(left.length).toBe(right.length);
  return Math.max(
    ...left.map((box, index) => {
      const other = right[index] ?? box;
      return Math.hypot(box.x - other.x, box.y - other.y) + Math.abs(box.angle - other.angle) * 50;
    }),
  );
}

async function pulled(page: Page, result: PackageResult): Promise<readonly SeenBlock['box'][]> {
  await show(page, result);
  await reach(page, 'standing');
  await act(page, 'pull');
  await waitFor(page, 'fallen');
  return poses(page);
}

test('falls the same way every time, and the way it was rehearsed', async ({ demo, page }) => {
  expect(demo).toContain('demo.html');
  const first = await pulled(page, named('reaches'));
  const second = await pulled(page, named('reaches'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const drawn = await pulled(page, named('reaches'));
  expect(farthest(first, second)).toBeLessThan(0.1);
  expect(farthest(first, drawn)).toBeLessThan(3);
});

test('puts every block back where it stood', async ({ demo, page }) => {
  expect(demo).toContain('demo.html');
  await show(page, named('reaches'));
  await reach(page, 'standing');
  const before = await poses(page);
  await act(page, 'pull');
  await waitFor(page, 'fallen');
  expect(farthest(before, await poses(page))).toBeGreaterThan(50);
  await act(page, 'restore');
  await waitFor(page, 'standing');
  expect(farthest(before, await poses(page))).toBeLessThan(0.1);
});

test('moves nothing but the change when no path reaches it', async ({ demo, page }) => {
  expect(demo).toContain('demo.html');
  await show(page, named('no_path'));
  await reach(page, 'standing');
  const before = await look(page);
  await act(page, 'pull');
  await waitFor(page, 'fallen');
  const after = await look(page);
  const moved = after.blocks.filter(({ box }, index) => {
    const was = before.blocks[index]?.box ?? box;
    return Math.hypot(box.x - was.x, box.y - was.y) > 0.1;
  });
  expect(moved.map(({ kind }) => kind)).toEqual(['changed']);
});

test('breaks without a pull when an import is gone', async ({ demo, page }) => {
  expect(demo).toContain('demo.html');
  await show(page, named('broken_import'));
  await waitFor(page, 'fallen');
  const phases = await page.evaluate(() => (window as unknown as DemoWindow).demo.phases);
  expect(phases).toEqual(['building', 'standing', 'falling', 'fallen']);
});

test('lets the reader drag the change out by hand', async ({ demo, page }) => {
  expect(demo).toContain('demo.html');
  await show(page, named('reaches'));
  await reach(page, 'standing');
  const block = page.locator('.block.changed');
  const box = await block.boundingBox();
  if (box === null) throw new Error('no red block');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y + 60, { steps: 4 });
  await waitFor(page, 'falling');
  await page.mouse.move(x - 120, y + 120, { steps: 6 });
  await expect.poll(async () => (await block.boundingBox())?.x).toBeLessThan(box.x - 60);
  await page.mouse.up();
  await waitFor(page, 'fallen');
});

test('keeps blocks on the page and names readable after a throw', async ({ demo, page }) => {
  expect(demo).toContain('demo.html');
  await pulled(page, named('reaches'));
  const box = await page.locator('.block.file.is-loose').first().boundingBox();
  if (box === null) throw new Error('no loose file');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 500, box.y - 500, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(3000);
  const { blocks, width, height } = await look(page);
  for (const { box: end, text } of blocks) {
    expect(Math.abs(end.angle), text).toBeLessThan((85 * Math.PI) / 180);
    expect(end.x > 0 && end.x < width && end.y > 0 && end.y < height, text).toBe(true);
  }
});

/** Seconds that the main thread has spent on script. Other programs do not count. */
async function scriptTime(session: CDPSession): Promise<number> {
  const { metrics } = await session.send('Performance.getMetrics');
  return metrics.find(({ name }) => name === 'ScriptDuration')?.value ?? Number.NaN;
}

/** The frame rate of a shared machine says little, so this asks how much work a frame is. */
test('needs little script per frame on a slow processor', async ({ demo, page }) => {
  expect(demo).toContain('demo.html');
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable', { timeDomain: 'threadTicks' });
  const result = named('reaches-large');
  const { blocks } = buildStructure(result, { maxFiles: 5, maxTowers: 3 });
  await show(page, result);
  await reach(page, 'standing');
  // The first fall prepares the code.
  await act(page, 'pull');
  await waitFor(page, 'fallen');
  await act(page, 'restore');
  await waitFor(page, 'standing');
  await session.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.evaluate(() => {
    const moved = new Set<Node>();
    const seen = { frames: 0, moved };
    Object.assign(window, { seen });
    const count = (): void => {
      seen.frames += 1;
      requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
    new MutationObserver((changes) => {
      for (const { target } of changes) moved.add(target);
    }).observe(document.getElementById('scene') as HTMLElement, {
      subtree: true,
      attributeFilter: ['style'],
    });
  });
  const before = await scriptTime(session);
  await act(page, 'pull');
  await waitFor(page, 'fallen');
  const spent = (await scriptTime(session)) - before;
  const { frames, moving } = await page.evaluate(() => {
    const { seen } = window as unknown as { seen: { frames: number; moved: Set<Node> } };
    const nodes = [...seen.moved].filter((node) => (node as Element).matches('.block'));
    return { frames: seen.frames, moving: nodes.length };
  });
  expect(moving).toBe(blocks.filter(({ loose }) => loose).length);
  expect(moving).toBeLessThanOrEqual(24);
  expect((spent * 1000) / frames).toBeLessThan(8);
});

const poster = (page: Page, structure: Structure): Promise<void> =>
  page.evaluate((html) => {
    const host = document.getElementById('scene') as HTMLElement;
    host.className = '';
    host.innerHTML = html;
    host.style.setProperty('position', 'relative');
  }, posterHtml(structure));

for (const [name, result] of recorded) {
  test(`draws the poster where the scene stands: ${name}`, async ({ demo, page }) => {
    expect(demo).toContain('demo.html');
    const structure = buildStructure(result, { maxFiles: 5, maxTowers: 3 });
    const places = (): Promise<readonly number[][]> =>
      page.evaluate(() =>
        [...document.querySelectorAll('.block')].map((node) => {
          const { left, top, width, height } = node.getBoundingClientRect();
          return [left, top, width, height];
        }),
      );
    await show(page, result);
    await reach(page, 'standing');
    const live = await places();
    await poster(page, structure);
    const drawn = await places();
    expect(drawn.length).toBe(live.length);
    const off = live.flatMap((box, index) =>
      box.map((value, side) => Math.abs(value - (drawn[index]?.[side] ?? Number.NaN))),
    );
    expect(Math.max(...off)).toBeLessThan(1);
  });
}
