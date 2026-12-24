import type { Bytes } from './contract.ts';

/** The SHA-512 values in an integrity string. Every weaker hash is left out. */
export function strongHashes(integrity: string | null): readonly string[] {
  return (integrity ?? '')
    .split(/\s+/)
    .filter((one) => one.startsWith('sha512-'))
    .map((one) => one.replace(/\?.*$/, ''));
}

/**
 * The hashes that the bytes may have. The lockfile wins. When it holds only weak hashes, the
 * value of the registry counts. When both have strong ones, they must share one. An empty list
 * means that nothing can be accepted.
 */
export function acceptedHashes(locked: string | null, published: string | null): readonly string[] {
  const wanted = strongHashes(locked);
  const known = strongHashes(published);
  if (wanted.length === 0) return known;
  return known.length === 0 ? wanted : wanted.filter((one) => known.includes(one));
}

export async function hashOf(bytes: Bytes): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-512', bytes);
  return `sha512-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
}
