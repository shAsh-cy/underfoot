/** Loaded before a shipped program: it answers for the registry from the file `ANSWERS` names. */
import { readFileSync } from 'node:fs';
import type { Answers } from './answers.ts';

const answers = JSON.parse(readFileSync(process.env.ANSWERS ?? '', 'utf8')) as Answers;

globalThis.fetch = async (input) => {
  const found = answers[String(input)];
  if (found === undefined) return new Response('', { status: 404 });
  return new Response(Buffer.from(found.body, 'base64'), {
    headers: { 'content-type': found.type },
  });
};
