import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Four decimals are enough for a share, and they keep the files the same on every machine. */
export const rounded = (value: number): number => Math.round(value * 10_000) / 10_000;

/** A share of a whole. An empty whole has nothing wrong in it, so its share is 1. */
export const share = (part: number, whole: number): number =>
  whole === 0 ? 1 : rounded(part / whole);

/** The same value gives the same bytes. Keys keep the order in which the code writes them. */
export const stableJson = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, stableJson(value));
}
