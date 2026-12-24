/** The worker. It fetches, unpacks and compares, so that the page never waits. */
import type { Ask, Reply } from './protocol.ts';
import { answerTo, createService, problemOf } from './service.ts';

const post = (reply: Reply): void => self.postMessage(reply);

const service = createService({
  fetch: (url, init) => fetch(url, init),
  now: () => performance.now(),
});

async function serve({ id, kind, input }: Ask): Promise<void> {
  try {
    const answer = await answerTo(service, kind, input, (step) => post({ id, type: 'step', step }));
    post({ id, type: 'done', answer });
  } catch (error) {
    post({ id, type: 'failed', problem: problemOf(error) });
  }
}

self.addEventListener('message', (event: MessageEvent<Ask>) => void serve(event.data));
