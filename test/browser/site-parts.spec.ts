/** What loads when, what fits on the first screen, and the parts that no other test touches. */
import { expect, type Page, test } from '@playwright/test';
import { COMMON, FORM, SHORT } from '../../site/copy.ts';
import { INSTALL } from '../../site/copy-pages.ts';
import { encodeShare } from '../../src/render/share.ts';
import { resultOf, settle, stayLocal } from './site-page.ts';

const FINGER = 44;

stayLocal();

/** Links inside a sentence are as tall as their line, and WCAG leaves them out as well. */
const smallTargets = (page: Page): Promise<readonly string[]> =>
  page.evaluate((least) => {
    const isInText = (one: Element): boolean =>
      one.tagName === 'A' &&
      one.closest('p:not(.run, .aside, .open-report), li:has(p), dd') !== null;
    return [...document.querySelectorAll('a, button, input, textarea, summary, .releases label')]
      .filter((one) => one.checkVisibility({ opacityProperty: true }) && !isInText(one))
      .map((one) => ({ one, box: (one.closest('.releases label') ?? one).getBoundingClientRect() }))
      .filter(({ box }) => box.width < least - 0.5 || box.height < least - 0.5)
      .map(({ one, box }) => `${one.textContent} ${box.width.toFixed()} ${box.height.toFixed()}`);
  }, FINGER);

test('loads both fonts at once, the engine at the first use of the form, and nothing foreign', async ({
  page,
}) => {
  const asked: URL[] = [];
  page.on('request', (request) => asked.push(new URL(request.url())));
  await page.goto('');
  await settle(page);
  const names = asked.map(({ pathname }) => pathname.replace(/^.*\//, ''));
  expect(names.filter((name) => name.endsWith('.woff2'))).toHaveLength(2);
  expect(names.filter((name) => name.startsWith('engine-'))).toEqual([]);
  expect(new Set(asked.map(({ origin }) => origin)).size).toBe(1);
  const engine = page.waitForRequest(/\/assets\/engine-/);
  await page.getByLabel(FORM.package, { exact: true }).focus();
  await engine;
});

test('shows the headline, the structure and the way to start on the first screen', async ({
  page,
  isMobile,
}) => {
  await page.goto('');
  await settle(page);
  const height = page.viewportSize()?.height ?? 0;
  const lowest = await page.locator('#scene .block:visible').evaluateAll((blocks) => {
    const bottoms = blocks.map((block) => block.getBoundingClientRect().bottom);
    return Math.max(...bottoms);
  });
  const first = isMobile ? ['h1', '#releases', '#pull'] : ['h1', '#releases', '#pull', '#submit'];
  for (const selector of first) {
    await expect.soft(page.locator(selector), selector).toBeInViewport({ ratio: 1 });
  }
  expect(lowest).toBeGreaterThan(0);
  expect(lowest).toBeLessThanOrEqual(height);
});

test('has targets that a finger can hit', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'only touch needs them');
  const report = `report/#${await encodeShare(resultOf('reaches'))}`;
  for (const path of ['', report, 'report/', 'evidence/', '404.html']) {
    await page.goto(path);
    await settle(page);
    expect.soft(await smallTargets(page), path.slice(0, 12)).toEqual([]);
  }
});

test('goes to each part by the stack at the edge, and marks where the reader is', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'a phone has no room for it');
  await page.goto('');
  for (const name of [SHORT.answer, SHORT.comment, SHORT.trust, SHORT.install, SHORT.try]) {
    const link = page.locator('.tower').getByRole('link', { name });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.tower [aria-current]')).toHaveCount(1);
  }
});

test('copies the workflow file and sets the last block into the wall', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('');
  const button = page.getByRole('button', { name: COMMON.copyName(INSTALL.copyName) });
  const before = await button.boundingBox();
  await expect(page.locator('.wall .last')).toHaveCSS('opacity', '0');
  await button.click();
  await expect(page.locator('.wall .last')).toHaveCSS('opacity', '1');
  const done = page.locator('.workflow .copy');
  await expect(done).toHaveAccessibleName(COMMON.copied);
  expect((await done.boundingBox())?.width).toBe(before?.width);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(await page.locator('#workflow').textContent());
});
