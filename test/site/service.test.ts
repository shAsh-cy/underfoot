import { describe, expect, it, vi } from 'vitest';
import type { Check, Step } from '../../site/worker/protocol.ts';
import { answerTo, createService, problemOf, type Service } from '../../site/worker/service.ts';
import type { FetchLike } from '../../src/acquire/contract.ts';
import { AcquireError } from '../../src/acquire/error.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { madeRegistry, PLAIN, PLAIN_USE, UNUSED } from './made-registry.ts';

const PAIR = { name: PLAIN.name, from: '1.0.0', to: '1.0.1' };

function serviceOf(): { readonly service: Service; readonly asked: readonly string[] } {
  const registry = madeRegistry([PLAIN, UNUSED]);
  const asked: string[] = [];
  const fetch: FetchLike = async (url) => {
    const address = String(url);
    asked.push(address);
    const { status, contentType, body } = registry(address);
    return new Response(new Uint8Array(body), {
      status,
      headers: { 'content-type': contentType, 'content-length': String(body.length) },
    });
  };
  return { service: createService({ fetch, now: () => performance.now() }), asked };
}

const problemWith = async (check: Partial<Check>): Promise<unknown> =>
  serviceOf()
    .service.check({ ...PAIR, code: PLAIN_USE, ...check }, () => undefined)
    .then(
      () => null,
      (error: unknown) => problemOf(error),
    );

async function checked(code = PLAIN_USE): Promise<PackageResult> {
  const { result } = await serviceOf().service.check({ ...PAIR, code }, () => undefined);
  return result;
}

describe('service', () => {
  it('lists versions with the latest one', async () => {
    const { service } = serviceOf();
    await expect(answerTo(service, 'versions', PLAIN.name, () => undefined)).resolves.toEqual({
      versions: ['1.0.0', '1.0.1'],
      latest: '1.0.1',
    });
  });

  it('checks two releases and names each stage when it is done', async () => {
    const steps: Step[] = [];
    const { service } = serviceOf();
    const { result, fragment } = await service.check({ ...PAIR, code: PLAIN_USE }, (step) => {
      steps.push(step);
    });
    expect(steps.map(({ stage }) => stage)).toEqual(['fetched', 'read', 'compared', 'walked']);
    expect(steps[1]).toEqual({ stage: 'read', functions: 2 });
    expect(steps[2]).toEqual({ stage: 'compared', changed: 1 });
    expect(result.changed).toHaveLength(1);
    expect(result.callSites.length).toBeGreaterThan(0);
    await expect(service.open(fragment, () => undefined)).resolves.toMatchObject({
      status: 'ok',
      shared: { result: { package: PLAIN.name, from: '1.0.0', to: '1.0.1' } },
    });
  });

  it('looks at every export when there is no code', async () => {
    const result = await checked(' \n');
    expect(result.package).toBe(PLAIN.name);
    expect(result.changed).toHaveLength(1);
  });

  it('reads TypeScript, and TypeScript with JSX in it', async () => {
    const typed = "import plainly from 'plainly';\nplainly(<number>(<unknown>1));\n";
    const jsx = "import plainly from 'plainly';\nexport const a = <b>{plainly(1)}</b>;\n";
    expect((await checked(typed)).changed).toHaveLength(1);
    expect((await checked(jsx)).changed).toHaveLength(1);
  });

  it.each([
    [{ name: 'plainlt' }, { code: 'unknown_package', subject: 'plainlt' }],
    [{ to: '9.9.9' }, { code: 'unknown_version', subject: 'plainly@9.9.9' }],
    [{ code: 'const a = ;' }, { code: 'code_not_parsed', subject: '' }],
    [
      { name: 'unused', code: 'export {};' },
      { code: 'not_used', subject: 'unused' },
    ],
  ])('refuses %o', async (part, problem) => {
    await expect(problemWith(part)).resolves.toEqual(problem);
  });

  it('shows the code of a change, and loads the two files once for both questions', async () => {
    const { service, asked } = serviceOf();
    const { result } = await service.check({ ...PAIR, code: PLAIN_USE }, () => undefined);
    const [changed] = result.changed;
    if (changed === undefined) throw new Error('nothing changed');
    const before = asked.length;
    await expect(service.again(result, () => undefined)).resolves.toBe(true);
    const excerpt = await service.excerpt({ result, changed }, () => undefined);
    expect(excerpt?.before.find((line) => line.changed)?.text).toBe('  return value + 1;');
    expect(excerpt?.after.find((line) => line.changed)?.text).toBe('  return value + 2;');
    const archives = asked.slice(before).filter((url) => url.endsWith('.tgz'));
    expect(archives.length).toBeLessThanOrEqual(2);
  });

  it('says so when a link claims a change that the files do not have', async () => {
    const result = await checked();
    const [changed] = result.changed;
    if (changed === undefined) throw new Error('nothing changed');
    const { service } = serviceOf();
    const claim = (part: Partial<typeof changed>): PackageResult => ({
      ...result,
      changed: [{ ...changed, ...part }],
    });
    const elsewhere = { ...changed.before, file: 'nowhere.js' };
    await expect(
      service.again(claim({ before: elsewhere, after: elsewhere }), () => undefined),
    ).resolves.toBe(false);
    await expect(service.again(claim({ package: 'other@1.0.0' }), () => undefined)).resolves.toBe(
      false,
    );
  });

  it('asks again after a load that failed', async () => {
    const result = await checked();
    const { service } = serviceOf();
    const wrong = { ...result, package: 'plainlt' };
    await expect(service.again(wrong, () => undefined)).rejects.toThrow();
    await expect(service.again(wrong, () => undefined)).rejects.toThrow();
    await expect(service.again(result, () => undefined)).resolves.toBe(true);
  });

  it('keeps a pair that was asked for while an older load was still failing', async () => {
    const result = await checked();
    const { service, asked } = serviceOf();
    const wrong = service.again({ ...result, package: 'plainlt' }, () => undefined);
    const right = service.again(result, () => undefined);
    await expect(wrong).rejects.toThrow();
    await expect(right).resolves.toBe(true);
    const before = asked.length;
    await expect(service.again(result, () => undefined)).resolves.toBe(true);
    expect(asked.length).toBe(before);
  });
});

describe('problems', () => {
  it('keeps the code of a known error and the message of an unknown one', () => {
    expect(problemOf(new AcquireError('over_limit', 'files'))).toEqual({
      code: 'over_limit',
      subject: 'files',
    });
    expect(problemOf(new Error('x is undefined'))).toEqual({
      code: 'engine',
      subject: 'x is undefined',
    });
    expect(problemOf('text')).toEqual({ code: 'engine', subject: '' });
  });

  it('leaves the network alone when the code cannot be read', async () => {
    const fetch = vi.fn<FetchLike>();
    const service = createService({ fetch, now: () => 0 });
    await expect(service.check({ ...PAIR, code: '(((' }, () => undefined)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});
