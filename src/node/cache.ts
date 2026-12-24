import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readdir, rename, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Bytes, TarballCache } from '../acquire/contract.ts';
import type { Limits } from '../product.ts';

const TARBALL = /^[0-9a-f]{128}\.tgz$/;
const UNFINISHED = /^[0-9a-f-]{36}\.tmp$/;
/** A file that is still unfinished after this time belongs to a process that died. */
const ABANDONED_MS = 60 * 60 * 1000;

interface Stored {
  readonly file: string;
  readonly bytes: number;
  readonly usedMs: number;
}

/** File name for a hash. Null for text that is no SHA-512, which could otherwise be a path. */
function nameFor(integrity: string): string | null {
  const digest = /^sha512-([A-Za-z0-9+/]{86}==)$/.exec(integrity)?.[1];
  return digest === undefined ? null : `${Buffer.from(digest, 'base64').toString('hex')}.tgz`;
}

async function listStored(folder: string, pattern: RegExp): Promise<readonly Stored[]> {
  const names = (await readdir(folder)).filter((name) => pattern.test(name));
  const stored = names.map(async (name): Promise<readonly Stored[]> => {
    const file = path.join(folder, name);
    // Another process may have removed the file since the folder was listed.
    const stats = await lstat(file).catch(() => null);
    return stats === null ? [] : [{ file, bytes: stats.size, usedMs: stats.mtimeMs }];
  });
  return (await Promise.all(stored)).flat();
}

async function removeAbandoned(folder: string): Promise<void> {
  for (const { file, usedMs } of await listStored(folder, UNFINISHED)) {
    if (Date.now() - usedMs > ABANDONED_MS) await rm(file, { force: true });
  }
}

/** Removes the tarballs that were not used for the longest time. Returns the bytes that stay. */
async function removeOldest(folder: string, most: number): Promise<number> {
  const stored = [...(await listStored(folder, TARBALL))].sort((a, b) => a.usedMs - b.usedMs);
  let total = stored.reduce((sum, { bytes }) => sum + bytes, 0);
  for (const { file, bytes } of stored) {
    if (total <= most) break;
    await rm(file, { force: true });
    total -= bytes;
  }
  return total;
}

/** Reads a plain file up to a size. Never follows a link. */
async function readPlain(file: string, most: number): Promise<Bytes | null> {
  const stats = await lstat(file);
  if (!stats.isFile() || stats.size > most) return null;
  const handle = await open(file, 'r');
  try {
    const bytes = new Uint8Array(stats.size);
    const { bytesRead } = await handle.read(bytes, 0, stats.size, 0);
    return bytesRead === stats.size ? bytes : null;
  } finally {
    await handle.close();
  }
}

/**
 * Keeps raw tarballs in a folder, named by their hash. It only saves time: whatever goes wrong
 * is a miss, and the registry client checks the bytes against the hash again.
 */
export function createDiskCache(folder: string, limits: Limits): TarballCache {
  /** Bytes in the folder. Null until it was counted, which happens once. */
  let total: number | null = null;
  const store = async (name: string, bytes: Bytes): Promise<void> => {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const unfinished = path.join(folder, `${randomUUID()}.tmp`);
    try {
      await writeFile(unfinished, bytes, { flag: 'wx', mode: 0o600 });
      await rename(unfinished, path.join(folder, name));
    } catch (error) {
      await rm(unfinished, { force: true });
      throw error;
    }
    if (total === null) await removeAbandoned(folder);
    total = total === null ? limits.cacheBytes + 1 : total + bytes.length;
    if (total > limits.cacheBytes) total = await removeOldest(folder, limits.cacheBytes);
  };
  return {
    get: async (integrity) => {
      const name = nameFor(integrity);
      if (name === null) return null;
      const file = path.join(folder, name);
      const bytes = await readPlain(file, limits.compressedBytes).catch(() => null);
      const now = new Date();
      if (bytes !== null) await utimes(file, now, now).catch(() => {});
      return bytes;
    },
    put: async (integrity, bytes) => {
      const name = nameFor(integrity);
      if (name === null || bytes.length > limits.cacheBytes) return;
      await store(name, bytes).catch(() => {});
    },
  };
}
