import type { Linked } from './link.ts';
import type { LoadedFile } from './load.ts';
import type { RequireSite } from './program.ts';

/** The place of a file, whatever the version of its package. */
export const pathOf = ({ pack, model }: LoadedFile): string => `${pack.name}/${model.path}`;

/** True when a module name in a file leads to the same place in both versions. */
function leadsToSame(before: Linked, after: Linked, site: RequireSite): boolean {
  const old = before.world.program.targets.get(site);
  const now = after.world.program.targets.get(site);
  if (old?.to === 'file' && now?.to === 'file') return pathOf(old.file) === pathOf(now.file);
  return old?.to === now?.to;
}

function loadedBy({ world }: Linked, file: LoadedFile): readonly LoadedFile[] {
  return file.model.sites.flatMap((site) => {
    const target = world.program.targets.get(site);
    return target?.to === 'file' ? [target.file] : [];
  });
}

/**
 * Files in which something can differ: files with other text, files they load, and every file that
 * loads one of these. In all other files the names lead to the same code as before.
 */
export function openFiles(before: Linked, after: Linked): ReadonlySet<LoadedFile> {
  const old = new Map([...before.world.program.files.values()].map((one) => [pathOf(one), one]));
  const importers = new Map<LoadedFile, LoadedFile[]>();
  const open = new Set<LoadedFile>();
  for (const file of after.world.program.files.values()) {
    const loaded = loadedBy(after, file);
    for (const target of loaded) {
      const list = importers.get(target);
      if (list === undefined) importers.set(target, [file]);
      else list.push(file);
    }
    const isShared = old.get(pathOf(file))?.model === file.model;
    if (!isShared) for (const one of [file, ...loaded]) open.add(one);
    else if (!file.model.sites.every((site) => leadsToSame(before, after, site))) open.add(file);
  }
  for (const file of open) for (const one of importers.get(file) ?? []) open.add(one);
  return open;
}
