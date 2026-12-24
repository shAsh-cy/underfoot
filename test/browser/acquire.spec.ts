import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, type Page, test } from '@playwright/test';
import { build } from 'esbuild';
import type { Bytes } from '../../src/acquire/contract.ts';
import { REGISTRY_ORIGIN } from '../../src/product.ts';
import { file, pax, type RawItem, rawBlocks, rawTar } from '../acquire/raw-tar.ts';
import {
  RECORDED,
  recordedAnswer,
  recordedBump,
  recordedFetch,
  tarballBytes,
} from '../acquire/recorded.ts';
import { probeArchives, probePair } from './acquire-probe.ts';

const PORT = 5220;

/** The names under which the bundle offers its functions to the page. */
declare const probe: { probeArchives: typeof probeArchives; probePair: typeof probePair };

/** Bundles for a browser. An import of anything from Node makes this fail. */
async function bundle(): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [path.join(import.meta.dirname, 'acquire-probe.ts')],
    bundle: true,
    format: 'iife',
    globalName: 'probe',
    platform: 'browser',
    write: false,
  });
  return outputFiles[0]?.text ?? '';
}

let server: Server;

test.beforeAll(async () => {
  const script = await bundle();
  server = createServer(({ url }, response) => {
    const isScript = url === '/probe.js';
    response.setHeader('content-type', isScript ? 'text/javascript' : 'text/html');
    response.end(isScript ? script : '<!doctype html><script src="/probe.js"></script>');
  });
  await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));
});

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

/** Opens the page and answers for the registry. Returns the addresses that were asked for. */
async function open(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route(`${REGISTRY_ORIGIN}/**`, async (route) => {
    const url = route.request().url();
    asked.push(url);
    const body = recordedAnswer(url);
    await route.fulfill({
      status: body === null ? 404 : 200,
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(body ?? []),
    });
  });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  return asked;
}

test('Chromium and Node load the same files of a real upgrade', async ({ page }) => {
  const asked = await open(page);
  const { signal: _, ...request } = { signal: undefined, ...recordedBump() };
  const inBrowser = await page.evaluate(
    (wanted) => probe.probePair((url, init) => fetch(url, init), wanted),
    request,
  );
  expect(inBrowser).toEqual(await probePair(recordedFetch, request));
  expect(inBrowser).toMatchObject({ packages: { length: 4 } });
  expect(asked.filter((url) => url.endsWith('.tgz'))).toHaveLength(4);
});

const zip = (...parts: readonly Uint8Array[]): Bytes =>
  new Uint8Array(gzipSync(Buffer.concat(parts)));
const join = (...parts: readonly Uint8Array[]): Bytes => new Uint8Array(Buffer.concat(parts));
const good = zip(rawTar([file('a.js'), file('lib/\u00e9.js', '\uFEFFtext \u{1f600}')]));
const items = (...all: readonly RawItem[]): Bytes => zip(rawTar(all));

/** Archives about which runtimes or installers disagree, and each kind of refusal. */
const ARCHIVES: Readonly<Record<string, Bytes>> = {
  good,
  'two members': join(good, good),
  'an empty member behind it': join(good, zip(new Uint8Array(0))),
  'a NUL behind it': join(good, new Uint8Array(1)),
  'junk inside the frame': join(good.slice(0, -8), good.slice(-9)),
  'cut off': good.slice(0, -20),
  'no trailer': good.slice(0, -8),
  empty: new Uint8Array(0),
  'only folders': items({ name: 'package/', type: '5' }),
  'a bomb': zip(new Uint8Array(30 * 1024 * 1024)),
  'a parent folder': items(file('../../a.js')),
  'a link': items({ ...file('a.js', ''), type: '2', link: '/etc/passwd' }),
  duplicates: items(file('a.js'), file('./a.js')),
  'names in two Unicode forms': items(file('\u00e9.js'), file('e\u0301.js')),
  'names that differ in case': items(file('\u0130.js'), file('i\u0307.js')),
  'bytes that are no UTF-8': items({ name: new Uint8Array([112, 47, 0xff, 0xfe, 46, 106, 115]) }),
  'a long name': items(pax(['path', `package/${'a/'.repeat(200)}b.js`]), file('a.js')),
  'two sizes': items(pax(['size', '9']), file('a.js')),
  'data after the end': zip(rawTar([file('a.js')]), rawBlocks([file('b.js')])),
  'object members': items(file('__proto__.js'), file('constructor.js')),
  ...Object.fromEntries(
    RECORDED.map(([name, version]) => [`${name} ${version}`, tarballBytes(name, version)]),
  ),
};

/** All others are refused, in both. */
const ACCEPTED = [
  'good',
  'bytes that are no UTF-8',
  'a long name',
  'object members',
  ...RECORDED.map(([name, version]) => `${name} ${version}`),
];

test('Chromium and Node agree about hostile and real archives', async ({ page }) => {
  await open(page);
  const texts = Object.values(ARCHIVES).map((bytes) => Buffer.from(bytes).toString('base64'));
  const inBrowser = await page.evaluate((all) => {
    const decode = (text: string): Bytes =>
      Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
    return probe.probeArchives(all.map(decode));
  }, texts);
  const inNode = await probeArchives(Object.values(ARCHIVES));
  for (const [index, name] of Object.keys(ARCHIVES).entries()) {
    expect(inBrowser[index], name).toEqual(inNode[index]);
  }
  const names = Object.keys(ARCHIVES);
  expect(names.filter((_, index) => typeof inNode[index] !== 'string')).toEqual(ACCEPTED);
  const reasons = inNode.filter((one) => typeof one === 'string');
  expect(reasons.filter((one) => !/^(?:archive|over_limit): /.test(String(one)))).toEqual([]);
});
