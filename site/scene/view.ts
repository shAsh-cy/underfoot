/** The blocks as HTML elements. Positions go through the CSSOM, which the site policy allows. */
import type { Block, Structure } from './contract.ts';
import { type Box, boxOf, type Geometry, type Pose, roomAt } from './geometry.ts';
import { shortenAll } from './labels.ts';

const px = (value: number): string => `${value.toFixed(2)}px`;

export interface BlockElement {
  readonly block: Block;
  /** Moves with the physics. */
  readonly node: HTMLElement;
  /** Carries the surface, and squashes on its own. */
  readonly face: HTMLElement;
  readonly label: HTMLElement;
  home: Box;
}

function element(document: Document, name: string): HTMLElement {
  const node = document.createElement('div');
  node.className = name;
  return node;
}

function text(document: Document, name: string, content: string): HTMLElement {
  const node = document.createElement('span');
  node.className = name;
  node.textContent = content;
  return node;
}

export interface Moved {
  readonly one: BlockElement;
  readonly from: Pose;
  readonly to: Pose;
}

type Poses = ReadonlyMap<string, Pose>;
const NOWHERE: Poses = new Map();

export const transformOf = (home: Box, pose: Pose): string =>
  `translate(${px(pose.x - home.width / 2)}, ${px(pose.y - home.height / 2)}) rotate(${pose.angle.toFixed(4)}rad)`;

function move(one: BlockElement, pose: Pose): void {
  one.node.style.setProperty('transform', transformOf(one.home, pose));
}

/** Class names of a block. The poster uses the same ones. */
export const classesOf = (block: Block): string =>
  ['block', block.kind, block.loose ? 'is-loose' : '', block.leans ? 'is-uncertain' : '']
    .filter((name) => name !== '')
    .join(' ');

function createBlock(document: Document, block: Block): BlockElement {
  const node = element(document, classesOf(block));
  const face = element(document, 'face');
  const label = text(document, 'label', block.label);
  face.append(label);
  if (block.note !== null) face.append(text(document, 'note', block.note));
  node.append(face);
  return { block, node, face, label, home: { x: 0, y: 0, width: 0, height: 0, angle: 0 } };
}

/** All blocks of one structure, and the empty places that pulled blocks leave behind. */
export class BlockView {
  readonly #layer: HTMLElement;
  readonly #document: Document;
  #blocks: ReadonlyMap<string, BlockElement> = new Map();
  /** Blocks that are not where they stand. */
  #poses: Poses = NOWHERE;

  constructor(host: HTMLElement) {
    this.#document = host.ownerDocument;
    this.#layer = element(this.#document, 'scene-blocks');
    host.replaceChildren(this.#layer);
  }

  get layer(): HTMLElement {
    return this.#layer;
  }

  get blocks(): readonly BlockElement[] {
    return [...this.#blocks.values()];
  }

  get poses(): Poses {
    return this.#poses;
  }

  get(key: string): BlockElement | undefined {
    return this.#blocks.get(key);
  }

  keyOf(target: EventTarget | null): string | null {
    const node = (target as Element | null)?.closest('.block');
    return this.blocks.find((one) => one.node === node)?.block.key ?? null;
  }

  draw(structure: Structure, geometry: Geometry): void {
    const created = structure.blocks.map((block) => createBlock(this.#document, block));
    this.#blocks = new Map(created.map((one) => [one.block.key, one]));
    this.#layer.replaceChildren(...created.map(({ node }) => node));
    this.fit(geometry);
  }

  /** Sets sizes for the host, and every block to the place where it stands. */
  fit(geometry: Geometry): void {
    const { style } = this.#layer;
    style.setProperty('--unit', px(geometry.unit));
    style.setProperty('--row', px(geometry.row));
    style.setProperty('--font', px(geometry.font));
    this.#poses = NOWHERE;
    for (const one of this.#blocks.values()) {
      one.home = boxOf(one.block, geometry);
      one.node.style.setProperty('width', px(one.home.width));
      one.node.style.setProperty('height', px(one.home.height));
      move(one, one.home);
    }
    const all = this.blocks;
    const labels = shortenAll(all.map(({ block, home }) => [block.label, roomAt(home, geometry)]));
    all.forEach(({ label }, index) => {
      label.textContent = labels[index] ?? '';
    });
  }

  /** Puts blocks at poses. Blocks without one stay where they are. */
  place(poses: Poses): void {
    this.#poses = new Map([...this.#poses, ...poses]);
    for (const [key, pose] of poses) {
      const one = this.#blocks.get(key);
      if (one !== undefined) move(one, pose);
    }
  }

  /** Puts blocks at poses and all others back home. Returns what moved, for an animation. */
  shift(to: Poses): readonly Moved[] {
    const moved = this.blocks.flatMap((one): readonly Moved[] => {
      const { key } = one.block;
      if (!this.#poses.has(key) && !to.has(key)) return [];
      return [{ one, from: this.#poses.get(key) ?? one.home, to: to.get(key) ?? one.home }];
    });
    for (const { one, to: target } of moved) move(one, target);
    this.#poses = to;
    return moved;
  }

  /** Puts blocks at poses and returns how they moved, without touching any other block. */
  lean(to: Poses): readonly Moved[] {
    const moved = this.blocks.flatMap((one): readonly Moved[] => {
      const target = to.get(one.block.key);
      return target === undefined ? [] : [{ one, from: one.home, to: target }];
    });
    this.place(to);
    return moved;
  }

  /** Files that fell change colour. Files over an uncertain link do not. */
  colour(fallen: boolean): void {
    for (const { block, node } of this.#blocks.values()) {
      const falls = block.kind === 'file' && block.loose && !block.leans;
      node.classList.toggle('is-fallen', fallen && falls);
    }
  }

  /** Takes the text off gaps that a block lies in front of. */
  cover(gaps: readonly string[]): void {
    for (const { block, node } of this.#blocks.values()) {
      node.classList.toggle('is-covered', gaps.includes(block.key));
    }
  }

  /** Outlines the places that pulled blocks leave under towers that only lean. */
  outline(rests: Structure['rests'], leaning: Poses): void {
    const under = rests.filter(([upper]) => leaning.has(upper)).map(([, lower]) => lower);
    for (const { block, home } of this.#blocks.values()) {
      if (block.kind !== 'changed' || !under.includes(block.key)) continue;
      const ghost = element(this.#document, 'ghost');
      ghost.style.setProperty('width', px(home.width));
      ghost.style.setProperty('height', px(home.height));
      ghost.style.setProperty('transform', transformOf(home, home));
      this.#layer.prepend(ghost);
    }
  }

  clearOutlines(): void {
    for (const ghost of this.#layer.querySelectorAll('.ghost')) ghost.remove();
  }

  /** Marks the blocks of one call site. Null clears the mark. */
  mark(site: number | null): void {
    for (const { block, node } of this.#blocks.values()) {
      node.classList.toggle('is-marked', site !== null && block.sites.includes(site));
    }
  }
}
