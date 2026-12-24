import { RECALL_URL } from '../product.ts';
import type { RenderTerminal } from './contract.ts';
import { type Block, documentOf } from './document.ts';
import { MISSED, NO_PROOF } from './open.ts';
import { type Phrase, toPlain } from './phrase.ts';
import type { Row } from './rows.ts';

/** Changed units that are listed when there are no call sites to list. */
const MOST_CHANGES = 40;

type Style = 'bold' | 'dim';
type Paint = (style: Style, text: string) => string;

const CODES = { bold: ['\u001b[1m', '\u001b[22m'], dim: ['\u001b[2m', '\u001b[22m'] } as const;

const colored: Paint = (style, text) => `${CODES[style][0]}${text}${CODES[style][1]}`;
const bare: Paint = (_, text) => text;

function rowText({ places, path, change, byName }: Row, paint: Paint): string {
  const mark = byName ? paint('dim', ' (by name)') : '';
  return `  ${toPlain(places)}\n    ${toPlain([{ as: 'code', text: path }])}${mark}\n    ${paint('dim', toPlain(change))}`;
}

const listText = (lines: readonly Phrase[]): string =>
  lines.map((line) => `  ${toPlain(line)}`).join('\n');

function changeText(change: Phrase, reachedBy: Phrase, paint: Paint): string {
  const by =
    reachedBy.length === 0 ? '' : `\n    ${paint('dim', `reached by ${toPlain(reachedBy)}`)}`;
  return `  ${toPlain(change)}${by}`;
}

function blockText(block: Block, paint: Paint): string | null {
  switch (block.block) {
    case 'title':
      return paint('bold', toPlain(block.phrase));
    case 'package':
      return `${paint('bold', toPlain(block.name))} ${toPlain(block.versions)}`;
    case 'rows':
      return block.rows.map((row) => rowText(row, paint)).join('\n\n');
    case 'changes':
      return block.changes
        .map(({ change, reachedBy }) => changeText(change, reachedBy, paint))
        .join('\n');
    case 'lines':
      return listText(block.lines);
    case 'closed':
      return `${block.title}\n${listText(block.lines)}`;
    case 'proof':
      return `${NO_PROOF} ${MISSED}:\n${RECALL_URL}`;
    case 'link':
      return null;
    default:
      return toPlain(block.phrase);
  }
}

/** The report for people at a terminal. The only control codes in it are our own. */
export const renderTerminal: RenderTerminal = (report, { color }) => {
  const paint = color ? colored : bare;
  const parts = documentOf(report, MOST_CHANGES).map((block) => blockText(block, paint));
  return `${parts.filter((part) => part !== null).join('\n\n')}\n`;
};
