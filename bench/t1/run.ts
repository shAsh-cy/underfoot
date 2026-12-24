/**
 * Planted pairs. `--check` compares every case and exits with 1 when the wrong ones are not
 * exactly those of `bench/known-failures.json`. Without it the scores go to
 * `bench/results/t1.json`.
 */
import { LIMITS } from '../../src/product.ts';
import { exitCodeOf, loadEngine, notice } from '../engine.ts';
import { readKnown, surprises } from '../known.ts';
import { resultsFile } from '../paths.ts';
import { stamp } from '../stamp.ts';
import { writeJson } from '../write.ts';
import { foundOutcomes } from './found/run.ts';
import { generateCases } from './generate.ts';
import { outcomesOf } from './outcomes.ts';
import { plantedResults, plantedSummary, wrongOnes } from './score.ts';

async function main(check: boolean): Promise<number> {
  const engine = await loadEngine();
  const options = { now: () => performance.now(), budgetMs: LIMITS.analysisMs };
  const planted = outcomesOf(engine, await generateCases(), options);
  const outcomes = [...planted, ...foundOutcomes(engine, options)];
  const results = plantedResults(stamp(), outcomes);
  process.stdout.write(plantedSummary(results, outcomes));
  const why = notice(engine);
  if (why !== null) process.stdout.write(`${why}\n`);
  if (!check) {
    const file = resultsFile('t1', engine.complete);
    writeJson(file, results);
    process.stdout.write(`wrote ${file}\n`);
    return 0;
  }
  const wrong = surprises(readKnown('t1'), wrongOnes(outcomes));
  if (engine.complete) process.stderr.write(wrong.map((one) => `planted: ${one}\n`).join(''));
  return exitCodeOf(engine, wrong.length);
}

process.exitCode = await main(process.argv.includes('--check'));
