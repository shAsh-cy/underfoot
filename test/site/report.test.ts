import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMON, PATHS, PROBLEM, REPORT } from '../../site/copy.ts';
import { missingPage } from '../../site/pages/missing.ts';
import { reportPage } from '../../site/pages/report.ts';
import { whole } from '../../site/views/facts.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { type Opened, openPage } from './browser.ts';
import { resultOf } from './fixtures.ts';
import type { FakeElement } from './page-dom.ts';

const reaches = resultOf('reaches');

const start = (onLine = true): Promise<Opened> =>
  openPage(reportPage(), () => import('../../site/report.ts'), { hash: '#packed', onLine });

async function open(result: PackageResult = reaches, onLine = true): Promise<Opened> {
  const opened = await start(onLine);
  await opened.engine.answer('open', { status: 'ok', shared: whole(result) });
  return opened;
}
const buttons = ({ page }: Opened): readonly FakeElement[] =>
  page.querySelectorAll('#sites button');
const buttonsIn = (page: Opened['page']): number => page.querySelectorAll('#sites button').length;
const isOpen = (one: FakeElement | undefined): boolean =>
  one?.getAttribute('aria-expanded') === 'true';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('report page', () => {
  it('hands the part after the hash to the worker, once, and shows what comes back', async () => {
    const opened = await open();
    const { engine, page, scene, text } = opened;
    expect(engine.asked('open')).toEqual(['#packed']);
    expect(text('#title')).toBe('picomatch 4.0.6 to 4.0.7');
    expect(page.title).toBe('picomatch 4.0.6 to 4.0.7 | Report');
    expect(buttons(opened)).toHaveLength(3);
    expect([page.the('#review').hidden, page.the('#cut').hidden]).toEqual([false, true]);
    expect(scene.told).toEqual(['gravity true', 'show']);
  });

  it('keeps the fall when the screen is turned', async () => {
    const { page, scene, screen } = await open();
    expect(page.the('#scene')).toBeDefined();
    screen.turn();
    expect(scene.told.at(-1)).toBe('show');
    scene.phase('falling');
    screen.turn();
    expect(scene.told.at(-1)).toBe('show down');
    scene.phase('returning');
    screen.turn();
    expect(scene.told.at(-1)).toBe('show');
  });

  it('says how many call sites the picture has no room for', async () => {
    expect((await open()).text('#left-out')).toBe('');
    const many = resultOf('reaches-large');
    const { page, scene, text } = await open(many);
    const drawn = many.callSites.length - (scene.shown?.hiddenSites ?? 0);
    expect(drawn).toBeLessThan(buttonsIn(page));
    expect(text('#left-out')).toBe(
      `The picture has room for ${drawn} of ${buttonsIn(page)} calls. The others are in the list.`,
    );
  });

  it('lets the change fall once, and keeps the answer when it stands again', async () => {
    const { page, scene, text } = await open();
    expect(text('.sentence')).toBe('One function changed.');
    scene.phase('standing');
    expect(scene.told.at(-1)).toBe('pull');
    scene.phase('falling');
    expect(text('.sentence')).toBe('Two of your three calls stood on it.');
    expect(page.the('#said').classList.contains('is-hit')).toBe(true);
    expect(text('#unseen .sentence')).toBe('One function changed.');
    page.the('#pull').click();
    scene.phase('returning');
    scene.phase('standing');
    expect(scene.told.at(-1)).toBe('restore');
    expect(text('.sentence')).toBe('Two of your three calls stood on it.');
    page.the('#pull').click();
    expect(scene.told.at(-1)).toBe('pull');
  });

  it('does not pull while a call site is open, and never when nothing would fall', async () => {
    const opened = await open();
    buttons(opened)[0]?.click();
    opened.scene.phase('standing');
    expect(opened.scene.told).not.toContain('pull');
    const quiet = await open(resultOf('unchanged'));
    quiet.scene.phase('standing');
    expect(quiet.scene.told).not.toContain('pull');
    expect(quiet.page.the('#pull').disabled).toBe(true);
  });

  it('opens one call site at a time and fetches the code of a change once', async () => {
    const opened = await open();
    const { engine, scene, text } = opened;
    const [first, second, third] = buttons(opened);
    first?.click();
    expect(isOpen(first)).toBe(true);
    expect(text('#progress')).toBe('1 of 3 looked at');
    expect(text('#site-0')).toContain(REPORT.code.loading);
    second?.click();
    expect([isOpen(first), isOpen(second)]).toEqual([false, true]);
    const line = { number: 1181, text: 'eos()', changed: true };
    await engine.answer('excerpt', { before: [line], after: [line] });
    expect(text('#site-1')).toContain('eos()');
    third?.click();
    expect(text('#site-2')).toContain(REPORT.code.nothing);
    expect(text('#progress')).toBe(REPORT.done);
    expect(engine.asked('excerpt')).toHaveLength(1);
    third?.click();
    expect(scene.told.at(-1)).toBe('select null');
  });

  it('tries again to fetch the code after a failure', async () => {
    const opened = await open();
    const [first] = buttons(opened);
    first?.click();
    await opened.engine.refuse('excerpt', 'registry');
    expect(opened.text('#site-0')).toContain(PROBLEM.registry);
    first?.click();
    first?.click();
    expect(opened.engine.asked('excerpt')).toHaveLength(2);
  });

  it('opens the call site of a block that was picked, and moves the focus there', async () => {
    const opened = await open();
    opened.scene.pick([2, 1]);
    const chosen = opened.page.the('#sites button[data-seen]');
    expect(chosen).toBeDefined();
    expect(opened.page.activeElement?.dataset.site).toBe('2');
    opened.scene.pick([2]);
    opened.scene.pick([]);
    expect(isOpen(opened.page.activeElement ?? undefined)).toBe(true);
  });

  it('numbers call sites as in the whole result, also when the scene leaves out an import', async () => {
    const [first] = reaches.callSites;
    if (first === undefined) throw new Error('no call');
    const line = { ...first, use: 'import' as const, reach: 'none' as const, changed: null };
    const opened = await open({ ...reaches, callSites: [line, ...reaches.callSites] });
    const [button] = buttons(opened);
    button?.click();
    expect(button?.dataset.site).toBe('1');
    expect(opened.scene.told.at(-1)).toBe('select 0');
    opened.scene.pick([2]);
    expect(opened.page.activeElement?.dataset.site).toBe('3');
    expect(opened.scene.told.at(-1)).toBe('select 2');
  });

  it('moves through the list with the keyboard and stays inside it', async () => {
    const opened = await open();
    const all = buttons(opened);
    const press = (key: string): number => {
      (opened.page.activeElement ?? all[0])?.send('keydown', { key });
      return all.indexOf(opened.page.activeElement as FakeElement);
    };
    all[0]?.focus();
    expect(['ArrowDown', 'End', 'ArrowDown', 'ArrowUp', 'Home', 'ArrowUp', 'x'].map(press)).toEqual(
      [1, 2, 2, 1, 0, 0, 0],
    );
  });

  it.each([
    [true, REPORT.same],
    [false, REPORT.different],
  ])('checks again, and says what the files show: %s', async (isSame, sentence) => {
    const { engine, page, text } = await open();
    page.the('#again').click();
    page.the('#again').click();
    expect(text('#again-text')).toBe(REPORT.checking);
    await engine.answer('again', isSame);
    expect(text('#again-text')).toBe(sentence);
    expect(engine.asked('again')).toHaveLength(1);
  });

  it.each([
    ['offline', false, PROBLEM.offlineReport],
    ['offline', true, PROBLEM.registry],
    ['over_limit', true, PROBLEM.size],
    ['integrity', true, PROBLEM.archive],
    ['unknown_package', true, PROBLEM.notPublic('picomatch')],
    ['engine', true, PROBLEM.engine],
    ['engine', false, PROBLEM.offlineReport],
  ] as const)('names the reason when it cannot check again: %s', async (code, onLine, text) => {
    const opened = await open(reaches, onLine);
    opened.page.the('#again').click();
    await opened.engine.refuse('again', code, 'picomatch');
    expect(opened.text('#again-text')).toBe(text);
  });

  it('does not say that a missing import still works', async () => {
    const { page, text } = await open(resultOf('broken_import'));
    expect(page.the('#meaning').hidden).toBe(true);
    expect(text('#sites')).toContain(PATHS.gone('9.0.0'));
    page.the('#sites button').click();
    expect(text('#sites')).not.toContain(REPORT.code.nothing);
  });

  it('says what a short link left out', async () => {
    const opened = await start();
    const shared = { result: reaches, shortened: true, total: 40 };
    await opened.engine.answer('open', { status: 'ok', shared });
    expect(opened.text('#cut')).toBe(REPORT.shortened(3, 40));
    expect(opened.page.the('#cut').hidden).toBe(false);
  });

  it.each([
    ['damaged', REPORT.damaged, REPORT.crate],
    ['empty', REPORT.none, REPORT.gap],
  ] as const)('offers a new check for a link that is %s', async (status, sentence, label) => {
    const { engine, page, scene, text } = await start();
    await engine.answer('open', { status });
    expect(text('.sentence')).toBe(sentence);
    expect(page.the('#run').hidden).toBe(false);
    expect(page.the('#controls').hidden).toBe(true);
    expect(scene.shown?.blocks.map((block) => block.label)).toEqual([label]);
  });

  it('says so when the engine does not start', async () => {
    const { engine, text } = await start();
    await engine.refuse('open', 'engine');
    expect(text('.sentence')).toBe(PROBLEM.engine);
  });

  it('skips to the content without losing the report in the address', async () => {
    const { page } = await open();
    expect(page.the('.skip').click()).toBe(true);
    expect(page.activeElement).toBe(page.the('#content'));
    const [name, reload] = vi.mocked(addEventListener).mock.calls[0] ?? [];
    expect(name).toBe('hashchange');
    (reload as () => void)();
    expect(location.reload).toHaveBeenCalledOnce();
  });
});

