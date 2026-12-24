import PQueue from 'p-queue';

const queue = new PQueue({ concurrency: 1, interval: 20, intervalCap: 2 });
queue.addEventListener('idle', () => console.log('idle', queue.size, queue.pending));
const results = await Promise.all([
  queue.add(async () => 'first'),
  queue.add(async () => 'second', { priority: 1 }),
  queue.addAll([async () => 'third', async () => 'fourth']),
]);
await queue.onIdle();
console.log(results.flat());
