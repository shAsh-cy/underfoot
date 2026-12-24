/** The list of call sites on the report page, and what opens under each. */
import type { CallSite, PackageResult } from '../../src/core/result.ts';
import { isOpenEnded } from '../../src/render/open.ts';
import { DETAIL, PATHS, REPORT } from '../copy.ts';
import type { CodeState } from '../report-page/state.ts';
import { inReadingOrder, siteView } from './calls.ts';
import { codeView } from './code.ts';
import { removedAt } from './facts.ts';
import { h, listed, named, plainName, rich, type Tag, type View, visible } from './node.ts';

const panelId = (site: number): string => `site-${site}`;

/** Buttons and panels, in reading order. `data-site` is the index in the result. */
export function reviewItems(result: PackageResult): readonly Tag[] {
  return inReadingOrder(result).map((site) => {
    const index = result.callSites.indexOf(site);
    const button = h(
      'button',
      {
        type: 'button',
        'data-site': index,
        'aria-expanded': 'false',
        'aria-controls': panelId(index),
      },
      ...siteView(result, site),
    );
    const panel = h('div', { id: panelId(index), class: 'panel', hidden: true });
    return h('li', { class: site.changed === null ? 'call' : 'call hit' }, button, panel);
  });
}

function way(result: PackageResult, site: CallSite): readonly View[] {
  if (site.path.length === 0) return [];
  const steps = site.path.map((step) => {
    const owner = step.package.startsWith(`${result.package}@`) ? '' : ` in ${step.package}`;
    return h(
      'li',
      {},
      h('code', {}, visible(step.label)),
      ' ',
      h('span', {}, visible(`${PATHS.line(step.file, step.line)}${owner}`)),
    );
  });
  return [h('h3', {}, REPORT.way), h('ol', { class: 'steps' }, ...steps)];
}

function code(result: PackageResult, index: number, state: CodeState | undefined): readonly View[] {
  const unit = result.changed[index];
  if (unit === undefined || state === undefined) return [];
  if (state.status === 'loading') return [h('p', { class: 'wait' }, REPORT.code.loading)];
  if (state.status === 'failed') return [h('p', { class: 'wait' }, state.text)];
  if (state.excerpt === null) return [h('p', {}, REPORT.code.missing)];
  const { before, after } = state.excerpt;
  const { code: text } = REPORT;
  const names =
    unit.names.length === 0 ? [] : [h('p', {}, ...rich(text.names(listed(unit.names.map(named)))))];
  const sideOf = (version: string, { file, line }: typeof unit.before): string =>
    `${version}, ${PATHS.line(file, line)}`;
  return [
    ...names,
    codeView(before, 'removed', text.before(sideOf(result.from, unit.before))),
    codeView(after, 'added', text.after(sideOf(result.to, unit.after))),
  ];
}

/** Why there is no code to show under a call. */
function nothingFor(result: PackageResult, site: CallSite): string {
  if (isOpenEnded(result, site)) return REPORT.code.openEnd;
  const gone = removedAt(result, site);
  if (gone !== undefined) {
    const where = plainName(`${result.package} ${result.to}`);
    if (gone.name === 'default') return DETAIL.goneDefault(where);
    return DETAIL.gone(named(gone.name), where);
  }
  if (site.reach === 'unresolved') return PATHS.unresolved;
  return result.kind === 'unchanged' ? PATHS.same : REPORT.code.nothing;
}

export function panelViews(
  result: PackageResult,
  site: CallSite,
  codes: ReadonlyMap<number, CodeState>,
): readonly View[] {
  const { changed } = site;
  const below =
    changed === null
      ? [h('p', {}, ...rich(nothingFor(result, site)))]
      : code(result, changed, codes.get(changed));
  return [...way(result, site), ...below];
}
