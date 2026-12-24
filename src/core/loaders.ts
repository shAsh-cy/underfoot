import { type AstNode, nodeAt } from './ast.ts';
import { bodyChange, type Difference, lineOf } from './compare.ts';
import { loadEdges } from './edges.ts';
import type { Linked } from './link.ts';
import { siteOf } from './marks.ts';
import type { FileUnit } from './program.ts';
import type { Sides } from './same.ts';
import type { World } from './world.ts';

/** The module that a statement loads and does not use: `require('./a')` or `import './a'`. */
export function loadedOnly({ program }: World, statement: AstNode): FileUnit | null {
  const site = siteOf(statement) ?? siteOf(nodeAt(statement, 'expression') ?? statement);
  const target = site === null ? undefined : program.targets.get(site);
  return target?.to === 'file' ? target.file.model.frame.load : null;
}

/** Which modules load which, in the order of the source. */
class Loads {
  readonly #world: World;
  readonly #edges: ReadonlyMap<FileUnit, readonly FileUnit[]>;

  constructor({ world }: Linked) {
    this.#world = world;
    this.#edges = loadEdges(world.program);
  }

  inOrder(unit: FileUnit): readonly FileUnit[] {
    return [...new Set(this.#edges.get(unit))];
  }

  /** Modules that a file loads for what they do, when they do more than define something. */
  forEffect({ parts }: FileUnit): readonly FileUnit[] {
    return parts.flatMap((one) => {
      const loaded = loadedOnly(this.#world, one);
      return loaded !== null && this.#hasEffect(loaded) ? [loaded] : [];
    });
  }

  #hasEffect(unit: FileUnit): boolean {
    const seen = new Set([unit]);
    for (const one of seen) {
      if (one.parts.some((part) => this.#runs(part))) return true;
      for (const next of this.#edges.get(one) ?? []) seen.add(next);
    }
    return false;
  }

  #runs(statement: AstNode): boolean {
    return typeof statement.directive !== 'string' && loadedOnly(this.#world, statement) === null;
  }
}

/** The first module that `one` came before and comes behind now, or the other way round. */
const hasMoved = (one: FileUnit, old: readonly FileUnit[], now: readonly FileUnit[]): boolean => {
  const [was, is] = [old.indexOf(one), now.indexOf(one)];
  if (was < 0 || is < 0) return false;
  return old.some((other, at) => {
    const place = now.indexOf(other);
    return other !== one && place >= 0 && at < was !== place < is;
  });
};

/** Files that load a module for its effect at another place than before, among those they load. */
export function compareLoaders({ before, after, pairs }: Sides): readonly Difference[] {
  const [old, now] = [new Loads(before), new Loads(after)];
  return [...after.world.program.files.values()].flatMap(({ model }) => {
    const unit = model.frame.load;
    const paired = pairs.before.get(unit);
    if (paired === undefined || paired === unit) return [];
    const loaded = now.inOrder(unit).flatMap((one) => pairs.before.get(one) ?? []);
    const moved = old.forEffect(paired).find((one) => hasMoved(one, old.inOrder(paired), loaded));
    if (moved === undefined) return [];
    return [bodyChange(paired, unit, lineOf(undefined, paired), lineOf(undefined, unit))];
  });
}
