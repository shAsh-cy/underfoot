import type { PackageResult, ResultKind } from '../../src/core/result.ts';

/** What a block stands for. Each has its own colour and surface. */
export type BlockKind = 'file' | 'import' | 'inside' | 'base' | 'changed' | 'crate' | 'gap';

/**
 * One block, in units of the grid. `x` and `width` are measured in block units from the left of
 * the structure. `row` counts up from the turf.
 */
export interface Block {
  readonly key: string;
  readonly kind: BlockKind;
  readonly label: string;
  /** Full text for the list and for assistive technology. */
  readonly title: string;
  readonly note: string | null;
  readonly x: number;
  readonly width: number;
  readonly row: number;
  readonly rows: number;
  /** Loose blocks move when the change is pulled out. Fixed blocks never move. */
  readonly loose: boolean;
  /** Stands above an uncertain link: leans, and has a dashed edge. */
  readonly leans: boolean;
  /** Indexes into `callSites` of the result that this block belongs to. */
  readonly sites: readonly number[];
}

export interface Structure {
  readonly result: ResultKind;
  readonly blocks: readonly Block[];
  /** Pairs of block keys: the first rests on the second. */
  readonly rests: readonly (readonly [upper: string, lower: string])[];
  readonly columns: number;
  readonly rows: number;
  /** Call sites and towers that are not drawn. */
  readonly hiddenSites: number;
  readonly hiddenTowers: number;
  /** One sentence for the image description. */
  readonly description: string;
}

export interface LayoutOptions {
  readonly maxFiles: number;
  readonly maxTowers: number;
}

export type BuildStructure = (result: PackageResult, options: LayoutOptions) => Structure;

export type ScenePhase = 'building' | 'standing' | 'falling' | 'fallen' | 'returning';

export const isPulled = (phase: ScenePhase | null): boolean =>
  phase === 'falling' || phase === 'fallen';

/** The pages know the scene only through this interface. */
export interface Scene {
  /**
   * Shows a new result. The structure lands row by row unless motion is reduced. With `isDown` it
   * lies at once as after the fall, because the reader has already seen it.
   */
  readonly show: (structure: Structure, isDown?: boolean) => void;
  /** Builds up as real stages finish, before there is a result. */
  readonly stage: (stage: 'fetched' | 'read' | 'compared' | 'walked') => void;
  readonly pull: () => void;
  readonly restore: () => void;
  readonly setGravity: (on: boolean) => void;
  /** Stands the tower of one call site back up and marks its path. Null clears it. */
  readonly select: (site: number | null) => void;
  readonly destroy: () => void;
}

export interface SceneOptions {
  readonly host: HTMLElement;
  readonly onPhase: (phase: ScenePhase) => void;
  /** The reader picked a block, by key. */
  readonly onPick: (block: Block) => void;
  /** Shows measured frame times. */
  readonly perf: boolean;
}

export type MountScene = (options: SceneOptions) => Scene;
