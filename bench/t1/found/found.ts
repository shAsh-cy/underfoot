/** A program in which a change runs. The old version holds `OLD` where the new one holds `NEW`. */
export interface Found {
  readonly title: string;
  readonly files: Readonly<Record<string, string>>;
  /** The new version, when it differs in more than `OLD`. */
  readonly after?: Readonly<Record<string, string>>;
  /** The file of the user. It prints something that depends on the change. */
  readonly user: string;
  /** The line of the user whose call runs the change. Without it, any call site can tell. */
  readonly line?: number;
  /** True when a warning about code that cannot be followed is as good as a path. */
  readonly isOpen?: boolean;
}
