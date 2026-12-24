import {
  type AstNode,
  isFunction,
  nameOf,
  nodeAt,
  pushChildren,
  staticKey,
  walkTree,
} from './ast.ts';
import { bodyChange, type Difference, lineOf } from './compare.ts';
import { CODE, HIDING } from './hidden.ts';
import type { LoadedFile } from './load.ts';
import { unitOfCode } from './marks.ts';
import type { PackageFiles } from './model.ts';
import type { FileModel, FileUnit } from './program.ts';
import type { Sides } from './same.ts';
import { fullPath, unwrap } from './shapes.ts';
import { unreadableIn } from './unread.ts';

/** How code writes the place of its own file, from which it finds the others of its package. */
const HERE = /__dirname|__filename|import\.meta|require\.resolve/;
const PLACES = new Set(['__dirname', '__filename']);
const READING =
  /^(?:read(?:File|dir)(?:Sync)?|createReadStream|execFile(?:Sync)?|fork|spawn(?:Sync)?)$/;

/** Files that code only opens when it names them: other scripts, texts for people, settings. */
const APART =
  /\.(?:[cm]?[jt]sx?|map|md|markdown)$|(?:^|\/)(?:\.|(?:readme|licen[cs]e|changelog|history|authors|notice)[^/]*$|(?:package(?:-lock|-support)?|bower|component|composer|[jt]sconfig[^/]*)\.json$)/i;

function contentOf({ files, digests, assets }: PackageFiles, path: string): string | null {
  return files.get(path) ?? digests?.get(path) ?? (assets.includes(path) ? 'asset' : null);
}

/** Files that differ and that no code loads as a module. */
function differing(
  before: PackageFiles,
  after: PackageFiles,
  loaded: ReadonlySet<string>,
): readonly string[] {
  const known = new Set(
    [before, after].flatMap(({ files, assets }) => [...files.keys(), ...assets]),
  );
  return [...known].filter(
    (path) => !loaded.has(path) && contentOf(before, path) !== contentOf(after, path),
  );
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

const isPlace = (node: AstNode): boolean =>
  PLACES.has(nameOf(node) ?? '') ||
  node.type === 'MetaProperty' ||
  fullPath(node)?.join('.') === 'require.resolve';

function isReading(node: AstNode): boolean {
  const written = node.type === 'CallExpression' ? nodeAt(node, 'callee') : null;
  if (written === null) return false;
  const callee = unwrap(written);
  return READING.test(staticKey(callee, 'property') ?? nameOf(callee) ?? '');
}

/** True when the own code of a unit works out where a file is, or reads one. */
function looksUp(unit: FileUnit, { claimed }: FileModel): boolean {
  let isFound = false;
  for (const part of unit.parts) {
    walkTree<null>(part, null, (node, _, push) => {
      const isOther = node !== part && (claimed.has(node) || isFunction(node));
      if (isFound || (isOther && unitOfCode(node) !== unit)) return;
      isFound = isPlace(node) || isReading(node);
      if (!isFound) pushChildren(node, null, push);
    });
  }
  return isFound;
}

function changesIn(
  { model }: LoadedFile,
  paths: readonly string[],
  { after, pairs }: Sides,
): readonly Difference[] {
  if (!HERE.test(model.text)) return [];
  // Scripts that such code can load are looked at together with it.
  const isHiding = model.units.some((unit) =>
    HIDING.has(unreadableIn(after.world, unit) ?? 'no_caller'),
  );
  const open = isHiding ? paths.filter((one) => !CODE.test(one)) : paths;
  const isNamed = (path: string): boolean => model.text.includes(baseName(path));
  const path = open.find(isNamed) ?? open.find((one) => !APART.test(one));
  if (path === undefined) return [];
  return model.units
    .filter((unit) => looksUp(unit, model))
    .map((unit) => {
      const old = pairs.before.get(unit) ?? null;
      const lines = [lineOf(undefined, old ?? unit), lineOf(undefined, unit)] as const;
      const change = bodyChange(old, unit, ...lines);
      return { ...change, changes: ['resolves_elsewhere'], names: [path] };
    });
}

/**
 * Code that reads another file of its package, such as a template, when that file differs. The
 * code itself is the same, so the name of the file is all that can be shown.
 */
export function compareReadFiles(sides: Sides): readonly Difference[] {
  const { before, after } = sides;
  const files = [...after.world.program.files.values()];
  return after.world.program.packages.flatMap((pack) => {
    const old = before.world.program.packages.find(({ name }) => name === pack.name);
    if (old === undefined || !files.some((one) => one.pack === pack && HERE.test(one.model.text))) {
      return [];
    }
    const own = files.filter((one) => one.pack === pack);
    const paths = differing(old, pack, new Set(own.map(({ model }) => model.path)));
    return paths.length === 0 ? [] : own.flatMap((file) => changesIn(file, paths, sides));
  });
}
