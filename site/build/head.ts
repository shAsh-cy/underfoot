/** Title, description, previews and the security policy of every page. */
import { EVIDENCE_URL, NAME, REGISTRY_ORIGIN, REPORT_URL, SITE_URL } from '../../src/product.ts';
import { META } from '../copy-pages.ts';
import type { PageName } from '../pages/frame.ts';
import { pathOf } from '../pages/frame.ts';
import { h, type Tag } from '../views/node.ts';
import { POLICY_NAME } from '../worker/policy.ts';

/** The sky and the turf of `tokens.css`, for places that cannot read a variable. */
export const THEME = { sky: '#b5e8f4', turf: '#9ecc5c' } as const;

const ADDRESS: Readonly<Record<PageName, string>> = {
  home: SITE_URL,
  report: REPORT_URL,
  evidence: EVIDENCE_URL,
  missing: `${SITE_URL}404.html`,
};
const PREVIEWS: Readonly<Record<PageName, string>> = {
  home: 'preview-home.png',
  report: 'preview-report.png',
  evidence: 'preview-evidence.png',
  missing: 'preview-report.png',
};

/** Nothing is allowed that a page does not need. There is no inline script and no inline style. */
export const SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  `connect-src 'self' ${REGISTRY_ORIGIN}`,
  "base-uri 'none'",
  "form-action 'none'",
  "require-trusted-types-for 'script'",
  `trusted-types ${POLICY_NAME}`,
].join('; ');

const meta = (name: string, content: string): Tag => h('meta', { name, content });
const property = (name: string, content: string): Tag => h('meta', { property: name, content });
const file = (name: string): string => `${pathOf(SITE_URL)}${name}`;

function previews(page: PageName): readonly Tag[] {
  const { title, description, image } = META[page];
  const picture = `${SITE_URL}${PREVIEWS[page]}`;
  return [
    property('og:type', 'website'),
    property('og:site_name', NAME),
    property('og:title', title),
    property('og:description', description),
    property('og:url', ADDRESS[page]),
    property('og:image', picture),
    property('og:image:width', '1200'),
    property('og:image:height', '630'),
    property('og:image:alt', image),
    meta('twitter:card', 'summary_large_image'),
    meta('twitter:title', title),
    meta('twitter:description', description),
    meta('twitter:image', picture),
    meta('twitter:image:alt', image),
  ];
}

const font = (name: string): Tag =>
  h('link', {
    rel: 'preload',
    href: `/fonts/${name}.woff2`,
    as: 'font',
    type: 'font/woff2',
    crossorigin: 'anonymous',
  });

/** The development server needs inline styles and a socket, so the policy is for the build only. */
export function headOf(page: PageName, isBuild: boolean): readonly Tag[] {
  const policy = h('meta', { 'http-equiv': 'Content-Security-Policy', content: SECURITY_POLICY });
  const found =
    page === 'missing'
      ? meta('robots', 'noindex')
      : h('link', { rel: 'canonical', href: ADDRESS[page] });
  return [
    ...(isBuild ? [policy] : []),
    h('title', {}, META[page].title),
    meta('description', META[page].description),
    found,
    meta('theme-color', THEME.sky),
    meta('referrer', 'no-referrer'),
    font('anybody'),
    font('commit-mono'),
    h('link', { rel: 'icon', type: 'image/svg+xml', href: file('favicon.svg') }),
    h('link', { rel: 'icon', type: 'image/png', sizes: '48x48', href: file('icon-48.png') }),
    h('link', { rel: 'apple-touch-icon', href: file('icon-180.png') }),
    h('link', { rel: 'manifest', href: file('site.webmanifest') }),
    h('noscript', {}, h('link', { rel: 'stylesheet', href: file('no-script.css') })),
    ...previews(page),
  ];
}

export const manifest = (): string => {
  const icon = (size: number, purpose: string, name: string): object => ({
    src: file(name),
    sizes: `${size}x${size}`,
    type: 'image/png',
    purpose,
  });
  const fields = {
    name: NAME,
    short_name: NAME,
    description: META.home.description,
    start_url: pathOf(SITE_URL),
    scope: pathOf(SITE_URL),
    display: 'minimal-ui',
    background_color: THEME.sky,
    theme_color: THEME.sky,
    icons: [
      icon(192, 'any', 'icon-192.png'),
      icon(512, 'any', 'icon-512.png'),
      icon(512, 'maskable', 'icon-maskable.png'),
    ],
  };
  return `${JSON.stringify(fields, null, 2)}\n`;
};

export const robots = (): string => `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}sitemap.xml\n`;

export const sitemap = (): string => {
  const pages = [SITE_URL, REPORT_URL, EVIDENCE_URL].map((url) => `  <url><loc>${url}</loc></url>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages,
    '</urlset>',
    '',
  ].join('\n');
};
