/**
 * Fails when the history or a tracked file tells more about the owner of this repository than the
 * public commit address does, or when a commit names a co-author or a tool. It never prints the
 * value that it found.
 *
 * Other people commit under their own name and address, and GitHub commits merges with an address
 * of its own. So another address is only wrong beside the name of the owner. The private address
 * of the owner is wrong everywhere. It is not written here, because only the git configuration of
 * the owner knows it. `--local` reads it there, and the hook in `.githooks/pre-push` asks for that.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const OWNER = 'shAsh-cy';
const ALLOWED = `126700402+${OWNER}@users.noreply.github.com`;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const HOME = /(?:\/home\/|\/Users\/|[A-Z]:\\Users\\)[A-Za-z0-9._-]+/;
const LICENCE = /(?:OFL|LICENSE|LICENCE|THIRD_PARTY)[^/]*$/i;
const BINARY = /\.(?:woff2|png|ico|tgz|gz|webp)$/;
/** `name@1.2.3` and `git@github.com` look like addresses and are not. */
const NOT_AN_ADDRESS = /@(?:[0-9]|github\.com$)|@(?:example|test)\.(?:com|org|invalid)$/;
/** The same words that `.githooks/commit-msg` refuses. */
const CREDIT = '^[[:space:]]*co-authored-by:|generated (with|by)|assisted-by:';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
}

function gitOrEmpty(...args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

const linesOf = (text) => text.split('\n').filter((line) => line !== '');
const settingOf = (...args) => gitOrEmpty('config', ...args).trim();

/** The same name in other letters, or with a space for the hyphen, is still the owner. */
const plainName = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const isOwner = (name) => plainName(name) === plainName(OWNER);

/** Everybody who wrote or committed something, with the commit. */
function readPeople() {
  const format = '--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce';
  return linesOf(git('log', '--all', format)).flatMap((line) => {
    const [commit = '', author = '', authorEmail = '', committer = '', committerEmail = ''] =
      line.split('\x1f');
    return [
      { commit, name: author, email: authorEmail },
      { commit, name: committer, email: committerEmail },
    ];
  });
}

function readTexts() {
  const paths = git('ls-files', '-z')
    .split('\0')
    .filter((path) => path !== '' && !BINARY.test(path));
  return paths.map((path) => ({ path, text: readFileSync(path, 'utf8') }));
}

function historyProblems(people) {
  const named = people.filter(({ name, email }) => isOwner(name) && email !== ALLOWED);
  const credits = linesOf(git('log', '--all', '-i', '-E', `--grep=${CREDIT}`, '--format=%H'));
  return [...new Set(named.map(({ commit }) => commit))]
    .map((commit) => `commit ${commit.slice(0, 10)} has the name of the owner with another address`)
    .concat(credits.map((commit) => `commit ${commit.slice(0, 10)} names a co-author or a tool`));
}

function fileProblems({ path, text }) {
  const found = (text.match(EMAIL) ?? []).filter(
    (one) => one !== ALLOWED && !NOT_AN_ADDRESS.test(one),
  );
  return [
    ...(found.length > 0 && !LICENCE.test(path) ? [`${path} contains an email address`] : []),
    ...(HOME.test(text) && !LICENCE.test(path) ? [`${path} contains a home directory path`] : []),
  ];
}

/**
 * Whether the global git address of this machine is the one of the owner. A push to the repository
 * of the owner counts too, because a new machine may not have the public name and address yet.
 */
function isOwnMachine(url) {
  const names = [settingOf('user.name'), settingOf('--global', 'user.name')];
  const target = url.toLowerCase().split(/[/:]/);
  return (
    names.some(isOwner) ||
    settingOf('user.email') === ALLOWED ||
    target.includes(OWNER.toLowerCase())
  );
}

/** Looks for the private address in files, in every change, in messages and beside every name. */
function isAddressFound(address, texts, people) {
  const wanted = address.toLowerCase();
  const holds = (text) => text.toLowerCase().includes(wanted);
  return (
    texts.some(({ text }) => holds(text)) ||
    people.some(({ email, name }) => holds(email) || holds(name)) ||
    (people.length > 0 && holds(git('log', '--all', '--format=%B'))) ||
    holds(git('for-each-ref', '--format=%(taggeremail) %(contents)', 'refs/tags')) ||
    (people.length > 0 && gitOrEmpty('log', '--all', '--format=%H', `-S${address}`) !== '')
  );
}

function localProblems(url, texts, people) {
  const mine = settingOf('--global', 'user.email');
  if (mine === '' || mine === ALLOWED || !isOwnMachine(url)) return [];
  const isFound = isAddressFound(mine, texts, people);
  process.stdout.write(`global address: ${isFound ? 'found' : 'not found'}\n`);
  return isFound ? ['the global git address is in a tracked file or in the history'] : [];
}

const hasHistory = gitOrEmpty('rev-parse', '--verify', 'HEAD') !== '';
const people = hasHistory ? readPeople() : [];
const texts = readTexts();
const problems = [...(hasHistory ? historyProblems(people) : []), ...texts.flatMap(fileProblems)];

/** Git gives the hook the name and the address of the place that the push goes to. */
const local = process.argv.indexOf('--local');
if (local !== -1) problems.push(...localProblems(process.argv[local + 2] ?? '', texts, people));

for (const problem of problems) process.stderr.write(`identity: ${problem}\n`);
if (problems.length > 0) process.exitCode = 1;
else process.stdout.write('identity: ok\n');
