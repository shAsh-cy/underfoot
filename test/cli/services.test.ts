import { mkdirSync, readFileSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS } from '../../src/product.ts';
import { createServices } from '../../src/services.ts';
import { pack } from '../fixtures-pack.ts';
import { TestRepository } from './repository.ts';

const services = createServices({ cache: false });
let repository: TestRepository;
beforeEach(() => {
  repository = new TestRepository();
});
afterEach(() => {
  vi.restoreAllMocks();
  repository.remove();
});

describe('readInside', () => {
  const read = (file: string) => services.readInside(path.join(repository.root, 'inside'), file);
  beforeEach(() => repository.write({ 'inside/a/file': 'text', 'outside/file': 'secret' }));

  it('reads a file, and says when there is none', async () => {
    expect([await read('a/file'), await read('a/nothing')]).toEqual(['text', null]);
  });

  it('reads nothing outside the root', async () => {
    const { root } = repository;
    symlinkSync(`${root}/outside/file`, `${root}/inside/link`);
    symlinkSync(`${root}/outside`, `${root}/inside/folder`);
    mkdirSync(`${root}/inside-too`);
    writeFileSync(`${root}/inside-too/file`, 'secret');
    const ways = ['link', 'folder/file', '../outside/file', '../inside-too/file', 'a'];
    for (const file of [...ways, `${root}/outside/file`]) {
      await expect(read(file), file).rejects.toThrow('is a link or a folder, so it was not read');
    }
  });

  it('does not read a file over the limit', async () => {
    truncateSync(`${repository.root}/inside/a/file`, LIMITS.lockfileBytes + 1);
    await expect(read('a/file')).rejects.toThrow('a/file is over the size limit');
  });
});

describe('the other services', () => {
  it('run an analysis to its end', () => {
    const [before, after] = [pack({ 'index.js': '' }), pack({ 'index.js': '' })];
    const consumer = { kind: 'exports', mode: 'require' } as const;
    const input = { before, after, consumer, dependencies: [], dependencyChanges: [] };
    expect(services.analyze(input)).toMatchObject({ package: 'sample' });
  });

  it('read and add to files that the runner names, and write to both outputs', async () => {
    const file = path.join(repository.root, 'summary.md');
    await services.appendText(file, 'one');
    await services.appendText(file, ' two');
    expect([await services.readText(file), readFileSync(file, 'utf8')]).toEqual([
      'one two',
      'one two',
    ]);
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    services.write('a');
    services.warn('b');
    expect([out.mock.calls, err.mock.calls]).toEqual([[['a']], [['b']]]);
  });
});
