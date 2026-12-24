/** Every state of the form and of the answer on the start page. */

import { expect, type Page, test } from '@playwright/test';
import { FORM, HOME, PROBLEM, RESULT, RUNNING, SCENE } from '../../site/copy.ts';
import { EXAMPLES } from '../../site/data/examples.ts';
import { SOURCES } from '../../site/data/sources.ts';
import { placeOf } from '../../site/views/sentences.ts';
import type { Problem } from '../../site/worker/protocol.ts';
import type { CallSite } from '../../src/core/result.ts';
import {
  expectSound,
  followScript,
  type Reply,
  resultOf,
  settle,
  stayLocal,
  withMotion,
} from './site-page.ts';

const CHANGING = ['#try', '.ground'];

const sound = (page: Page, state: string): Promise<void> => expectSound(page, state, CHANGING);
const failing = (code: Problem['code'], subject = ''): Reply => ({ problem: { code, subject } });
const checked = (name: string): Reply => ({ answer: { result: resultOf(name), fragment: 'x' } });

const FETCHED = { stage: 'fetched' } as const;
const READ = { stage: 'read', functions: 212 } as const;
const COMPARED = { stage: 'compared', changed: 3 } as const;

const SCRIPT = {
  picomach: failing('unknown_package', 'picomach'),
  'no-such-version': failing('unknown_version', 'no-such-version@4.0.6'),
  offline: failing('offline'),
  registry: failing('registry'),
  heavy: failing('over_limit', 'compressed'),
  fetching: {},
  read: { steps: [FETCHED, READ] },
  compared: { steps: [FETCHED, READ, COMPARED] },
  walked: { steps: [FETCHED, READ, COMPARED, { stage: 'walked' }] },
  reaches: checked('reaches'),
  large: checked('reaches-large'),
  'in-steps': { ...checked('reaches-large'), steps: [FETCHED, READ, COMPARED], pauseMs: 400 },
  'may-reach': checked('may_reach'),
  'open-end': checked('may_reach-open'),
  'no-caller': checked('may_reach-no-caller'),
  'no-path': checked('no_path'),
  unchanged: checked('unchanged'),
  'broken-import': checked('broken_import'),
  'cannot-read': checked('cannot_read'),
} as const satisfies Readonly<Record<string, Reply>>;

async function open(page: Page): Promise<void> {
  await followScript(page, SCRIPT);
  await page.goto('');
}

async function check(page: Page, name: string, from = '4.0.6', to = '4.0.7'): Promise<void> {
  await page.getByLabel(FORM.package, { exact: true }).fill(name);
  await page.getByLabel(FORM.from, { exact: true }).fill(from);
  await page.getByLabel(FORM.to, { exact: true }).fill(to);
  await page.getByRole('button', { name: FORM.submit }).click();
}

const notice = (page: Page) => page.locator('#notice');
const sentence = (page: Page) => page.locator('#said .sentence');

/** The last call of the first example reaches nothing. */
const LAST = placeOf(EXAMPLES[0].result.callSites.at(-1) as CallSite);
const [, SECOND] = SOURCES;

stayLocal();

