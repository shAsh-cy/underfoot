import type { Report } from '../core/result.ts';
import { COMMENT_MARKER, NAME, RECALL_URL, SITE_URL } from '../product.ts';
import type { LinkFor, RenderComment } from './contract.ts';
import { type Block, documentOf } from './document.ts';
import { MISSED, NO_PROOF } from './open.ts';
import { code, type Phrase, toMarkdown } from './phrase.ts';
import type { Row } from './rows.ts';

/** GitHub refuses a body of 65,536 characters or more. */
const MOST_CHARACTERS = 65_000;

/** Changed units that are named for a package that no path leads into. */
const MOST_CHANGES = 3;

/** Only what a link of our own can hold, so that a wrong one cannot end the Markdown early. */
const OWN_LINK = /^https:\/\/[\w./#?=&%~+-]+$/;

const cell = (phrase: Phrase): string => toMarkdown(phrase, 'cell');

function rowText({ places, path, change, byName }: Row): string {
  const mark = byName ? ' (by name)' : '';
  return `| ${cell(places)} | ${cell([code(path)])}${mark} | ${cell(change)} |`;
}

const listText = (lines: readonly Phrase[]): string =>
  lines.map((line) => `- ${toMarkdown(line)}`).join('\n');

function changeText({ change, reachedBy }: { change: Phrase; reachedBy: Phrase }): string {
  const by = reachedBy.length === 0 ? '' : `, reached by ${toMarkdown(reachedBy)}`;
  return `- Changed: ${toMarkdown(change)}${by}`;
}

function blockText(block: Block, linkFor: LinkFor): string | null {
  switch (block.block) {
    case 'package':
      return `**${toMarkdown(block.name)}** ${toMarkdown(block.versions)}`;
    case 'rows':
      return [
        '| Your code | Path | What changed |',
        '|---|---|---|',
        ...block.rows.map(rowText),
      ].join('\n');
    case 'changes':
      return block.changes.map(changeText).join('\n');
    case 'lines':
      return listText(block.lines);
    case 'closed':
      return `<details>\n<summary>${block.title}</summary>\n\n${listText(block.lines)}\n\n</details>`;
    case 'proof':
      return `${NO_PROOF} [${MISSED}](${RECALL_URL}).`;
    case 'link': {
      const link = linkFor(block.result);
      return link === null || !OWN_LINK.test(link) ? null : `[${block.text}](${link})`;
    }
    default:
      return toMarkdown(block.phrase);
  }
}

const ABOUT = `[${NAME}](${SITE_URL}) compares the code of both versions and follows the calls from your files. It never runs the code.`;

function write(blocks: readonly Block[], linkFor: LinkFor): string {
  const parts = blocks.map((block) => blockText(block, linkFor)).filter((part) => part !== null);
  /** What was read and what the tool does are one paragraph. */
  const space = blocks.at(-1)?.block === 'closing' ? ' ' : '\n\n';
  return `${COMMENT_MARKER}\n${parts.join('\n\n')}${space}${ABOUT}\n`;
}

/** The comment on a pull request, and the summary of the job. */
export const renderComment: RenderComment = (report: Report, linkFor) => {
  const blocks = documentOf(report, MOST_CHANGES);
  const full = write(blocks, linkFor);
  if (full.length <= MOST_CHARACTERS) return full;
  const plain = write(blocks, () => null);
  if (plain.length <= MOST_CHARACTERS) return plain;
  const [title] = blocks;
  const short = 'The full report is too long for a comment. Run the command line for all of it.';
  const left: readonly Block[] = [{ block: 'text', phrase: [short] }];
  return write(title === undefined ? left : [title, ...left], linkFor);
};
