/**
 * The four releases that define the hard cases, through the command line, the Action and the
 * page, each as it is shipped. All three must give the same bytes.
 */
import { expect, type Page, test } from '@playwright/test';
import { readKnown } from '../../bench/known.ts';
import { type Answers, answersFor } from '../../bench/parity/answers.ts';
import { shippedResults } from '../../bench/parity/programs.ts';
import { type ReleaseCase, readCases } from '../../bench/t3/cases.ts';
import { FORM } from '../../site/copy.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { REGISTRY_ORIGIN } from '../../src/product.ts';
import { decodeShare } from '../../src/render/share.ts';

const IDS = ['picomatch-parens', 'lodash-from-pairs', 'semver-satisfies', 'jsonwebtoken-jws'];
const cases = readCases().filter(({ id }) => IDS.includes(id));

async function answerFor(page: Page, answers: Answers): Promise<void> {
  await page.route(`${REGISTRY_ORIGIN}/**`, (route) => {
    const found = answers[route.request().url()];
    const headers = { 'access-control-allow-origin': '*' };
    if (found === undefined) return route.fulfill({ status: 404, headers });
    const body = Buffer.from(found.body, 'base64');
    return route.fulfill({ status: 200, headers, contentType: found.type, body });
  });
}

/** Fills in the form as a reader does, and reads the link to the report. */
async function fromPage(page: Page, one: ReleaseCase): Promise<PackageResult> {
  await page.goto('');
  await page.getByLabel(FORM.package, { exact: true }).fill(one.package);
  await page.getByLabel(FORM.from, { exact: true }).fill(one.from);
  await page.getByLabel(FORM.to, { exact: true }).fill(one.to);
  await page.getByLabel(FORM.code, { exact: true }).fill(one.consumer.text);
  const link = page.locator('#open-report a');
  const before = await link.getAttribute('href');
  await page.getByRole('button', { name: FORM.submit }).click();
  await expect(link).not.toHaveAttribute('href', before ?? '');
  const outcome = await decodeShare((await link.getAttribute('href'))?.split('#')[1] ?? '');
  if (outcome.status !== 'ok') throw new Error('the link of the page cannot be read');
  return outcome.shared.result;
}

test('covers the four cases', () => {
  expect(cases.map(({ id }) => id).toSorted()).toEqual(IDS.toSorted());
});

for (const one of cases) {
  test(`gives the same result everywhere: ${one.id}`, async ({ page }) => {
    const known = readKnown('parity').some(({ id }) => id === one.id);
    test.fail(known, 'it is in the list of known failures');
    const answers = await answersFor(one);
    await answerFor(page, answers);
    const { commandLine, action } = await shippedResults(one, answers);
    const shown = await fromPage(page, one);
    expect(commandLine.kind).toBe(one.expect.kind);
    expect(JSON.stringify(action)).toBe(JSON.stringify(commandLine));
    expect(JSON.stringify(shown)).toBe(JSON.stringify(commandLine));
  });
}
