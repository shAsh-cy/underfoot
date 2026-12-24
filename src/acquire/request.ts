import type { Bytes, FetchLike } from './contract.ts';
import { AcquireError } from './error.ts';

export interface Transport {
  readonly fetch: FetchLike;
  /** Resolves after some milliseconds. Injected so that tests do not wait. */
  readonly wait: (milliseconds: number) => Promise<void>;
  /** Time for one request, from the first byte sent to the last byte read. */
  readonly timeoutMs: number;
}

export interface Download {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly mostBytes: number;
  /** What the limit is about, for the error. */
  readonly subject: string;
  readonly signal: AbortSignal | undefined;
}

/** Waits before the second and the third try. */
const PAUSES = [300, 1200];

const cancelled = (): AcquireError => new AcquireError('cancelled', '');

/** Ends with `cancelled` as soon as the signal does, whatever the work is still doing. */
export function untilAborted<Value>(
  work: Promise<Value>,
  signal: AbortSignal | undefined,
): Promise<Value> {
  if (signal === undefined) return work;
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(cancelled());
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** Reads a body and stops at the limit, whatever `content-length` claims. */
async function readBody(response: Response, download: Download): Promise<Bytes> {
  const pieces: Bytes[] = [];
  let total = 0;
  const reader = response.body?.getReader();
  while (reader !== undefined) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > download.mostBytes) {
      reader.cancel().catch(() => {});
      throw new AcquireError('over_limit', download.subject);
    }
    pieces.push(value);
  }
  return new Uint8Array(await new Blob(pieces).arrayBuffer());
}

const isBusy = (status: number): boolean => status === 429 || status >= 500;

/** One try. Null means that the registry is busy and another try makes sense. */
async function attempt(transport: Transport, download: Download): Promise<Bytes | null> {
  const timeout = AbortSignal.timeout(transport.timeoutMs);
  const signal = download.signal ? AbortSignal.any([download.signal, timeout]) : timeout;
  const init = { headers: download.headers, redirect: 'error', credentials: 'omit' } as const;
  const work = async (): Promise<Bytes | null> => {
    const response = await transport.fetch(download.url, { ...init, signal });
    if (response.ok) return readBody(response, download);
    response.body?.cancel().catch(() => {});
    if (isBusy(response.status)) return null;
    throw new AcquireError('registry', String(response.status));
  };
  return untilAborted(work(), signal);
}

/**
 * Downloads one file from the registry. Fails with `cancelled` when the caller gave up, with
 * `offline` when there was no complete answer in time, and with `registry` when the answer was
 * an error.
 */
export async function downloadBytes(transport: Transport, download: Download): Promise<Bytes> {
  const { signal } = download;
  for (const pause of [...PAUSES, null]) {
    if (signal?.aborted) throw cancelled();
    const bytes = await attempt(transport, download).catch((error: unknown) => {
      if (signal?.aborted) throw cancelled();
      const known = error instanceof AcquireError && error.code !== 'cancelled';
      throw known ? error : new AcquireError('offline', download.url);
    });
    if (bytes !== null) return bytes;
    if (pause !== null) await untilAborted(transport.wait(pause), signal);
  }
  throw new AcquireError('registry', 'busy');
}
