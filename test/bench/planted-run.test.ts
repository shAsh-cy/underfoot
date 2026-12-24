import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCases, PACKAGE, type PlantedCase } from '../../bench/t1/generate.ts';
import type { PackageFiles } from '../../src/core/model.ts';

/**
 * Checks the labels without the engine and without the generator's own reasoning: both versions
 * of every planted package run, and a line may give another value only if its label says that it
 * reaches the change.
 */
const RUNNER = `
import { readFileSync } from 'node:fs';
globalThis.seen = [];
for (const file of JSON.parse(readFileSync(process.argv[2], 'utf8'))) await import(file);
process.stdout.write(JSON.stringify(globalThis.seen));
`;

/** The user's file, with every line caught and its value written down. */
function observed(one: PlantedCase): string {
  const caught = one.app.text.replace(
    /^const (\w+) = (?!require)(.+);$/gm,
    'let $1; try { $1 = $2; } catch (error) { $1 = String(error); }',
  );
  return `${caught}globalThis.seen.push([${one.binds}].map((value) => JSON.stringify(value)));\n`;
}

function install(folder: string, one: PlantedCase, pack: PackageFiles): string {
  for (const [file, text] of pack.files) {
    const target = path.join(folder, 'node_modules', PACKAGE, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  const app = path.join(folder, one.app.path);
  writeFileSync(app, observed(one));
  return app;
}

describe('planted labels against real runs', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'planted-'));
  let cases: readonly PlantedCase[] = [];
  let seen: readonly (readonly string[])[] = [];

  beforeAll(async () => {
    cases = await generateCases();
    const apps = cases.flatMap((one, index) => [
      install(path.join(root, `${index}-before`), one, one.before),
      install(path.join(root, `${index}-after`), one, one.after),
    ]);
    const [runner, list] = [path.join(root, 'run.mjs'), path.join(root, 'apps.json')];
    writeFileSync(runner, RUNNER);
    writeFileSync(list, JSON.stringify(apps));
    const args = ['--permission', `--allow-fs-read=${root}`, runner, list];
    const output = execFileSync(process.execPath, args, {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      timeout: 60_000,
    });
    seen = JSON.parse(output) as readonly (readonly string[])[];
  }, 90_000);

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('gives another value exactly on the lines that reach the change', () => {
    const wrong = cases.flatMap((one, index) => {
      const [before, after] = [seen[index * 2], seen[index * 2 + 1]];
      return one.expect.sites.flatMap(({ line, reach }, place) => {
        const differs = before?.[place] !== after?.[place];
        if (before?.[place] !== undefined && differs === (reach !== 'none')) return [];
        return [`${one.id}, line ${line}: ${before?.[place]} and ${after?.[place]}`];
      });
    });
    expect(wrong).toEqual([]);
    expect(seen).toHaveLength(cases.length * 2);
  });

  it('fails only where a name did not resolve', () => {
    const failed = cases.filter((_, index) => String(seen[index * 2]).includes('Error'));
    expect(new Set(failed.map((one) => one.change))).toEqual(new Set(['free name resolution']));
    const after = cases.filter((_, index) => String(seen[index * 2 + 1]).includes('Error'));
    expect(after).toEqual([]);
  });
});
