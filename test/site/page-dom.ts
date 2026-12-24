/** A page made of plain objects. It knows as much of a browser as the page scripts use. */
import { draw } from '../../site/dom.ts';
import type { View } from '../../site/views/node.ts';

type Listener = (event: FakeEvent) => void;
type Child = FakeElement | string;

export interface FakeEvent {
  readonly type: string;
  readonly target: FakeElement;
  readonly preventDefault: () => void;
  readonly [more: string]: unknown;
}

const PART = /([#.]?)([\w-]+)|\[([\w-]+)\]/g;

/** Knows a tag, `#id`, `.class` and `[attribute]`, together and below each other. */
function fits(element: FakeElement, simple: string): boolean {
  return [...simple.matchAll(PART)].every(([, mark, name = '', attribute]) => {
    if (attribute !== undefined) return element.hasAttribute(attribute);
    if (mark === '#') return element.getAttribute('id') === name;
    return mark === '.' ? element.classList.contains(name) : element.tag === name;
  });
}

function matches(element: FakeElement, selector: string): boolean {
  const parts = selector.split(' ');
  const last = parts.pop() ?? '';
  if (!fits(element, last)) return false;
  const above = parts.join(' ');
  return above === '' || (element.parentNode?.closest(above) ?? null) !== null;
}

class ClassList {
  readonly #of: FakeElement;
  constructor(of: FakeElement) {
    this.#of = of;
  }
  contains(name: string): boolean {
    return (this.#of.getAttribute('class') ?? '').split(' ').includes(name);
  }
  toggle(name: string, on: boolean): void {
    const others = (this.#of.getAttribute('class') ?? '').split(' ').filter((one) => one !== name);
    this.#of.setAttribute('class', [...others, ...(on ? [name] : [])].join(' '));
  }
}

function datasetOf(element: FakeElement): Record<string, string | undefined> {
  return new Proxy<Record<string, string | undefined>>(
    {},
    {
      get: (_, key) => element.getAttribute(`data-${String(key)}`) ?? undefined,
      set: (_, key, value) => {
        element.setAttribute(`data-${String(key)}`, String(value));
        return true;
      },
      deleteProperty: (_, key) => {
        element.removeAttribute(`data-${String(key)}`);
        return true;
      },
    },
  );
}

export class FakeElement {
  readonly tag: string;
  readonly ownerDocument: FakeDocument;
  readonly classList = new ClassList(this);
  readonly dataset = datasetOf(this);
  readonly styles = new Map<string, string>();
  readonly style = {
    setProperty: (name: string, value: string): void => void this.styles.set(name, value),
    removeProperty: (name: string): void => void this.styles.delete(name),
  };
  readonly #attributes = new Map<string, string>();
  readonly #listeners = new Map<string, Listener[]>();
  readonly #typed = new Map<'value' | 'checked', string | boolean>();
  parentNode: FakeElement | null = null;
  childNodes: Child[] = [];
  box = { x: 0, y: 0, top: 0, width: 100, height: 100 };
  animations = 0;
  scrolls = 0;

  constructor(tag: string, document: FakeDocument) {
    this.tag = tag;
    this.ownerDocument = document;
  }

  getAttribute = (name: string): string | null => this.#attributes.get(name) ?? null;
  hasAttribute = (name: string): boolean => this.#attributes.has(name);
  setAttribute = (name: string, value: string): void => void this.#attributes.set(name, value);
  removeAttribute = (name: string): void => void this.#attributes.delete(name);
  #switch(name: string, on: boolean): void {
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
  }

  get id(): string {
    return this.getAttribute('id') ?? '';
  }
  get hidden(): boolean {
    return this.hasAttribute('hidden');
  }
  set hidden(on: boolean) {
    this.#switch('hidden', on);
  }
  get disabled(): boolean {
    return this.hasAttribute('disabled');
  }
  set disabled(on: boolean) {
    this.#switch('disabled', on);
  }
  get value(): string {
    const start = this.tag === 'textarea' ? this.textContent : this.getAttribute('value');
    return String(this.#typed.get('value') ?? start ?? '');
  }
  set value(text: string) {
    this.#typed.set('value', text);
  }
  get checked(): boolean {
    return this.#typed.get('checked') === true;
  }
  set checked(on: boolean) {
    this.#typed.set('checked', on);
  }
  get hash(): string {
    return /#.*/.exec(this.getAttribute('href') ?? '')?.[0] ?? '';
  }
  get textContent(): string {
    return this.childNodes.map((one) => (typeof one === 'string' ? one : one.textContent)).join('');
  }
  set textContent(text: string) {
    this.replaceChildren(text);
  }
  get children(): readonly FakeElement[] {
    return this.childNodes.filter((one) => typeof one !== 'string');
  }
  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  append(...nodes: readonly Child[]): void {
    for (const node of nodes) if (typeof node !== 'string') node.parentNode = this;
    this.childNodes.push(...nodes);
  }
  replaceChildren(...nodes: readonly Child[]): void {
    this.childNodes = [];
    this.append(...nodes);
  }
  querySelectorAll(selector: string): readonly FakeElement[] {
    return this.children.flatMap((one) => [
      ...(matches(one, selector) ? [one] : []),
      ...one.querySelectorAll(selector),
    ]);
  }
  querySelector = (selector: string): FakeElement | null =>
    this.querySelectorAll(selector)[0] ?? null;
  closest(selector: string): FakeElement | null {
    return matches(this, selector) ? this : (this.parentNode?.closest(selector) ?? null);
  }
  contains(other: FakeElement): boolean {
    return other === this || (other.parentNode !== null && this.contains(other.parentNode));
  }

  addEventListener(name: string, listener: Listener, { once = false } = {}): void {
    const kept: Listener = (event) => {
      if (once)
        this.#listeners.set(
          name,
          this.#of(name).filter((one) => one !== kept),
        );
      listener(event);
    };
    this.#listeners.set(name, [...this.#of(name), kept]);
  }
  #of = (name: string): Listener[] => this.#listeners.get(name) ?? [];

  /** Sends an event up the page. Tells whether the page has taken over what a browser does. */
  send(type: string, more: object = {}): boolean {
    let isTaken = false;
    const preventDefault = (): void => {
      isTaken = true;
    };
    const event: FakeEvent = { ...more, type, target: this, preventDefault };
    for (let one: FakeElement | null = this; one !== null; one = one.parentNode) {
      for (const listener of one.#of(type)) listener(event);
    }
    return isTaken;
  }
  click(): boolean {
    return !this.disabled && this.send('click');
  }
  focus(): void {
    this.ownerDocument.activeElement = this;
    this.send('focusin');
  }
  animate(): void {
    this.animations += 1;
  }
  scrollIntoView(): void {
    this.scrolls += 1;
  }
  setPointerCapture(): void {}
  getBoundingClientRect = (): FakeElement['box'] => this.box;
}

export class FakeDocument extends FakeElement {
  title = 'Report';
  activeElement: FakeElement | null = null;

  constructor(views: readonly View[]) {
    super('html', undefined as unknown as FakeDocument);
    this.append(
      ...views.map((view) => draw(this as unknown as Document, view) as unknown as Child),
    );
  }
  createElement = (tag: string): FakeElement => new FakeElement(tag, this);
  createTextNode = (text: string): string => text;

  /** The one element that a test talks about. */
  the(selector: string): FakeElement {
    const found = this.querySelector(selector);
    if (found === null) throw new Error(`the page has no ${selector}`);
    return found;
  }
}
