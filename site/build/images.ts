/**
 * Takes the preview images and the icons from the built pages. Run it by hand after a change of the
 * scene or of the texts, with `npx vite build && node site/build/images.ts`, and commit the images.
 */
import { type Browser, chromium, type Page } from '@playwright/test';
import { preview } from 'vite';
import { SITE_BASE } from '../../src/product.ts';
import { SCENE } from '../copy.ts';
import { PREVIEW } from '../copy-pages.ts';

const PORT = 5214;
const START = `http://localhost:${PORT}${SITE_BASE}`;
const FOLDER = 'site/public';
/** The size that link previews are shown at. */
const SIZE = { width: 1200, height: 630 };

/** The first screen without what cannot be read or used in a picture. */
const FRAME = `
  .top nav, .skip, .tower, .releases, .check, .key, .answer, .ground, .story, .bottom {
    display: none !important;
  }
  html { overflow: hidden; }
  .top { padding: 34px 52px 0; }
  .top .name { min-height: 0; font-size: 36px; }
  .try {
    --scene-turf: 78px;
    height: 630px;
    min-height: 0 !important;
    grid-template-columns: 500px 1fr !important;
  }
  .try h1 {
    grid-area: 1 / 1 / 6 / 2 !important;
    align-self: start !important;
    padding: 116px 0 0 52px !important;
    font-size: 75px !important;
  }
  .try h1.short { font-size: 68px !important; font-weight: 820; font-stretch: 84%; line-height: 1; }
  .try .scene { grid-area: 1 / 2 / 6 / 3 !important; margin: 26px 24px 0 0 !important; }
`;

/** A wall with one gap, and the block that belongs there lies beside it. */
const WALL = `
  .scene .wall { position: absolute; inset: auto 20px 76px 0; grid-auto-rows: 92px; gap: 5px; }
  .scene .brick { background: var(--face); box-shadow: inset 0 -10px 0 var(--edge); }
  .brick { --face: var(--shale); --edge: var(--shale-edge); }
  .brick:is(:nth-child(1), :nth-child(3), :nth-child(5)) { --face: var(--lime); --edge: var(--lime-edge); }
  .brick:nth-child(n + 7) { --face: var(--deep); --edge: var(--deep-edge); }
  .scene .brick.last {
    --face: var(--rupture);
    --edge: var(--rupture-edge);
    font-size: 0;
    opacity: 1;
    translate: -640px 216px;
    rotate: -3deg;
  }
`;

async function open(browser: Browser, style = ''): Promise<Page> {
  const page = await browser.newPage({ viewport: SIZE, bypassCSP: true });
  await page.goto(START);
  await page.addStyleTag({ content: `${FRAME}${style}` });
  await page.evaluate(() => document.fonts.ready);
  // The scene measures its box again after the new styles, and then the blocks land.
  await page.waitForTimeout(1800);
  return page;
}

const say = (page: Page, text: string): Promise<void> =>
  page.locator('h1').evaluate((title, sentence) => {
    title.textContent = sentence;
    title.classList.add('short');
  }, text);

async function finish(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${FOLDER}/${name}.png` });
  await page.close();
}

/** In the middle of the fall. */
async function takeHome(browser: Browser): Promise<void> {
  const page = await open(browser);
  const pull = page.getByRole('button', { name: SCENE.pullOne, includeHidden: true });
  await pull.dispatchEvent('click');
  await page.waitForTimeout(640);
  await finish(page, 'preview-home');
}

async function takeReport(browser: Browser): Promise<void> {
  const page = await open(browser);
  await say(page, PREVIEW.report);
  await finish(page, 'preview-report');
}

async function takeEvidence(browser: Browser): Promise<void> {
  const page = await open(browser, WALL);
  await say(page, PREVIEW.evidence);
  await page.locator('#scene').evaluate((scene) => {
    const wall = document.querySelector('#wall');
    if (wall !== null) scene.replaceChildren(wall);
  });
  await finish(page, 'preview-evidence');
}

/** `share` is the part of the picture that the drawing fills. Other icons have no ground. */
async function takeIcon(
  browser: Browser,
  name: string,
  size: number,
  share: number,
  isFull: boolean,
) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, bypassCSP: true });
  await page.goto(START);
  await page.evaluate(
    ([address, part, ground]) => {
      const picture = document.createElement('img');
      picture.src = address;
      picture.style.cssText = `display:block;width:${part}vw;height:${part}vw;margin:${(100 - part) / 2}vw`;
      document.body.replaceChildren(picture);
      document.documentElement.style.cssText = `overflow:hidden;background:${ground}`;
      document.body.style.cssText = 'margin:0;background:none';
      return picture.decode();
    },
    [`${SITE_BASE}favicon.svg`, share, isFull ? 'var(--sky)' : 'none'] as const,
  );
  await page.screenshot({ path: `${FOLDER}/${name}.png`, omitBackground: !isFull });
  await page.close();
}

const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch();
await takeHome(browser);
await takeReport(browser);
await takeEvidence(browser);
await takeIcon(browser, 'icon-48', 48, 100, false);
await takeIcon(browser, 'icon-180', 180, 74, true);
await takeIcon(browser, 'icon-192', 192, 100, false);
await takeIcon(browser, 'icon-512', 512, 100, false);
await takeIcon(browser, 'icon-maskable', 512, 60, true);
await browser.close();
await server.close();
