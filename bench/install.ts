import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TIMEOUT_MS = 300_000;

export interface NpmManifest {
  readonly name: string;
  readonly private: true;
  readonly workspaces?: readonly string[];
  readonly dependencies?: Readonly<Record<string, string>>;
}

/** Path of a manifest below the install folder, with its content. */
export type Manifests = ReadonlyMap<string, NpmManifest>;

const DONE = '.installed';

function writeManifests(folder: string, manifests: Manifests): void {
  for (const [file, manifest] of manifests) {
    mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    writeFileSync(path.join(folder, file), `${JSON.stringify(manifest, null, 2)}\n`);
  }
}

const npm = (folder: string, ...args: readonly string[]): Promise<unknown> =>
  run('npm', [...args, '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier'], {
    cwd: folder,
    timeout: TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
  });

/** Installs exactly what the lockfile holds, without scripts. Does nothing when it is done. */
export async function installLocked(
  folder: string,
  lockfile: string,
  manifests: Manifests,
): Promise<void> {
  const wanted = readFileSync(lockfile, 'utf8');
  const marker = path.join(folder, DONE);
  if (existsSync(marker) && readFileSync(marker, 'utf8') === wanted) return;
  mkdirSync(folder, { recursive: true });
  writeManifests(folder, manifests);
  writeFileSync(path.join(folder, 'package-lock.json'), wanted);
  await npm(folder, 'ci', '--prefer-offline');
  writeFileSync(marker, wanted);
}

/** Resolves the manifests again and writes the lockfile. This is the only step that chooses. */
export async function writeLockfile(
  folder: string,
  lockfile: string,
  manifests: Manifests,
): Promise<void> {
  mkdirSync(folder, { recursive: true });
  writeManifests(folder, manifests);
  await npm(folder, 'install', '--package-lock-only', '--prefer-online');
  cpSync(path.join(folder, 'package-lock.json'), lockfile);
}
