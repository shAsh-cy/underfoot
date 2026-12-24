/** A page made of plain objects, with a clock that only moves when a test moves it. */

interface Timer {
  readonly at: number;
  readonly run: (now: number) => void;
}

type Listener = (event: object) => void;

class FakeAnimation {
  #resolve: (value: unknown) => void = () => undefined;
  readonly finished = new Promise((resolve) => {
    this.#resolve = resolve;
  });
  readonly finish = (): void => this.#resolve(this);
}

class ClassList {
  readonly #names = new Set<string>();
  add(name: string): void {
    this.#names.add(name);
  }
  remove(name: string): void {
    this.#names.delete(name);
  }
  contains(name: string): boolean {
    return this.#names.has(name);
  }
  toggle(name: string, on = !this.#names.has(name)): void {
    if (on) this.add(name);
    else this.remove(name);
  }
  set(names: string): void {
    this.#names.clear();
    for (const name of names.split(' ').filter((one) => one !== '')) this.#names.add(name);
  }
  toString(): string {
    return [...this.#names].join(' ');
  }
}

export class FakeElement {
  readonly ownerDocument: FakeDocument;
  readonly classList = new ClassList();
  readonly styles = new Map<string, string>();
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly listeners = new Map<string, Listener[]>();
  readonly style = {
    setProperty: (name: string, value: string): void => void this.styles.set(name, value),
  };
  children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  textContent = '';
  clientWidth = 820;
  clientHeight = 768;

  constructor(document: FakeDocument) {
    this.ownerDocument = document;
  }

  set className(names: string) {
    this.classList.set(names);
  }
  get className(): string {
    return this.classList.toString();
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  append(...nodes: FakeElement[]): void {
    this.#insert(this.children.length, nodes);
  }
  prepend(...nodes: FakeElement[]): void {
    this.#insert(0, nodes);
  }
  before(node: FakeElement): void {
    const parent = this.parentNode;
    if (parent !== null) parent.#insert(parent.children.indexOf(this), [node]);
  }
  #insert(at: number, nodes: readonly FakeElement[]): void {
    for (const node of nodes) {
      node.remove();
      node.parentNode = this;
    }
    this.children.splice(at, 0, ...nodes);
  }
  remove(): void {
    if (this.parentNode === null) return;
    this.parentNode.children = this.parentNode.children.filter((one) => one !== this);
    this.parentNode = null;
  }
  replaceChildren(...nodes: FakeElement[]): void {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  /** Only the selector `.name` is known here. */
  querySelectorAll(selector: string): FakeElement[] {
    const name = selector.slice(1);
    return this.children.flatMap((child) => [
      ...(child.classList.contains(name) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  closest(selector: string): FakeElement | null {
    if (this.classList.contains(selector.slice(1))) return this;
    return this.parentNode?.closest(selector) ?? null;
  }
  cloneNode(): FakeElement {
    const copy = new FakeElement(this.ownerDocument);
    copy.className = this.className;
    for (const [name, value] of this.styles) copy.styles.set(name, value);
    return copy;
  }
  animate(_frames: unknown, options: { duration: number; delay?: number }): FakeAnimation {
    const animation = new FakeAnimation();
    this.ownerDocument.page.later(animation.finish, options.duration + (options.delay ?? 0));
    this.ownerDocument.page.animations += 1;
    return animation;
  }
  getBoundingClientRect(): { left: number; top: number } {
    return { left: 0, top: 0 };
  }
  setPointerCapture(): void {}
  addEventListener(name: string, listener: Listener): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  removeEventListener(name: string, listener: Listener): void {
    this.listeners.set(
      name,
      (this.listeners.get(name) ?? []).filter((one) => one !== listener),
    );
  }
  send(name: string, event: object = {}): void {
    for (const listener of this.listeners.get(name) ?? []) listener({ type: name, ...event });
  }
}

class FakeDocument extends FakeElement {
  readonly page: FakePage;
  hidden = false;
  constructor(page: FakePage) {
    super(undefined as unknown as FakeDocument);
    this.page = page;
  }
  get defaultView(): FakePage {
    return this.page;
  }
  createElement(): FakeElement {
    return new FakeElement(this);
  }
  getSelection(): null {
    return null;
  }
}

type Observe = (entries: readonly { readonly isIntersecting: boolean }[]) => void;

function observer(observers: Observe[]) {
  return class {
    constructor(callback: Observe) {
      observers.push(callback);
    }
    observe(): void {}
    disconnect(): void {
      observers.length = 0;
    }
  };
}

const FRAME = 1000 / 60;

export interface PageOptions {
  readonly lessMotion?: boolean;
  /** Real time that one frame takes. */
  readonly frame?: number;
}

/** Stands in for the window. */
export class FakePage {
  readonly document = new FakeDocument(this);
  readonly events = new FakeElement(this.document);
  readonly views: Observe[] = [];
  readonly sizes: Observe[] = [];
  readonly IntersectionObserver = observer(this.views);
  readonly ResizeObserver = observer(this.sizes);
  readonly performance = { now: (): number => this.#now };
  readonly matchMedia: () => { readonly matches: boolean };
  animations = 0;
  readonly #frame: number;
  #now = 0;
  #next = 1;
  readonly #timers = new Map<number, Timer>();

  constructor({ lessMotion = false, frame = FRAME }: PageOptions = {}) {
    this.matchMedia = () => ({ matches: lessMotion });
    this.#frame = frame;
  }

  later(run: (now: number) => void, ms: number): number {
    this.#next += 1;
    this.#timers.set(this.#next, { at: this.#now + ms, run });
    return this.#next;
  }
  readonly setTimeout = (run: () => void, ms: number): number => this.later(run, ms);
  readonly clearTimeout = (id: number): void => void this.#timers.delete(id);
  readonly requestAnimationFrame = (run: (now: number) => void): number =>
    this.later(run, this.#frame);
  readonly cancelAnimationFrame = (id: number): void => void this.#timers.delete(id);
  readonly requestIdleCallback = (run: () => void): number => this.later(run, 1);
  readonly getComputedStyle = () => ({
    getPropertyValue: (name: string): string => (name === '--scene-turf' ? ' 112px' : ''),
  });
  addEventListener(name: string, listener: Listener): void {
    this.events.addEventListener(name, listener);
  }
  removeEventListener(name: string, listener: Listener): void {
    this.events.removeEventListener(name, listener);
  }

  /** Moves the clock, one timer at a time, and lets promises settle in between. */
  async advance(ms: number): Promise<void> {
    const end = this.#now + ms;
    for (;;) {
      await new Promise((resolve) => setImmediate(resolve));
      const [first] = [...this.#timers].toSorted(([, left], [, right]) => left.at - right.at);
      if (first === undefined || first[1].at > end) break;
      this.#timers.delete(first[0]);
      this.#now = Math.max(this.#now, first[1].at);
      first[1].run(this.#now);
    }
    this.#now = end;
  }

  get waiting(): number {
    return this.#timers.size;
  }

  host(): FakeElement {
    return new FakeElement(this.document);
  }
}
