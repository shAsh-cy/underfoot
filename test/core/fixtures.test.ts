import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { isPackageResult } from '../../src/core/validate.ts';

const FOLDER = 'test/fixtures/results';

it.each(readdirSync(FOLDER))('%s fits the schema', (name) => {
  expect(isPackageResult(JSON.parse(readFileSync(`${FOLDER}/${name}`, 'utf8')))).toBe(true);
});
