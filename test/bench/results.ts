import type { CallSite, ChangedUnit, PackageResult } from '../../src/core/result.ts';

/** A changed unit of the sample package. */
export function changedUnit(id: string, fields: Partial<ChangedUnit> = {}): ChangedUnit {
  const place = { file: id.split('#')[0] ?? '', line: 1 };
  return {
    package: 'sample@1.0.1',
    id,
    label: id,
    kind: 'function',
    changes: ['body'],
    names: [],
    before: place,
    after: place,
    ...fields,
  };
}

export function callSite(line: number, fields: Partial<CallSite> = {}): CallSite {
  return {
    file: 'app.js',
    line,
    column: 0,
    name: `line${line}`,
    use: 'call',
    reach: 'none',
    changed: null,
    reached: 0,
    path: [],
    openEnds: 0,
    ...fields,
  };
}

export function packageResult(fields: Partial<PackageResult> = {}): PackageResult {
  return {
    version: 1,
    package: 'sample',
    from: '1.0.0',
    to: '1.0.1',
    kind: 'unchanged',
    reason: null,
    detail: null,
    changed: [],
    callSites: [],
    foundation: [],
    surface: [],
    dependencies: [],
    powers: [],
    read: { files: 1, functions: 1, unreadable: [], unparsed: [], notFollowed: [] },
    ...fields,
  };
}
