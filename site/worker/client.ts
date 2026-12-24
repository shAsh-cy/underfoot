/** The page's side of the protocol. Starts the worker when it is first needed. */
import type { Ask, Kind, Problem, Questions, Reply, Step } from './protocol.ts';

/** The part of a worker that is used, so that tests can bring their own. */
export interface WorkerLike {
  readonly postMessage: (message: Ask) => void;
  readonly terminate: () => void;
  onmessage: ((event: MessageEvent<Reply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export class EngineError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.code);
    this.name = 'EngineError';
    this.problem = problem;
  }
}

interface Waiting {
  readonly resolve: (answer: Questions[Kind]['answer']) => void;
  readonly reject: (error: EngineError) => void;
  readonly onStep: (step: Step) => void;
}

export class EngineClient {
  readonly #create: () => WorkerLike;
  readonly #waiting = new Map<number, Waiting>();
  #worker: WorkerLike | null = null;
  #last = 0;

  constructor(create: () => WorkerLike) {
    this.#create = create;
  }

  /** Loads the engine ahead of the first question. */
  start(): WorkerLike {
    if (this.#worker !== null) return this.#worker;
    const worker = this.#create();
    worker.onmessage = ({ data }) => this.#receive(data);
    worker.onerror = () => this.#stop({ code: 'engine', subject: '' });
    this.#worker = worker;
    return worker;
  }

  ask<One extends Kind>(
    kind: One,
    input: Questions[One]['input'],
    onStep: (step: Step) => void = () => undefined,
  ): Promise<Questions[One]['answer']> {
    this.#last += 1;
    const id = this.#last;
    const answer = new Promise<Questions[Kind]['answer']>((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject, onStep });
    });
    this.start().postMessage({ id, kind, input } as Ask);
    return answer as Promise<Questions[One]['answer']>;
  }

  /** An analysis cannot be interrupted, so the whole worker ends. The next question starts one. */
  cancel(): void {
    this.#stop({ code: 'cancelled', subject: '' });
  }

  #stop(problem: Problem): void {
    this.#worker?.terminate();
    this.#worker = null;
    const waiting = [...this.#waiting.values()];
    this.#waiting.clear();
    for (const one of waiting) one.reject(new EngineError(problem));
  }

  #receive(reply: Reply): void {
    const one = this.#waiting.get(reply.id);
    if (one === undefined) return;
    if (reply.type === 'step') {
      one.onStep(reply.step);
      return;
    }
    this.#waiting.delete(reply.id);
    if (reply.type === 'done') one.resolve(reply.answer);
    else one.reject(new EngineError(reply.problem));
  }
}
