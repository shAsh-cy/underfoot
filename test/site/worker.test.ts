import { afterEach, describe, expect, it, vi } from 'vitest';
import { pages } from '../../site/build/plugin.ts';
import type { Reply } from '../../site/worker/protocol.ts';
import { fileOf } from './fixtures.ts';
import { madeRegistry, PLAIN, PLAIN_USE } from './made-registry.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('../../site/worker/engine.ts?worker&url');
});

describe('worker', () => {
  it('answers questions by number, with the stages first and problems as data', async () => {
    const registry = madeRegistry([PLAIN]);
    const replies: Reply[] = [];
    const listeners: ((event: { readonly data: unknown }) => void)[] = [];
    vi.stubGlobal('self', {
      postMessage: (reply: Reply) => replies.push(reply),
      addEventListener: (_: string, listener: (typeof listeners)[number]) =>
        listeners.push(listener),
    });
    vi.stubGlobal('fetch', async (url: string) => {
      const { status, body } = registry(url);
      return new Response(new Uint8Array(body), { status });
    });
    vi.resetModules();
    await import('../../site/worker/engine.ts');
    const ask = (id: number, kind: string, input: unknown): void => {
      for (const listener of listeners) listener({ data: { id, kind, input } });
    };
    ask(1, 'check', { name: PLAIN.name, from: '1.0.0', to: '1.0.1', code: PLAIN_USE });
    ask(2, 'versions', 'nothing');
    await vi.waitFor(() => {
      expect(replies.filter(({ type }) => type !== 'step')).toHaveLength(2);
    });
    const first = replies.filter(({ id }) => id === 1).map(({ type }) => type);
    expect(first).toEqual(['step', 'step', 'step', 'step', 'done']);
    expect(replies.find(({ id }) => id === 2)).toEqual({
      id: 2,
      type: 'failed',
      problem: { code: 'unknown_package', subject: 'nothing' },
    });
  });

  it('starts only from the address of the build, also where addresses have to be trusted', async () => {
    const started: unknown[] = [];
    vi.stubGlobal(
      'Worker',
      class {
        readonly postMessage = (): void => undefined;
        constructor(url: unknown) {
          started.push(url);
        }
      },
    );
    let make: (url: string) => string = String;
    vi.stubGlobal('trustedTypes', {
      createPolicy: (_: string, rules: { createScriptURL: typeof make }) => {
        make = rules.createScriptURL;
        return { createScriptURL: (url: string) => `trusted ${make(url)}` };
      },
    });
    vi.resetModules();
    vi.doMock('../../site/worker/engine.ts?worker&url', () => ({ default: '/engine.js' }));
    const { startEngine } = await import('../../site/worker/start.ts');
    startEngine().start();
    expect(started).toEqual(['trusted /engine.js']);
    expect(() => make('https://elsewhere.test/engine.js')).toThrow('not the engine');
    vi.stubGlobal('trustedTypes', undefined);
    startEngine().start();
    expect(started[1]).toBe('/engine.js');
  });
});

describe('build', () => {
  const plugin = pages(fileOf);
  const { handler } = plugin.transformIndexHtml as {
    handler: (html: string, context: { path: string; server?: object }) => Promise<string>;
  };
  const frame = '<head><!--head--></head><body><!--body--></body>';

  it.each(['/index.html', '/report/index.html', '/evidence/index.html', '/404.html'])(
    'fills in %s',
    async (path) => {
      const html = await handler(frame, { path });
      expect(html).toContain('<title>');
      expect(html).toContain('<main');
      expect(html).toContain('Content-Security-Policy');
      expect(html).not.toContain('<!--');
      expect(await handler(frame, { path, server: {} })).not.toContain('Content-Security-Policy');
    },
  );

  it('puts both posters into the start page, and leaves other pages alone', async () => {
    const html = await handler(frame, { path: '/index.html' });
    expect(html.match(/<div class="for-(?:wide|narrow)"/g)).toHaveLength(2);
    expect(html).toContain('makeRe()');
    expect(html).not.toContain('the poster goes here');
    expect(await handler(frame, { path: '/scene/demo.html' })).toBe(frame);
  });

  it('writes the files for crawlers and home screens', () => {
    const files: string[] = [];
    const emitFile = ({ fileName }: { fileName: string }) => files.push(fileName);
    (plugin.generateBundle as unknown as (this: object) => void).call({ emitFile });
    expect(files).toEqual(['site.webmanifest', 'robots.txt', 'sitemap.xml']);
  });
});
