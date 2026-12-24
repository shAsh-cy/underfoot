/** The ways to use the site: keyboard, no script, less motion, large text, slow fonts. */

import { expect, type Page, test } from '@playwright/test';
import { COMMON, FORM, HOME, REPORT, SCENE } from '../../site/copy.ts';
import { EVIDENCE, TRUST } from '../../site/copy-pages.ts';
import { EXAMPLES } from '../../site/data/examples.ts';
import { SOURCES } from '../../site/data/sources.ts';
import { fullPlace } from '../../site/views/calls.ts';
import type { CallSite } from '../../src/core/result.ts';
import { REGISTRY_ORIGIN } from '../../src/product.ts';
import { encodeShare } from '../../src/render/share.ts';
import { madeRegistry, PLAIN, PLAIN_USE } from '../site/made-registry.ts';
import { layoutProblems } from './site-layout.ts';
import {
  expectSound,
  followScript,
  resultOf,
  settle,
  shiftsSoFar,
  stayLocal,
  watchShifts,
  withMotion,
} from './site-page.ts';

const PAGES = ['', 'report/', 'evidence/', '404.html'] as const;
const FELL = 'Two of your three calls stood on it.';

stayLocal();

test('checks two releases with the real engine and a registry in the test', async ({ page }) => {
  const answer = madeRegistry([PLAIN]);
  await page.route(`${REGISTRY_ORIGIN}/**`, (route) => {
    const { status, contentType, body } = answer(route.request().url());
    const headers = { 'access-control-allow-origin': '*' };
    return route.fulfill({ status, contentType, body, headers });
  });
  await page.goto('');
  await page.getByLabel(FORM.package, { exact: true }).fill(PLAIN.name);
  await page.getByLabel(FORM.package, { exact: true }).blur();
  await expect(page.getByLabel(FORM.to, { exact: true })).toHaveValue('1.0.1');
  await expect(page.locator('#versions option')).toHaveCount(2);
  await page.getByLabel(FORM.code, { exact: true }).fill(PLAIN_USE);
  await page.getByRole('button', { name: FORM.submit }).click();
  await expect(page.locator('#said .sentence')).toHaveText('One function changed.');
  await expect(page.locator('#paths')).toContainText('inner()');
  await page.getByRole('link', { name: HOME.report }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    REPORT.title(PLAIN.name, '1.0.0', '1.0.1'),
  );
});

test('works without JavaScript', async ({ browser, contextOptions, baseURL }) => {
  const context = await browser.newContext({ ...contextOptions, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(baseURL ?? '');
  await expect(page.locator('#scene [role=img]:visible')).toHaveCount(1);
  await expect(page.locator('.instead .sentence')).toHaveText(FELL);
  await expect(page.locator('.instead code')).toHaveText(COMMON.command);
  await expect(page.locator('.instead code')).toBeVisible();
  await expect(page.locator('#paths')).toContainText(
    fullPlace(EXAMPLES[0].result.callSites[1] as CallSite),
  );
  for (const id of ['#check button', '#pull', '#releases', '.copy']) {
    await expect(page.locator(id).first()).toBeHidden();
  }
  await page.goto(`${baseURL}report/`);
  await expect(page.locator('noscript .sentence')).toHaveText(REPORT.noScript);
  await expect(page.locator('noscript .sentence')).toBeVisible();
  await page.goto(`${baseURL}evidence/`);
  await expect(page.getByRole('heading', { name: EVIDENCE.planted.title })).toBeVisible();
  await page.goto(`${baseURL}404.html`);
  await expect(page.getByRole('link', { name: COMMON.home })).toBeVisible();
  await context.close();
});

test('has sound pages for the evidence and for a wrong address', async ({ page }) => {
  await page.goto('evidence/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(EVIDENCE.title);
  await expect(page.getByText(TRUST.blind)).toBeVisible();
  await expectSound(page, 'evidence');
  await page.goto('404.html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(COMMON.missing);
  await expectSound(page, 'wrong address');
  await page.getByRole('button', { name: COMMON.setBack }).press('Enter');
  await expect(page.locator('#settled')).toHaveText(COMMON.settled);
  await expectSound(page, 'set back');
  await page.getByRole('link', { name: COMMON.home }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(HOME.title.join(' '));
});

test('sets the zero back with a finger or a mouse', async ({ page }) => {
  await withMotion(page);
  await page.goto('404.html');
  const [zero, slot] = [page.locator('#zero'), page.locator('#slot')];
  const [from, to] = [await zero.boundingBox(), await slot.boundingBox()];
  if (from === null || to === null) throw new Error('the digits are not on the page');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - 40, { steps: 3 });
  await expect(page.locator('#digits')).toHaveAttribute('data-held', 'true');
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator('#digits')).toHaveAttribute('data-whole', 'true');
  await settle(page);
  const [now, wanted] = [await zero.boundingBox(), await slot.boundingBox()];
  expect(Math.abs((now?.x ?? 0) - (wanted?.x ?? 99))).toBeLessThan(2);
});

/** Goes through the page with the Tab key. Returns what had the focus without showing it. */
async function unseenFocus(page: Page): Promise<readonly string[]> {
  const unseen: string[] = [];
  const count = await page.locator('a, button, input, textarea, [tabindex="0"], summary').count();
  for (let step = 0; step < count; step += 1) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) return null;
      const { outlineStyle, outlineWidth } = getComputedStyle(active);
      const isRadio = active instanceof HTMLInputElement && active.type === 'radio';
      const isSeen = outlineStyle !== 'none' && Number.parseFloat(outlineWidth) >= 2;
      return isSeen || isRadio ? null : active.outerHTML.slice(0, 80);
    });
    if (name !== null) unseen.push(name);
  }
  return unseen;
}

