/** Writes the content of the pages while Vite builds them. */
import type { Plugin } from 'vite';
import { EXAMPLES } from '../data/examples.ts';
import { type Pin, pinFor } from '../data/workflow.ts';
import { NARROW, WIDE } from '../layouts.ts';
import { evidencePage } from '../pages/evidence.ts';
import type { PageName } from '../pages/frame.ts';
import { homePage } from '../pages/home.ts';
import { missingPage } from '../pages/missing.ts';
import { reportPage } from '../pages/report.ts';
import { posterHtml } from '../scene/poster.ts';
import { buildStructure } from '../scene/structure.ts';
import { onlyCalls } from '../views/facts.ts';
import type { View } from '../views/node.ts';
import { homeFrom, measuredFrom, type Read } from './collect.ts';
import { headOf, manifest, robots, sitemap } from './head.ts';
import { toHtml } from './html.ts';

const POSTER_MARK = 'the poster goes here';

const PAGES: ReadonlyMap<string, PageName> = new Map([
  ['/index.html', 'home'],
  ['/report/index.html', 'report'],
  ['/evidence/index.html', 'evidence'],
  ['/404.html', 'missing'],
]);

/** Both layouts of the first example. The style sheet shows the one that the scene will draw. */
function posters(): string {
  const result = onlyCalls(EXAMPLES[0].result);
  const [wide, narrow] = [WIDE, NARROW].map((layout) => posterHtml(buildStructure(result, layout)));
  return `<div class="for-wide">${wide}</div><div class="for-narrow">${narrow}</div>`;
}

async function bodyOf(page: PageName, read: Read, pin: Pin): Promise<string> {
  const write = (views: readonly View[]): string => views.map(toHtml).join('\n');
  switch (page) {
    case 'home': {
      const html = write(homePage(await homeFrom(read, POSTER_MARK, pin)));
      return html.replace(POSTER_MARK, posters);
    }
    case 'report':
      return write(reportPage());
    case 'evidence':
      return write(evidencePage(measuredFrom(read)));
    case 'missing':
      return write(missingPage());
  }
}

/**
 * `read` is passed in, because files of the site do not use Node. `commit` is what the workflow
 * file on the home page pins, when the builder knows it.
 */
export function pages(read: Read, commit?: string): Plugin {
  return {
    name: 'pages',
    transformIndexHtml: {
      order: 'pre',
      handler: async (html, { path, server }) => {
        const page = PAGES.get(path);
        if (page === undefined) return html;
        const head = headOf(page, server === undefined)
          .map(toHtml)
          .join('\n    ');
        const body = await bodyOf(page, read, pinFor(commit));
        return html.replace('<!--head-->', () => head).replace('<!--body-->', () => body);
      },
    },
    generateBundle() {
      const files = [
        ['site.webmanifest', manifest()],
        ['robots.txt', robots()],
        ['sitemap.xml', sitemap()],
      ] as const;
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
