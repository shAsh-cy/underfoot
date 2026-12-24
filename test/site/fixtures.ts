import { existsSync, readFileSync } from 'node:fs';
import type { Read } from '../../site/build/collect.ts';
import type { View } from '../../site/views/node.ts';
import type { CallSite, PackageResult } from '../../src/core/result.ts';

export const resultOf = (name: string): PackageResult =>
  JSON.parse(readFileSync(`test/fixtures/results/${name}.json`, 'utf8')) as PackageResult;

/** What a reader gets from a view, without its tags. */
export const textOf = (view: View): string =>
  typeof view === 'string' ? view : view.children.map(textOf).join('');

export const fileOf: Read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);

export function siteOf(result: PackageResult, index: number): CallSite {
  const site = result.callSites[index];
  if (site === undefined) throw new Error(`no call site ${index}`);
  return site;
}
