/** The first screen: the headline, the form, the answer and the scene, and the ground under them. */
import { COMMON, FORM, HOME, SCENE, SECTIONS } from '../copy.ts';
import type { Example } from '../data/examples.ts';
import { NARROW, WIDE } from '../layouts.ts';
import { buildStructure } from '../scene/structure.ts';
import { callList } from '../views/calls.ts';
import { onlyCalls, type Shown, tellsNoPath, whole } from '../views/facts.ts';
import { h, type Tag } from '../views/node.ts';
import { answerOf, leftOut, openingOf } from '../views/sentences.ts';
import { wordsView } from '../views/words.ts';
import type { HomeContent } from './content.ts';
import { controls, noProof, underView } from './frame.ts';

function releases({ examples, fragments }: HomeContent): Tag {
  const options = examples.map(({ result }, index) =>
    h(
      'label',
      {},
      h('input', {
        type: 'radio',
        name: 'release',
        value: index,
        checked: index === 0,
        'data-fragment': fragments[index] ?? '',
      }),
      h('span', {}, h('b', {}, result.package), ' ', result.to),
    ),
  );
  return h(
    'fieldset',
    { class: 'releases', id: 'releases' },
    h('legend', { class: 'quiet' }, HOME.examples),
    ...options,
    h('i', { class: 'glide', 'aria-hidden': 'true' }),
  );
}

function field(name: 'package' | 'from' | 'to', value: string): Tag {
  const id = `field-${name}`;
  return h(
    'p',
    { class: `field ${name}` },
    h('label', { for: id }, FORM[name]),
    h('input', {
      id,
      name,
      value,
      list: name === 'package' ? null : 'versions',
      autocomplete: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      'aria-describedby': 'notice',
    }),
  );
}

function form({ code, result }: Example): Tag {
  return h(
    'form',
    { id: 'check', class: 'check', 'aria-label': FORM.label, novalidate: true },
    h('p', { class: 'lead' }, HOME.lead),
    field('package', result.package),
    field('from', result.from),
    field('to', result.to),
    h('datalist', { id: 'versions' }),
    h(
      'p',
      { class: 'field code-field' },
      h('label', { for: 'field-code' }, FORM.code),
      h(
        'textarea',
        {
          id: 'field-code',
          name: 'code',
          rows: 4,
          spellcheck: 'false',
          autocapitalize: 'none',
          autocomplete: 'off',
          placeholder: FORM.codeHint,
          'aria-describedby': 'notice',
        },
        code,
      ),
    ),
    h('button', { type: 'submit', class: 'button plain', id: 'submit' }, FORM.submit),
    h('p', { id: 'notice', class: 'notice', role: 'status' }),
  );
}

function answer(first: Example): Tag {
  const shown = whole(first.result);
  return h(
    'div',
    { class: 'answer', id: 'answer-box' },
    wordsView(openingOf(shown), answerOf(shown)),
    controls(),
  );
}

export function key(): Tag {
  const items = Object.entries(HOME.key).map(([kind, text]) =>
    h('li', { class: `is-${kind}`, id: `key-${kind}` }, text),
  );
  return h('ul', { class: 'key', 'aria-label': HOME.keyLabel }, ...items);
}

/** For both posters. The script writes one text in their place when it draws something else. */
const leftOutOf = (first: Shown): readonly Tag[] =>
  (['for-wide', 'for-narrow'] as const).map((name) => {
    const layout = name === 'for-wide' ? WIDE : NARROW;
    const { hiddenSites } = buildStructure(onlyCalls(first.result), layout);
    return h('span', { class: name }, leftOut(first, hiddenSites));
  });

export function ground(first: Example): Tag {
  const { sentence } = answerOf(whole(first.result));
  return h(
    'section',
    { class: 'ground', 'aria-labelledby': 'list-title' },
    h(
      'div',
      { class: 'paths' },
      h(
        'noscript',
        {},
        h(
          'div',
          { class: 'instead' },
          h('p', { class: 'sentence' }, sentence),
          h('p', { class: 'detail' }, HOME.noScript),
          h('p', {}, h('code', {}, COMMON.command)),
        ),
      ),
      h('h2', { id: 'list-title' }, HOME.list),
      h('p', { id: 'left-out', class: 'left-out' }, ...leftOutOf(whole(first.result))),
      h('div', { id: 'paths' }, callList(first.result)),
      h(
        'p',
        { class: 'open-report', id: 'open-report', hidden: true },
        h('a', { class: 'alone' }, HOME.report),
      ),
    ),
    h(
      'div',
      { class: 'notes' },
      h('p', { id: 'meaning' }, SCENE.meaning),
      h('p', { id: 'incomplete' }),
      noProof(!tellsNoPath(first.result)),
      underView(),
    ),
  );
}

export function tryIt(content: HomeContent): Tag {
  const [first] = content.examples;
  return h(
    'section',
    { id: 'try', class: 'yard try', 'aria-label': SECTIONS.try },
    h('div', { class: 'scene-turf' }),
    h('h1', {}, ...HOME.title.flatMap((line) => [h('span', {}, line), ' '])),
    releases(content),
    answer(first),
    h('div', { id: 'scene', class: 'scene' }, content.posterMark),
    key(),
    form(first),
  );
}
