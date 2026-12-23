import { describe, expect, it } from 'vitest';
import { countWord, PROBLEM, REPORT, RESULT, RUNNING, SCENE } from '../../site/copy.ts';

describe('copy', () => {
  it('writes counts as words up to nine', () => {
    expect([1, 9, 10].map(countWord)).toEqual(['One', 'Nine', '10']);
  });

  it.each([
    [RESULT.before(1), 'One function changed.'],
    [RESULT.before(2), 'Two functions changed.'],
    [RESULT.reaches(2, 3), 'Two of your three calls stood on it.'],
    [RESULT.reaches(1, 1), 'Your one call stood on it.'],
    [RESULT.mayReach(1), 'No certain path. One call may stand on it.'],
    [RESULT.mayReach(3), 'No certain path. Three calls may stand on it.'],
    [RESULT.noPath(1), 'Nothing of yours moved. We found no path to the change.'],
    [RESULT.noPath(2), 'Nothing of yours moved. We found no path to either change.'],
    [RESULT.noPath(5), 'Nothing of yours moved. We found no path to any of the changes.'],
    [RUNNING.reading(212), 'Reading 212 functions'],
    [RUNNING.compared(1), '1 function changed'],
    [SCENE.steps(4), '4 more steps'],
    [SCENE.more(7), 'and 7 more'],
    [REPORT.progress(3, 5), '3 of 5 looked at'],
    [REPORT.shortened(3, 9), 'Shortened to fit the link. It shows 3 of 9 call sites.'],
    [
      PROBLEM.unknownPackage('picomach'),
      'npm has no package called "picomach". Check the spelling.',
    ],
    [PROBLEM.unknownVersion('a', '1.0.0'), 'npm has no version 1.0.0 of a.'],
  ])('says %s', (actual, expected) => {
    expect(actual).toBe(expected);
  });
});
