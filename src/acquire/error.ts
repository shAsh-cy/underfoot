import type { AcquireCode } from './contract.ts';

/** A failure with a code that every surface turns into its own sentence. */
export class AcquireError extends Error {
  readonly code: AcquireCode;
  /** Package, version, host or limit the failure is about. Untrusted text. */
  readonly subject: string;

  constructor(code: AcquireCode, subject: string) {
    super(`${code}: ${subject}`);
    this.name = 'AcquireError';
    this.code = code;
    this.subject = subject;
  }
}
