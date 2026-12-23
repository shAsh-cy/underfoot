/**
 * Fails when an email address other than the public commit address, or a home directory path,
 * is in the history or in a tracked file. It never prints the value that it found.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ALLOWED = '126700402+shAsh-cy@users.noreply.github.com';
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const HOME = /(?:\/home\/|\/Users\/|[A-Z]:\\Users\\)[A-Za-z0-9._-]+/;
const LICENCE = /(?:OFL|LICENSE|LICENCE|THIRD_PARTY)[^/]*$/i;
const BINARY = /\.(?:woff2|png|ico|tgz|gz|webp)$/;
/** `name@1.2.3` and `git@github.com` look like addresses and are not. */
const NOT_AN_ADDRESS = /@(?:[0-9]|github\.com$)|@(?:example|test)\.(?:com|org|invalid)$/;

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

const problems = [];
const hasHistory = gitOrEmpty('rev-parse', '--verify', 'HEAD') !== '';

if (hasHistory) {
  const people = git('log', '--all', '--format=%H%x09%ae%x09%ce').trim().split('\n');
  for (const line of people) {
    const [commit = '', author, committer] = line.split('\t');
    if (author !== ALLOWED || committer !== ALLOWED) {
      problems.push(`commit ${commit.slice(0, 10)} has another author or committer address`);
    }
  }
}

const paths = git('ls-files', '-z')
  .split('\0')
  .filter((path) => path !== '' && !BINARY.test(path));
const texts = paths.map((path) => ({ path, text: readFileSync(path, 'utf8') }));
for (const { path, text } of texts) {
  if (LICENCE.test(path)) continue;
  const found = (text.match(EMAIL) ?? []).filter(
    (one) => one !== ALLOWED && !NOT_AN_ADDRESS.test(one),
  );
  if (found.length > 0) problems.push(`${path} contains an email address`);
  if (HOME.test(text)) problems.push(`${path} contains a home directory path`);
}

if (process.argv.includes('--local')) {
  const mine = gitOrEmpty('config', '--global', 'user.email').trim();
  if (mine !== '' && mine !== ALLOWED) {
    const inFiles = texts.some(({ text }) => text.includes(mine));
    const inHistory = hasHistory && gitOrEmpty('log', '--all', '--format=%H', `-S${mine}`) !== '';
    const inMessages = hasHistory && git('log', '--all', '--format=%B').includes(mine);
    const found = inFiles || inHistory || inMessages;
    process.stdout.write(`global address: ${found ? 'found' : 'not found'}\n`);
    if (found) problems.push('the global git address is in a tracked file or in the history');
  }
}

for (const problem of problems) process.stderr.write(`identity: ${problem}\n`);
if (problems.length > 0) process.exitCode = 1;
else process.stdout.write('identity: ok\n');
