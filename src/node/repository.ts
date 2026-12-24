import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { isComponent } from '../core/component.ts';
import type { SourceFile } from '../core/model.ts';
import { LIMITS } from '../product.ts';
import { AliasList } from './aliases.ts';
import { scriptOf } from './components.ts';
import type { ReadRepository } from './contract.ts';
import { FileIndex, listFiles, readNamed, readText } from './files.ts';
import { addAliases, ConfigReader } from './tsconfig.ts';
import {
  addWorkspaces,
  dependencyNames,
  npmPatterns,
  pnpmPatterns,
  type RepositoryManifest,
  readManifest,
} from './workspaces.ts';

const SOURCE = /\.[cm]?[jt]sx?$/;
const DECLARATION = /\.d\.(?:[^/]+\.)?[cm]?ts$/;
const CONFIG = /(?:^|\/)[jt]sconfig\.json$/;
const MANIFEST = /(?:^|\/)package\.json$/;
const PNPM_WORKSPACE = 'pnpm-workspace.yaml';

const MOST_CONFIG_BYTES = 1024 * 1024;
const SIDE_BY_SIDE = 32;

const isSource = (file: string): boolean =>
  isComponent(file) || (SOURCE.test(file) && !DECLARATION.test(file));
const codeOf = (file: string, text: string): string => (isComponent(file) ? scriptOf(text) : text);
const folderOf = (file: string): string => file.slice(0, Math.max(0, file.lastIndexOf('/')));

async function inBatches<Item, Result>(
  items: readonly Item[],
  work: (item: Item) => Promise<Result>,
  take: (item: Item, result: Result) => void,
): Promise<void> {
  for (let start = 0; start < items.length; start += SIDE_BY_SIDE) {
    const batch = items.slice(start, start + SIDE_BY_SIDE);
    const results = await Promise.all(
      batch.map(async (item) => ({ item, result: await work(item) })),
    );
    for (const { item, result } of results) take(item, result);
  }
}

interface Sources {
  readonly files: readonly SourceFile[];
  readonly refused: readonly string[];
}

/** Reads files in order until the limits for one repository are reached. */
async function readSources(root: string, paths: readonly string[]): Promise<Sources> {
  const files: SourceFile[] = [];
  const refused = paths.slice(LIMITS.files);
  let total = 0;
  await inBatches(
    paths.slice(0, LIMITS.files),
    (file) =>
      total > LIMITS.unpackedBytes
        ? Promise.resolve(null)
        : readText(path.join(root, file), LIMITS.parsedFileBytes),
    (file, text) => {
      total += text?.length ?? 0;
      if (text === null || total > LIMITS.unpackedBytes) refused.push(file);
      else files.push({ path: file, text: codeOf(file, text) });
    },
  );
  return { files, refused };
}

async function readManifests(
  root: string,
  paths: readonly string[],
): Promise<readonly RepositoryManifest[]> {
  const manifests: RepositoryManifest[] = [];
  await inBatches(
    paths,
    (file) => readText(path.join(root, file), MOST_CONFIG_BYTES),
    (file, text) => {
      const manifest = readManifest(folderOf(file), text);
      if (manifest !== null) manifests.push(manifest);
    },
  );
  return manifests;
}

/** Settings of the root come first, because most code uses them. */
const byDepth = (a: string, b: string): number => a.split('/').length - b.split('/').length;

async function addConfigs(
  root: string,
  paths: readonly string[],
  aliases: AliasList,
): Promise<void> {
  const reader = new ConfigReader((file) => readNamed(root, file, MOST_CONFIG_BYTES));
  const configs = new Set(paths.toSorted(byDepth));
  // The set grows while it is walked, so that references of references are read too.
  for (const file of configs) {
    addAliases(aliases, file, await reader.settings(file));
    for (const other of await reader.references(file)) configs.add(other);
  }
}

/**
 * Reads the source files of a repository, and the names under which they can import each other.
 * Nothing outside the root is read, no link is followed and nothing is run.
 */
export const readRepository: ReadRepository = async (given) => {
  const root = await realpath(given);
  const listing = await listFiles(root);
  const sources = listing.files.filter(isSource);
  const { files, refused } = await readSources(root, sources);
  const manifests = await readManifests(
    root,
    listing.files.filter((file) => MANIFEST.test(file)),
  );
  const index = new FileIndex(sources);
  const aliases = new AliasList(index, dependencyNames(manifests));
  await addConfigs(
    root,
    listing.files.filter((file) => CONFIG.test(file)),
    aliases,
  );
  const workspace = listing.files.includes(PNPM_WORKSPACE)
    ? await readText(path.join(root, PNPM_WORKSPACE), MOST_CONFIG_BYTES)
    : null;
  const fromPnpm = workspace === null ? [] : pnpmPatterns(workspace);
  const fromNpm = npmPatterns(manifests.find(({ folder }) => folder === ''));
  const patterns = [...fromNpm, ...(fromPnpm ?? [])];
  const isComplete = addWorkspaces(aliases, index, manifests, patterns) && fromPnpm !== null;
  const list = workspace === null ? 'package.json' : PNPM_WORKSPACE;
  return {
    files,
    aliases: aliases.list(),
    refused: [...refused, ...(isComplete ? [] : [list]), ...listing.closed],
  };
};
