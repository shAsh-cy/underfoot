/** Browser tests: the built site on three screens, and whatever else has to run in a browser. */
import { defineConfig } from '@playwright/test';
import { SITE_BASE } from './src/product.ts';

const PORT = 5210;
const STATES = /site-(?:home|report)\.spec\.ts$/;
const EVERYTHING = /site-.*\.spec\.ts$/;

/** The other two engines take minutes, so they run only when somebody asks for them. */
const IS_EVERY_BROWSER = process.env.UNDERFOOT_BROWSERS === 'all';
/** For a machine where WebKit needs a script of its own to find its libraries. */
const { UNDERFOOT_WEBKIT: webkitPath } = process.env;

const screen = (name: string, width: number, height: number, isPhone: boolean, tests: RegExp) => ({
  name,
  testMatch: tests,
  use: {
    viewport: { width, height },
    isMobile: isPhone,
    hasTouch: isPhone,
    // Blocks come to rest at once. The tests about movement ask for it with `withMotion`.
    contextOptions: { reducedMotion: 'reduce' as const },
  },
});

/**
 * Two tests need Chromium. Only there can a test allow the clipboard, and WebKit counts a font twice
 * that is asked for early.
 */
const NEEDS_CHROMIUM = /copies the workflow file|loads both fonts at once/;

/** Firefox has no phone mode. There the phone is a narrow screen with touch. */
const others = (['webkit', 'firefox'] as const).flatMap((browserName) => {
  const isWebkit = browserName === 'webkit';
  const launchOptions = isWebkit && webkitPath ? { executablePath: webkitPath } : {};
  const laptop = screen(`${browserName}-laptop`, 1366, 768, false, EVERYTHING);
  const phone = screen(`${browserName}-phone`, 390, 844, true, EVERYTHING);
  return [
    {
      ...laptop,
      grepInvert: NEEDS_CHROMIUM,
      use: { ...laptop.use, browserName, launchOptions },
    },
    {
      ...phone,
      grepInvert: NEEDS_CHROMIUM,
      use: { ...phone.use, browserName, launchOptions, isMobile: isWebkit },
    },
  ];
});

export default defineConfig({
  testDir: 'test/browser',
  outputDir: 'node_modules/.playwright',
  fullyParallel: true,
  workers: 2,
  timeout: 20_000,
  expect: { timeout: 6_000 },
  reporter: [['line']],
  use: { browserName: 'chromium', baseURL: `http://localhost:${PORT}${SITE_BASE}` },
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}${SITE_BASE}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    screen('laptop', 1366, 768, false, EVERYTHING),
    screen('desktop', 1920, 1080, false, STATES),
    screen('phone', 390, 844, true, EVERYTHING),
    // These start their own servers and choose their own screens.
    { name: 'scene', testMatch: /scene-.*\.spec\.ts$/ },
    // One server for all tests of a file, so they stay in one worker.
    {
      name: 'others',
      testMatch: /\.spec\.ts$/,
      testIgnore: /(?:site|scene)-.*\.spec\.ts$/,
      fullyParallel: false,
    },
    ...(IS_EVERY_BROWSER ? others : []),
  ],
});
