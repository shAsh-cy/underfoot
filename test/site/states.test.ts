import { describe, expect, it, vi } from 'vitest';
import { REPORT } from '../../site/copy.ts';
import { type HomeState, nextState, startWith } from '../../site/home-page/state.ts';
import { notice } from '../../site/problems.ts';
import { againText, canCheckAgain, cutText, progressText } from '../../site/report-page/origin.ts';
import { nextReport, OPENING, type ReportState } from '../../site/report-page/state.ts';
import { Store } from '../../site/store.ts';
import { whole } from '../../site/views/facts.ts';
import { resultOf } from './fixtures.ts';

const reaches = resultOf('reaches');
const start = startWith({ result: reaches, fragment: 'x' });

describe('store', () => {
  it('finishes one event before the next, also when a listener sends one', () => {
    const store = new Store<number, number>(0, (state, event) => state + event);
    const seen: number[] = [];
    store.listen((state) => {
      seen.push(state);
      if (state === 1) store.send(10);
    });
    store.listen((state) => seen.push(state));
    store.send(1);
    expect(seen).toEqual([1, 1, 11, 11]);
  });

  it('is silent when nothing changed, and goes on after a listener that throws', () => {
    const store = new Store<number, number>(0, (state, event) => state + event);
    const listener = vi.fn(() => {
      throw new Error('broken view');
    });
    store.listen(listener);
    store.send(0);
    expect(listener).not.toHaveBeenCalled();
    expect(() => store.send(1)).toThrow('broken view');
    expect(() => store.send(1)).toThrow('broken view');
    expect(store.state).toBe(2);
  });
});

describe('start page', () => {
  const through = (state: HomeState, ...events: Parameters<typeof nextState>[1][]): HomeState =>
    events.reduce(nextState, state);

  it('knows whether the change is pulled out', () => {
    const down = through(start, { type: 'phase', phase: 'falling' });
    expect(down.isDown).toBe(true);
    expect(nextState(down, { type: 'phase', phase: 'fallen' })).toBe(down);
    expect(nextState(down, { type: 'phase', phase: 'returning' }).isDown).toBe(false);
  });

  it('follows the stages of a check and keeps the old result when it fails', () => {
    const running = through(
      { ...start, notice: notice('old') },
      { type: 'started' },
      { type: 'step', step: { stage: 'read', functions: 2 } },
    );
    expect(running).toMatchObject({ running: { stage: 'read' }, notice: null });
    const failed = nextState(running, { type: 'failed', notice: notice('no') });
    expect(failed).toMatchObject({ running: null, notice: { text: 'no' }, shown: start.shown });
  });

  it('leaves out a stage that comes after the end', () => {
    expect(nextState(start, { type: 'step', step: { stage: 'walked' } })).toBe(start);
  });

  it('starts afresh with every result', () => {
    const typed = nextState(start, { type: 'typed', notice: notice('typing') });
    const checked = { result: resultOf('no_path'), fragment: '' };
    expect(nextState(typed, { type: 'checked', checked })).toEqual(startWith(checked));
    expect(nextState(typed, { type: 'picked', checked })).toEqual(startWith(checked));
  });
});

describe('report', () => {
  const shared = whole(reaches);
  const ready = nextReport(OPENING, { type: 'read', outcome: { status: 'ok', shared } });
  const toggled = (state: ReportState, site: number): ReportState =>
    nextReport(state, { type: 'toggled', site });

  it('tells a damaged link from no link', () => {
    const status = (one: 'empty' | 'damaged') =>
      nextReport(OPENING, { type: 'read', outcome: { status: one } }).status;
    expect([status('empty'), status('damaged')]).toEqual(['none', 'damaged']);
  });

  it('counts each call site once, and says when all were looked at', () => {
    expect(progressText(OPENING)).toBe('');
    expect(progressText(ready)).toBe('0 of 3 looked at');
    const one = toggled(toggled(ready, 0), 0);
    expect(one.open).toBeNull();
    expect(progressText(one)).toBe('1 of 3 looked at');
    expect(progressText(toggled(toggled(one, 1), 2))).toBe(REPORT.done);
  });

  it('remembers the fall when towers stand up again', () => {
    const fallen = nextReport(ready, { type: 'phase', phase: 'falling' });
    const back = nextReport(fallen, { type: 'phase', phase: 'standing' });
    expect(back).toMatchObject({ isDown: false, hasFallen: true });
    expect(nextReport(back, { type: 'phase', phase: 'standing' })).toBe(back);
  });

  it('keeps code by changed place, and the last answer about the files', () => {
    const code = { status: 'shown', excerpt: null } as const;
    const with0 = nextReport(ready, { type: 'code', changed: 0, code });
    expect(with0.codes.get(0)).toBe(code);
    const again = { status: 'same' } as const;
    expect(nextReport(with0, { type: 'again', again }).again).toBe(again);
  });

  it('has a sentence for every answer about the files', () => {
    const texts = (['ready', 'running', 'same', 'different'] as const).map((status) =>
      againText({ status }),
    );
    expect(texts).toEqual(['', REPORT.checking, REPORT.same, REPORT.different]);
    expect(againText({ status: 'failed', text: 'no answer' })).toBe('no answer');
  });

  it('says what a short link left out, and compares only what changed', () => {
    expect(cutText(shared)).toBe('');
    expect(cutText({ ...shared, shortened: true, total: 9 })).toBe(REPORT.shortened(3, 9));
    expect(canCheckAgain(reaches)).toBe(true);
    expect(canCheckAgain(resultOf('unchanged'))).toBe(false);
  });
});
