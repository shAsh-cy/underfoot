import { type AstNode, isNode, nameOf } from './ast.ts';
import { importedName } from './consumer-exports.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import { declarationAt, declarationEntry } from './declarations-entry.ts';
import type { ImportMode, PackageFiles } from './model.ts';
import { parseFile } from './parse.ts';

/** One declaration with the text of its file. A name can have several, for example overloads. */
export interface Part {
  readonly node: AstNode;
  readonly text: string;
  readonly file: string;
}

type Parts = readonly Part[];
const NONE: Parts = [];

export interface Declarations {
  /** Declarations of a path into a module. Empty when they cannot be found. */
  readonly find: (specifier: string, mode: ImportMode, members: readonly string[]) => Parts;
  /** Declarations of a property of an instance. */
  readonly onInstance: (parts: Parts, name: string) => Parts;
}

/** Nodes that stand for all exports of a file. */
export const NAMESPACES: ReadonlySet<string> = new Set([
  'ImportNamespaceSpecifier',
  'ExportAllDeclaration',
]);

const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** The declaration inside an export statement, or the statement itself. */
function unwrap(statement: AstNode): AstNode {
  const isExport = /^Export(?:Named|Default)Declaration$/.test(statement.type);
  return isExport && isNode(statement.declaration) ? statement.declaration : statement;
}

/** Nodes in a statement that declare a name. */
function declaring(statement: AstNode, name: string): readonly AstNode[] {
  const inner = unwrap(statement);
  if (inner.type === 'VariableDeclaration') {
    return nodesIn(inner.declarations).filter(
      (one) => one !== null && nameOf(one.id) === name,
    ) as AstNode[];
  }
  const isImport = inner.type.startsWith('Import') || inner.type === 'TSImportEqualsDeclaration';
  return !isImport && nameOf(inner.id) === name ? [inner] : [];
}

const bodyOf = (node: AstNode): readonly AstNode[] =>
  isNode(node.body) ? nodesIn(node.body.body).filter((one) => one !== null) : [];

class Reader {
  readonly #pack: PackageFiles;
  readonly #statements = new Map<string, readonly AstNode[]>();
  /** Files wrapped in `declare module`, where everything is exported. */
  readonly #ambient = new Set<string>();
  /** Lookups in progress, so that circular re-exports end. */
  readonly #open = new Set<string>();

  constructor(pack: PackageFiles) {
    this.#pack = pack;
  }

  statements(file: string): readonly AstNode[] {
    const known = this.#statements.get(file);
    if (known !== undefined) return known;
    const outcome = parseFile(file, this.#pack.files.get(file) ?? '');
    const top = outcome.status === 'parsed' ? nodesIn(outcome.program.body) : [];
    /** Older packages wrap everything in `declare module 'name' {}`. */
    const all = top.flatMap((one) => {
      if (one === null) return [];
      const own = one.type === 'TSModuleDeclaration' && nameOf(one.id) === this.#pack.name;
      if (!own || !isNode(one.id) || one.id.type !== 'Literal') return [one];
      this.#ambient.add(file);
      return bodyOf(one);
    });
    this.#statements.set(file, all);
    return all;
  }

  part(file: string, node: AstNode): Part {
    return { node, file, text: this.#pack.files.get(file) ?? '' };
  }

  target(file: string, source: unknown): string | null {
    if (!isNode(source) || typeof source.value !== 'string') return null;
    if (!source.value.startsWith('.')) return null;
    return declarationAt(this.#pack, folderOf(file), source.value);
  }

  /** Declarations of a name that is visible inside a file. */
  local(file: string, name: string): Parts {
    const own = this.statements(file).flatMap((one) => declaring(one, name));
    if (own.length > 0) return own.map((node) => this.part(file, node));
    for (const statement of this.statements(file)) {
      if (statement.type !== 'ImportDeclaration') continue;
      const match = nodesIn(statement.specifiers).find((one) => nameOf(one?.local) === name);
      const target = isNode(match) ? this.target(file, statement.source) : null;
      if (isNode(match) && target !== null) return this.#imported(target, match);
    }
    return NONE;
  }

  /** A namespace import is a part of its own. Its file is the module that it holds. */
  #imported(target: string, specifier: AstNode): Parts {
    const name = importedName(specifier);
    return name === '*' ? [this.part(target, specifier)] : this.exported(target, name);
  }

  exported(file: string, name: string): Parts {
    const key = JSON.stringify([file, name]);
    if (this.#open.has(key)) return NONE;
    this.#open.add(key);
    const parts = this.#lookUp(file, name);
    this.#open.delete(key);
    return parts;
  }

  #lookUp(file: string, name: string): Parts {
    const assigned = this.assigned(file);
    if (assigned !== null) {
      return name === 'default'
        ? assigned
        : assigned.flatMap((one) => this.member(one, name, true));
    }
    const direct = this.statements(file).flatMap((one) => this.#fromStatement(file, one, name));
    if (direct.length > 0) return direct;
    return this.#ambient.has(file) ? this.local(file, name) : this.#fromStars(file, name);
  }

  #fromStatement(file: string, statement: AstNode, name: string): Parts {
    switch (statement.type) {
      case 'ExportDefaultDeclaration':
        return name === 'default' ? this.#fromDefault(file, statement) : NONE;
      case 'ExportNamedDeclaration':
        return this.#fromNamed(file, statement, name);
      case 'ExportAllDeclaration': {
        const target = this.target(file, statement.source);
        const isNamed = target !== null && nameOf(statement.exported) === name;
        return isNamed ? [this.part(target, statement)] : NONE;
      }
      default:
        return NONE;
    }
  }

  #fromDefault(file: string, { declaration }: AstNode): Parts {
    if (!isNode(declaration)) return NONE;
    return declaration.type === 'Identifier'
      ? this.local(file, String(declaration.name))
      : [this.part(file, declaration)];
  }

  #fromNamed(file: string, statement: AstNode, name: string): Parts {
    if (isNode(statement.declaration)) {
      return declaring(statement, name).map((node) => this.part(file, node));
    }
    const match = nodesIn(statement.specifiers).find((one) => nameOf(one?.exported) === name);
    const local = nameOf(match?.local);
    if (local === null) return NONE;
    if (!isNode(statement.source)) return this.local(file, local);
    const target = this.target(file, statement.source);
    return target === null ? NONE : this.exported(target, local);
  }

