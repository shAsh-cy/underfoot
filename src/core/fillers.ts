import { type AstNode, isIdentifier, nodeAt, nodesAt, staticKey } from './ast.ts';
import { isGivenAt, receiving } from './called.ts';
import {
  type Around,
  changedByCall,
  changedIn,
  changedVariables,
  codeOf,
  functionsUsingThis,
} from './changing.ts';
import { callsIn, handedOn, type Kept, spreadOf, toKept } from './given.ts';
import { type Definition, type Holder, isHolder, isShared } from './holders.ts';
import { infoOf, siteOf, variableOf } from './marks.ts';
import { membersOf, siteMember } from './members.ts';
import type { NameIndex } from './names.ts';
import { isLasting } from './owned.ts';
import type { FileModel, FileUnit, RequireSite, Source, Variable } from './program.ts';
import { receiverValues } from './self.ts';
import { unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';

interface Filler {
  readonly units: Set<FileUnit>;
  /** What code that runs at load puts in, as in `list.push(node)`. */
  readonly kept: Kept[];
}

/** The code that changes a variable, an object or the value of a member in place. */
export type Fillers = ReadonlyMap<object, Filler>;

/** Texts and numbers stay what they are, whatever gets them. */
const isFixed = ({ type }: AstNode): boolean => /^(?:Binary|Literal|Template|Unary)/.test(type);

/** Finds the variables, objects and members that an expression stands for. */
class Finder {
  readonly #around: Around;
  readonly #seen = new Set<AstNode>();
  readonly found = new Set<object>();

  constructor(around: Around) {
    this.#around = around;
  }

  add(written: AstNode): void {
    const node = unwrap(written);
    if (this.#seen.has(node)) return;
    this.#seen.add(node);
    for (const value of valuesOf(this.#around.world, node)) {
      if (isHolder(value) && isShared(value)) this.found.add(value);
    }
    const variable = variableOf(node);
    if (variable !== null) this.#addVariable(variable);
    else if (node.type === 'MemberExpression') this.#addMember(node);
    else for (const one of this.#passedBy(node)) this.add(one);
  }

  /** The expressions that can be the value of another one. */
  #passedBy(node: AstNode): readonly AstNode[] {
    if (node.type === 'CallExpression') {
      this.#addModule(siteOf(node));
      const infos = receiving(this.#around.world, node);
      // `list.find(a)` and `map.get(a)` give what is in the list or the map.
      if (infos !== null) return infos.flatMap(({ returns }) => returns);
      const callee = nodeAt(node, 'callee');
      const list = callee === null ? null : nodeAt(unwrap(callee), 'object');
      return list === null ? [] : [list];
    }
    if (node.type === 'ArrayExpression') return nodesAt(node, 'elements').map(spreadOf);
    if (node.type === 'NewExpression' && receiving(this.#around.world, node) === null) {
      return nodesAt(node, 'arguments');
    }
    return PASSED.flatMap((field) => nodeAt(node, field) ?? []);
  }

  #addVariable(variable: Variable): void {
    if (isLasting(variable)) this.found.add(variable);
    for (const source of variable.sources) this.#addSource(source);
  }

  #addSource(source: Source): void {
    if (source.from === 'value' || source.from === 'element') this.add(source.node);
    else if (source.from === 'import' && source.name === '*') this.#addModule(source.site);
    else if (source.from === 'import') {
      const { world } = this.#around;
      this.#addDefinitions(siteMember(world, source.site, source.name).definitions);
    } else if (source.from === 'param') {
      for (const { place, node } of this.#around.given.get(source.info) ?? []) {
        if (isGivenAt(source, place)) this.add(node);
      }
    }
  }

  /** What a module exports as a whole is one value for all who load it. */
  #addModule(site: RequireSite | null): void {
    const target = site === null ? undefined : this.#around.world.program.targets.get(site);
    if (target?.to !== 'file') return;
    for (const value of target.file.model.frame.module.assigned) {
      this.found.add(value);
      this.add(value);
    }
  }

  #addMember(node: AstNode): void {
    const { world } = this.#around;
    const object = nodeAt(node, 'object');
    const name = staticKey(node, 'property');
    if (object === null) return;
    const known = name === null ? [] : valuesOf(world, object).filter(isHolder).filter(isShared);
    const found = known.flatMap((one) => membersOf(world, one, name ?? '').definitions);
    if (found.length > 0) this.#addDefinitions(found);
    else this.add(object);
  }

  #addDefinitions(definitions: readonly Definition[]): void {
    for (const { value } of definitions) {
      if (isFixed(value)) continue;
      this.found.add(value);
      this.add(value);
    }
  }
}

