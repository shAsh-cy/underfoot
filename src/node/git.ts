import { execFile } from 'node:child_process';
import path from 'node:path';
import { byCodeUnit } from '../acquire/order.ts';
import { LIMITS } from '../product.ts';
import type { Git } from './contract.ts';

const COMMIT = /^[0-9a-f]{7,64}$|^HEAD(?:\^[0-9]?)?$/;
const FULL_HASH = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const LOCKFILE =
  /^(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/;
const MOST_BYTES = LIMITS.lockfileBytes + 1024;

/** git is missing, refused, or was given something that it must not see. */
export class GitError extends Error {
  constructor(why: string) {
    super(why);
    this.name = 'GitError';
  }
}

/**
 * Settings that win over the configuration of the repository, which may come from a stranger.
 * Each of the settings that are replaced here can name a program that git runs.
 */
const SAFE_CONFIG = [
  'core.fsmonitor=false',
  'core.hooksPath=/dev/null',
  'core.pager=cat',
  'core.sshCommand=false',
  'core.gitProxy=',
  'credential.helper=',
  'diff.external=',
  'protocol.allow=never',
];

const ENVIRONMENT: Readonly<Record<string, string>> = {
  LC_ALL: 'C',
  // A partial clone would otherwise fetch missing files, through programs from its settings.
  GIT_ALLOW_PROTOCOL: '',
  GIT_NO_LAZY_FETCH: '1',
  GIT_LITERAL_PATHSPECS: '1',
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_TERMINAL_PROMPT: '0',
};

/** Variables that name programs or point git at another repository. */
const DROPPED = [
  'GIT_ASKPASS',
  'GIT_DIR',
  'GIT_EXTERNAL_DIFF',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_PAGER',
  'GIT_PROXY_COMMAND',
  'GIT_SSH',
  'GIT_SSH_COMMAND',
  'GIT_WORK_TREE',
];

function environment(): NodeJS.ProcessEnv {
  const all: NodeJS.ProcessEnv = { ...process.env };
  for (const name of DROPPED) delete all[name];
  return { ...all, ...ENVIRONMENT };
}

/** A plain sentence for the reader. The output of git is not repeated, because it is not ours. */
function reasonFor(code: unknown, errors: string): string {
  if (code === 'ENOENT') return 'git is not installed';
  if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
    return 'the output of git is over the size limit';
  return errors.includes('dubious ownership')
    ? 'git does not trust this folder, because another user owns it'
    : 'git could not read this repository';
}

function run(root: string, args: readonly string[]): Promise<string> {
  const config = SAFE_CONFIG.flatMap((setting) => ['-c', setting]);
  const all = ['--no-pager', ...config, '-C', root, ...args];
  const options = {
    // On Windows a program is looked up in the working folder first, and the repository could
    // hold a `git.exe`. So git starts in the folder of Node and gets the repository with `-C`.
    cwd: path.dirname(process.execPath),
    encoding: 'utf8',
    env: environment(),
    killSignal: 'SIGKILL',
    maxBuffer: MOST_BYTES,
    shell: false,
    timeout: LIMITS.gitMs,
    windowsHide: true,
  } as const;
  return new Promise((resolve, reject) => {
    execFile('git', all, options, (error, stdout, stderr) => {
      if (error === null) resolve(stdout);
      else reject(new GitError(reasonFor(error.code, stderr)));
    });
  });
}

function checkedCommit(commit: string): string {
  if (!COMMIT.test(commit)) throw new GitError('this is not a commit');
  return commit;
}

/** Whether git would take the text for something else than the name of a branch. */
function checkedBranch(branch: string): string {
  if (branch === '' || branch.startsWith('-') || /[\p{Cc}\s:?*[\\^~]|\.\.|@\{/u.test(branch)) {
    throw new GitError('this is not a branch name');
  }
  return branch;
}

const baseName = (file: string): string => file.slice(file.lastIndexOf('/') + 1);

const isLockfile = (file: string): boolean =>
  LOCKFILE.test(baseName(file)) && !file.split('/').includes('node_modules');

/** The hash of one plain file in a commit. Null for a link, a folder and a missing path. */
async function findEntry(root: string, commit: string, file: string): Promise<string | null> {
  const listed = await run(root, ['ls-tree', '-z', checkedCommit(commit), '--', file]);
  const entry = /^100[0-7]{3} blob ([0-9a-f]+)\t([^\0]*)\0$/.exec(listed);
  return entry?.[2] === file ? (entry[1] ?? null) : null;
}

/** Read-only access to the history of the repository that holds `root`. Runs nothing but git. */
export function createGit(root: string): Git {
  const folder = path.resolve(root);
  return {
    changedLockfiles: async (from, to) => {
      const options = ['-r', '-z', '--name-only', '--no-renames', '--relative'];
      const safe = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=all'];
      const commits = [checkedCommit(from), checkedCommit(to)];
      const listed = await run(folder, ['diff-tree', ...options, ...safe, ...commits, '--']);
      return listed.split('\0').filter(isLockfile).sort(byCodeUnit);
    },
    show: async (commit, file) => {
      const blob = await findEntry(folder, commit, file);
      return blob === null ? null : run(folder, ['cat-file', 'blob', blob]);
    },
    mergeBase: async (branch) => {
      const found = await run(folder, ['merge-base', 'HEAD', checkedBranch(branch)]);
      const commit = found.trim();
      if (!FULL_HASH.test(commit)) throw new GitError('there is no common commit');
      return commit;
    },
  };
}
