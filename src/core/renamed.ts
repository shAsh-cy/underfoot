import { isClass, nameOf, nodeAt } from './ast.ts';
import { bodyChange, type Difference, lineOf } from './compare.ts';
import type { FileUnit } from './program.ts';
import type { Sides } from './same.ts';
import { uncounted } from './uncounted.ts';

const READS_NAME = /\bconstructor\s*(?:\?\.|\.)\s*name\b|\bnew\s*\.\s*target\s*\.\s*name\b/;

/** The name that a class, or a function that is written like one, has at run time. */
function nameAtRun({ parts, base }: FileUnit): string | null {
  const node = parts[0];
  if (node === undefined) return null;
  const name = nameOf(nodeAt(node, 'id')) ?? base.split(/[.>]/).at(-1) ?? '';
  return isClass(node) || /^[A-Z]/.test(name) ? uncounted(name) : null;
}

/** Classes with another name, in a package that shows such names: `this.constructor.name`. */
export function compareClassNames({ after, pairs }: Sides): readonly Difference[] {
  const models = [...after.world.program.files.values()].map(({ model }) => model);
  if (!models.some(({ text }) => READS_NAME.test(text))) return [];
  return models.flatMap(({ units }) =>
    units.flatMap((unit) => {
      const old = pairs.before.get(unit);
      if (old === undefined || old === unit) return [];
      const [was, name] = [nameAtRun(old), nameAtRun(unit)];
      if (was === null || name === null || was === name) return [];
      return [bodyChange(old, unit, lineOf(undefined, old), lineOf(undefined, unit))];
    }),
  );
}
