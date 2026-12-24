import { afterEach, describe, expect, it, vi } from 'vitest';
import { homeFrom } from '../../site/build/collect.ts';
import { FORM, HOME, PROBLEM, RESULT, RUNNING } from '../../site/copy.ts';
import { EXAMPLES } from '../../site/data/examples.ts';
import { SOURCES } from '../../site/data/sources.ts';
import { homePage } from '../../site/pages/home.ts';
import { type Opened, openPage, settled } from './browser.ts';
import { fileOf, resultOf } from './fixtures.ts';

const VIEWS = homePage(await homeFrom(fileOf, ''));
const open = (setting?: Parameters<typeof openPage>[2]): Promise<Opened> =>
  openPage(VIEWS, () => import('../../site/home.ts'), setting);

const KNOWN = { versions: ['1.0.0', '1.1.0', '2.0.0'], latest: '1.1.0' };
const BEFORE = 'One function changed.';
const AFTER = 'Two of your three calls stood on it.';

function type({ page }: Opened, field: string, text: string): void {
  const input = page.the(`#field-${field}`);
  input.value = text;
  input.send('input');
  if (field === 'package') input.send('change');
}
const submit = ({ page }: Opened): boolean => page.the('#check').send('submit');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('first screen', () => {
  it('lets the structure land once in a session, and leaves the poster after that', async () => {
    expect((await open()).scene.told).toEqual(['gravity true', 'show']);
    const again = await open({ isVisited: true });
    expect(again.scene.told).toEqual([]);
    expect(again.text('.sentence')).toBe(BEFORE);
    expect(again.engine.workers).toHaveLength(0);
  });

  it('says what the picture leaves out, and nothing when it has everything', async () => {
    const opened = await open();
    expect(opened.text('#left-out')).toBe('');
    submit(opened);
    const checked = { result: resultOf('reaches-large'), fragment: 'x' };
    await opened.engine.answer('check', checked);
    expect(opened.text('#left-out')).toContain(` of ${checked.result.callSites.length} calls.`);
  });

  it('gives the answer when the change is pulled out, and takes it back with the block', async () => {
    const { page, scene, text } = await open({ isVisited: true });
    page.the('#pull').click();
    expect(scene.told).toEqual(['gravity true', 'show', 'pull']);
    scene.phase('falling');
    expect(text('.sentence')).toBe(AFTER);
    expect(page.the('#answer-box').classList.contains('is-hit')).toBe(true);
    expect(text('#pull')).toBe('Put it back');
    page.the('#pull').click();
    expect(scene.told.at(-1)).toBe('restore');
    scene.phase('returning');
    expect(text('.sentence')).toBe(BEFORE);
  });

  it('passes the gravity switch on, also when nothing was drawn yet', async () => {
    const { page, scene } = await open({ isVisited: true });
    page.the('#gravity').click();
    expect(page.the('#gravity').getAttribute('aria-pressed')).toBe('false');
    page.the('#pull').click();
    expect(scene.told[0]).toBe('gravity false');
    page.the('#gravity').click();
    expect(scene.told.at(-1)).toBe('gravity true');
  });

  it('shows another release with its code and its report', async () => {
    const { page, scene, text } = await open();
    const [, second] = page.querySelectorAll('#releases input');
    second?.send('change');
    expect(page.the('#field-package').value).toBe(SOURCES[1].name);
    expect(page.the('#field-code').value).toBe(SOURCES[1].code);
    expect(text('.detail')).toContain(EXAMPLES[1].result.changed[0]?.package.replace(/@.*/, ''));
    expect(scene.shown?.result).toBe('reaches');
    expect(page.the('#open-report a').getAttribute('href')).toMatch(/\/report\/#.{40}/);
  });

  it('names the white blocks after what the reader gave: code, or nothing', async () => {
    const opened = await open();
    expect(opened.text('#key-file')).toBe(HOME.key.file);
    submit(opened);
    const result = resultOf('reaches');
    const callSites = result.callSites.map((site) => ({ ...site, file: '', line: 0 }));
    await opened.engine.answer('check', { result: { ...result, callSites }, fragment: 'x' });
    expect(opened.text('#key-file')).toBe(HOME.keyExport);
    opened.page.querySelectorAll('#releases input')[0]?.send('change');
    expect(opened.text('#key-file')).toBe(HOME.key.file);
  });

  it('marks the part of the page that is in the middle of the screen', async () => {
    const { page, inView } = await open();
    inView('trust');
    const current = page.querySelectorAll('.tower a').filter((a) => a.hasAttribute('aria-current'));
    expect(current.map(({ hash }) => hash)).toEqual(['#trust']);
  });
});

describe('form', () => {
  it('starts the engine on the first focus and not before', async () => {
    const opened = await open();
    expect(opened.engine.workers).toHaveLength(0);
    opened.page.the('#field-from').focus();
    opened.page.the('#field-to').focus();
    expect(opened.engine.asked('versions')).toEqual(['picomatch']);
  });

  it('offers the two newest versions of a new package and forgets the example code', async () => {
    const opened = await open();
    type(opened, 'package', ' semver ');
    expect(opened.page.the('#field-code').value).toBe('');
    await opened.engine.answer('versions', KNOWN);
    expect(opened.page.the('#field-from').value).toBe('1.0.0');
    expect(opened.page.the('#field-to').value).toBe('1.1.0');
    const options = opened.page.querySelectorAll('#versions option');
    expect(options.map((one) => one.value)).toEqual(['2.0.0', '1.1.0', '1.0.0']);
  });

  it('keeps versions that fit, and code that the reader wrote', async () => {
    const opened = await open();
    type(opened, 'code', 'mine();');
    type(opened, 'from', '2.0.0');
    type(opened, 'package', 'semver');
    await opened.engine.answer('versions', KNOWN);
    expect(opened.page.the('#field-from').value).toBe('2.0.0');
    expect(opened.page.the('#field-code').value).toBe('mine();');
  });

  it('drops versions that arrive after the name changed', async () => {
    const opened = await open();
    type(opened, 'package', 'semver');
    opened.page.the('#field-package').value = 'lodash';
    await opened.engine.answer('versions', KNOWN);
    expect(opened.page.querySelectorAll('#versions option')).toEqual([]);
  });

  it('tells about an unknown name, but not about a network that a reader has not asked for', async () => {
    const opened = await open();
    type(opened, 'package', 'semvr');
    await opened.engine.refuse('versions', 'registry');
    expect(opened.text('#notice')).toBe(FORM.ready);
    type(opened, 'package', 'semvr');
    await opened.engine.refuse('versions', 'unknown_package', 'semvr');
    expect(opened.text('#notice')).toBe(PROBLEM.unknownPackage('semvr'));
    expect(opened.page.the('#field-package').getAttribute('aria-invalid')).toBe('true');
    type(opened, 'package', 'semver');
    expect(opened.page.the('#field-package').getAttribute('aria-invalid')).toBe('false');
  });

  it('goes to the field that is missing', async () => {
    const opened = await open();
    type(opened, 'to', '');
    expect(submit(opened)).toBe(true);
    expect(opened.page.activeElement).toBe(opened.page.the('#field-to'));
    expect(opened.engine.asked('check')).toEqual([]);
  });
});

describe('check', () => {
  const result = resultOf('no_path');

  it('shows each stage when it is done, and then the result', async () => {
    const { engine, page, scene, text } = await open();
    page.the('#answer-box').box = { x: 0, y: 0, top: -300, width: 300, height: 80 };
    page.the('#check').send('submit');
    expect([text('.sentence'), text('#submit')]).toEqual([RUNNING.fetching, FORM.cancel]);
    expect(page.the('#pull').disabled).toBe(true);
    engine.step({ stage: 'fetched' });
    engine.step({ stage: 'read', functions: 212 });
    expect(text('#notice')).toBe('Reading 212 functions');
    engine.step({ stage: 'compared', changed: 3 });
    engine.step({ stage: 'walked' });
    await engine.answer('check', { result, fragment: '' });
    expect(scene.told.slice(2)).toEqual([
      'stage fetched',
      'stage read',
      'stage compared',
      'stage walked',
      'show',
    ]);
    expect(page.the('#answer-box').scrolls).toBe(1);
    expect([text('#notice'), text('#submit')]).toEqual(['', FORM.submit]);
    expect(page.the('#open-report').hidden).toBe(true);
    expect(page.the('#meaning').hidden).toBe(true);
    expect(page.querySelectorAll('#releases input').some((one) => one.checked)).toBe(false);
  });

  it.each([
    ['reaches', false, true, RESULT.under],
    ['unchanged', true, true, RESULT.under],
    ['broken_import', true, true, RESULT.under],
    ['cannot_read', true, false, RESULT.notCompared],
  ])('says beside the list only what is true for %s', async (name, noMeaning, isListed, under) => {
    const { engine, page, text } = await open();
    page.the('#check').send('submit');
    await engine.answer('check', { result: resultOf(name), fragment: 'x' });
    expect(page.the('#meaning').hidden).toBe(noMeaning);
    expect(page.the('#list-title').hidden).toBe(!isListed);
    expect(text('#under')).toBe(under);
  });

  it('stops when asked, and puts the last answer back', async () => {
    const { engine, page, scene, text } = await open();
    page.the('#check').send('submit');
    engine.step({ stage: 'fetched' });
    page.the('#check').send('submit');
    await settled();
    expect(engine.workers[0]?.isOver).toBe(true);
    expect([text('#notice'), text('.sentence')]).toEqual([FORM.cancelled, BEFORE]);
    expect(scene.told.at(-1)).toBe('show');
  });

  it('is dropped when the reader picks an example meanwhile', async () => {
    const { engine, page, text } = await open();
    page.the('#check').send('submit');
    page.querySelectorAll('#releases input')[2]?.send('change');
    await settled();
    expect(engine.workers[0]?.isOver).toBe(true);
    expect(text('#notice')).toBe('');
    expect(page.the('#field-package').value).toBe(SOURCES[2].name);
    expect(text('#submit')).toBe(FORM.submit);
  });

  it('keeps the last answer when it fails, and goes to the field that caused it', async () => {
    const { engine, page, scene, text } = await open();
    page.the('#check').send('submit');
    await engine.refuse('check', 'unknown_version', 'picomatch@4.0.7');
    expect(text('#notice')).toBe(PROBLEM.unknownVersion('picomatch', '4.0.7'));
    expect(page.activeElement).toBe(page.the('#field-to'));
    expect(text('.sentence')).toBe(BEFORE);
    expect(scene.told).toEqual(['gravity true', 'show']);
  });

  it('says when a package is too large, and knows when there is no network', async () => {
    const { engine, page, text } = await open({ onLine: false });
    page.the('#check').send('submit');
    await engine.refuse('check', 'over_limit', 'compressed');
    expect(text('#notice')).toBe(PROBLEM.limits);
    page.the('#check').send('submit');
    await engine.refuse('check', 'offline');
    expect(text('#notice')).toBe(PROBLEM.offline);
  });

  it('survives an engine that breaks', async () => {
    const { engine, page, text } = await open();
    page.the('#check').send('submit');
    engine.workers[0]?.onerror?.({} as ErrorEvent);
    await settled();
    expect(text('#notice')).toBe(PROBLEM.engine);
  });

  it('says that there is no network when the engine cannot be loaded without one', async () => {
    const { engine, page, text } = await open({ onLine: false });
    page.the('#check').send('submit');
    engine.workers[0]?.onerror?.({} as ErrorEvent);
    await settled();
    expect(text('#notice')).toBe(PROBLEM.offline);
  });
});

describe('copy buttons', () => {
  it('copy the text, say so for a moment and drop the last block into the wall', async () => {
    vi.useFakeTimers();
    const { page, text } = await open();
    const button = page.the('.workflow .copy');
    button.click();
    await settled();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(text('#workflow'));
    expect(button.getAttribute('aria-label')).toBe('Copied');
    expect(page.the('#wall').dataset.done).toBe('true');
    vi.advanceTimersByTime(2000);
    expect(button.dataset.done).toBeUndefined();
    expect(button.getAttribute('aria-label')).toBe('Copy the workflow file');
  });

  it('select the text when the clipboard is closed', async () => {
    const { page } = await open();
    const selectAllChildren = vi.fn();
    vi.stubGlobal('getSelection', () => ({ selectAllChildren }));
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(new Error('not allowed'));
    page.the('.workflow .copy').click();
    await settled();
    expect(selectAllChildren).toHaveBeenCalledWith(page.the('#workflow'));
    expect(page.the('.workflow .copy').getAttribute('aria-label')).toBe('Selected');
  });
});
