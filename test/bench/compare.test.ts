import { describe, expect, it } from 'vitest';
import { compare, type Expectation, looseId } from '../../bench/compare.ts';
import { callSite, changedUnit, packageResult } from './results.ts';

const PARSE = 'lib/parse.js#parse';
const expected: Expectation = {
  kind: 'reaches',
  callSites: [
    { line: 3, reach: 'exact', changed: PARSE },
    { line: 4, reach: 'none', changed: null },
  ],
  changed: [PARSE],
};
const right = packageResult({
  kind: 'reaches',
  changed: [changedUnit(PARSE)],
  callSites: [callSite(3, { reach: 'exact', changed: 0, reached: 1 }), callSite(4)],
});

describe('comparing a result with its expectation', () => {
  it('finds nothing wrong in the expected result', () => {
    expect(compare(expected, right)).toEqual({
      problems: [],
      namingOnly: false,
      found: 2,
      missed: 0,
      invented: 0,
    });
  });

  it('reports a wrong kind', () => {
    const { problems } = compare(expected, { ...right, kind: 'may_reach' });
    expect(problems).toEqual(['expected reaches, got may_reach']);
  });

  it('counts a unit and a line that were missed', () => {
    const quiet = packageResult({ kind: 'reaches', callSites: [callSite(3), callSite(4)] });
    const { problems, missed, found } = compare(expected, quiet);
    expect(problems).toEqual([
      'line 3: expected exact, got none',
      `missed: ${PARSE} is not in the list of changed units`,
    ]);
    expect([found, missed]).toEqual([0, 2]);
  });

  it('counts units and lines that were invented', () => {
    const loud = {
      ...right,
      changed: [...right.changed, changedUnit('lib/scan.js#scan')],
      callSites: [
        ...right.callSites.slice(0, 1),
        callSite(4, { reach: 'name', changed: 1 }),
        callSite(9, { reach: 'name', changed: 1 }),
      ],
    };
    const { problems, invented } = compare(expected, loud);
    expect(problems).toEqual([
      'line 4: expected none, got name',
      'invented: line 9 reaches a change',
      'invented: lib/scan.js#scan is in the list of changed units',
    ]);
    expect(invented).toBe(3);
  });

  it('says when a line has no call site and when a path ends elsewhere', () => {
    const other = changedUnit('lib/scan.js#scan');
    const astray = {
      ...right,
      changed: [changedUnit(PARSE), other],
      callSites: [callSite(3, { reach: 'exact', changed: 1 })],
    };
    expect(compare(expected, astray).problems).toEqual([
      `line 3: expected a path to ${PARSE}, got lib/scan.js#scan`,
      'line 4: no call site is reported',
      'invented: lib/scan.js#scan is in the list of changed units',
    ]);
  });

  it('takes the strongest call site of a line', () => {
    const twice = { ...right, callSites: [callSite(3), ...right.callSites] };
    expect(compare(expected, twice).problems).toEqual([]);
  });

  it('lists at most five invented units and counts the rest', () => {
    const extra = Array.from({ length: 8 }, (_, index) => changedUnit(`a.js#f${index}`));
    const { problems, invented } = compare(expected, {
      ...right,
      changed: [...right.changed, ...extra],
    });
    expect(problems).toHaveLength(6);
    expect(problems.at(-1)).toBe('invented: 3 more units are in the list');
    expect(invented).toBe(8);
  });

  it('keeps another spelling apart from another unit, and still reports it', () => {
    const spelled = { ...right, changed: [changedUnit('lib/parse.js#exports.parse')] };
    const { problems, namingOnly } = compare(expected, spelled);
    expect(namingOnly).toBe(true);
    expect(problems).toEqual([`naming only: expected ${PARSE}, got lib/parse.js#exports.parse`]);
  });

  it('does not assert the lists beside a broken import or an unreadable package', () => {
    const wanted: Expectation = { kind: 'broken_import', callSites: [], changed: ['a.js#a'] };
    const result = packageResult({ kind: 'broken_import', changed: [changedUnit('b.js#b')] });
    expect(compare(wanted, result).problems).toEqual([]);
  });

  it('asserts the kind of change and the reason when a case demands them', () => {
    expect(compare(expected, right, { change: 'now_resolves' }).problems).toEqual([
      'expected a change of kind now_resolves, got body',
    ]);
    expect(compare(expected, right, { change: 'body', reason: 'minified' }).problems).toEqual([
      'expected the reason minified, got null',
    ]);
  });
});

describe('loose ids', () => {
  it('drops the marks around a name and nothing else', () => {
    expect(looseId('a.js#C.prototype.get size:2')).toBe('a.js#C.size');
    expect(looseId('a.js#exports.default')).toBe('a.js#');
    expect(looseId('a.js#A.run')).not.toBe(looseId('a.js#B.run'));
    expect(looseId('a.js#run')).not.toBe(looseId('b.js#run'));
  });
});
