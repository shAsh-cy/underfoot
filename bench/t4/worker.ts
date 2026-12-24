import { parentPort } from 'node:worker_threads';
import { loadPair } from '../../src/acquire/pair.ts';
import { LIMITS } from '../../src/product.ts';
import { loadEngine } from '../engine.ts';
import { TARBALLS } from '../paths.ts';
import { pinnedRegistry } from '../registry.ts';
import { type PinnedPair, pinsOf } from './pairs.ts';
import { type Outcome, yieldOf } from './yield.ts';

const engine = await loadEngine();
const options = { now: () => performance.now(), budgetMs: LIMITS.analysisMs };

async function answer(pair: PinnedPair): Promise<Outcome> {
  try {
    const registry = pinnedRegistry(pinsOf([pair]), TARBALLS);
    const { package: name, from, to, fromIntegrity, toIntegrity } = pair;
    const request = { name, from, to, fromIntegrity, toIntegrity, pins: [] };
    return yieldOf(engine, await loadPair(registry, request), options);
  } catch (error) {
    return { status: 'failed', why: error instanceof Error ? error.message : String(error) };
  }
}

parentPort?.on('message', (pair: PinnedPair) => {
  void answer(pair).then((outcome) => parentPort?.postMessage(outcome));
});
