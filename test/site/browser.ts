/** Opens a page script on a page made of plain objects, with an engine and a scene to look into. */
import { vi } from 'vitest';
import type { Block, SceneOptions, Structure } from '../../site/scene/contract.ts';
import type { View } from '../../site/views/node.ts';
import type { EngineClient, WorkerLike } from '../../site/worker/client.ts';
import type { Ask, Kind, Problem, Questions, Reply, Step } from '../../site/worker/protocol.ts';
import { FakeDocument, FakeElement } from './page-dom.ts';

export class FakeWorker implements WorkerLike {
  readonly asked: Ask[] = [];
  isOver = false;
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  readonly postMessage = (message: Ask): void => void this.asked.push(message);
  readonly terminate = (): void => {
    this.isOver = true;
  };
  reply(reply: Reply): void {
    this.onmessage?.({ data: reply } as MessageEvent<Reply>);
  }
}

/** Everything that the page asked for, in all workers that it started. */
export class FakeEngine {
  readonly workers: FakeWorker[] = [];
  readonly client: EngineClient;

  /** The class comes from the same modules as the page, so that the page knows its errors. */
  constructor(Client: typeof EngineClient) {
    this.client = new Client(() => {
      const worker = new FakeWorker();
      this.workers.push(worker);
      return worker;
    });
  }

  #last(kind: Kind): readonly [FakeWorker, number] {
    for (const worker of this.workers.toReversed()) {
      const found = worker.asked.findLast((one) => one.kind === kind);
      if (found !== undefined) return [worker, found.id];
    }
    throw new Error(`nobody asked for ${kind}`);
  }
  asked(kind: Kind): readonly Ask['input'][] {
    return this.workers.flatMap(({ asked }) =>
      asked.filter((one) => one.kind === kind).map(({ input }) => input),
    );
  }
  step(step: Step): void {
    const [worker, id] = this.#last('check');
    worker.reply({ id, type: 'step', step });
  }
  async answer<One extends Kind>(kind: One, answer: Questions[One]['answer']): Promise<void> {
    const [worker, id] = this.#last(kind);
    worker.reply({ id, type: 'done', answer });
    await settled();
  }
  async refuse(kind: Kind, code: Problem['code'], subject = ''): Promise<void> {
    const [worker, id] = this.#last(kind);
    worker.reply({ id, type: 'failed', problem: { code, subject } });
    await settled();
  }
}

/** Writes down what the page tells the scene, and lets a test speak for it. */
export class FakeScene {
  readonly told: string[] = [];
  options: SceneOptions | null = null;
  shown: Structure | null = null;

  readonly mount = (options: SceneOptions) => {
    this.options = options;
    const note =
      (name: string) =>
      (value?: unknown): void =>
        void this.told.push(value === undefined ? name : `${name} ${String(value)}`);
    return {
      show: (structure: Structure, isDown = false): void => {
        this.shown = structure;
        this.told.push(isDown ? 'show down' : 'show');
      },
      stage: note('stage'),
      pull: note('pull'),
      restore: note('restore'),
      setGravity: note('gravity'),
      select: note('select'),
      destroy: note('destroy'),
    };
  };
  phase(phase: Parameters<SceneOptions['onPhase']>[0]): void {
    this.options?.onPhase(phase);
  }
  pick(sites: readonly number[]): void {
    this.options?.onPick({ sites } as Block);
  }
}

export const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
};

interface Setting {
  readonly hash?: string;
  readonly lessMotion?: boolean;
  readonly isVisited?: boolean;
  readonly onLine?: boolean;
}

export interface Opened {
  readonly page: FakeDocument;
  readonly engine: FakeEngine;
  readonly scene: FakeScene;
  readonly inView: (id: string) => void;
  /** Tells the page that a question about the screen has another answer now. */
  readonly screen: { readonly turn: () => void };
  readonly text: (selector: string) => string;
}

/** `load` imports the script of the page after the page is there. */
export async function openPage(
  views: readonly View[],
  load: () => Promise<unknown>,
  { hash = '', lessMotion = false, isVisited = false, onLine = true }: Setting = {},
): Promise<Opened> {
  const [page, scene] = [new FakeDocument(views), new FakeScene()];
  const turns: (() => void)[] = [];
  const watchers: ((entries: readonly object[]) => void)[] = [];
  const storage = new Map(isVisited ? [['opened', 'yes']] : []);
  const kinds = ['', 'Input', 'TextArea', 'Button', 'Form', 'FieldSet', 'Anchor'];
  const globals = {
    ...Object.fromEntries(kinds.map((kind) => [`HTML${kind}Element`, FakeElement])),
    Element: FakeElement,
    document: page,
    location: { hash, search: '', reload: vi.fn() },
    navigator: { onLine, clipboard: { writeText: vi.fn(async () => undefined) } },
    matchMedia: (query: string) => ({
      matches: query.includes('reduce') ? lessMotion : query.includes('hover'),
      addEventListener: (_: string, listener: () => void) => void turns.push(listener),
    }),
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    getComputedStyle: (one: FakeElement) => ({ translate: one.styles.get('translate') ?? 'none' }),
    addEventListener: vi.fn(),
    IntersectionObserver: class {
      constructor(watch: (entries: readonly object[]) => void) {
        watchers.push(watch);
      }
      observe(): void {}
    },
  };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  vi.resetModules();
  const { EngineClient: Client } = await import('../../site/worker/client.ts');
  const engine = new FakeEngine(Client);
  vi.doMock('../../site/worker/start.ts', () => ({ startEngine: () => engine.client }));
  vi.doMock('../../site/scene/scene.ts', () => ({ mountScene: scene.mount }));
  await load();
  return {
    page,
    engine,
    scene,
    screen: { turn: () => turns.forEach((listener) => void listener()) },
    text: (selector) => page.the(selector).textContent,
    inView: (id) => {
      const target = page.the(`#${id}`);
      for (const watch of watchers) watch([{ isIntersecting: true, target }]);
    },
  };
}
