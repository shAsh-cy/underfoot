import { readFileSync } from 'node:fs';
import type { Bytes, FetchLike } from '../../src/acquire/contract.ts';
import type { Bump } from '../../src/node/contract.ts';
import { REGISTRY_ORIGIN } from '../../src/product.ts';
import { diffProjects } from '../node/locks.ts';

/** Tarballs as the npm registry serves them. Their hashes are in the lockfile fixtures. */
export const RECORDED = [
  ['jsonwebtoken', '9.0.2'],
  ['jsonwebtoken', '9.0.3'],
  ['jws', '3.2.2'],
  ['jws', '4.0.1'],
] as const;

export const tarballBytes = (name: string, version: string): Bytes =>
  new Uint8Array(
    readFileSync(new URL(`../fixtures/acquire/tarballs/${name}-${version}.tgz`, import.meta.url)),
  );

/** The upgrade of `jsonwebtoken` as npm wrote it into two lockfiles. */
export function recordedBump(): Bump {
  const { bumps } = diffProjects('package-lock.json', 'jwt-before', 'jwt-after');
  const bump = bumps.find(({ name }) => name === 'jsonwebtoken');
  if (bump === undefined) throw new Error('the lockfile fixtures changed');
  return bump;
}

const tarballUrl = (name: string, version: string): string =>
  `${REGISTRY_ORIGIN}/${name}/-/${name}-${version}.tgz`;

/** The body that the registry gives for an address, or null. It names no hash of its own. */
export function recordedAnswer(url: string): Bytes | null {
  const found = RECORDED.find(([name, version]) => url === tarballUrl(name, version));
  if (found !== undefined) return tarballBytes(found[0], found[1]);
  const versions = RECORDED.filter(([name]) => url === `${REGISTRY_ORIGIN}/${name}`).map(
    ([name, version]) => [version, { dist: { tarball: tarballUrl(name, version) } }],
  );
  if (versions.length === 0) return null;
  return new TextEncoder().encode(JSON.stringify({ versions: Object.fromEntries(versions) }));
}

export const recordedFetch: FetchLike = async (url) => {
  const body = recordedAnswer(url);
  return new Response(body, { status: body === null ? 404 : 200 });
};
