import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { KnownFailure } from '../../bench/contract.ts';
import { homeFrom, measuredFrom, type Read } from '../../site/build/collect.ts';
import { headOf, manifest, robots, SECURITY_POLICY, sitemap } from '../../site/build/head.ts';
import { toHtml } from '../../site/build/html.ts';
import { inline, markdownViews } from '../../site/build/markdown.ts';
import { COMMON } from '../../site/copy.ts';
import { EVIDENCE, INSTALL, TRUST } from '../../site/copy-pages.ts';
import { EXAMPLES } from '../../site/data/examples.ts';
import { pinFor, workflowText } from '../../site/data/workflow.ts';
import { evidencePage } from '../../site/pages/evidence.ts';
import type { PageName } from '../../site/pages/frame.ts';
import { homePage } from '../../site/pages/home.ts';
import { missingPage } from '../../site/pages/missing.ts';
import { reportPage } from '../../site/pages/report.ts';
import { fullPlace } from '../../site/views/calls.ts';
import { callsOf } from '../../site/views/facts.ts';
import { h, type View } from '../../site/views/node.ts';
import { NPX_COMMAND, REPORT_URL, SITE_URL } from '../../src/product.ts';
import { fileOf as read } from './fixtures.ts';

/** The repository, with the sample results in place of the real ones or of none. */
const withSamples: Read = (path) => read(path.replace('bench/results/', 'test/fixtures/bench/'));
const withoutResults: Read = (path) => (path.startsWith('bench/results/') ? null : read(path));

const write = (views: readonly View[]): string => views.map(toHtml).join('\n');
const same = (address: string): string => address;

describe('HTML', () => {
  it('cannot be left by text or by an attribute', () => {
    const view = h('p', { title: '"><script>' }, '</p><img src=x onerror=1> & more');
    expect(toHtml(view)).toBe(
      '<p title="&quot;&gt;&lt;script&gt;">&lt;/p&gt;&lt;img src=x onerror=1&gt; &amp; more</p>',
    );
    expect(toHtml(h('input', { required: true }))).toBe('<input required />');
  });
});

describe('Markdown of the comment', () => {
  it('reads links, code, strong text and escaped signs', () => {
    expect(write(inline('**`a` b** [c `d`](https://x.test/) \\*e\\* ``f`g``', same))).toBe(
      '<strong><code>a</code> b</strong>\n \n<a href="https://x.test/">c <code>d</code></a>\n \n*\ne\n*\n \n<code>f`g</code>',
    );
  });

  it('reads the blocks', () => {
    const source = '<!-- mark -->\nOne\ntwo\n\n- a\n- b\n\n| x | y |\n| - | - |\n| 1 | a\\|b |\n';
    const html = write(markdownViews(source, same));
    expect(html).toContain('<p>One two</p>');
    expect(html).toContain('<ul><li>a</li><li>b</li></ul>');
    expect(html).toContain('<thead><tr><th>x</th><th>y</th></tr></thead>');
    expect(html).toContain('<td>a|b</td>');
    expect(html).not.toContain('mark');
  });
});

describe('head', () => {
  const pages: readonly PageName[] = ['home', 'report', 'evidence', 'missing'];

  it('allows no inline code, no evaluation and one foreign address', () => {
    expect(SECURITY_POLICY).not.toMatch(/unsafe|\*|data:|blob:/);
    expect(SECURITY_POLICY.match(/https?:\/\/\S+/g)).toEqual(['https://registry.npmjs.org;']);
    expect(SECURITY_POLICY).toContain("default-src 'none'");
    expect(SECURITY_POLICY).toContain("require-trusted-types-for 'script'");
  });

  it.each(pages)('gives %s a policy, a preview and both fonts first', (page) => {
    const html = write(headOf(page, true));
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<link'));
    expect(html.match(/rel="preload"[^>]*as="font"[^>]*crossorigin/g)).toHaveLength(2);
    expect(html).toMatch(/property="og:image" content="https:\/\/[^"]+\.png"/);
    expect(html).not.toContain('<script');
    expect(html.includes('noindex')).toBe(page === 'missing');
  });

  it('leaves the policy to the build, because the development server needs inline styles', () => {
    expect(write(headOf('home', false))).not.toContain('Content-Security-Policy');
  });

  it('names only files that exist', () => {
    const files = readdirSync('site/public');
    const text = [...pages.map((page) => write(headOf(page, true))), manifest()].join('\n');
    const base = new URL(SITE_URL).pathname;
    const named = [...text.matchAll(/"([^"]+\.(?:png|svg|css))"/g)].map(([, path = '']) =>
      path.replace(SITE_URL, '').replace(base, ''),
    );
    expect(named.length).toBeGreaterThan(8);
    expect([...new Set(named)].filter((name) => !files.includes(name))).toEqual([]);
  });

  it('writes the files for crawlers and for a home screen', () => {
    expect(robots()).toContain(`${SITE_URL}sitemap.xml`);
    expect(sitemap()).toContain(`<loc>${REPORT_URL}</loc>`);
    expect(JSON.parse(manifest())).toMatchObject({ start_url: new URL(SITE_URL).pathname });
  });
});

