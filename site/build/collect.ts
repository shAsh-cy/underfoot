/** Collects what the pages show from files of the repository. A missing file is never filled in. */
import { RESULT_VERSION, type Report } from '../../src/core/result.ts';
import { REPORT_URL } from '../../src/product.ts';
import { renderComment } from '../../src/render/comment.ts';
import { encodeShare } from '../../src/render/share.ts';
import answer from '../data/answer.json' with { type: 'json' };
import { EXAMPLES } from '../data/examples.ts';
import { type Pin, pinFor, workflowText } from '../data/workflow.ts';
import type { HomeContent, Measured, RecordedAnswer } from '../pages/content.ts';
import { pathOf } from '../pages/frame.ts';
import type { View } from '../views/node.ts';
import { markdownViews } from './markdown.ts';

/** Text of a file, from the root of the repository. Null when there is none. */
export type Read = (path: string) => string | null;

interface RecordedCase {
  readonly id: string;
  readonly package: string;
  readonly from: string;
  readonly to: string;
  readonly behaviour: {
    readonly script: string;
    readonly before: string;
    readonly after: string;
  } | null;
}

function parsed<Value>(read: Read, path: string): Value | null {
  const text = read(path);
  return text === null ? null : (JSON.parse(text) as Value);
}

export const measuredFrom = (read: Read): Measured => ({
  planted: parsed(read, 'bench/results/t1.json'),
  reality: parsed(read, 'bench/results/t2.json'),
  releases: parsed(read, 'bench/results/t3.json'),
  yields: parsed(read, 'bench/results/t4.json'),
  known: parsed(read, 'bench/known-failures.json') ?? [],
});

/** The recorded case has both outputs, and its script has the call. */
export function answerFrom(read: Read): RecordedAnswer {
  const cases = parsed<readonly RecordedCase[]>(read, 'bench/t3/cases.json') ?? [];
  const found = cases.find((one) => one.id === answer.case);
  const behaviour = found?.behaviour ?? null;
  if (found === undefined || behaviour === null) throw new Error(`no case ${answer.case}`);
  const script = read(`bench/t3/scripts/${behaviour.script}`) ?? '';
  const call = /console\.log\((.*)\);/.exec(script)?.[1];
  if (call === undefined) throw new Error(`no call in ${behaviour.script}`);
  return {
    name: found.package,
    from: found.from,
    to: found.to,
    call,
    before: behaviour.before,
    after: behaviour.after,
    unit: answer.unit,
    file: answer.file,
    removed: answer.before,
    added: answer.after,
  };
}

/** What the Action would write on a pull request with the first example in it. */
function commentFrom(fragment: string): readonly View[] {
  const report: Report = { version: RESULT_VERSION, results: [EXAMPLES[0].result], skipped: [] };
  const text = renderComment(report, () => `${REPORT_URL}#${fragment}`);
  return markdownViews(text, (address) =>
    address.startsWith(REPORT_URL) ? pathOf(address) : address,
  );
}

export async function homeFrom(
  read: Read,
  posterMark: string,
  pin: Pin = pinFor(undefined),
): Promise<HomeContent> {
  const fragments = await Promise.all(EXAMPLES.map(({ result }) => encodeShare(result)));
  return {
    examples: EXAMPLES,
    fragments,
    posterMark,
    answer: answerFrom(read),
    comment: commentFrom(fragments[0] ?? ''),
    measured: measuredFrom(read),
    workflow: { text: workflowText(pin), isReal: pin.isReal },
  };
}
