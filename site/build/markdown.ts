/** Shows the comment as GitHub does, for the few forms of Markdown that the comment uses. */
import { scrollBox } from '../pages/table.ts';
import { h, type Tag, type View } from '../views/node.ts';

type Link = (address: string) => string;

const INLINE =
  /(?<ticks>`+)(?<code>.+?)\k<ticks>|\*\*(?<strong>.+?)\*\*|\[(?<text>[^\]]+)\]\((?<href>[^)\s]+)\)|\\(?<escaped>[!-/:-@[-`{-~])/g;

function inlineView(groups: Readonly<Record<string, string | undefined>>, link: Link): View {
  const { code, strong, text, href, escaped = '' } = groups;
  if (code !== undefined) return h('code', {}, code.replace(/^ (.*) $/, '$1'));
  if (strong !== undefined) return h('strong', {}, ...inline(strong, link));
  if (text !== undefined && href !== undefined) {
    return h('a', { href: link(href) }, ...inline(text, link));
  }
  return escaped;
}

export function inline(source: string, link: Link): readonly View[] {
  const views: View[] = [];
  let end = 0;
  for (const match of source.matchAll(INLINE)) {
    if (match.index > end) views.push(source.slice(end, match.index));
    views.push(inlineView(match.groups ?? {}, link));
    end = match.index + match[0].length;
  }
  if (end < source.length) views.push(source.slice(end));
  return views;
}

const cellsOf = (line: string): readonly string[] =>
  line
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

function table(lines: readonly string[], link: Link): Tag {
  const [head = '', , ...rows] = lines;
  const row = (line: string, tag: 'th' | 'td'): Tag =>
    h('tr', {}, ...cellsOf(line).map((cell) => h(tag, {}, ...inline(cell, link))));
  return scrollBox(
    cellsOf(head).join(', '),
    h('thead', {}, row(head, 'th')),
    h('tbody', {}, ...rows.map((line) => row(line, 'td'))),
  );
}

function blockView(block: string, link: Link): Tag {
  const lines = block.split('\n');
  if (lines.every((line) => line.startsWith('|'))) return table(lines, link);
  if (lines.every((line) => line.startsWith('- '))) {
    return h('ul', {}, ...lines.map((line) => h('li', {}, ...inline(line.slice(2), link))));
  }
  return h('p', {}, ...inline(lines.join(' '), link));
}

/** Blocks are separated by empty lines. The marker comment at the start is for the Action. */
export const markdownViews = (source: string, link: Link): readonly Tag[] =>
  source
    .replace(/^<!--.*?-->\n/, '')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block !== '')
    .map((block) => blockView(block, link));
