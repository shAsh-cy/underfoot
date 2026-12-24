import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { hostname, tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { resultsFile } from '../../bench/paths.ts';
import { stamp } from '../../bench/stamp.ts';
import { rounded, share, stableJson, writeJson } from '../../bench/write.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'bench-files-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('the stamp', () => {
  it('says when, where and with what', () => {
    const facts = {
      now: new Date('2026-12-23T23:59:00Z'),
      processor: '  Example   CPU 3000 ',
      cores: 6,
      system: 'Linux 6.6 x64',
      node: 'v26.0.0',
    };
    expect(stamp(facts)).toEqual({
      date: '2026-12-23',
      machine: 'Example CPU 3000, 6 logical cores, Linux 6.6 x64',
      node: 'v26.0.0',
    });
  });

  it('names neither the host nor the user', () => {
    const words = JSON.stringify(stamp()).split(/[^\w-]+/);
    expect(words).not.toContain(hostname());
    expect(words).not.toContain(userInfo().username);
  });
});

describe('results files', () => {
  it('rounds shares and gives an empty whole the share 1', () => {
    expect([rounded(0.123456), share(1, 3), share(0, 0), share(0, 4)]).toEqual([
      0.1235, 0.3333, 1, 0,
    ]);
  });

  it('writes the same bytes for the same value and makes the folder', () => {
    const file = path.join(folder, 'deep', 'one.json');
    writeJson(file, { b: 1, a: [2] });
    expect(readFileSync(file, 'utf8')).toBe('{\n  "b": 1,\n  "a": [\n    2\n  ]\n}\n');
    expect(stableJson({ b: 1, a: [2] })).toBe(readFileSync(file, 'utf8'));
  });

  it('keeps results of the crude engine away from the published ones', () => {
    expect(resultsFile('t1', true)).toMatch(/\/bench\/results\/t1\.json$/);
    expect(resultsFile('t1', false)).toMatch(/\/\.cache\/bench\/crude\/t1\.json$/);
  });
});