  #fromStars(file: string, name: string): Parts {
    if (name === 'default') return NONE;
    for (const statement of this.statements(file)) {
      if (statement.type !== 'ExportAllDeclaration' || isNode(statement.exported)) continue;
      const target = this.target(file, statement.source);
      const parts = target === null ? NONE : this.exported(target, name);
      if (parts.length > 0) return parts;
    }
    return NONE;
  }

  /** What `export = name` assigns, or null when the file has no such line. */
  assigned(file: string): Parts | null {
    const line = this.statements(file).find((one) => one.type === 'TSExportAssignment');
    const name = nameOf(line?.expression);
    return line === undefined ? null : name === null ? NONE : this.local(file, name);
  }

  /** Members of a namespace, a class, an interface or an object type. */
  member(part: Part, name: string, isStatic: boolean): Parts {
    const { node, file } = part;
    if (NAMESPACES.has(node.type)) return this.exported(file, name);
    if (node.type === 'TSModuleDeclaration') {
      return bodyOf(node)
        .flatMap((one) => declaring(one, name))
        .map((one) => this.part(file, one));
    }
    if (node.type === 'VariableDeclarator') return this.#fromType(part, name);
    const holder = isNode(node.body) ? nodesIn(node.body.body) : nodesIn(node.members);
    return holder
      .filter((one) => one !== null)
      .filter((one) => staticKey(one, 'key') === name && one.accessibility !== 'private')
      .filter((one) => node.type !== 'ClassDeclaration' || (one.static === true) === isStatic)
      .map((one) => this.part(file, one));
  }

  /** One step from `const a: Type` to a member of the type, when the type is easy to find. */
  #fromType({ node, file }: Part, name: string): Parts {
    const outer = isNode(node.id) ? node.id.typeAnnotation : null;
    const type = isNode(outer) ? outer.typeAnnotation : null;
    if (!isNode(type)) return NONE;
    if (type.type === 'TSTypeLiteral') return this.member(this.part(file, type), name, false);
    const reference = type.type === 'TSTypeReference' ? nameOf(type.typeName) : null;
    if (reference === null) return NONE;
    return this.local(file, reference)
      .filter((one) => one.node.type === 'TSInterfaceDeclaration')
      .flatMap((one) => this.member(one, name, false));
  }
}

export function readDeclarations(pack: PackageFiles): Declarations {
  const reader = new Reader(pack);
  return {
    find: (specifier, mode, members) => {
      const file = declarationEntry(pack, specifier, mode);
      if (file === null) return NONE;
      const whole = mode === 'require' ? reader.assigned(file) : null;
      const [first, ...rest] = members;
      if (whole === null && first === undefined) return NONE;
      let parts = whole ?? reader.exported(file, first ?? '');
      for (const name of whole === null ? rest : members) {
        parts = parts.flatMap((one) => reader.member(one, name, true));
      }
      return parts;
    },
    onInstance: (parts, name) =>
      parts
        .filter((one) => one.node.type === 'ClassDeclaration')
        .flatMap((one) => reader.member(one, name, false)),
  };
}
