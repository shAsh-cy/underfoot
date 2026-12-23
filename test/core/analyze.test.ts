import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/analyze.ts';
import type { AnalyzeInput, PackageFiles, Progress } from '../../src/core/model.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { isPackageResult } from '../../src/core/validate.ts';
import { pack } from '../fixtures-pack.ts';

function run(before: PackageFiles, after: PackageFiles): [PackageResult, readonly Progress[]] {
  const input: AnalyzeInput = {
    before,
    after,
    consumer: { kind: 'exports', mode: 'require' },
    dependencies: [],
    dependencyChanges: [],
  };
  const steps = analyze(input, { now: () => 0, budgetMs: 1000 });
  const seen: Progress[] = [];
  for (;;) {
    const step = steps.next();
    if (step.done === true) return [step.value, seen];
    seen.push(step.value);
  }
}

const body = (value: number): string =>
  `function low() { return ${value}; }\nfunction sample() { return low(); }\nmodule.exports = sample;\n`;

describe('analyze', () => {
  it('reports a version compared with itself as unchanged', () => {
    const one = pack({ 'index.js': body(1) });
    expect(run(one, one)[0].kind).toBe('unchanged');
  });

  it('finds a changed body behind an export', () => {
    const [result] = run(
      pack({ 'index.js': body(1) }),
      pack({ 'index.js': body(2) }, { version: '1.0.1' }),
    );
    expect(result.changed.map((one) => one.id)).toEqual(['index.js#low']);
    expect(['reaches', 'may_reach']).toContain(result.kind);
  });

  it('yields the stages in order and a result that fits the schema', () => {
    const one = pack({ 'index.js': body(1) });
    const [result, seen] = run(one, one);
    expect(seen.map((step) => step.stage)).toEqual(['read', 'compared', 'walked']);
    expect(isPackageResult(JSON.parse(JSON.stringify(result)))).toBe(true);
  });
});
