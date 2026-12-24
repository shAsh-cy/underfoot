/** A package and a repository in which every file leaves a mark on the disk when it runs. */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Bytes, FetchLike } from '../../src/acquire/contract.ts';
import { REGISTRY_ORIGIN } from '../../src/product.ts';
import { sha512 } from '../acquire/fake-registry.ts';
import type { Files } from '../cli/repository.ts';
import { npmLock } from '../node/locks.ts';
import { tarball } from '../tarball.ts';

const NAME = 'marked-package';
const VERSIONS = ['1.0.0', '1.0.1'] as const;
const addressOf = (version: string): string =>
  `${REGISTRY_ORIGIN}/${NAME}/-/${NAME}-${version}.tgz`;

export class Marked {
  readonly #folder = mkdtempSync(path.join(tmpdir(), 'marked-'));
  readonly #marker = path.join(this.#folder, 'it-ran');
  readonly #line = `require('node:fs').writeFileSync(${JSON.stringify(this.#marker)}, 'x');`;
  readonly #archives = new Map(VERSIONS.map((one) => [addressOf(one), this.#archive(one)]));

  get hasRun(): boolean {
    return existsSync(this.#marker);
  }

  #code(version: string): string {
    const run = `exports.run = () => { ${this.#line} return '${version}'; };`;
    return `${this.#line}\n(() => { ${this.#line} })();\n${run}\n`;
  }

  #archive(version: string): Bytes {
    const command = `node -e "${this.#line.replaceAll('"', "'")}"`;
    const scripts = { preinstall: command, install: command, postinstall: command };
    const manifest = { name: NAME, version, main: 'index.js', scripts };
    return tarball([
      { path: 'package/package.json', text: JSON.stringify(manifest) },
      { path: 'package/index.js', text: this.#code(version) },
    ]);
  }

  readonly fetch: FetchLike = async (url) => {
    const body = this.#archives.get(url);
    if (body !== undefined) return new Response(body);
    if (url !== `${REGISTRY_ORIGIN}/${NAME}`) return new Response('', { status: 404 });
    const versions = VERSIONS.map((one) => [one, { dist: { tarball: addressOf(one) } }]);
    return Response.json({ versions: Object.fromEntries(versions) });
  };

  #lockfile(version: (typeof VERSIONS)[number]): string {
    const resolved = addressOf(version);
    const integrity = sha512(this.#archives.get(resolved) ?? new Uint8Array());
    return npmLock({
      '': { dependencies: { [NAME]: version } },
      [`node_modules/${NAME}`]: { version, resolved, integrity, hasInstallScript: true },
    });
  }

  /** The files of the user are read too, and configuration files are programs. */
  repository(): readonly [Files, Files] {
    const app = `${this.#line}\nconst marked = require('${NAME}');\nmarked.run();\n`;
    const before = {
      'app.js': app,
      'vite.config.js': this.#line,
      '.npmrc': 'ignore-scripts=false\n',
      'package.json': JSON.stringify({ name: 'app', scripts: { prepare: 'node app.js' } }),
      'package-lock.json': this.#lockfile('1.0.0'),
    };
    return [before, { 'package-lock.json': this.#lockfile('1.0.1') }];
  }

  /** Runs the file of the package, to show that it does leave the mark. */
  runForReal(): void {
    const file = path.join(this.#folder, 'index.js');
    writeFileSync(file, this.#code('1.0.1'));
    spawnSync(process.execPath, [file], { stdio: 'ignore' });
  }

  remove(): void {
    rmSync(this.#folder, { recursive: true, force: true });
  }
}
