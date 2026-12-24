import { type LoadedFile, type Program, packageKey } from './load.ts';
import { locateEntry } from './locate.ts';
import { isMinified } from './minified.ts';
import type { ImportMode, PackageFiles } from './model.ts';
import { isUnparsed } from './program.ts';
import type { CannotReadReason } from './result.ts';

export type Opened =
  | { readonly status: 'open'; readonly file: LoadedFile }
  | {
      readonly status: 'closed';
      readonly reason: CannotReadReason;
      readonly detail: string | null;
    };

const closed = (reason: CannotReadReason, detail: string | null): Opened => ({
  status: 'closed',
  reason,
  detail,
});

function assetReason(path: string): CannotReadReason {
  if (path.endsWith('.node')) return 'native';
  return path.endsWith('.wasm') ? 'wasm' : 'no_entry';
}

const whyUnread = (text: string): CannotReadReason =>
  isMinified(text) ? 'minified' : 'not_parsed';

/** The file behind an entry that only passes another file on, when that one cannot be read. */
function unreadBehind(program: Program, { model }: LoadedFile): LoadedFile | null {
  const { sites, units } = model;
  if (units.some(({ parts }) => parts.length > 0) || sites.length !== 1) return null;
  const target = sites[0] === undefined ? undefined : program.targets.get(sites[0]);
  if (target?.to !== 'file' || !isUnparsed(target.file.model.frame.load)) return null;
  return target.file;
}

/** Finds the file that an import opens, or the reason why it cannot be read. */
export function openEntry(
  program: Program,
  pack: PackageFiles,
  specifier: string,
  mode: ImportMode,
): Opened {
  const located = locateEntry(pack, specifier, mode);
  if (located.status === 'missing') return closed('no_entry', specifier);
  if (located.status === 'refused') return closed('over_limit', located.path);
  if (located.status === 'asset') return closed(assetReason(located.path), located.path);
  const file = program.files.get(`${packageKey(pack)}/${located.path}`);
  if (file === undefined) return closed('no_entry', located.path);
  const unread = isUnparsed(file.model.frame.load) ? file : unreadBehind(program, file);
  if (unread === null) return { status: 'open', file };
  const { path, text } = unread.model;
  return closed(text === '' ? assetReason(path) : whyUnread(text), path);
}
