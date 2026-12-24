/** What the registry answers for the packages of one case. The programs then need no network. */
import { readFile } from 'node:fs/promises';
import { REGISTRY_ORIGIN } from '../../src/product.ts';
import { TARBALLS } from '../paths.ts';
import { metadataOf, type Pin, pinnedRegistry, tarballPath, tarballUrl } from '../registry.ts';
import { pinsFrom, type ReleaseCase, readIntegrity, versionsOf } from '../t3/cases.ts';

export interface Answer {
  readonly type: string;
  /** Bytes as base64, so that all answers fit into one file. */
  readonly body: string;
}

/** By address. */
export type Answers = Readonly<Record<string, Answer>>;

function pinsOf(one: ReleaseCase): readonly Pin[] {
  const wanted = new Set(
    (['before', 'after'] as const).flatMap((side) =>
      [...versionsOf(one, side)].map(([name, version]) => `${name}@${version}`),
    ),
  );
  return pinsFrom(readIntegrity()).filter(({ name, version }) => wanted.has(`${name}@${version}`));
}

export async function answersFor(one: ReleaseCase): Promise<Answers> {
  const pins = pinsOf(one);
  const registry = pinnedRegistry(pins, TARBALLS);
  await Promise.all(pins.map((pin) => registry.load(pin)));
  const archives = pins.map(async (pin): Promise<readonly [string, Answer]> => {
    const bytes = await readFile(tarballPath(TARBALLS, pin.integrity));
    const answer = { type: 'application/octet-stream', body: bytes.toString('base64') };
    return [tarballUrl(pin.name, pin.version), answer];
  });
  const names = [...new Set(pins.map(({ name }) => name))].map(
    (name): readonly [string, Answer] => {
      const text = JSON.stringify(metadataOf(pins, name));
      const body = Buffer.from(text).toString('base64');
      return [`${REGISTRY_ORIGIN}/${name.replace('/', '%2f')}`, { type: 'application/json', body }];
    },
  );
  return Object.fromEntries([...(await Promise.all(archives)), ...names]);
}
