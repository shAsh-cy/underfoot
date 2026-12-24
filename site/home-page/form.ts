/** The form, as an object with values and sentences. */
import { FORM } from '../copy.ts';
import { fill, need } from '../dom.ts';
import type { FieldName, Notice } from '../problems.ts';
import { h } from '../views/node.ts';
import type { Check, Versions } from '../worker/protocol.ts';

/** The two newest versions, for a reader who has only named the package. */
export function suggested({ versions, latest }: Versions): readonly [string, string] | null {
  const newest = latest === null ? versions.length - 1 : versions.indexOf(latest);
  const [from, to] = [versions[newest - 1], versions[newest]];
  return from === undefined || to === undefined ? null : [from, to];
}

export interface FormEvents {
  readonly onFirstFocus: () => void;
  readonly onType: () => void;
  readonly onPackage: (name: string) => void;
  readonly onSubmit: () => void;
}

export class CheckForm {
  readonly #form: HTMLFormElement;
  readonly #fields: Readonly<Record<FieldName, HTMLInputElement | HTMLTextAreaElement>>;
  readonly #submit: HTMLButtonElement;
  readonly #notice: HTMLElement;
  readonly #versions: HTMLElement;

  constructor(form: HTMLFormElement, events: FormEvents) {
    this.#form = form;
    this.#fields = {
      package: need(form, '#field-package', HTMLInputElement),
      from: need(form, '#field-from', HTMLInputElement),
      to: need(form, '#field-to', HTMLInputElement),
      code: need(form, '#field-code', HTMLTextAreaElement),
    };
    this.#submit = need(form, '#submit', HTMLButtonElement);
    this.#notice = need(form, '#notice', HTMLElement);
    this.#versions = need(form, '#versions', HTMLElement);
    form.addEventListener('focusin', events.onFirstFocus, { once: true });
    form.addEventListener('input', events.onType);
    this.#fields.package.addEventListener('change', () => events.onPackage(this.values.name));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      events.onSubmit();
    });
  }

  get values(): Check {
    const { package: name, from, to, code } = this.#fields;
    return {
      name: name.value.trim(),
      from: from.value.trim(),
      to: to.value.trim(),
      code: code.value,
    };
  }

  set values({ name, from, to, code }: Check) {
    this.#fields.package.value = name;
    this.#fields.from.value = from;
    this.#fields.to.value = to;
    this.#fields.code.value = code;
  }

  /** Newest first. Versions of another package make way for the two newest ones of this one. */
  offer(known: Versions): void {
    const options = known.versions.toReversed().map((value) => h('option', { value }));
    fill(this.#versions, ...options);
    const { from, to } = this.values;
    const isKnown = (version: string): boolean => known.versions.includes(version);
    const pair = suggested(known);
    if (pair === null || isKnown(from) || isKnown(to)) return;
    [this.#fields.from.value, this.#fields.to.value] = pair;
  }

  clearCode(): void {
    this.#fields.code.value = '';
  }

  say(notice: Notice | null): void {
    const { text = '', field = null } = notice ?? {};
    fill(this.#notice, text);
    for (const [name, input] of Object.entries(this.#fields)) {
      input.setAttribute('aria-invalid', String(name === field));
    }
    if (field !== null) this.#notice.dataset.field = field;
    else delete this.#notice.dataset.field;
  }

  focus(field: FieldName): void {
    this.#fields[field].focus();
  }

  /** While a check runs, the same button stops it. */
  setRunning(isRunning: boolean): void {
    this.#form.dataset.running = String(isRunning);
    this.#submit.textContent = isRunning ? FORM.cancel : FORM.submit;
  }
}
