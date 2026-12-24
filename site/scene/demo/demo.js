/** Development page: shows any recorded result, and gives tests a handle on the scene. */
import { mountScene } from '../scene.ts';
import { buildStructure } from '../structure.ts';

const recorded = import.meta.glob('../../../test/fixtures/results/*.json', { import: 'default' });
const byId = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const phases = [];
const scene = mountScene({
  host: byId('scene'),
  perf: query.has('perf'),
  onPhase: (phase) => {
    phases.push(phase);
    byId('pull').textContent = ['falling', 'fallen'].includes(phase)
      ? 'Put it back'
      : 'Pull it out';
  },
  onPick: (block) => {
    byId('say').textContent = block.title;
  },
});
const isNarrow = () => matchMedia('(max-width: 639.98px)').matches;

function show(result) {
  const options = isNarrow() ? { maxFiles: 3, maxTowers: 2 } : { maxFiles: 5, maxTowers: 3 };
  const structure = buildStructure(result, options);
  byId('say').textContent = structure.description;
  byId('site').replaceChildren(
    new Option('no call site', ''),
    ...result.callSites.map((site, index) => new Option(`${site.file}:${site.line}`, index)),
  );
  scene.show(structure);
  return structure;
}

window.demo = { scene, show, phases };
const files = new Map(
  Object.entries(recorded).map(([path, load]) => [path.match(/([^/]+)\.json$/)[1], load]),
);
byId('result').replaceChildren(...[...files.keys()].map((name) => new Option(name)));
byId('result').onchange = async () => show(await files.get(byId('result').value)());
byId('site').onchange = () =>
  scene.select(byId('site').value === '' ? null : Number(byId('site').value));
byId('pull').onclick = () =>
  ['falling', 'fallen'].includes(phases.at(-1)) ? scene.restore() : scene.pull();
byId('gravity').onclick = ({ currentTarget }) => {
  const on = currentTarget.getAttribute('aria-pressed') !== 'true';
  currentTarget.setAttribute('aria-pressed', on);
  scene.setGravity(on);
};
if (!query.has('blank')) {
  byId('result').value = query.get('result') ?? 'reaches';
  byId('result').onchange();
}
