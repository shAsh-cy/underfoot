import { createDraft, enablePatches, finishDraft, produce, produceWithPatches } from 'immer';

enablePatches();
const base = [{ title: 'Learn', done: true }, { title: 'Try', done: false }];
const next = produce(base, (draft) => {
  draft[1].done = true;
  draft.push({ title: 'Tweet' });
});
console.log(next.length, base[0] === next[0]);
console.log(produceWithPatches({ a: { b: 1 } }, (draft) => { draft.a.b = 2; delete draft.c; })[1]);
const draft = createDraft({ x: 1 });
draft.x = 2;
console.log(finishDraft(draft));
