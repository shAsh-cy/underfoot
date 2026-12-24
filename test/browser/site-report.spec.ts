/** Every state of the report page, and how a reader moves through one. */
import { expect, type Page, test } from '@playwright/test';
import { FORM, PATHS, PROBLEM, REPORT, SCENE } from '../../site/copy.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { encodeShare } from '../../src/render/share.ts';
import {
  expectSound,
  followScript,
  resultOf,
  type Script,
  settle,
  shiftsSoFar,
  stayLocal,
  watchShifts,
  withMotion,
} from './site-page.ts';

const line = (number: number, text: string, changed = false) => ({ number, text, changed });
const EXCERPT = {
  before: [line(40, 'function parse(input) {'), line(41, '  return input.length;', true)],
  after: [line(44, 'function parse(input) {'), line(45, '  return input.length + 1;', true)],
};

const opening = (result: PackageResult, more: Script = {}, total?: number): Script => ({
  open: {
    answer: {
      status: 'ok',
      shared: {
        result,
        shortened: total !== undefined,
        total: total ?? result.callSites.length,
      },
    },
  },
  excerpt: { answer: EXCERPT },
  again: { answer: true },
  ...more,
});

const sentence = (page: Page) => page.locator('#said .sentence');
const site = (page: Page, name: RegExp) => page.locator('#sites button').filter({ hasText: name });

stayLocal();

test('opens a link, lets the change fall once and says what stood on it', async ({ page }) => {
  await withMotion(page);
  await watchShifts(page);
  await page.goto(`report/#${await encodeShare(resultOf('reaches'))}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    REPORT.title('picomatch', '4.0.6', '4.0.7'),
  );
  await expect(sentence(page)).toHaveText('Two of your three calls stood on it.');
  await expect(page.locator('#origin')).toContainText(REPORT.fromLink);
  await expect(page.locator('#progress')).toHaveText(REPORT.progress(0, 3));
  await expect(page.locator('#pull')).toHaveText(SCENE.restore);
  await expectSound(page, 'valid link');
  expect(await shiftsSoFar(page)).toEqual([]);
});

test('keeps the fall when the screen is turned', async ({ page }) => {
  await followScript(page, opening(resultOf('reaches')));
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.goto('report/#x');
  await expect(page.locator('#scene')).toHaveAttribute('data-phase', 'fallen');
  for (const [wide, high] of [
    [Math.min(width, 600), height],
    [Math.max(height, 900), 600],
  ] as const) {
    await page.setViewportSize({ width: wide, height: high });
    await settle(page);
    await expect(page.locator('#scene')).toHaveAttribute('data-phase', 'fallen');
    await expect(page.locator('#scene .is-fallen')).not.toHaveCount(0);
    await expect(page.locator('#pull')).toHaveText(SCENE.restore);
  }
});

test('tells what is wrong with an import that is gone, and nothing that calms', async ({
  page,
}) => {
  await followScript(page, opening(resultOf('broken_import')));
  await page.goto('report/#x');
  await expect(page.locator('#sites')).toContainText(PATHS.gone('9.0.0'));
  await expect(page.locator('#meaning')).toBeHidden();
  await site(page, /cache/).click();
  await expect(page.locator('.panel:visible')).not.toContainText('no path');
  await expectSound(page, 'import that is gone');
});

test('keeps to the part of a result that a short link holds', async ({ page }) => {
  await followScript(page, opening(resultOf('reaches'), {}, 40));
  await page.goto('report/#x');
  await expect(page.locator('#cut')).toHaveText(REPORT.shortened(3, 40));
  await expect(sentence(page)).toHaveText(/^Two of the three call sites in this link/);
  await expectSound(page, 'shortened');
});

test('shows a long list with long names, and what the picture leaves out', async ({ page }) => {
  const large = resultOf('reaches-large');
  await followScript(page, opening(large));
  await page.goto('report/#x');
  await expect(page.locator('#sites button')).toHaveCount(large.callSites.length);
  await expect(page.locator('#left-out')).toHaveText(
    /^The picture has room for \d+ of 34 calls\. The others are in the list\.$/,
  );
  await expectSound(page, 'long list');
});

for (const [name, fragment, text] of [
  ['a damaged link', '#Aa1STUvD-damaged', REPORT.damaged],
  ['no link', '', REPORT.none],
] as const) {
  test(`offers a new check for ${name}`, async ({ page }) => {
    await page.goto(`report/${fragment}`);
    await expect(sentence(page)).toHaveText(text);
    await expect(page.locator('#review')).toBeHidden();
    await expect(page.locator('#pull')).toBeHidden();
    await expectSound(page, name);
    await page.getByRole('link', { name: REPORT.run }).click();
    await expect(page.getByRole('button', { name: FORM.submit })).toBeVisible();
  });
}

test('walks through the call sites with the keyboard', async ({ page }) => {
  await followScript(page, opening(resultOf('reaches')));
  await page.goto('report/#x');
  await expect(sentence(page)).toHaveText('Two of your three calls stood on it.');
  await site(page, /glob/).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: REPORT.way })).toBeVisible();
  await expect(page.locator('del')).toContainText('return input.length;');
  await expect(page.locator('ins')).toContainText('return input.length + 1;');
  await expect(page.locator('#progress')).toHaveText(REPORT.progress(1, 3));
  await expectSound(page, 'open call site');
  await page.keyboard.press('ArrowDown');
  await expect(site(page, /lint/)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(site(page, /glob/)).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('End');
  await expect(site(page, /watch/)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#progress')).toHaveText(REPORT.done);
  await expect(page.locator('.panel:visible')).toContainText(REPORT.code.nothing);
  await expectSound(page, 'all looked at');
});

const AGAIN = [
  ['the same change', { answer: true }, REPORT.same],
  ['another change', { answer: false }, REPORT.different],
  ['no answer', { problem: { code: 'registry', subject: '' } }, PROBLEM.registry],
] as const;

for (const [name, again, text] of AGAIN) {
  test(`checks a link again and finds ${name}`, async ({ page }) => {
    await followScript(page, opening(resultOf('reaches'), { again }));
    await page.goto('report/#x');
    await page.getByRole('button', { name: REPORT.again }).click();
    await expect(page.locator('#again-text')).toHaveText(text);
  });
}

test('writes hostile names as text', async ({ page }) => {
  const result = resultOf('reaches');
  const evil = '<img src=x onerror=alert(1)>`\u202e';
  const [first, ...rest] = result.callSites;
  const callSites = first === undefined ? [] : [{ ...first, file: evil }, ...rest];
  await followScript(page, opening({ ...result, package: evil, callSites }));
  page.on('dialog', () => expect.soft('no dialog').toBe('a dialog'));
  await page.goto('report/#x');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('<img src=x');
  await expect(page.locator('main img')).toHaveCount(0);
  await expect(page.locator('#sites')).toContainText('\\u{202e}');
  await expectSound(page, 'hostile names');
});
