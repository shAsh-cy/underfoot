/** The state of one page. Events go in, the next state comes out, and views listen. */
export class Store<State, Event> {
  readonly #next: (state: State, event: Event) => State;
  readonly #listeners = new Set<(state: State, before: State) => void>();
  readonly #queue: Event[] = [];
  #state: State;
  #isSending = false;

  constructor(initial: State, next: (state: State, event: Event) => State) {
    this.#state = initial;
    this.#next = next;
  }

  get state(): State {
    return this.#state;
  }

  /** An event that a listener sends waits until all listeners have seen the one before it. */
  readonly send = (event: Event): void => {
    this.#queue.push(event);
    if (this.#isSending) return;
    this.#isSending = true;
    try {
      for (let next = this.#queue.shift(); next !== undefined; next = this.#queue.shift()) {
        this.#apply(next);
      }
    } finally {
      this.#isSending = false;
    }
  };

  readonly listen = (listener: (state: State, before: State) => void): void => {
    this.#listeners.add(listener);
  };

  #apply(event: Event): void {
    const before = this.#state;
    this.#state = this.#next(before, event);
    if (this.#state === before) return;
    for (const listener of this.#listeners) listener(this.#state, before);
  }
}