/** Fields of assignments and choices whose value is the value of the whole. */
const PASSED = ['left', 'right', 'consequent', 'alternate'];

/** Where a method leads that is called on a value that is not known. */
interface Takers {
  readonly names: NameIndex;
  readonly derived: ReadonlyMap<Holder, readonly Holder[]>;
}

/** Collects which code changes what. What it assigns is noted with the value. */
class Collector {
  readonly #around: Around;
  readonly #takers: Takers;
  readonly #changed: ReadonlySet<Variable>;
  readonly fillers = new Map<object, Filler>();

  constructor(around: Around, takers: Takers, models: readonly FileModel[]) {
    this.#around = around;
    this.#takers = takers;
    this.#changed = changedVariables(around, models);
  }

  #note(key: object, units: readonly FileUnit[], kept: readonly Kept[]): void {
    const filler = this.fillers.get(key) ?? { units: new Set(), kept: [] };
    for (const unit of units) filler.units.add(unit);
    filler.kept.push(...kept);
    this.fillers.set(key, filler);
  }

  /** What a unit stores. What a function makes itself is found in its own code. */
  #keptIn({ kind, info }: FileUnit, stored: readonly AstNode[]): readonly Kept[] {
    return kind === 'function' ? stored.flatMap((one) => handedOn(one, info)) : stored.map(toKept);
  }

  /** `code` is what the call runs that changes the target. */
  #fill(
    target: AstNode,
    unit: FileUnit,
    stored: readonly AstNode[],
    code: readonly FileUnit[] = [],
  ): void {
    if (isIdentifier(target, 'arguments')) return;
    const finder = new Finder(this.#around);
    finder.add(target);
    const kept = this.#keptIn(unit, stored);
    for (const key of finder.found) this.#note(key, [unit, ...code], kept);
  }

  #codeBehind(callee: AstNode): readonly FileUnit[] {
    const values = valuesOf(this.#around.world, unwrap(callee));
    return values.flatMap((value) => codeOf(value)?.unit ?? []);
  }

  /** `each.setup()` changes some instance of every class that has such a method. */
  #fillByName(callee: AstNode, unit: FileUnit, stored: readonly AstNode[]): void {
    const { world, usingThis } = this.#around;
    const { names, derived } = this.#takers;
    const object = nodeAt(callee, 'object');
    if (object === null || !valuesOf(world, object).some(({ kind }) => kind === 'unknown')) return;
    const named = names.named(staticKey(callee, 'property') ?? '', false);
    const infos = named.flatMap(({ value }) => infoOf(unwrap(value)) ?? []);
    for (const info of infos.filter((one) => usingThis.has(one))) {
      const kept = this.#keptIn(unit, stored);
      const units = [unit, ...(info.unit === null ? [] : [info.unit])];
      for (const holder of receiverValues(world, info).filter(isHolder)) {
        for (const one of [holder, ...(derived.get(holder) ?? [])]) this.#note(one, units, kept);
      }
    }
  }

  readUnit(unit: FileUnit): void {
    for (const call of callsIn(unit.facts)) {
      const callee = nodeAt(call, 'callee');
      if (callee === null) continue;
      const code = this.#codeBehind(callee);
      for (const [target, stored] of changedIn(this.#around, call, this.#changed)) {
        this.#fill(target, unit, stored, code);
      }
      this.#fillByName(unwrap(callee), unit, nodesAt(call, 'arguments'));
    }
    for (const { kind, node } of unit.facts) {
      if (kind !== 'call') continue;
      const target = changedByCall(this.#around, node);
      if (target !== null) this.#fill(target, unit, [], this.#codeBehind(node));
      this.#fillByName(unwrap(node), unit, []);
    }
  }

  readModel({ units, copies }: FileModel): void {
    for (const unit of units) if (unit.kind !== 'binding') this.readUnit(unit);
    for (const { by, target } of copies) if (by.kind === 'function') this.#fill(target, by, []);
  }
}

export function findFillers(
  { world, given }: Omit<Around, 'usingThis'>,
  takers: Takers,
  models: readonly FileModel[],
): Fillers {
  const around = { world, given, usingThis: functionsUsingThis(models) };
  const collector = new Collector(around, takers, models);
  for (const model of models) collector.readModel(model);
  return collector.fillers;
}
