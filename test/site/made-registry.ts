/** A registry with packages made in the test, for the service and for the browser. */
import { createHash } from 'node:crypto';
import { REGISTRY_ORIGIN } from '../../src/product.ts';
import { tarball } from '../tarball.ts';

type Files = Readonly<Record<string, string>>;

export interface MadePackage {
  readonly name: string;
  /** Files of each version, without `package.json`. Oldest first. */
  readonly versions: Readonly<Record<string, Files>>;
}

export interface MadeAnswer {
  readonly status: number;
  readonly contentType: string;
  readonly body: Buffer;
}

function archiveOf(name: string, version: string, files: Files): Buffer {
  const manifest = JSON.stringify({ name, version, main: 'index.js' });
  const items = Object.entries({ 'package.json': manifest, ...files });
  return Buffer.from(tarball(items.map(([path, text]) => ({ path: `package/${path}`, text }))));
}

/** Answers by address, as the registry does. Everything unknown is a 404. */
export function madeRegistry(packages: readonly MadePackage[]): (url: string) => MadeAnswer {
  const answers = new Map<string, MadeAnswer>();
  for (const { name, versions } of packages) {
    const entries = Object.entries(versions).map(([version, files]) => {
      const body = archiveOf(name, version, files);
      const address = `${REGISTRY_ORIGIN}/${name}/-/${name}-${version}.tgz`;
      const integrity = `sha512-${createHash('sha512').update(body).digest('base64')}`;
      answers.set(address, { status: 200, contentType: 'application/octet-stream', body });
      return [version, { name, version, dist: { tarball: address, integrity } }] as const;
    });
    const latest = entries.at(-1)?.[0];
    const index = { name, 'dist-tags': { latest }, versions: Object.fromEntries(entries) };
    const body = Buffer.from(JSON.stringify(index));
    answers.set(`${REGISTRY_ORIGIN}/${name}`, {
      status: 200,
      contentType: 'application/json',
      body,
    });
  }
  const missing = { status: 404, contentType: 'application/json', body: Buffer.from('{}') };
  return (url) => answers.get(url) ?? missing;
}

const plain = (added: number): Files => ({
  'index.js': [
    'function inner(value) {',
    `  return value + ${added};`,
    '}',
    'module.exports = function plainly(value) {',
    '  return inner(value);',
    '};',
  ].join('\n'),
});

/** Two releases of one small package. Only the body of `inner` is different. */
export const PLAIN: MadePackage = {
  name: 'plainly',
  versions: { '1.0.0': plain(1), '1.0.1': plain(2) },
};
/** Nothing in it is called like the package, and no file of the reader uses it. */
export const UNUSED: MadePackage = {
  name: 'unused',
  versions: {
    '1.0.0': { 'index.js': 'exports.one = function one() { return 1; };\n' },
    '1.0.1': { 'index.js': 'exports.one = function one() { return 2; };\n' },
  },
};
export const PLAIN_USE = "import plainly from 'plainly';\nplainly(1);\n";
