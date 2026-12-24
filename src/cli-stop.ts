/** Ends a run. The message is one plain sentence for the user, and can hold text from the input. */
export class Stop extends Error {
  /** `usage` is a mistake in the command, `unfinished` is everything else. */
  readonly because: 'usage' | 'unfinished';

  constructor(because: 'usage' | 'unfinished', sentence: string) {
    super(sentence);
    this.name = 'Stop';
    this.because = because;
  }
}
