/** The scene as the pages use it. The poster stays until the scene has something to do. */
import type { PackageResult } from '../src/core/result.ts';
import { NARROW, NARROW_QUERY, WIDE } from './layouts.ts';
import {
  isPulled,
  type MountScene,
  type Scene,
  type ScenePhase,
  type Structure,
} from './scene/contract.ts';
import { buildStructure } from './scene/structure.ts';
import { onlyCalls } from './views/facts.ts';

export interface StageParts {
  readonly host: HTMLElement;
  readonly mount: MountScene;
  readonly onPhase: (phase: ScenePhase) => void;
  /** Call sites that belong to a block that the reader picked. */
  readonly onPick: (sites: readonly number[]) => void;
  /** How many calls the picture leaves out. The poster leaves out the same ones. */
  readonly onHidden: (count: number) => void;
  readonly narrow: MediaQueryList;
}

export class Stage {
  readonly #parts: StageParts;
  #scene: Scene | null = null;
  #gravity = true;
  #isDown = false;
  /** What stands now, or stood before a check started. */
  #draw: (() => Structure) | null = null;
  /** For each call site that the scene knows, its index in the whole result. */
  #sites: readonly number[] = [];

  constructor(parts: StageParts) {
    this.#parts = parts;
    // Another screen gets another structure of the same result, so a fall that was seen stays.
    parts.narrow.addEventListener('change', () => this.#again(this.#isDown));
  }

  /** Takes a result without drawing it, because the poster shows the same. */
  expect(result: PackageResult): void {
    const calls = onlyCalls(result);
    this.#sites = calls.callSites.map((site) => result.callSites.indexOf(site));
    this.#draw = () => buildStructure(calls, this.#parts.narrow.matches ? NARROW : WIDE);
  }

  show(result: PackageResult): void {
    this.expect(result);
    this.#again();
  }

  /** For states without a result, such as a damaged link. */
  showStructure(structure: Structure): void {
    this.#draw = () => structure;
    this.#again();
  }

  step(stage: 'fetched' | 'read' | 'compared' | 'walked'): void {
    this.#mounted().stage(stage);
  }

  pull(): void {
    if (this.#scene === null) this.#again();
    this.#mounted().pull();
  }

  restore(): void {
    this.#mounted().restore();
  }

  setGravity(on: boolean): void {
    this.#gravity = on;
    this.#scene?.setGravity(on);
  }

  select(site: number | null): void {
    const index = site === null ? -1 : this.#sites.indexOf(site);
    this.#mounted().select(index === -1 ? null : index);
  }

  #again(isDown = false): void {
    if (this.#draw === null) return;
    const structure = this.#draw();
    this.#mounted().show(structure, isDown);
    this.#parts.onHidden(structure.hiddenSites);
  }

  #mounted(): Scene {
    if (this.#scene !== null) return this.#scene;
    const { host, mount, onPhase, onPick } = this.#parts;
    const perf = new URLSearchParams(location.search).has('perf');
    const scene = mount({
      host,
      onPhase: (phase) => {
        this.#isDown = isPulled(phase);
        onPhase(phase);
      },
      onPick: ({ sites }) => onPick(sites.flatMap((site) => this.#sites[site] ?? [])),
      perf,
    });
    scene.setGravity(this.#gravity);
    this.#scene = scene;
    return scene;
  }
}

export const narrowScreen = (): MediaQueryList => matchMedia(NARROW_QUERY);
