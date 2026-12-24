/** The report page. It reads the link once, in the worker, and writes only text. */
import type { ChangedUnit, PackageResult } from '../src/core/result.ts';
import { Controls } from './controls.ts';
import { PROBLEM, REPORT } from './copy.ts';
import { fill, need } from './dom.ts';
import { drawNotes } from './notes.ts';
import { reportProblem } from './problems.ts';
import { DAMAGED, NONE } from './report-page/empty.ts';
import { againText, cutText, originViews, progressText } from './report-page/origin.ts';
import { SiteList } from './report-page/site-list.ts';
import { nextReport, OPENING, type ReportEvent, type ReportState } from './report-page/state.ts';
import { mountScene } from './scene/scene.ts';
import { narrowScreen, Stage } from './stage.ts';
import { Store } from './store.ts';
import { canPull, isBadNews, isByExport, type Shown } from './views/facts.ts';
import { visible } from './views/node.ts';
import { answerOf, leftOut, openingOf } from './views/sentences.ts';
import { NOTHING } from './views/words.ts';
import { Words } from './words.ts';
import { startEngine } from './worker/start.ts';

const engine = startEngine();
const fragment = location.hash;
const part = (id: string): HTMLElement => need(document, `#${id}`, HTMLElement);
const words = new Words(document);

const store = new Store<ReportState, ReportEvent>(OPENING, nextReport);
const stage = new Stage({
  host: part('scene'),
  mount: mountScene,
  onPhase: (phase) => {
    store.send({ type: 'phase', phase });
    if (phase === 'standing') pullOnArrival();
  },
  onPick: ([site]) => {
    if (site === undefined || store.state.open === site) return;
    toggle(site);
    list.focus(site);
  },
  onHidden: (count) => {
    const { shown } = store.state;
    part('left-out').textContent = shown === null ? '' : leftOut(shown, count);
  },
  narrow: narrowScreen(),
});
const controls = new Controls(document, {
  onPull: () => {
    if (store.state.isDown) stage.restore();
    else stage.pull();
  },
  onGravity: (on) => stage.setGravity(on),
});
const list = new SiteList(part('sites'), (site) => toggle(site));

function pullOnArrival(): void {
  const { shown, hasFallen, open } = store.state;
  if (shown !== null && !hasFallen && open === null && canPull(shown.result)) stage.pull();
}

/** Why the published files could not be looked at. */
const whyNot = (error: unknown, { package: name, from, to }: PackageResult): string =>
  reportProblem(error, { name, from, to }, navigator.onLine);

async function showCode(result: PackageResult, index: number, changed: ChangedUnit): Promise<void> {
  const known = store.state.codes.get(index)?.status;
  if (known === 'shown' || known === 'loading') return;
  store.send({ type: 'code', changed: index, code: { status: 'loading' } });
  try {
    const excerpt = await engine.ask('excerpt', { result, changed });
    store.send({ type: 'code', changed: index, code: { status: 'shown', excerpt } });
  } catch (error) {
    const text = whyNot(error, result);
    store.send({ type: 'code', changed: index, code: { status: 'failed', text } });
  }
}

function toggle(site: number): void {
  const { shown } = store.state;
  if (shown === null) return;
  store.send({ type: 'toggled', site });
  const { open } = store.state;
  stage.select(open);
  const index = open === null ? null : (shown.result.callSites[open]?.changed ?? null);
  const unit = shown.result.changed[index ?? -1];
  if (index !== null && unit !== undefined) void showCode(shown.result, index, unit);
}

async function checkAgain(result: PackageResult): Promise<void> {
  if (store.state.again.status === 'running') return;
  store.send({ type: 'again', again: { status: 'running' } });
  try {
    const isSame = await engine.ask('again', result);
    store.send({ type: 'again', again: { status: isSame ? 'same' : 'different' } });
  } catch (error) {
    store.send({ type: 'again', again: { status: 'failed', text: whyNot(error, result) } });
  }
}

function drawResult(shown: Shown): void {
  const { result } = shown;
  const { package: name, from, to } = result;
  part('title').textContent = visible(REPORT.title(name, from, to));
  document.title = `${visible(REPORT.title(name, from, to))} | ${document.title}`;
  fill(part('origin'), ...originViews(shown));
  document.querySelector('#again')?.addEventListener('click', () => void checkAgain(result));
  part('sites-title').textContent = isByExport(result) ? REPORT.exports : REPORT.sites;
  list.show(result);
  part('cut').textContent = cutText(shown);
  part('cut').hidden = !shown.shortened;
  part('review').hidden = result.callSites.length === 0;
  part('notes').hidden = false;
  drawNotes(document, result);
}

/** Nothing to show, and one way on. */
function drawEmpty(status: 'damaged' | 'none'): void {
  part('title').textContent = REPORT.name;
  const sentence = status === 'damaged' ? REPORT.damaged : REPORT.none;
  words.say({ sentence, detail: '' }, NOTHING);
  part('run').hidden = false;
  part('controls').hidden = true;
}

/** The answer stays after the first fall, also while towers stand up again. */
function drawSaid({ shown, hasFallen }: ReportState): void {
  if (shown === null) return;
  const [before, after] = [openingOf(shown), answerOf(shown)];
  words.say(hasFallen ? after : before, hasFallen ? before : after);
  words.box.classList.toggle('is-hit', isBadNews(shown.result, hasFallen));
}

store.listen((state, before) => {
  if (state.status !== before.status) {
    if (state.shown !== null) drawResult(state.shown);
    else if (state.status === 'damaged' || state.status === 'none') drawEmpty(state.status);
  }
  drawSaid(state);
  part('progress').textContent = progressText(state);
  if (state.shown === null) return;
  controls.update(state.shown.result, state.isDown);
  if (state.open !== before.open || state.codes !== before.codes) list.update(state);
  part('again-text').textContent = againText(state.again);
});

/** Another link in the same tab changes only the part after `#`. */
addEventListener('hashchange', () => location.reload());
/** The address holds the report, so this link must not change it. */
need(document, '.skip', HTMLAnchorElement).addEventListener('click', (event) => {
  event.preventDefault();
  part('content').focus();
});

engine.ask('open', fragment).then(
  (outcome) => {
    store.send({ type: 'read', outcome });
    if (outcome.status === 'ok') stage.show(outcome.shared.result);
    else stage.showStructure(outcome.status === 'empty' ? NONE : DAMAGED);
  },
  () => {
    words.say({ sentence: PROBLEM.engine, detail: '' }, NOTHING);
  },
);
