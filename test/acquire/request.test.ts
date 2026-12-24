import { describe, expect, it } from 'vitest';
import type { FetchInit } from '../../src/acquire/contract.ts';
import { downloadBytes, type Transport } from '../../src/acquire/request.ts';
import { fakeRegistry, noWait } from './fake-registry.ts';

const published = { sample: { '1.0.0': { name: 'sample', version: '1.0.0' } } };
const wanted = { name: 'sample', version: '1.0.0', integrity: null };

const download = {
  url: 'https://registry.npmjs.org/sample',
  headers: {},
  mostBytes: 10,
  subject: 'sample',
  signal: undefined,
};

/** Answers with these statuses in turn, then with 200. */
function answering(...statuses: readonly number[]): { transport: Transport; pauses: number[] } {
  const left = [...statuses];
  const pauses: number[] = [];
  const transport: Transport = {
    fetch: async () => new Response('ok', { status: left.shift() ?? 200 }),
    wait: async (milliseconds) => void pauses.push(milliseconds),
    timeoutMs: 1000,
  };
  return { transport, pauses };
}

/** Never answers, but gives up when it is told to, as `fetch` does. */
const silent = (_: string, init: FetchInit): Promise<Response> =>
  new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });

/** Never answers and does not listen either. */
const deaf = (): Promise<Response> => new Promise(() => {});

describe('downloadBytes', () => {
  it.each([[[429]], [[503, 500]]])('tries again after %j', async (statuses) => {
    const { transport, pauses } = answering(...statuses);
    const bytes = await downloadBytes(transport, download);
    expect(new TextDecoder().decode(bytes)).toBe('ok');
    expect(pauses).toEqual([300, 1200].slice(0, statuses.length));
  });

  it('gives up after two more tries', async () => {
    const { transport, pauses } = answering(500, 502, 429);
    await expect(downloadBytes(transport, download)).rejects.toMatchObject({ code: 'registry' });
    expect(pauses).toEqual([300, 1200]);
  });

  it.each([400, 401, 403, 404])('does not try again after %i', async (status) => {
    const { transport, pauses } = answering(status);
    await expect(downloadBytes(transport, download)).rejects.toMatchObject({
      code: 'registry',
      subject: String(status),
    });
    expect(pauses).toEqual([]);
  });

  it.each([silent, deaf])('calls a missing answer offline (%o)', async (fetch) => {
    const transport = { fetch, wait: noWait, timeoutMs: 20 };
    await expect(downloadBytes(transport, download)).rejects.toMatchObject({ code: 'offline' });
  });

  it('gives up on a body that never ends', async () => {
    const body = new ReadableStream({ start: (stream) => stream.enqueue(new Uint8Array(1)) });
    const transport = { fetch: async () => new Response(body), wait: noWait, timeoutMs: 20 };
    await expect(downloadBytes(transport, download)).rejects.toMatchObject({ code: 'offline' });
  });

  it('stops at the limit, whatever the header claims', async () => {
    const headers = { 'content-length': '1' };
    const fetch = async (): Promise<Response> => new Response('x'.repeat(11), { headers });
    const transport = { fetch, wait: noWait, timeoutMs: 1000 };
    await expect(downloadBytes(transport, download)).rejects.toMatchObject({
      code: 'over_limit',
      subject: 'sample',
    });
  });

  it('never follows a redirect and never sends credentials', async () => {
    const seen: FetchInit[] = [];
    const served = fakeRegistry(published, (_, init) => {
      seen.push(init);
      return null;
    });
    await served.open().load(wanted);
    expect(seen).toHaveLength(2);
    for (const init of seen) {
      expect(init).toMatchObject({ redirect: 'error', credentials: 'omit' });
      expect(Object.keys(init.headers ?? {}).filter((name) => name !== 'accept')).toEqual([]);
    }
  });
});

describe('cancelling', () => {
  it.each([silent, deaf])('ends a request at once (%o)', async (fetch) => {
    const control = new AbortController();
    const transport = { fetch, wait: noWait, timeoutMs: 60_000 };
    const work = downloadBytes(transport, { ...download, signal: control.signal });
    control.abort();
    await expect(work).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('ends a pause at once', async () => {
    const control = new AbortController();
    const wait = (): Promise<void> => {
      control.abort();
      return new Promise(() => {});
    };
    const transport = { ...answering(500).transport, wait };
    const work = downloadBytes(transport, { ...download, signal: control.signal });
    await expect(work).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('asks for nothing when it was cancelled before', async () => {
    const served = fakeRegistry(published);
    const signal = AbortSignal.abort();
    await expect(served.open().load({ ...wanted, signal })).rejects.toMatchObject({
      code: 'cancelled',
    });
    expect(served.asked).toEqual([]);
  });

  it('does not end the request of somebody else', async () => {
    const first = new AbortController();
    const served = fakeRegistry(published, (path, init) =>
      served.asked.length === 1 ? silent(path, init) : null,
    );
    const registry = served.open();
    const cancelled = registry.index('sample', first.signal);
    const other = registry.index('sample');
    first.abort();
    await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' });
    await expect(other).resolves.toMatchObject({ latest: '1.0.0' });
  });
});
