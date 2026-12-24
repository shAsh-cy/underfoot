import { byCodeUnit } from '../acquire/order.ts';
import {
  foreignReason,
  type Lock,
  type LockEdge,
  type LockedPackage,
  LockRefusal,
  WHY,
} from './lock-model.ts';
import { parseYaml } from './yaml.ts';
import type { YamlMap, YamlValue } from './yaml-flow.ts';
import { YamlRefusal } from './yaml-flow.ts';

const NOTHING: YamlMap = new Map();
const VERSION = /^[ \t{]*["']?lockfileVersion["']?:[ \t]*["']?(\d+)/m;
const SUPPORTED = '9';

const mapOf = (value: YamlValue | undefined): YamlMap => (value instanceof Map ? value : NOTHING);

const textOf = (value: YamlValue | undefined): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

/** A key such as `react-dom@19.1.1(react@19.1.1)` without the peers that were chosen for it. */
function withoutPeers(key: string): string {
  const at = key.indexOf('(');
  return at === -1 ? key : key.slice(0, at);
}

/**
 * The key of the package behind a reference: a version belongs to the name that asked for it, and
 * a reference with a name of its own is an alias. This is the rule of pnpm itself.
 */
function keyOf(name: string, reference: string): string {
  const at = reference.indexOf('@');
  const isBefore = (mark: string): boolean => {
    const index = reference.indexOf(mark);
    return index === -1 || at < index;
  };
  const hasName = at === 0 || (at > 0 && isBefore(':') && isBefore('('));
  return hasName ? reference : `${name}@${reference}`;
}

/** Splits `@scope/name@1.0.0` at the first `@` that does not start a scope. */
function splitKey(key: string): readonly [name: string, version: string] {
  const at = key.indexOf('@', 1);
  return at === -1 ? [key, ''] : [key.slice(0, at), key.slice(at + 1)];
}

class PnpmLock {
  readonly #packages: YamlMap;
  readonly #snapshots: YamlMap;
  readonly #known = new Map<string, LockedPackage>();

  constructor(lock: YamlMap) {
    this.#packages = mapOf(lock.get('packages'));
    this.#snapshots = mapOf(lock.get('snapshots'));
  }

  #target(name: string, reference: string): LockedPackage | null {
    if (reference.startsWith('link:')) {
      const edges = (): readonly LockEdge[] => [];
      return { name, version: null, integrity: null, foreign: WHY.repository, source: '', edges };
    }
    const key = keyOf(name, reference);
    return this.#snapshots.has(key) ? this.#package(key) : null;
  }

  #edges(snapshot: YamlMap, peers: YamlMap): readonly LockEdge[] {
    const plain = mapOf(snapshot.get('dependencies'));
    const optional = mapOf(snapshot.get('optionalDependencies'));
    return [...new Map([...plain, ...optional])]
      .filter(([name]) => !peers.has(name))
      .sort(([a], [b]) => byCodeUnit(a, b))
      .map(([name, reference]) => ({
        name,
        target: this.#target(name, textOf(reference) ?? ''),
        optional: optional.has(name),
      }));
  }

  #read(key: string): LockedPackage {
    const plain = withoutPeers(key);
    const [name, reference] = splitKey(plain);
    const fields = mapOf(this.#packages.get(plain));
    const resolution = mapOf(fields.get('resolution'));
    const address =
      textOf(resolution.get('tarball')) ?? (/[:/]/.test(reference) ? reference : null);
    const version = textOf(fields.get('version')) ?? (address === reference ? null : reference);
    return {
      name,
      version,
      integrity: textOf(resolution.get('integrity')),
      foreign: resolution.has('repo') ? WHY.git : foreignReason(name, version, address),
      source: address ?? '',
      edges: () =>
        this.#edges(mapOf(this.#snapshots.get(key)), mapOf(fields.get('peerDependencies'))),
    };
  }

  #package(key: string): LockedPackage {
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const made = this.#read(key);
    this.#known.set(key, made);
    return made;
  }

  /** What the manifest of one folder with user code asks for. pnpm hides everything else. */
  direct(importer: YamlMap): readonly LockEdge[] {
    const fields = ['dependencies', 'devDependencies', 'optionalDependencies'];
    return fields
      .flatMap((field) => [...mapOf(importer.get(field))])
      .sort(([a], [b]) => byCodeUnit(a, b))
      .map(([name, value]) => {
        const reference = textOf(mapOf(value).get('version')) ?? '';
        return { name, target: this.#target(name, reference), optional: false };
      });
  }
}

function parse(text: string): YamlMap {
  try {
    return parseYaml(text);
  } catch (error) {
    if (error instanceof YamlRefusal) throw new LockRefusal(WHY.unreadable);
    throw error;
  }
}

/**
 * The document about the project. A file that starts with a `---` line holds another one first,
 * about the packages that pnpm itself needs.
 */
function mainDocument(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  if (!lines.startsWith('---\n')) return lines;
  const second = lines.indexOf('\n---\n', 4);
  return second === -1 ? '' : lines.slice(second + 5);
}

/** Reads `pnpm-lock.yaml`, version 9, which pnpm 9 to 12 write. */
export function readPnpmLock(text: string): Lock {
  const main = mainDocument(text);
  if (VERSION.exec(main)?.[1] !== SUPPORTED) throw new LockRefusal(WHY.unsupported);
  const lock = parse(main);
  const reader = new PnpmLock(lock);
  return new Map(
    [...mapOf(lock.get('importers'))].map(([folder, importer]) => [
      folder,
      reader.direct(mapOf(importer)),
    ]),
  );
}
