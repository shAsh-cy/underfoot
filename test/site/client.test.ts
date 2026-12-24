import { describe, expect, it, vi } from 'vitest';
import { EngineClient, EngineError } from '../../site/worker/client.ts';
import { FakeWorker } from './browser.ts';

function made(): { readonly client: EngineClient; readonly workers: readonly FakeWorker[] } {
  const workers: FakeWorker[] = [];
  const client = new EngineClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { client, workers };
}

const VERSIONS = { versions: ['1.0.0'], latest: '1.0.0' };

describe('engine client', () => {
  it('starts one worker, and only when it is needed', async () => {
    const { client, workers } = made();
    expect(workers).toHaveLength(0);
    client.start();
    const answer = client.ask('versions', 'semver');
    expect(workers).toHaveLength(1);
    expect(workers[0]?.asked).toEqual([{ id: 1, kind: 'versions', input: 'semver' }]);
    workers[0]?.reply({ id: 1, type: 'done', answer: VERSIONS });
    await expect(answer).resolves.toBe(VERSIONS);
  });

  it('gives each answer to its own question, in any order', async () => {
    const { client, workers } = made();
    const [first, second] = [client.ask('versions', 'a'), client.ask('versions', 'b')];
    const other = { versions: [], latest: null };
    workers[0]?.reply({ id: 2, type: 'done', answer: other });
    workers[0]?.reply({ id: 1, type: 'done', answer: VERSIONS });
    await expect(Promise.all([first, second])).resolves.toEqual([VERSIONS, other]);
  });

  it('passes the stages on, and nothing after the end', async () => {
    const { client, workers } = made();
    const onStep = vi.fn();
    const answer = client.ask('check', { name: 'a', from: '1', to: '2', code: '' }, onStep);
    workers[0]?.reply({ id: 1, type: 'step', step: { stage: 'fetched' } });
    workers[0]?.reply({ id: 1, type: 'failed', problem: { code: 'registry', subject: 'x' } });
    workers[0]?.reply({ id: 1, type: 'step', step: { stage: 'walked' } });
    await expect(answer).rejects.toMatchObject({ problem: { code: 'registry', subject: 'x' } });
    expect(onStep.mock.calls).toEqual([[{ stage: 'fetched' }]]);
  });

  it('ends the worker when the reader stops, and starts a new one for the next question', async () => {
    const { client, workers } = made();
    const answer = client.ask('versions', 'a');
    client.cancel();
    await expect(answer).rejects.toBeInstanceOf(EngineError);
    await expect(answer).rejects.toMatchObject({ problem: { code: 'cancelled' } });
    expect(workers[0]?.isOver).toBe(true);
    const next = client.ask('versions', 'b');
    workers[1]?.reply({ id: 2, type: 'done', answer: VERSIONS });
    await expect(next).resolves.toBe(VERSIONS);
  });

  it('fails every open question when the worker breaks', async () => {
    const { client, workers } = made();
    const answers = [client.ask('versions', 'a'), client.ask('versions', 'b')];
    workers[0]?.onerror?.({} as ErrorEvent);
    for (const answer of answers) {
      await expect(answer).rejects.toMatchObject({ problem: { code: 'engine' } });
    }
  });
});
