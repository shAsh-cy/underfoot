import { createHash } from 'node:crypto';
import type { Bytes, FetchInit, FetchLike, Registry } from '../../src/acquire/contract.ts';
import { createRegistry, type RegistryParts } from '../../src/acquire/registry.ts';
import { LIMITS, REGISTRY_ORIGIN } from '../../src/product.ts';
import { tarball } from '../tarball.ts';

export const sha512 = (bytes: Bytes): string =>
  `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

export type Manifest = Readonly<Record<string, unknown>>;
/** Manifests by name and version. */
export type Published = Readonly<Record<string, Readonly<Record<string, Manifest>>>>;

export const tarballOf = (manifest: Manifest): Bytes =>
  tarball([
    { path: 'package/package.json', text: JSON.stringify(manifest) },
    { path: 'package/index.js', text: `module.exports = ${JSON.stringify(manifest)};` },
  ]);

export interface FakeRegistry {
  readonly fetch: FetchLike;
  /** What was asked for, without the address of the registry. */
  readonly asked: string[];
  readonly open: (parts?: Partial<RegistryParts>) => Registry;
}

export const noWait = (): Promise<void> => Promise.resolve();

/** Answers like the npm registry. `change` can replace the answer to any request. */
export function fakeRegistry(
  published: Published,
  change: (path: string, init: FetchInit) => Response | Promise<Response> | null = () => null,
): FakeRegistry {
  const asked: string[] = [];
  const answers = new Map<string, () => Response>();
  for (const [name, versions] of Object.entries(published)) {
    const entries = Object.entries(versions).map(([version, manifest]) => {
      const bytes = tarballOf(manifest);
      const path = `/${name}/-/${name.replace(/.*\//, '')}-${version}.tgz`;
      answers.set(path, () => new Response(bytes));
      const dist = { tarball: `${REGISTRY_ORIGIN}${path}`, integrity: sha512(bytes) };
      return [version, { ...manifest, dist }] as const;
    });
    const index = {
      'dist-tags': { latest: entries.at(-1)?.[0] },
      versions: Object.fromEntries(entries),
    };
    answers.set(`/${name.replace('/', '%2f')}`, () => Response.json(index));
  }
  const fetch: FetchLike = async (url, init) => {
    const path = url.replace(REGISTRY_ORIGIN, '');
    asked.push(path);
    const known = answers.get(path) ?? (() => new Response('', { status: 404 }));
    return (await change(path, init)) ?? known();
  };
  const open = (parts: Partial<RegistryParts> = {}): Registry =>
    createRegistry({ fetch, cache: null, limits: LIMITS, wait: noWait, ...parts });
  return { fetch, asked, open };
}
