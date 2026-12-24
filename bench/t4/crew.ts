/** Worker threads that take one job at a time. A job that hangs or crashes ends alone. */
import { Worker } from 'node:worker_threads';

export interface CrewOptions {
  readonly script: URL;
  readonly workers: number;
  readonly jobMs: number;
  readonly onDone?: (done: number) => void;
  /** Stops the start of another job. Jobs that run are finished. */
  readonly isOver?: () => boolean;
}

/**
 * Sends one job and waits for its answer, for an error or for the end of the time. It removes
 * only its own listeners, because Node keeps listeners of its own on a worker.
 */
function ask<R>(worker: Worker, job: unknown, limitMs: number): Promise<R> {
  return new Promise((resolve, reject) => {
    const settle = (act: () => void): void => {
      clearTimeout(timer);
      worker.off('message', onMessage).off('error', onError).off('exit', onExit);
      act();
    };
    const onMessage = (answer: R): void => settle(() => resolve(answer));
    const onError = (error: unknown): void => settle(() => reject(error));
    const onExit = (code: number): void =>
      settle(() => reject(new Error(`the worker ended with ${code}`)));
    const onTime = (): void =>
      settle(() => reject(new Error(`no result after ${limitMs / 1000} seconds`)));
    const timer = setTimeout(onTime, limitMs);
    worker.on('message', onMessage).on('error', onError).on('exit', onExit);
    worker.postMessage(job);
  });
}

/**
 * Results in the order of the jobs, whatever order they finish in. When the time is over they are
 * those of the first jobs.
 */
export async function runCrew<J, R>(
  jobs: readonly J[],
  options: CrewOptions,
  onFailure: (why: string) => R,
): Promise<readonly R[]> {
  const results = new Map<number, R>();
  const queue = [...jobs.entries()];
  const member = async (): Promise<void> => {
    let worker = new Worker(options.script);
    const take = () => (options.isOver?.() === true ? undefined : queue.shift());
    for (let next = take(); next !== undefined; next = take()) {
      const [index, job] = next;
      try {
        results.set(index, await ask<R>(worker, job, options.jobMs));
      } catch (error) {
        results.set(index, onFailure(error instanceof Error ? error.message : String(error)));
        await worker.terminate();
        worker = new Worker(options.script);
      }
      options.onDone?.(results.size);
    }
    await worker.terminate();
  };
  await Promise.all(Array.from({ length: Math.min(options.workers, jobs.length) }, member));
  return [...results].sort(([one], [two]) => one - two).map(([, result]) => result);
}
