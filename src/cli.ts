import { loadPair } from './acquire/pair.ts';
import { createRegistry } from './acquire/registry.ts';
import { analyze } from './core/analyze.ts';
import type { AnalyzeInput } from './core/model.ts';
import type { PackageResult } from './core/result.ts';
import { LIMITS } from './product.ts';

function run(input: AnalyzeInput): PackageResult {
  const steps = analyze(input, { now: () => performance.now(), budgetMs: LIMITS.analysisMs });
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
    process.stderr.write(`${JSON.stringify(step.value)}\n`);
  }
}

async function main(args: readonly string[]): Promise<number> {
  const [name, from, to] = args.filter((arg) => !arg.startsWith('--'));
  if (name === undefined || from === undefined || to === undefined) {
    process.stderr.write('usage: underfoot <package> <from> <to>\n');
    return 2;
  }
  const registry = createRegistry({ fetch, cache: null, limits: LIMITS });
  const pair = await loadPair(registry, {
    name,
    from,
    to,
    fromIntegrity: null,
    toIntegrity: null,
    pins: null,
  });
  const result = run({ ...pair, consumer: { kind: 'exports', mode: 'require' } });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
