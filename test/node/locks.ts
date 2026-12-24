import { readFileSync } from 'node:fs';
import type { LockfileDiff } from '../../src/node/contract.ts';
import { diffLockfile } from '../../src/node/lockfile.ts';

/** Lockfiles that npm 11 and pnpm 12.30.1 wrote for the same manifests. */
export const TOOLS = ['package-lock.json', 'pnpm-lock.yaml'] as const;

export const lockOf = (project: string, file: string): string =>
  readFileSync(new URL(`../fixtures/node/locks/${project}/${file}`, import.meta.url), 'utf8');

export const diffProjects = (file: string, before: string, after: string): LockfileDiff =>
  diffLockfile(file, lockOf(before, file), lockOf(after, file));

/** `name from>to` for each bump, with the pins that moved. */
export const bumpLines = ({ bumps }: LockfileDiff): readonly string[] =>
  bumps.map(({ name, from, to, pins }) => {
    const moved = (pins ?? []).filter((pin) => pin.from !== pin.to);
    const list = moved.map((pin) => `${pin.name} ${pin.from}>${pin.to}`).join(', ');
    return `${name} ${from}>${to}${list === '' ? '' : ` with ${list}`}`;
  });

export const skippedLines = ({ skipped }: LockfileDiff): readonly string[] =>
  skipped.map(({ name, from, to, why }) => `${name} ${from}>${to} ${why}`);

/** An npm lockfile with these packages by install path. */
export const npmLock = (packages: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ lockfileVersion: 3, packages: { '': {}, ...packages } });

/** Compares two npm lockfiles that are given as packages by install path. */
export const diffNpm = (
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): LockfileDiff => diffLockfile('package-lock.json', npmLock(before), npmLock(after));
