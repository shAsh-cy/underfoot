import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RECALL_URL, REPORT_URL, SITE_URL } from '../../src/product.ts';
import { renderComment } from '../../src/render/comment.ts';
import { logLine } from '../../src/render/escape.ts';
import { resultSentence } from '../../src/render/sentence.ts';
import { renderTerminal } from '../../src/render/terminal.ts';
import { hostileReport, hostileText } from './hostile.ts';
import { cellsOf, outsideCode, problemsOf } from './markdown.ts';

const numRuns = Number(process.env.FUZZ_RUNS ?? 500);
const link = `${REPORT_URL}#example`;
const links = [link, SITE_URL, RECALL_URL];

describe('the checker', () => {
  it('finds what must not be there', () => {
    const bad = [
      'text <b>',
      'by @someone',
      '[text](https://evil.test)',
      '`open',
      'see #12',
      '| `a` | `b|c` | d |',
      '| `a\\\\| b` | c |',
      'line \u202e',
      '# title',
    ];
    for (const line of bad) expect(problemsOf(line, links), line).not.toEqual([]);
  });

  it('accepts what we write', () => {
    const good = `**name** 1.0.0 to \`@x <b>\`\n\n| \`a\\|b\` | \`\`c\`d\`\` | body of \`e\` |\n\n[See the path](${link})\n`;
    expect(problemsOf(good, links)).toEqual([]);
  });

  it('reads rows and code spans as GitHub does', () => {
    expect(cellsOf('| `a\\|b` | c\\\\| d |')).toEqual(['`a|b`', 'c\\\\', 'd']);
    expect(outsideCode('a `` b ` c `` d ` e')).toBe('a C d ` e');
  });
});

describe('hostile input', () => {
  it('leaves no HTML, mention, link, broken row or new line in a comment', async () => {
    await fc.assert(
      fc.property(hostileReport, (report) => {
        const text = renderComment(report, () => link);
        expect(problemsOf(text, links)).toEqual([]);
        expect(text).not.toMatch(/^INPUT/m);
        expect(text).not.toMatch(/\bsafe\b/i);
      }),
      { numRuns },
    );
  });

  it('leaves no control code or new line in a terminal', async () => {
    await fc.assert(
      fc.property(hostileReport, (report) => {
        const text = renderTerminal(report, { color: false });
        expect(text).not.toMatch(/(?!\n)[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/u);
        expect(text).not.toMatch(/^INPUT/m);
        const colored = renderTerminal(report, { color: true });
        // biome-ignore lint/suspicious/noControlCharactersInRegex: these are the codes in question
        expect(colored.replace(/\u001b\[(?:1|2|22)m/g, '')).toBe(text);
      }),
      { numRuns },
    );
  });

  it('gives sentences in one line of visible text', async () => {
    await fc.assert(
      fc.property(hostileReport, ({ results }) => {
        for (const result of results) {
          expect(resultSentence(result)).not.toMatch(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/u);
        }
      }),
      { numRuns },
    );
  });

  it('leaves no workflow command in a log line', async () => {
    await fc.assert(
      fc.property(hostileText, (text) => {
        const line = logLine(text);
        expect(line).not.toMatch(/::|##\[|[\r\n]/);
        expect(line.replaceAll('%25', '')).not.toContain('%');
      }),
      { numRuns },
    );
  });
});
