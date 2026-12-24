import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

export interface Comment {
  readonly id: number;
  readonly body: string;
  readonly user: { readonly type: 'Bot' | 'User' };
}

interface Received {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
}

const ISSUE = '/repos/octo-org/shop/issues';

async function bodyOf(request: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of request) text += String(chunk);
  return (JSON.parse(text) as { readonly body: string }).body;
}

/** The three endpoints of GitHub that the Action uses, with a record of every request. */
export class FakeApi {
  readonly url: string;
  readonly received: Received[] = [];
  comments: Comment[] = [];
  /** Answers with this status instead, by method. */
  readonly failing = new Map<string, number>();
  readonly #server = createServer((request, response) => {
    void this.#answer(request, response);
  });

  constructor(port: number) {
    this.url = `http://127.0.0.1:${port}`;
    this.#server.listen(port, '127.0.0.1');
  }

  close(): void {
    this.#server.closeAllConnections();
    this.#server.close();
  }

  reset(): void {
    this.received.length = 0;
    this.comments = [];
    this.failing.clear();
  }

  get calls(): readonly string[] {
    return this.received.map(({ method, url }) => `${method} ${url.replace(ISSUE, '')}`);
  }

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { method = '', url = '', headers } = request;
    this.received.push({ method, url, authorization: headers.authorization });
    const [status, value] = this.failing.has(method)
      ? [this.failing.get(method) ?? 500, { message: 'no' }]
      : await this.#handle(request, method, new URL(url, this.url));
    /** To this server, so that a redirect that is followed shows up in the record. */
    const redirect = status === 302 ? { location: `${this.url}/elsewhere` } : {};
    response.writeHead(status, { 'content-type': 'application/json', ...redirect });
    response.end(JSON.stringify(value));
  }

  async #handle(
    request: IncomingMessage,
    method: string,
    { pathname, searchParams }: URL,
  ): Promise<readonly [number, unknown]> {
    if (method === 'GET' && pathname === `${ISSUE}/41/comments`) {
      const size = Number(searchParams.get('per_page') ?? 30);
      const page = Number(searchParams.get('page') ?? 1);
      return [200, this.comments.slice((page - 1) * size, page * size)];
    }
    if (method === 'POST' && pathname === `${ISSUE}/41/comments`) {
      const comment: Comment = {
        id: 1_000 + this.comments.length,
        body: await bodyOf(request),
        user: { type: 'Bot' },
      };
      this.comments.push(comment);
      return [201, comment];
    }
    const id = Number(pathname.replace(`${ISSUE}/comments/`, ''));
    const index = this.comments.findIndex((one) => one.id === id);
    const known = this.comments[index];
    if (method !== 'PATCH' || known === undefined) return [404, { message: 'Not Found' }];
    this.comments[index] = { ...known, body: await bodyOf(request) };
    return [200, this.comments[index]];
  }
}
