/** The start page: one tall stack, from the sky down to the foundation. */
import type { ExcerptLine } from '../../src/core/model.ts';
import { EVIDENCE_URL, NPX_COMMAND } from '../../src/product.ts';
import { HOME, SECTIONS, SHORT } from '../copy.ts';
import { ANSWER, COMMENT, INSTALL, TRUST } from '../copy-pages.ts';
import { codeView } from '../views/code.ts';
import { h, rich, type Tag, type View } from '../views/node.ts';
import type { HomeContent, RecordedAnswer } from './content.ts';
import { copyButton, footerView, pathOf, topView } from './frame.ts';
import { measuredViews } from './measured.ts';
import { ground, tryIt } from './try.ts';

const NAMES = ['try', 'answer', 'comment', 'trust', 'install'] as const;

function tower(): Tag {
  const links = NAMES.map((name, index) =>
    h(
      'li',
      {},
      h(
        'a',
        { href: `#${name}`, class: `to-${name}`, 'aria-current': index === 0 ? 'true' : null },
        h('span', {}, SHORT[name]),
      ),
    ),
  );
  return h('nav', { class: 'tower', 'aria-label': HOME.nav.sections }, h('ul', {}, ...links));
}

function section(name: Exclude<(typeof NAMES)[number], 'try'>, ...views: readonly View[]): Tag {
  const title = h('h2', { id: `${name}-title` }, SECTIONS[name]);
  return h(
    'section',
    { id: name, class: `story is-${name}`, 'aria-labelledby': `${name}-title` },
    h('div', { class: 'inner' }, title, ...views),
  );
}

function command(id: string, { label, copy }: { label: string; copy: string }, text: string): Tag {
  return h(
    'div',
    { class: 'command' },
    h('p', {}, label),
    h('pre', { tabindex: 0, role: 'region', 'aria-label': label }, h('code', { id }, text)),
    copyButton(id, copy),
  );
}

/** Runs the recorded call with either version. */
const runCommand = ({ name, to, call }: RecordedAnswer): string =>
  `npm install --no-save ${name}@${to}\nnode -p "${call.replace(name, `require('${name}')`)}"`;

function returned(version: string, value: string, kind: 'old' | 'new'): Tag {
  return h(
    'p',
    { class: `returned ${kind}` },
    h('span', {}, ANSWER.returned(version)),
    ' ',
    h('code', {}, value),
  );
}

function answerSection({ answer }: HomeContent): Tag {
  const { name, from, to, call, before, after, unit, file, removed, added } = answer;
  const title = (version: string, lines: readonly ExcerptLine[]): string =>
    `${version}, ${file}:${lines[0]?.number ?? ''}`;
  return section(
    'answer',
    h('p', { class: 'lead' }, ...rich(ANSWER.lead(name, to, `\`${unit}\``))),
    h(
      'div',
      { class: 'returns' },
      h('p', { class: 'call' }, h('code', {}, call)),
      returned(from, before, 'old'),
      returned(to, after, 'new'),
    ),
    h(
      'div',
      { class: 'proof' },
      codeView(removed, 'removed', title(from, removed)),
      codeView(added, 'added', title(to, added)),
      command('run-command', ANSWER.run, runCommand(answer)),
      command('why-command', ANSWER.why, `${NPX_COMMAND} ${name} ${from} ${to}`),
    ),
  );
}

function commentSection({ comment }: HomeContent): Tag {
  return section(
    'comment',
    h('p', { class: 'lead' }, COMMENT.lead),
    h('div', { class: 'comment-box', role: 'group', 'aria-label': COMMENT.frame }, ...comment),
    h('p', { class: 'aside' }, COMMENT.note),
  );
}

function trustSection({ measured }: HomeContent): Tag {
  return section(
    'trust',
    h('p', { class: 'lead' }, TRUST.lead),
    h('dl', { class: 'measured' }, ...measuredViews(measured)),
    h('p', { class: 'aside' }, h('a', { class: 'alone', href: pathOf(EVIDENCE_URL) }, TRUST.link)),
    h(
      'div',
      { class: 'blind' },
      h('h3', {}, TRUST.blind),
      h('ul', {}, ...TRUST.blindText.map((text) => h('li', {}, ...rich(text)))),
    ),
  );
}

function installSection({ workflow }: HomeContent): Tag {
  const bricks = Array.from({ length: 10 }, () => h('i', { class: 'brick' }));
  return section(
    'install',
    h('p', { class: 'lead' }, INSTALL.lead),
    h(
      'div',
      { class: 'workflow' },
      h('p', { class: 'path-name' }, h('code', {}, INSTALL.file)),
      h(
        'pre',
        { tabindex: 0, role: 'region', 'aria-label': INSTALL.file },
        h('code', { id: 'workflow' }, workflow.text),
      ),
      copyButton('workflow', INSTALL.copyName),
      h('p', { class: 'aside' }, workflow.isReal ? INSTALL.pinned : INSTALL.placeholder),
    ),
    h(
      'div',
      { class: 'wall', id: 'wall', 'aria-hidden': 'true' },
      ...bricks,
      h('i', { class: 'brick last' }, INSTALL.wall),
    ),
  );
}

export function homePage(content: HomeContent): readonly Tag[] {
  return [
    ...topView('home'),
    tower(),
    h(
      'main',
      { id: 'content' },
      tryIt(content),
      ground(content.examples[0]),
      answerSection(content),
      commentSection(content),
      trustSection(content),
      installSection(content),
    ),
    footerView(),
  ];
}
