import type { Found } from '../../bench/t1/found/found.ts';
import { analyze } from '../../src/core/analyze.ts';
import type { CallSite } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { finish } from './support.ts';

/** The call sites of the one file of a user, found by the scan of the product. */
export function sitesOf({ files, after, user }: Found): readonly CallSite[] {
  const changed = Object.entries(files).map(([path, text]) => [
    path,
    text.replaceAll('OLD', 'NEW'),
  ]);
  const input = {
    before: pack(files),
    after: pack(after ?? Object.fromEntries(changed), { version: '1.0.1' }),
    consumer: { kind: 'files', files: [{ path: 'app.js', text: user }], aliases: [] },
    dependencies: [],
    dependencyChanges: [],
  } as const;
  return finish(analyze(input, { now: () => 0, budgetMs: 1000 })).callSites;
}
