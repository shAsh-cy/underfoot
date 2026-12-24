import { expect, type Page } from '@playwright/test';
import { type Box, cornersOf, overlap } from '../../site/scene/geometry.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { type DemoWindow, look, reach, resultsToShow, type Seen, test } from './scene-page.ts';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 390, height: 844 },
];
const PARTS = 4;
const STEEPEST = (85 * Math.PI) / 180;

const isInside = (box: Box, { width, height }: Seen): boolean =>
  cornersOf(box).every(([x, y]) => x >= -1 && x <= width + 1 && y >= -1 && y <= height + 1);

/** Pairs of blocks where the first covers part of the second, or of its name. */
function covered({ blocks }: Seen, what: 'box' | 'name', slack: number): readonly string[] {
  return blocks.flatMap((one, index) =>
    blocks
      .filter((other, at) => at !== index && overlap(other.box, one[what], slack))
      .map((other) => `${other.text} covers ${one.text}`),
  );
}

function textProblems({ blocks }: Seen): readonly string[] {
  return blocks.flatMap(({ text, margin, font }) => [
    ...(margin < 0.5 ? [`${text} is cut off by ${margin.toFixed(1)}`] : []),
    ...(font < 13 ? [`${text} has a font of ${font}`] : []),
  ]);
}

const outside = (seen: Seen): readonly string[] =>
  seen.blocks.filter(({ box }) => !isInside(box, seen)).map(({ text }) => `${text} is outside`);

const standingProblems = (seen: Seen): readonly string[] => [
  ...textProblems(seen),
  ...outside(seen),
  ...covered(seen, 'box', 1),
];

const fallenProblems = (seen: Seen): readonly string[] => [
  ...outside(seen),
  ...covered(seen, 'name', 2),
  ...seen.blocks
    .filter(({ box }) => Math.abs(box.angle) > STEEPEST)
    .map(({ text }) => `${text} is too steep`),
];

async function problemsOf(page: Page, name: string, result: PackageResult): Promise<string[]> {
  await page.evaluate((shown) => {
    const { demo } = window as unknown as DemoWindow;
    demo.phases.length = 0;
    demo.show(shown);
  }, result);
  await reach(page, 'standing');
  const standing = standingProblems(await look(page)).map((one) => `${name}, standing: ${one}`);
  const falls = result.changed.length > 0 || result.kind === 'broken_import';
  if (!falls) return standing;
  await page.evaluate(() => (window as unknown as DemoWindow).demo.scene.pull());
  await reach(page, 'fallen');
  return [...standing, ...fallenProblems(await look(page)).map((one) => `${name}, fallen: ${one}`)];
}

test.describe.configure({ mode: 'parallel' });

for (const viewport of SIZES) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    // Less motion shows the end of the same rehearsed fall at once, so 200 results take seconds.
    test.use({ viewport, contextOptions: { reducedMotion: 'reduce' } });
    for (let part = 0; part < PARTS; part += 1) {
      test(`every name can be read, part ${part + 1}`, async ({ demo, page }) => {
        test.setTimeout(120_000);
        expect(demo).toContain('demo.html');
        const problems: string[] = [];
        for (const [index, [name, result]] of resultsToShow().entries()) {
          if (index % PARTS === part) problems.push(...(await problemsOf(page, name, result)));
        }
        expect(problems).toEqual([]);
      });
    }
  });
}
