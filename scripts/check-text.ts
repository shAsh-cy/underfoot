/** Rules for public text: plain and factual, in documents, comments and the interface. */
import { report, trackedFiles } from './files.ts';

const SKIPPED = /^(?:dist|bench\/results|test\/fixtures|site\/fonts|package-lock\.json)|\.svg$/;
const DOCUMENT = /\.(?:md|html|yml)$|^site\/(?:copy(?:-pages)?|scene\/(?:words|describe))\.ts$/;
const DASH = /[\u2014\u2013]/;
const EMOJI = /\p{Extended_Pictographic}/u;
const MARKETING =
  /\b(?:blazing(?:ly)?|seamless(?:ly)?|effortless(?:ly)?|powerful|revolutionary|cutting-edge|game-chang\w+|supercharge\w*|unleash\w*|next-generation|world-class|best-in-class|delightful|magical)\b/i;
/** An exclamation mark that ends a sentence, not an operator or a Markdown image. */
const EXCLAMATION = /[A-Za-z]!(?=\s|$|["'<])/;

function problemsIn(path: string, line: string, number: number): readonly string[] {
  const at = `${path}:${number}`;
  const problems: string[] = [];
  if (DASH.test(line)) problems.push(`${at} has a long dash`);
  if (EMOJI.test(line)) problems.push(`${at} has an emoji`);
  if (!DOCUMENT.test(path)) return problems;
  if (EXCLAMATION.test(line)) problems.push(`${at} has an exclamation mark`);
  if (MARKETING.test(line)) problems.push(`${at} has a marketing word`);
  return problems;
}

const files = trackedFiles().filter(({ path }) => !SKIPPED.test(path));
report(
  'text',
  files.flatMap(({ path, text }) =>
    path === 'scripts/check-text.ts'
      ? []
      : text.split('\n').flatMap((line, index) => problemsIn(path, line, index + 1)),
  ),
);