test('stands on the first example, and falls when the change is pulled out', async ({ page }) => {
  await withMotion(page);
  await open(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(HOME.title.join(' '));
  await expect(sentence(page)).toHaveText('One function changed.');
  await expectSound(page, 'first example');
  await page.getByRole('button', { name: SCENE.pullOne }).click();
  await expect(sentence(page)).toHaveText('Two of your three calls stood on it.');
  await expect(page.locator('#said .detail')).toContainText(`We found no path from ${LAST}.`);
  await expect(page.locator('#meaning')).toHaveText(SCENE.meaning);
  await sound(page, 'fallen');
  await page.getByRole('button', { name: SCENE.restore }).click();
  await expect(sentence(page)).toHaveText('One function changed.');
});

test('says what is missing while the form is filled in', async ({ page }) => {
  await open(page);
  await check(page, '');
  await expect(notice(page)).toHaveText(FORM.empty);
  await expect(page.getByLabel(FORM.package, { exact: true })).toBeFocused();
  await expect(page.getByLabel(FORM.package, { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await sound(page, 'empty');
  await page.getByLabel(FORM.package, { exact: true }).fill('semver');
  await page.getByLabel(FORM.to, { exact: true }).fill('');
  await expect(notice(page)).toHaveText(FORM.typing);
  await sound(page, 'typing');
  await check(page, 'semver', '7.5.2', '7.5.2');
  await expect(notice(page)).toHaveText(FORM.sameVersion);
  await sound(page, 'same version twice');
  await expect(sentence(page)).toHaveText('One function changed.');
});

const PROBLEMS = [
  ['picomach', PROBLEM.unknownPackage('picomach'), 'picomach'],
  ['no-such-version', PROBLEM.unknownVersion('no-such-version', '4.0.6'), '4.0.6'],
  ['registry', PROBLEM.registry, null],
  ['heavy', PROBLEM.limits, null],
] as const;

test('names every problem and leaves the last answer standing', async ({ page }) => {
  await open(page);
  for (const [name, text, wrong] of PROBLEMS) {
    await check(page, name);
    await expect(notice(page)).toContainText(text);
    if (wrong !== null) await expect(page.locator('[aria-invalid="true"]')).toHaveValue(wrong);
    await expect(sentence(page)).toHaveText('One function changed.');
    await sound(page, name);
  }
});

test('keeps the three examples when there is no network', async ({ page, context }) => {
  await open(page);
  await page.getByLabel(FORM.package, { exact: true }).focus();
  await context.setOffline(true);
  await check(page, 'offline');
  await expect(notice(page)).toHaveText(PROBLEM.offline);
  await sound(page, 'offline');
  await page.getByRole('radio', { name: SECOND.name }).check({ force: true });
  await expect(page.getByLabel(FORM.package, { exact: true })).toHaveValue(SECOND.name);
  await expect(sentence(page)).not.toBeEmpty();
});

test('says that there is no network when the form is first used without one', async ({
  page,
  context,
}) => {
  await page.goto('');
  await context.setOffline(true);
  await page.getByRole('button', { name: FORM.submit }).click();
  await expect(notice(page)).toHaveText(PROBLEM.offline);
  await sound(page, 'offline from the start');
});

test('shows on the first screen how often a path is missed', async ({ page }) => {
  await open(page);
  for (const { name } of SOURCES) {
    await page.getByRole('radio', { name }).check({ force: true });
    await page.locator('#pull').click();
    const link = page.locator('#said .caveat a');
    await expect(link).toHaveText(RESULT.missed);
    await settle(page);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(link).toBeInViewport({ ratio: 1 });
  }
});

test('shows the answer from its first line when a check is done', async ({ page }) => {
  await open(page);
  for (const name of ['in-steps', 'unchanged', 'no-path', 'broken-import']) {
    await check(page, name);
    await expect(notice(page)).toBeEmpty();
    await settle(page);
    const top = await sentence(page).evaluate((one) => one.getBoundingClientRect().top);
    expect(top, name).toBeGreaterThanOrEqual(15);
    await page.locator('#submit').scrollIntoViewIfNeeded();
  }
});

test('starts the headline beside the answer on a tall screen', async ({ page }) => {
  test.skip((page.viewportSize()?.height ?? 0) < 1000, 'lower screens have no room to spare');
  await open(page);
  const [line, answer] = await Promise.all(
    ['h1 span', '#said'].map((name) => page.locator(name).first().boundingBox()),
  );
  expect(Math.abs((line?.y ?? 0) - (answer?.y ?? 999))).toBeLessThan(40);
});

test('writes no code smaller than 14 pixels', async ({ page }) => {
  for (const path of ['', 'evidence/']) {
    await page.goto(path);
    const sizes = await page
      .locator('main code')
      .evaluateAll((all) => all.map((one) => Number.parseFloat(getComputedStyle(one).fontSize)));
    expect(Math.min(...sizes), path).toBeGreaterThanOrEqual(14);
  }
});

test('keeps a long list short until the reader wants all of it', async ({ page }) => {
  await open(page);
  await check(page, 'large');
  await expect(page.locator('#paths li:visible')).toHaveCount(10);
  const more = page.locator('#paths summary');
  expect((await more.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await sound(page, 'long list, closed');
  await more.click();
  await expect(page.locator('#paths li:visible')).toHaveCount(
    resultOf('reaches-large').callSites.length,
  );
  await sound(page, 'long list, open');
});

const STAGES = [
  ['fetching', RUNNING.fetching],
  ['read', RUNNING.reading(212)],
  ['compared', RUNNING.compared(3)],
  ['walked', RUNNING.walking],
] as const;

test('tells each stage that really finished, and stops when asked', async ({ page }) => {
  await open(page);
  for (const [name, text] of STAGES) {
    await check(page, name);
    await expect(notice(page)).toHaveText(text);
    await expect(sentence(page)).toHaveText(text);
    await sound(page, `running, ${name}`);
    await page.getByRole('button', { name: FORM.cancel }).click();
    await expect(notice(page)).toHaveText(FORM.cancelled);
  }
  await expect(sentence(page)).toHaveText('One function changed.');
  await expect(page.getByRole('button', { name: FORM.submit })).toBeVisible();
  await sound(page, 'cancelled');
});

/** What stands at first, the button, and what it says after the pull. */
const RESULTS = [
  ['reaches', 'One function changed.', SCENE.pullOne, 'Two of your three calls stood on it.'],
  ['may-reach', 'One function changed.', SCENE.pullOne, RESULT.mayReach(1, 'yours')],
  ['open-end', 'One function changed.', SCENE.pullOne, RESULT.openEnd(1, 'yours')],
  ['no-caller', 'One function changed.', SCENE.pullOne, RESULT.noCaller(1)],
  ['no-path', 'One value changed.', SCENE.pullOne, RESULT.noPath(1)],
  ['unchanged', RESULT.unchanged, null, null],
  ['broken-import', RESULT.brokenImport, null, null],
  ['cannot-read', RESULT.minified, null, null],
] as const;

for (const [name, first, button, after] of RESULTS) {
  test(`shows a result of the kind ${name}`, async ({ page }) => {
    await open(page);
    await check(page, name);
    await expect(sentence(page)).toHaveText(first);
    await expect(notice(page)).toBeEmpty();
    await expect(page.locator('.releases :checked')).toHaveCount(0);
    await sound(page, name);
    if (button === null || after === null) {
      await expect(page.locator('#pull')).toBeHidden();
      return;
    }
    await page.getByRole('button', { name: button }).click();
    await expect(sentence(page)).toHaveText(after);
    const told = (await page.locator('main').innerText()).includes('We found no path');
    expect(told || name !== 'no-path').toBe(true);
    await expect(page.locator('#no-proof')).toBeVisible({ visible: told });
    await sound(page, `${name}, pulled`);
  });
}