describe('start page', () => {
  it('says that nothing was measured as long as there are no results', async () => {
    const html = write(homePage(await homeFrom(withoutResults, 'poster')));
    expect(html.split(COMMON.notMeasured)).toHaveLength(5);
    expect(html).not.toContain(TRUST.allRight);
  });

  it('shows the comment that the Action would write about the first example', async () => {
    const html = write(homePage(await homeFrom(read, 'poster')));
    for (const site of EXAMPLES[0].result.callSites.filter(({ changed }) => changed !== null)) {
      expect(html).toContain(`<td><code>${fullPlace(site)}</code></td>`);
    }
    expect(html).toMatch(/<a href="[^"]*\/report\/#[\w-]{20,}">/);
  });

  it('takes every number from the results and links to the misses', async () => {
    const html = write(homePage(await homeFrom(withSamples, 'poster')));
    expect(html).not.toContain(COMMON.notMeasured);
    expect(html).toContain('The answer was right for 1,998 of them.');
    expect(html).toMatch(/<a href="evidence\/#planted">/);
    expect(html).toContain('2\u00a0wrong answers are listed');
  });

  it('works without a script: text, poster, the result in words and the command', async () => {
    const html = write(homePage(await homeFrom(read, 'poster')));
    for (const text of ['poster', ...callsOf(EXAMPLES[0].result).map(fullPlace), NPX_COMMAND]) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(/<script|style="|\son[a-z]+=/);
  });

  it('shows both recorded outputs of the same call', async () => {
    const { answer } = await homeFrom(read, 'poster');
    expect(answer.before).not.toBe(answer.after);
    expect(answer.call).toContain('picomatch');
    expect(answer.removed.some((line) => line.changed)).toBe(true);
    expect(answer.added.some((line) => line.changed)).toBe(true);
  });

  it('stops the build when the recorded case is gone', async () => {
    const without =
      (missing: string): Read =>
      (path) =>
        path.includes(missing) ? null : read(path);
    await expect(homeFrom(without('cases.json'), '')).rejects.toThrow('no case');
    await expect(homeFrom(without('/scripts/'), '')).rejects.toThrow('no call');
  });
});

describe('workflow', () => {
  it('starts for the same files as in the README, which the text beside it names', () => {
    const paths = /paths: \[.*\]/.exec(read('README.md') ?? '')?.[0];
    expect(paths).toBeDefined();
    expect(workflowText(pinFor(undefined))).toContain(paths);
    expect(INSTALL.lead).toMatch(/lockfile or a package\.json/);
  });

  it('is the file that the README shows, without the hashes', () => {
    const shown = /```yaml\n([\s\S]*?)```/.exec(read('README.md') ?? '')?.[1];
    const hidden = workflowText(pinFor(undefined)).replace(
      /@[\da-f]{40} #.*/g,
      '@<full commit hash>',
    );
    expect(shown).toBe(hidden);
  });

  const commit = '0123456789abcdef'.repeat(3).slice(0, 40);
  const lines = workflowText(pinFor(commit)).split('\n');

  it('pins every action to a full hash and asks for few rights', () => {
    const uses = lines.filter((line) => line.includes('uses:'));
    expect(uses).toHaveLength(2);
    for (const line of uses) expect(line).toMatch(/@[\da-f]{40} # (?:v\d|main$)/);
    expect(uses[1]).toContain(`@${commit} `);
    expect(lines).toContain('permissions: {}');
    expect(lines).toContain('          persist-credentials: false');
  });

  it('takes only a full hash, and says when there is none', () => {
    const none = { commit: '0'.repeat(40), isReal: false };
    for (const one of [undefined, '', 'main', commit.slice(1), `${commit}0`, '0'.repeat(40)]) {
      expect(pinFor(one)).toEqual(none);
    }
    expect(pinFor(commit)).toEqual({ commit, isReal: true });
  });
});

describe('other pages', () => {
  it('lists every wrong case of the results', () => {
    const measured = measuredFrom(withSamples);
    const html = write(evidencePage(measured));
    for (const { id } of measured.planted?.failures ?? []) expect(html).toContain(id);
    for (const row of measured.reality?.packages ?? []) {
      for (const { unit } of row.misses) expect(html).toContain(toHtml(unit));
    }
    expect(measured.planted?.failures.length).toBeGreaterThan(0);
    expect(html).toContain('Measured on 2001-02-03');
  });

  it('counts cases and releases apart, because one release can have several cases', async () => {
    const { releases } = measuredFrom(read);
    if (releases === null) throw new Error('no results');
    const { cases, correct } = releases;
    const pairs = new Set(cases.map((one) => [one.package, one.from, one.to].join(' ')));
    expect(pairs.size).toBeLessThan(cases.length);
    expect(write(homePage(await homeFrom(read, '')))).toContain(
      TRUST.releasesText(correct, cases.length, pairs.size),
    );
  });

  it('shows right and wrong answers that add up to all cases', () => {
    const { planted } = measuredFrom(read);
    if (planted === null) throw new Error('no results');
    const { cases, correct } = planted.total;
    const html = write(evidencePage(measuredFrom(read)));
    const cells = [cases, correct, cases - correct].map(
      (one) => `<td class="is-number">${one}</td>`,
    );
    expect(html).toContain(cells.join(''));
  });

  it('says why an export may reach a change only as far as it occurs', () => {
    const { cold } = EVIDENCE.yields;
    expect(cold(0, 29)).toMatch(
      /^29 exports may reach a change\. For each of them there is a path/,
    );
    expect(cold(0, 29)).not.toContain('no path');
    expect(cold(24, 228)).toContain('For 24 of them we found no path.');
    expect(cold(24, 228)).toContain('For the other 204 there is a path');
    expect(cold(29, 29)).not.toContain('For the other');
  });

  it('says so when nothing went wrong or nothing failed', () => {
    const { planted, reality, releases, yields } = measuredFrom(withSamples);
    if (planted === null || reality === null || yields === null) throw new Error('no samples');
    const html = write(
      evidencePage({
        planted: { ...planted, failures: [] },
        reality: { ...reality, packages: reality.packages.map((one) => ({ ...one, misses: [] })) },
        releases,
        yields: { ...yields, failed: [] },
        known: [],
      }),
    );
    expect(html.split(EVIDENCE.noMisses)).toHaveLength(3);
    expect(html).toContain(EVIDENCE.known.none);
    expect(html).not.toContain(EVIDENCE.yields.failed);
  });

  it('lists every known failure under its cause', () => {
    const cause = 'The class of the object is known.';
    const problems = ['line 3: expected name, got exact'];
    const known: readonly KnownFailure[] = [
      { measurement: 't1', id: 'getter, direct, one file', cause, problems },
      { measurement: 't1', id: 'getter, direct, two files', cause, problems },
      { measurement: 't3', id: 'mime-all-extensions', cause: 'Another cause.', problems },
    ];
    const html = write(evidencePage({ ...measuredFrom(withoutResults), known }));
    for (const { id } of known) expect(html).toContain(`<code>${id}</code>`);
    expect(html.split(cause)).toHaveLength(2);
    expect(html).toContain('<a href="#known">');
  });

  it('gives the command to repeat each measurement, also before it was made', () => {
    const html = write(evidencePage(measuredFrom(withoutResults)));
    expect(html.split(COMMON.notMeasured)).toHaveLength(5);
    for (const number of [1, 2, 3, 4]) expect(html).toContain(`node bench/t${number}/run.ts`);
  });

  it('has one main part and one first heading on each page', async () => {
    const pages = [
      homePage(await homeFrom(read, '')),
      evidencePage(measuredFrom(read)),
      reportPage(),
      missingPage(),
    ].map(write);
    for (const html of pages) {
      expect(html.match(/<main/g)).toHaveLength(1);
      expect(html.match(/<h1/g)).toHaveLength(1);
      expect(html).not.toMatch(/style="|\son[a-z]+=/);
    }
  });
});
