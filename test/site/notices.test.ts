import { describe, expect, it } from 'vitest';
import { FORM, PROBLEM, RUNNING } from '../../site/copy.ts';
import { suggested } from '../../site/home-page/form.ts';
import { firstGap, whileTyping } from '../../site/home-page/notices.ts';
import { isHit, runningText, saidIn } from '../../site/home-page/said.ts';
import { startWith } from '../../site/home-page/state.ts';
import { noticeOf } from '../../site/problems.ts';
import type { Problem } from '../../site/worker/protocol.ts';
import { resultOf } from './fixtures.ts';

const check = { name: 'semver', from: '7.5.1', to: '7.5.2', code: '' };
const problem = (code: Problem['code'], subject = ''): Problem => ({ code, subject });

describe('form', () => {
  it.each([
    [{ ...check, name: ' ' }, FORM.empty, 'package'],
    [{ ...check, from: '' }, FORM.typing, 'from'],
    [{ ...check, to: '' }, FORM.typing, 'to'],
    [{ ...check, to: '7.5.1 ' }, FORM.sameVersion, 'to'],
  ])('asks for the first thing that is missing', (values, text, field) => {
    expect(firstGap(values)).toMatchObject({ text, field });
  });

  it('marks no field while the reader still types, except for the same version twice', () => {
    expect(whileTyping({ ...check, from: '' })).toMatchObject({ text: FORM.typing, field: null });
    expect(whileTyping({ ...check, to: '7.5.1' })).toMatchObject({ field: 'to' });
    expect(whileTyping(check)).toMatchObject({ text: FORM.ready, field: null });
  });

  it('offers the latest version and the one before it', () => {
    const versions = ['1.0.0', '1.1.0', '2.0.0-beta'];
    expect(suggested({ versions, latest: '1.1.0' })).toEqual(['1.0.0', '1.1.0']);
    expect(suggested({ versions, latest: null })).toEqual(['1.1.0', '2.0.0-beta']);
    expect(suggested({ versions: ['1.0.0'], latest: '1.0.0' })).toBeNull();
  });
});

describe('problems', () => {
  it.each([
    [problem('unknown_package', 'semvr'), PROBLEM.unknownPackage('semvr'), 'package'],
    [problem('bad_name', '../x'), PROBLEM.badName('../x'), 'package'],
    [problem('unknown_version', 'semver@7.5.1'), PROBLEM.unknownVersion('semver', '7.5.1'), 'from'],
    [problem('unknown_version', 'semver@7.5.2'), PROBLEM.unknownVersion('semver', '7.5.2'), 'to'],
    [problem('unknown_version', 'semver@9'), PROBLEM.unknownVersion('semver', '9'), null],
    [problem('registry'), PROBLEM.registry, null],
    [problem('offline'), PROBLEM.registry, null],
    [problem('over_limit', 'files'), PROBLEM.size, null],
    [problem('over_limit', 'compressed'), PROBLEM.limits, null],
    [problem('integrity'), PROBLEM.archive, null],
    [problem('archive'), PROBLEM.archive, null],
    [problem('cancelled'), FORM.cancelled, null],
    [problem('not_used', 'semver'), FORM.notUsed('semver'), 'code'],
    [problem('code_not_parsed'), FORM.notParsed, 'code'],
    [problem('engine', 'x is undefined'), PROBLEM.engine, null],
  ])('says what %o means', (found, text, field) => {
    expect(noticeOf(found, check, true)).toEqual({ text, field });
  });

  it('knows a missing network from a silent registry', () => {
    expect(noticeOf(problem('offline'), check, false).text).toBe(PROBLEM.offline);
  });

  it('writes out hidden characters', () => {
    const { text } = noticeOf(problem('unknown_package', 'a\u202eb'), check, true);
    expect(text).toContain('a\\u{202e}b');
  });
});

describe('answer', () => {
  const start = startWith({ result: resultOf('reaches'), fragment: '' });

  it.each([
    [{ stage: 'fetching' }, RUNNING.fetching],
    [{ stage: 'fetched' }, RUNNING.fetching],
    [{ stage: 'read', functions: 1 }, 'Reading 1 function'],
    [{ stage: 'compared', changed: 3 }, '3 functions changed'],
    [{ stage: 'walked' }, RUNNING.walking],
  ] as const)('names the stage %o', (running, text) => {
    expect(runningText(running)).toBe(text);
    expect(saidIn({ ...start, running })).toEqual({ sentence: text, detail: '' });
  });

  it('gives the answer away only after the pull', () => {
    expect(saidIn(start).sentence).toBe('One function changed.');
    expect(saidIn({ ...start, isDown: true }).sentence).toBe(
      'Two of your three calls stood on it.',
    );
    expect([isHit(start), isHit({ ...start, isDown: true })]).toEqual([false, true]);
    expect(isHit({ ...start, isDown: true, running: { stage: 'fetching' } })).toBe(false);
  });

  it('tells a missing import at once', () => {
    expect(isHit(startWith({ result: resultOf('broken_import'), fragment: '' }))).toBe(true);
  });
});
