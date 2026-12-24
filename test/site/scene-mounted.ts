/** A scene on a fake page, and short ways to look at it. */
import { readFileSync } from 'node:fs';
import type { Block, Scene, ScenePhase, Structure } from '../../site/scene/contract.ts';
import { mountScene } from '../../site/scene/scene.ts';
import { buildStructure } from '../../site/scene/structure.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { type FakeElement, FakePage, type PageOptions } from './scene-dom.ts';

export const load = (name: string): PackageResult =>
  JSON.parse(readFileSync(`test/fixtures/results/${name}.json`, 'utf8'));
export const structureOf = (name: string): Structure =>
  buildStructure(load(name), { maxFiles: 5, maxTowers: 3 });

interface Mounted {
  readonly page: FakePage;
  readonly host: FakeElement;
  readonly scene: Scene;
  readonly phases: ScenePhase[];
  readonly picked: Block[];
  readonly block: (label: string) => FakeElement;
}

export function mount(options: PageOptions & { readonly perf?: boolean } = {}): Mounted {
  const page = new FakePage(options);
  const host = page.host();
  const phases: ScenePhase[] = [];
  const picked: Block[] = [];
  const scene = mountScene({
    host: host as unknown as HTMLElement,
    perf: options.perf ?? false,
    onPhase: (phase) => phases.push(phase),
    onPick: (block) => picked.push(block),
  });
  const block = (label: string): FakeElement => {
    const found = host
      .querySelectorAll('.block')
      .find((one) => one.querySelectorAll('.label')[0]?.textContent === label);
    if (found === undefined) throw new Error(`no block ${label}`);
    return found;
  };
  return { page, host, scene, phases, picked, block };
}

export const placeOf = (node: FakeElement): string => node.styles.get('transform') ?? '';
export const press = (node: FakeElement, clientX = 0, clientY = 0) => ({
  target: node,
  pointerId: 1,
  pointerType: 'mouse',
  button: 0,
  clientX,
  clientY,
});

export async function standing(
  name: string,
  options?: Parameters<typeof mount>[0],
): Promise<Mounted> {
  const mounted = mount(options);
  mounted.scene.show(structureOf(name));
  await mounted.page.advance(1200);
  return mounted;
}
