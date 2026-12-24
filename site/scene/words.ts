/** Text that is written on blocks. Kept apart so that it can move to the copy deck. */
import type { CannotReadReason } from '../../src/core/result.ts';
import { SCENE } from '../copy.ts';

const REASONS: Readonly<Record<CannotReadReason, string>> = {
  minified: 'minified code',
  native: 'native code',
  wasm: 'WebAssembly',
  over_limit: 'over the size limit',
  out_of_time: 'took too long to read',
  no_entry: 'main file not found',
  not_parsed: 'could not be parsed',
  not_available: 'not on the registry',
};

export const reasonNote = (reason: CannotReadReason | null): string =>
  reason === null ? 'could not be read' : REASONS[reason];

export const WORDS = {
  anExport: 'an export',
  changed: 'changed',
  changedIn: (name: string): string => `changed in ${name}`,
  inPackage: (name: string): string => `in ${name}`,
  goneIn: (version: string): string => `gone in ${version}`,
  isGone: (name: string): string => `${name} is gone`,
  areGone: (count: number): string => `${count} names are gone`,
  notResolved: 'not resolved',
  notFollowed: 'calls not followed',
  noCaller: 'no known caller',
  running: 'The check is running.',
  more: SCENE.more,
  steps: SCENE.steps,
} as const;