describe('page for a wrong address', () => {
  const lying = async (lessMotion = false): Promise<Opened> => {
    const opened = await openPage(missingPage(), () => import('../../site/missing.ts'), {
      lessMotion,
    });
    opened.page.the('#slot').box = { x: 400, y: 100, top: 100, width: 100, height: 100 };
    return opened;
  };
  const drag = ({ page }: Opened, clientX: number, clientY: number): void => {
    const zero = page.the('#zero');
    zero.send('pointerdown', { pointerId: 1, clientX: 0, clientY: 0 });
    zero.send('pointermove', { pointerId: 2, clientX: 900, clientY: 900 });
    zero.send('pointermove', { pointerId: 1, clientX, clientY });
    zero.box = { ...zero.box, x: clientX, y: clientY };
    zero.send('pointerup');
    zero.click();
  };

  it('sets the zero back by a click, and only once', async () => {
    const { page, text } = await lying();
    page.the('#zero').click();
    expect(page.the('#digits').dataset.whole).toBe('true');
    expect(page.the('#zero').styles.get('translate')).toBe('400.0px 100.0px');
    expect(text('#settled')).toBe(COMMON.settled);
    page.the('#zero').click();
    expect(page.the('#zero').firstElementChild?.animations).toBe(1);
  });

  it('does not bounce with less motion', async () => {
    const { page } = await lying(true);
    page.the('#zero').click();
    expect(page.the('#digits').dataset.whole).toBe('true');
    expect(page.the('#zero').firstElementChild?.animations).toBe(0);
  });

  it('takes the zero when it is let go near its place, and drops it anywhere else', async () => {
    const far = await lying();
    drag(far, 150, 20);
    expect(far.page.the('#digits').dataset.whole).toBeUndefined();
    expect(far.page.the('#zero').styles.has('translate')).toBe(false);
    const near = await lying();
    drag(near, 380, 90);
    expect(near.page.the('#digits').dataset.whole).toBe('true');
    expect(near.page.the('#digits').dataset.held).toBeUndefined();
  });
});
