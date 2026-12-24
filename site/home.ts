/** The start page. It joins the form, the engine, the scene and the answer. */
import { REPORT_URL, SITE_ORIGIN } from '../src/product.ts';
import { Controls } from './controls.ts';
import { HOME } from './copy.ts';
import { listenForCopy } from './copy-button.ts';
import { EXAMPLES } from './data/examples.ts';
import { fill, lessMotion, need } from './dom.ts';
import { CheckForm } from './home-page/form.ts';
import { firstGap, whileTyping } from './home-page/notices.ts';
import { ReleasePicker } from './home-page/releases.ts';
import { isHit, otherIn, runningText, saidIn } from './home-page/said.ts';
import { type HomeEvent, type HomeState, nextState, startWith } from './home-page/state.ts';
import { followSections } from './nav.ts';
import { drawNotes } from './notes.ts';
import { notice, noticeOf, problemIn } from './problems.ts';
import { mountScene } from './scene/scene.ts';
import { isFirstVisit } from './session.ts';
import { narrowScreen, Stage } from './stage.ts';
import { Store } from './store.ts';
import { callList } from './views/calls.ts';
import { isByExport } from './views/facts.ts';
import { rich } from './views/node.ts';
import { leftOut, limitsOf } from './views/sentences.ts';
import { Words } from './words.ts';
import type { Checked } from './worker/protocol.ts';
import { startEngine } from './worker/start.ts';

const engine = startEngine();
const part = (id: string): HTMLElement => need(document, `#${id}`, HTMLElement);
const [answerBox, paths] = [part('answer-box'), part('paths')];
const words = new Words(document);
const openReport = part('open-report');

/** Changes when something else is shown, so that a late answer is dropped. */
let turn = 0;

const picker = new ReleasePicker(document, (index) => pick(index));
const examples = EXAMPLES.map(
  ({ result }, index): Checked => ({ result, fragment: picker.fragments[index] ?? '' }),
);
const [first] = examples;
if (first === undefined) throw new Error('the page has no example');

const store = new Store<HomeState, HomeEvent>(startWith(first), nextState);
const stage = new Stage({
  host: part('scene'),
  mount: mountScene,
  onPhase: (phase) => store.send({ type: 'phase', phase }),
  onPick: () => undefined,
  onHidden: (count) => fill(part('left-out'), leftOut(store.state.shown, count)),
  narrow: narrowScreen(),
});
const controls = new Controls(document, {
  onPull: () => (store.state.isDown ? stage.restore() : stage.pull()),
  onGravity: (on) => stage.setGravity(on),
});
const form = new CheckForm(need(document, '#check', HTMLFormElement), {
  onFirstFocus: () => void offerVersions(form.values.name, false),
  onType: () => store.send({ type: 'typed', notice: whileTyping(form.values) }),
  onPackage: (name) => {
    if (EXAMPLES.some(({ code }) => code === form.values.code)) form.clearCode();
    if (name !== '') void offerVersions(name, true);
  },
  onSubmit: () => (store.state.running === null ? void check() : engine.cancel()),
});

function pick(index: number): void {
  const [example, checked] = [EXAMPLES[index], examples[index]];
  if (example === undefined || checked === undefined) return;
  turn += 1;
  if (store.state.running !== null) engine.cancel();
  const { package: name, from, to } = example.result;
  form.values = { name, from, to, code: example.code };
  store.send({ type: 'picked', checked });
}

/** Tells about an unknown name only after the reader has finished typing it. */
async function offerVersions(name: string, isNew: boolean): Promise<void> {
  try {
    const known = await engine.ask('versions', name);
    if (form.values.name === name) form.offer(known);
  } catch (error) {
    if (!isNew || form.values.name !== name) return;
    const problem = problemIn(error);
    if (problem.code !== 'unknown_package' && problem.code !== 'bad_name') return;
    store.send({ type: 'typed', notice: noticeOf(problem, form.values, navigator.onLine) });
  }
}

async function check(): Promise<void> {
  const values = form.values;
  const gap = firstGap(values);
  if (gap !== null) {
    store.send({ type: 'typed', notice: gap });
    if (gap.field !== null) form.focus(gap.field);
    return;
  }
  turn += 1;
  const own = turn;
  store.send({ type: 'started' });
  try {
    const checked = await engine.ask('check', values, (step) => store.send({ type: 'step', step }));
    if (own !== turn) return;
    picker.clear();
    store.send({ type: 'checked', checked });
  } catch (error) {
    if (own !== turn) return;
    const failed = noticeOf(problemIn(error), values, navigator.onLine);
    store.send({ type: 'failed', notice: failed });
    if (failed.field !== null) form.focus(failed.field);
  }
}

/** On a phone the form is below the scene. The page goes up when there is something to see. */
function bringUp(): void {
  const { top } = answerBox.getBoundingClientRect();
  if (top >= 0) return;
  answerBox.scrollIntoView({ block: 'start', behavior: lessMotion() ? 'auto' : 'smooth' });
}

function drawScene(state: HomeState, before: HomeState): void {
  const { running, shown } = state;
  if (running !== null) {
    if (running === before.running || running.stage === 'fetching') return;
    if (running.stage === 'fetched') bringUp();
    stage.step(running.stage);
    return;
  }
  const wasStaged = before.running !== null && before.running.stage !== 'fetching';
  if (shown !== before.shown || wasStaged) stage.show(shown.result);
}

function drawAnswer(state: HomeState): void {
  words.say(saidIn(state), otherIn(state));
  answerBox.classList.toggle('is-hit', isHit(state));
  controls.update(state.running === null ? state.shown.result : null, state.isDown);
}

function drawForm({ running, notice: spoken }: HomeState): void {
  form.setRunning(running !== null);
  form.say(running === null ? spoken : notice(runningText(running)));
}

function drawList({ shown, fragment }: HomeState): void {
  const limits = limitsOf(shown.result);
  fill(paths, callList(shown.result));
  part('list-title').hidden = shown.result.callSites.length === 0;
  part('key-file').textContent = isByExport(shown.result) ? HOME.keyExport : HOME.key.file;
  fill(part('incomplete'), ...rich(limits.join(' ')));
  drawNotes(document, shown.result);
  openReport.hidden = fragment === '';
  const address = `${REPORT_URL.replace(SITE_ORIGIN, '')}#${fragment}`;
  need(openReport, 'a', HTMLAnchorElement).setAttribute('href', address);
}

store.listen((state, before) => {
  drawScene(state, before);
  drawAnswer(state);
  drawForm(state);
  if (state.shown === before.shown) return;
  drawList(state);
  // An answer can come without a stage, and then the page is still at the form.
  if (before.running?.stage === 'fetching') bringUp();
});

stage.expect(first.result);
drawList(store.state);
drawAnswer(store.state);
if (isFirstVisit()) stage.show(first.result);
followSections(document);
listenForCopy(document, (id) => {
  if (id === 'workflow') part('wall').dataset.done = 'true';
});
