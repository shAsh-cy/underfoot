import type { PackageFiles } from '../core/model.ts';
import type { Limits } from '../product.ts';
import type { Bytes } from './contract.ts';
import { AcquireError } from './error.ts';
import { gunzip } from './gzip.ts';
import { readManifest } from './manifest.ts';
import { readTar } from './tar.ts';

const TEXT = /(?:\.(?:[cm]?[jt]sx?|json)|\/\.[^/]+rc)$/;

/** FNV-1a over 32 bits, with the length. It tells versions apart and proves nothing. */
function digestOf(bytes: Uint8Array): string {
  let sum = 0x811c9dc5;
  for (const byte of bytes) sum = Math.imul(sum ^ byte, 0x01000193);
  return `${bytes.length} ${sum >>> 0}`;
}

/** Unpacks a tarball in memory. Nothing in it is run or written to disk. */
export async function unpack(
  name: string,
  version: string,
  tarball: Bytes,
  limits: Limits,
): Promise<PackageFiles> {
  const decoder = new TextDecoder();
  const files = new Map<string, string>();
  const assets: string[] = [];
  const digests = new Map<string, string>();
  const refused: string[] = [];
  for (const { path, bytes } of readTar(await gunzip(tarball, limits), limits)) {
    if (!TEXT.test(path)) {
      assets.push(path);
      digests.set(path, digestOf(bytes));
    } else if (bytes.length > limits.parsedFileBytes) refused.push(path);
    else files.set(path, decoder.decode(bytes));
  }
  if (files.size + assets.length + refused.length === 0) throw new AcquireError('archive', 'empty');
  // Without its manifest the package would be read as one with no entry and no dependencies.
  if (refused.includes('package.json')) throw new AcquireError('over_limit', 'package.json');
  const manifest = readManifest(files.get('package.json') ?? '', name, version);
  return { name, version, manifest, files, assets, digests, refused };
}
