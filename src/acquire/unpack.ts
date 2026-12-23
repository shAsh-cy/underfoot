import type { PackageFiles } from '../core/model.ts';
import type { Limits } from '../product.ts';
import type { Bytes } from './contract.ts';
import { AcquireError } from './error.ts';
import { readManifest } from './manifest.ts';
import { readTar } from './tar.ts';

const TEXT = /(?:\.(?:[cm]?[jt]sx?|json)|\/\.[^/]+rc)$/;

/** Unpacks gzip while counting, so that a bomb stops at the limit and not at the end. */
export async function gunzip(bytes: Bytes, limits: Limits): Promise<Bytes> {
  if (bytes.length > limits.compressedBytes) throw new AcquireError('over_limit', 'compressed');
  const most = Math.min(limits.unpackedBytes, bytes.length * limits.compressionRatio);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new AcquireError('archive', 'gzip');
    });
    if (done) break;
    total += value.length;
    if (total > most) {
      await reader.cancel();
      throw new AcquireError('over_limit', 'unpacked');
    }
    chunks.push(value);
  }
  return concat(chunks, total);
}

function concat(chunks: readonly Uint8Array[], total: number): Bytes {
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return all;
}

export async function unpack(
  name: string,
  version: string,
  tarball: Bytes,
  limits: Limits,
): Promise<PackageFiles> {
  const decoder = new TextDecoder();
  const files = new Map<string, string>();
  const assets: string[] = [];
  const refused: string[] = [];
  for (const { path, bytes } of readTar(await gunzip(tarball, limits), limits)) {
    if (!TEXT.test(path)) assets.push(path);
    else if (bytes.length > limits.parsedFileBytes) refused.push(path);
    else files.set(path, decoder.decode(bytes));
  }
  const manifest = readManifest(files.get('package.json') ?? '', name, version);
  return { name, version, manifest, files, assets, refused };
}