test('shows the focus everywhere and can be used with the keyboard alone', async ({ page }) => {
  await followScript(page, {});
  for (const path of PAGES) {
    await page.goto(path);
    expect(await unseenFocus(page), path).toEqual([]);
  }
  await page.goto('');
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip')).toBeFocused();
  await page.getByRole('radio', { name: /picomatch/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel(FORM.package, { exact: true })).toHaveValue(SOURCES[1].name);
  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: SCENE.pullOne }).press('Enter');
  await expect(page.locator('#said .sentence')).toHaveText(FELL);
  const gravity = page.getByRole('button', { name: SCENE.gravity });
  // Blocks that never move have nothing to switch.
  await expect(gravity).toBeHidden();
  await withMotion(page);
  await gravity.press('Space');
  await expect(gravity).toHaveAttribute('aria-pressed', 'false');
});

test('has no movement when less motion is wanted', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('');
  await page.getByRole('button', { name: SCENE.pullOne }).click();
  await expect(page.locator('#said .sentence')).toHaveText(FELL);
  await expectSound(page, 'less motion', ['#try']);
  const long = await page.evaluate(() =>
    [...document.querySelectorAll('main *')]
      .filter((element) => element.closest('.scene') === null)
      .filter((element) => Number.parseFloat(getComputedStyle(element).transitionDuration) > 0),
  );
  expect(long).toEqual([]);
});

/** Opens every page and tells what moved without the reader doing anything. */
async function shiftsOf(page: Page): Promise<readonly string[]> {
  await withMotion(page);
  await watchShifts(page);
  const shifts: string[] = [];
  for (const path of PAGES) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    shifts.push(...(await shiftsSoFar(page)));
  }
  return shifts;
}

test('does not move while it loads', async ({ page }) => {
  expect(await shiftsOf(page)).toEqual([]);
});

test('does not move when the fonts are late', async ({ page }) => {
  await page.route('**/*.woff2', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 350));
    await route.continue();
  });
  expect(await shiftsOf(page)).toEqual([]);
});

test('stays sound without its fonts', async ({ page }) => {
  await page.route('**/*.woff2', (route) => route.abort());
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByText(REPORT.opening)).toBeHidden();
    await settle(page);
    expect.soft(await page.evaluate(layoutProblems), path).toEqual([]);
  }
});

/** Between a tablet and a laptop the scene is narrow, and so is the answer above it. */
test('keeps the main button away from the edge', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it chooses its own screens, so once is enough');
  await page.goto('');
  for (const width of [960, 1024, 1100, 1200, 1280]) {
    await page.setViewportSize({ width, height: 768 });
    const { right = width } = await page
      .locator('#pull')
      .evaluate((one) => ({ right: one.getBoundingClientRect().right }));
    expect(right, String(width)).toBeLessThanOrEqual(width - 30);
    expect.soft(await page.evaluate(layoutProblems), String(width)).toEqual([]);
  }
});

/** Two small phones, and a laptop at 200 percent. */
const SMALL = [
  [320, 640],
  [360, 640],
  [683, 384],
] as const;

for (const [width, height] of SMALL) {
  test(`fits a screen of ${width} by ${height}`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'it chooses its own screens, so once is enough');
    await page.setViewportSize({ width, height });
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.getByText(REPORT.opening)).toBeHidden();
      await settle(page);
      expect.soft(await page.evaluate(layoutProblems), path).toEqual([]);
    }
    await page.goto(`report/#${await encodeShare(resultOf('reaches'))}`);
    await expect(page.locator('#said .sentence')).toHaveText(FELL);
    await settle(page);
    expect.soft(await page.evaluate(layoutProblems), 'report').toEqual([]);
  });
}

test('fits the smallest phone when the fonts never come', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it chooses its own screens, so once is enough');
  await page.route('**/*.woff2', (route) => route.abort());
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByText(REPORT.opening)).toBeHidden();
    await settle(page);
    expect.soft(await page.evaluate(layoutProblems), path).toEqual([]);
  }
});
