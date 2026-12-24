import { readdirSync, readFileSync } from 'node:fs';
import type { Manifest, PackageFiles } from '../../src/core/model.ts';
import { pack } from '../fixtures-pack.ts';

const ROOT = new URL('../fixtures/packages/', import.meta.url);

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** The recorded files of a published version: those that the tests load, and the licence. */
export function recorded(name: string, version: string): PackageFiles {
  const root = new URL(`${name}-${version}/`, ROOT);
  const paths = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile() && one.name !== 'LICENSE')
    .map((one) => `${one.parentPath}/${one.name}`.slice(root.pathname.length).replace(/^\//, ''));
  const files = Object.fromEntries(
    paths.map((path) => [path, readFileSync(new URL(path, root), 'utf8')]),
  );
  const raw: Record<string, unknown> = JSON.parse(files['package.json'] ?? '{}');
  const manifest: Partial<Manifest> = {
    name,
    version,
    main: textOrNull(raw.main),
    module: textOrNull(raw.module),
    type: raw.type === 'module' ? 'module' : 'commonjs',
    exports: raw.exports ?? null,
    types: textOrNull(raw.types),
    dependencies: Object(raw.dependencies ?? {}),
  };
  return pack(files, manifest);
}

/** Every recorded version, as `[name, version]`. */
export const RECORDED: readonly (readonly [string, string])[] = readdirSync(ROOT)
  .sort()
  .map((folder) => {
    const at = folder.lastIndexOf('-');
    return [folder.slice(0, at), folder.slice(at + 1)] as const;
  });
